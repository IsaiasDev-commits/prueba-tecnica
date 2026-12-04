/* =====================================================================
   InternetCash - Stored procedures y funciones (SQL Server)
   Este archivo es la fuente única: se embebe en el ensamblado de
   Infrastructure y se aplica mediante la migración AddStoredProcedures.
   Puede ejecutarse manualmente (sqlcmd / SSMS); usa CREATE OR ALTER.
   Requiere QUOTED_IDENTIFIER y ANSI_NULLS en ON: los procedimientos
   escriben en tablas con índices filtrados (sqlcmd los desactiva por
   defecto; ejecutar con "sqlcmd -I" o mantener las líneas siguientes).
   ===================================================================== */
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO

/* ---------------------------------------------------------------------
   sp_assign_user_cash
   Asigna un cajero a una caja respetando el máximo de 2 usuarios por caja.
   El bloqueo UPDLOCK/HOLDLOCK sobre la caja serializa las asignaciones
   concurrentes evitando que se superen los 2 cupos.
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_assign_user_cash
    @cashid     INT,
    @userid     INT,
    @assignedby INT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    BEGIN TRY
        BEGIN TRANSACTION;

        IF NOT EXISTS (SELECT 1 FROM dbo.cash WITH (UPDLOCK, HOLDLOCK)
                       WHERE cashid = @cashid AND isdeleted = 0 AND active = 1)
            THROW 50001, N'La caja no existe o está inactiva.', 1;

        IF NOT EXISTS (SELECT 1 FROM dbo.[user]
                       WHERE userid = @userid AND isdeleted = 0
                         AND userstatus_statusid = 'ACT' AND rol_rolid = 3)
            THROW 50002, N'El usuario no es un cajero activo.', 1;

        IF EXISTS (SELECT 1 FROM dbo.usercash WHERE cash_cashid = @cashid AND user_userid = @userid)
            THROW 50003, N'El cajero ya está asignado a esta caja.', 1;

        IF (SELECT COUNT(*) FROM dbo.usercash WITH (UPDLOCK, HOLDLOCK) WHERE cash_cashid = @cashid) >= 2
            THROW 50004, N'La caja ya tiene asignado el máximo de 2 cajeros.', 1;

        INSERT INTO dbo.usercash (user_userid, cash_cashid, assigndate, assignedby)
        VALUES (@userid, @cashid, SYSUTCDATETIME(), @assignedby);

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

/* ---------------------------------------------------------------------
   sp_open_cash_session
   El cajero abre la caja para operarla en exclusiva. Si otro cajero la
   tiene abierta (y no está abandonada) se rechaza. Las sesiones sin
   actividad durante @staleminutes se liberan automáticamente.
   Devuelve el id de la sesión (columna Value).
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_open_cash_session
    @cashid       INT,
    @userid       INT,
    @staleminutes INT = 30
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    DECLARE @now DATETIME2 = SYSUTCDATETIME();
    DECLARE @sessionid INT;
    DECLARE @holder NVARCHAR(20);
    DECLARE @msg NVARCHAR(400);
    BEGIN TRY
        BEGIN TRANSACTION;

        IF NOT EXISTS (SELECT 1 FROM dbo.cash WITH (UPDLOCK, HOLDLOCK)
                       WHERE cashid = @cashid AND isdeleted = 0 AND active = 1)
            THROW 50011, N'La caja no existe o está inactiva.', 1;

        IF NOT EXISTS (SELECT 1 FROM dbo.usercash WHERE cash_cashid = @cashid AND user_userid = @userid)
            THROW 50012, N'No está asignado a esta caja.', 1;

        -- Turnos que quedaron "En atención" en sesiones abandonadas vuelven a la cola (PEN)
        UPDATE t
           SET t.attentionstatus_statusid = 'PEN', t.usercashierid = NULL, t.calledat = NULL
          FROM dbo.turn t
          JOIN dbo.cashsession s ON s.cash_cashid = t.cash_cashid AND s.user_userid = t.usercashierid
         WHERE s.cash_cashid = @cashid AND s.enddate IS NULL
           AND s.lastactivity < DATEADD(MINUTE, -@staleminutes, @now)
           AND t.attentionstatus_statusid = 'EAT';

        -- Libera sesiones abandonadas de la caja
        UPDATE dbo.cashsession
           SET enddate = @now
         WHERE cash_cashid = @cashid AND enddate IS NULL
           AND lastactivity < DATEADD(MINUTE, -@staleminutes, @now);

        -- Si el mismo usuario ya la tiene abierta se reutiliza la sesión
        SELECT @sessionid = cashsessionid
          FROM dbo.cashsession WITH (UPDLOCK)
         WHERE cash_cashid = @cashid AND user_userid = @userid AND enddate IS NULL;

        IF @sessionid IS NOT NULL
        BEGIN
            UPDATE dbo.cashsession SET lastactivity = @now WHERE cashsessionid = @sessionid;
        END
        ELSE
        BEGIN
            SELECT @holder = u.username
              FROM dbo.cashsession s WITH (UPDLOCK, HOLDLOCK)
              JOIN dbo.[user] u ON u.userid = s.user_userid
             WHERE s.cash_cashid = @cashid AND s.enddate IS NULL;

            IF @holder IS NOT NULL
            BEGIN
                SET @msg = CONCAT(N'La caja está siendo operada por el usuario ', @holder, N'. Intente cuando la libere.');
                THROW 50013, @msg, 1;
            END

            IF EXISTS (SELECT 1 FROM dbo.cashsession WITH (UPDLOCK, HOLDLOCK)
                       WHERE user_userid = @userid AND enddate IS NULL)
                THROW 50014, N'Ya tiene abierta otra caja. Ciérrela antes de abrir una nueva.', 1;

            INSERT INTO dbo.cashsession (cash_cashid, user_userid, startdate, lastactivity, enddate)
            VALUES (@cashid, @userid, @now, @now, NULL);

            SET @sessionid = CAST(SCOPE_IDENTITY() AS INT);
        END

        COMMIT TRANSACTION;
        SELECT @sessionid AS [Value];
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

/* ---------------------------------------------------------------------
   sp_create_turn
   Genera el código del turno: 2 letras del tipo de atención + 4 dígitos
   secuenciales por tipo y por día (AC0001, PS0001, ...). El bloqueo de
   rango (UPDLOCK, HOLDLOCK) evita códigos duplicados en concurrencia.
   Devuelve el id del turno (columna Value).
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_create_turn
    @cashid          INT,
    @attentiontypeid VARCHAR(3),
    @gestorid        INT,
    @turndate        DATE,
    @createdat       DATETIME2
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    DECLARE @seq INT;
    DECLARE @turnid INT;
    BEGIN TRY
        IF @attentiontypeid COLLATE Latin1_General_BIN NOT LIKE '[A-Z][A-Z]'
            THROW 50021, N'El tipo de atención debe ser un prefijo de 2 letras mayúsculas.', 1;

        BEGIN TRANSACTION;

        IF NOT EXISTS (SELECT 1 FROM dbo.cash WHERE cashid = @cashid AND isdeleted = 0 AND active = 1)
            THROW 50022, N'La caja no existe o está inactiva.', 1;

        IF NOT EXISTS (SELECT 1 FROM dbo.attentiontype WHERE attentiontypeid = @attentiontypeid AND isdeleted = 0)
            THROW 50023, N'El tipo de atención no existe.', 1;

        SELECT @seq = ISNULL(MAX(CAST(RIGHT(description, 4) AS INT)), 0) + 1
          FROM dbo.turn WITH (UPDLOCK, HOLDLOCK)
         WHERE turndate = @turndate AND attentiontype_attentiontypeid = @attentiontypeid;

        IF @seq > 9999
            THROW 50024, N'Se alcanzó el máximo de 9999 turnos diarios para este tipo de atención.', 1;

        INSERT INTO dbo.turn (description, date, turndate, cash_cashid, usergestorid,
                              attentiontype_attentiontypeid, attentionstatus_statusid, isdeleted)
        VALUES (CONCAT(@attentiontypeid, RIGHT('0000' + CAST(@seq AS VARCHAR(4)), 4)),
                @createdat, @turndate, @cashid, @gestorid, @attentiontypeid, 'PEN', 0);

        SET @turnid = CAST(SCOPE_IDENTITY() AS INT);

        COMMIT TRANSACTION;
        SELECT @turnid AS [Value];
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

/* ---------------------------------------------------------------------
   sp_change_contract_service
   Cambio de servicio (mayor o menor velocidad): el contrato vigente pasa
   a SUS (sustituido) y se crea un nuevo registro en estado REN
   (renovación de servicio) manteniendo la fecha final del contrato.
   Devuelve el id del nuevo contrato (columna Value).
   --------------------------------------------------------------------- */
CREATE OR ALTER PROCEDURE dbo.sp_change_contract_service
    @contractid   INT,
    @newserviceid INT,
    @userid       INT,
    @changedate   DATETIME2
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;
    DECLARE @status VARCHAR(3), @clientid INT, @methodid INT, @enddate DATETIME2, @serviceid INT;
    DECLARE @newid INT;
    BEGIN TRY
        BEGIN TRANSACTION;

        SELECT @status = statuscontract_statusid, @clientid = client_clientid,
               @methodid = methodpayment_methodpaymentid, @enddate = enddate, @serviceid = service_serviceid
          FROM dbo.contract WITH (UPDLOCK, ROWLOCK)
         WHERE contractid = @contractid AND isdeleted = 0;

        IF @status IS NULL
            THROW 50031, N'Contrato no encontrado.', 1;
        IF @status NOT IN ('VIG', 'REN')
            THROW 50032, N'El contrato no está vigente.', 1;
        IF @serviceid = @newserviceid
            THROW 50033, N'El cliente ya tiene contratado ese servicio.', 1;
        IF NOT EXISTS (SELECT 1 FROM dbo.service WHERE serviceid = @newserviceid AND isdeleted = 0 AND active = 1)
            THROW 50034, N'El servicio no existe o no está disponible.', 1;

        UPDATE dbo.contract
           SET statuscontract_statusid = 'SUS'
         WHERE contractid = @contractid;

        INSERT INTO dbo.contract (startdate, enddate, service_serviceid, statuscontract_statusid, client_clientid,
                                  methodpayment_methodpaymentid, previouscontractid, usercreate, creationdate, isdeleted)
        VALUES (@changedate, @enddate, @newserviceid, 'REN', @clientid,
                @methodid, @contractid, @userid, @changedate, 0);

        SET @newid = CAST(SCOPE_IDENTITY() AS INT);

        COMMIT TRANSACTION;
        SELECT @newid AS [Value];
    END TRY
    BEGIN CATCH
        IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH
END
GO

/* ---------------------------------------------------------------------
   fn_turns_attended
   Total de turnos atendidos en un rango según el rol:
     ADMINISTRADOR -> todos
     GESTOR        -> turnos asignados por el gestor
     CAJERO        -> turnos atendidos por el cajero
   --------------------------------------------------------------------- */
CREATE OR ALTER FUNCTION dbo.fn_turns_attended
(
    @userid  INT,
    @rolname VARCHAR(50),
    @from    DATETIME2,
    @to      DATETIME2
)
RETURNS INT
AS
BEGIN
    RETURN (
        SELECT COUNT(*)
          FROM dbo.turn t
         WHERE t.isdeleted = 0
           AND t.attentionstatus_statusid = 'ATE'
           AND t.attendedat >= @from AND t.attendedat < @to
           AND (   @rolname = 'ADMINISTRADOR'
                OR (@rolname = 'GESTOR' AND t.usergestorid = @userid)
                OR (@rolname = 'CAJERO' AND t.usercashierid = @userid))
    );
END
GO
