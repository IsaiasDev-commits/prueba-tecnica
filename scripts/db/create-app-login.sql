-- Crea (o actualiza) la base de datos y los dos logins de la aplicación (ADR 0010). Lo ejecuta el servicio dbinit de
-- compose.prod.yml como sa, antes de las migraciones. Es idempotente: repetirlo con otras contraseñas las rota sin
-- perder datos.
-- Variables de sqlcmd (llegan por el entorno): DB_NAME, RECOVERY_MODEL (FULL o SIMPLE),
--   MIGRATOR_LOGIN, MIGRATOR_PASSWORD: db_owner de la base. Solo lo usa la tarea `--migrate` (DDL de las migraciones).
--   APP_LOGIN, APP_PASSWORD: el de la API en ejecución. db_datareader + db_datawriter + EXECUTE sobre dbo, sin DDL:
--     no puede alterar tablas ni desactivar el trigger que hace la auditoría de solo inserción.
-- Ninguno es sysadmin: no pueden leer otras bases, crear logins ni configurar el servidor.
-- Las contraseñas no deben contener comillas simples.
SET NOCOUNT ON;

IF DB_ID(N'$(DB_NAME)') IS NULL
BEGIN
    DECLARE @create nvarchar(300) = N'CREATE DATABASE ' + QUOTENAME(N'$(DB_NAME)');
    EXEC (@create);
END;

-- Modelo de recuperación explícito: el predeterminado depende de la edición (Express suele crear las bases en SIMPLE).
-- FULL permite restaurar a un punto en el tiempo con respaldos del registro cada 15 min (docs/DEPLOYMENT.md); exige
-- esos respaldos, o el registro crece sin límite.
DECLARE @recovery nvarchar(300) = N'ALTER DATABASE ' + QUOTENAME(N'$(DB_NAME)') + N' SET RECOVERY ' +
    CASE UPPER(N'$(RECOVERY_MODEL)') WHEN N'SIMPLE' THEN N'SIMPLE' ELSE N'FULL' END;
EXEC (@recovery);

-- Login con contraseña (crea o rota) y usuario en la base.
DECLARE @logins TABLE (name sysname, pwd nvarchar(256));
INSERT INTO @logins VALUES (N'$(MIGRATOR_LOGIN)', N'$(MIGRATOR_PASSWORD)'), (N'$(APP_LOGIN)', N'$(APP_PASSWORD)');
IF N'$(MIGRATOR_LOGIN)' = N'$(APP_LOGIN)' THROW 51001, N'MIGRATOR_LOGIN y APP_LOGIN deben ser distintos.', 1;

DECLARE @name sysname, @pwd nvarchar(256), @sql nvarchar(max), @quoted nvarchar(300);
DECLARE logins CURSOR LOCAL FAST_FORWARD FOR SELECT name, pwd FROM @logins;
OPEN logins;
FETCH NEXT FROM logins INTO @name, @pwd;
WHILE @@FETCH_STATUS = 0
BEGIN
    SET @sql = CASE WHEN SUSER_ID(@name) IS NULL
        THEN N'CREATE LOGIN ' + QUOTENAME(@name) + N' WITH PASSWORD = ' + QUOTENAME(@pwd, '''') +
             N', DEFAULT_DATABASE = ' + QUOTENAME(N'$(DB_NAME)') + N', CHECK_POLICY = ON, CHECK_EXPIRATION = OFF'
        ELSE N'ALTER LOGIN ' + QUOTENAME(@name) + N' WITH PASSWORD = ' + QUOTENAME(@pwd, '''') END;
    EXEC (@sql);
    SET @sql = N'USE ' + QUOTENAME(N'$(DB_NAME)') + N'; IF USER_ID(@n) IS NULL EXEC (N''CREATE USER '' + @q + N'' FOR LOGIN '' + @q);';
    SET @quoted = QUOTENAME(@name);
    EXEC sp_executesql @sql, N'@n sysname, @q nvarchar(300)', @n = @name, @q = @quoted;
    FETCH NEXT FROM logins INTO @name, @pwd;
END;
CLOSE logins;
DEALLOCATE logins;

-- Permisos: el migrador es db_owner; la aplicación lee, escribe y ejecuta, y deja de ser db_owner si lo era (versión
-- anterior de este script, con un solo login).
SET @sql = N'USE ' + QUOTENAME(N'$(DB_NAME)') + N';
ALTER ROLE db_owner ADD MEMBER ' + QUOTENAME(N'$(MIGRATOR_LOGIN)') + N';
IF IS_ROLEMEMBER(N''db_owner'', N''$(APP_LOGIN)'') = 1 ALTER ROLE db_owner DROP MEMBER ' + QUOTENAME(N'$(APP_LOGIN)') + N';
ALTER ROLE db_datareader ADD MEMBER ' + QUOTENAME(N'$(APP_LOGIN)') + N';
ALTER ROLE db_datawriter ADD MEMBER ' + QUOTENAME(N'$(APP_LOGIN)') + N';
GRANT EXECUTE ON SCHEMA::dbo TO ' + QUOTENAME(N'$(APP_LOGIN)') + N';';
EXEC (@sql);

PRINT N'Base $(DB_NAME) lista: $(MIGRATOR_LOGIN) (db_owner, migraciones) y $(APP_LOGIN) (lectura, escritura y EXECUTE).';
