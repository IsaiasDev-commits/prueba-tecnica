# Base de datos

SQL Server 2022 (imagen `mcr.microsoft.com/mssql/server:2022-CU28-GDR1-ubuntu-22.04`) con EF Core 10 y code-first. El
esquema conserva los nombres en minúscula del enunciado (`user`, `payments`, `statuscontract`…). Las columnas de
clave foránea siguen la convención `tabla_columna` (`client_clientid`).

Fuentes de verdad, por si este documento se desactualiza:

- **Modelo:** `Backend/src/InternetCash.Infrastructure/Persistence/Configurations/` (una clase por entidad) y
  `Migrations/AppDbContextModelSnapshot.cs`.
- **Procedimientos y función:** `Backend/Database/StoredProcedures.sql`, que la migración `AddStoredProcedures`
  aplica y que también se puede ejecutar a mano con `sqlcmd`.
- **Índices reales:** consulta a `sys.indexes` sobre una base recién migrada (ver el final de este documento).

## Modelo de entidades

Diagrama de las tablas de negocio con sus claves. Las tablas de soporte aparecen en la tabla de la sección siguiente.

```mermaid
erDiagram
    rol ||--o{ user : "rol_rolid"
    userstatus ||--o{ user : "userstatus_statusid"
    user ||--o{ usercash : "user_userid"
    cash ||--o{ usercash : "cash_cashid"
    cash ||--o{ cashsession : "cash_cashid"
    user ||--o{ cashsession : "user_userid"
    cash ||--o{ turn : "cash_cashid"
    attentiontype ||--o{ turn : "attentiontype_attentiontypeid"
    attentionstatus ||--o{ turn : "attentionstatus_statusid"
    user ||--o{ turn : "usergestorid / usercashierid"
    client ||--o{ contract : "client_clientid"
    service ||--o{ contract : "service_serviceid"
    service ||--o{ device : "service_serviceid"
    methodpayment ||--o{ contract : "methodpayment_methodpaymentid"
    statuscontract ||--o{ contract : "statuscontract_statusid"
    contract |o--o{ contract : "previouscontractid"
    contract ||--o{ payments : "contract_contractid"
    client ||--o{ payments : "client_clientid"
    cashsession |o--o{ payments : "cashsession_cashsessionid"
    methodpayment ||--o{ payments : "methodpayment_methodpaymentid"
    turn ||--o{ attention : "turn_turnid"
    client ||--o{ attention : "client_clientid"
    attentiontype ||--o{ attention : "attentiontype_attentiontypeid"

    user {
        int userid PK
        string username UK
        string email "único entre no eliminados"
        string password "hash BCrypt; '!' = sin contraseña utilizable"
        int failedattempts
        bool isdeleted
    }
    cashsession {
        int cashsessionid PK
        datetime startdate
        datetime lastactivity
        datetime enddate "NULL = abierta"
        decimal openingamount
        decimal declaredcash "arqueo"
        decimal expectedcash "arqueo"
    }
    turn {
        int turnid PK
        string description "código XX0000, único por día"
        date turndate
        rowversion rowversion
    }
    contract {
        int contractid PK
        date startdate
        date enddate
        int previouscontractid FK "cambio de servicio"
        rowversion rowversion
    }
    payments {
        int paymentid PK
        decimal amount
        string idempotencykey "único por cajero"
        string requesthash
        datetime voidedat "anulación con motivo"
    }
    client {
        int clientid PK
        string identification UK
        string searchtext "columna calculada persistida"
    }
```

## Tablas

| Grupo | Tablas | Notas |
|---|---|---|
| Del enunciado | `user`, `rol`, `userstatus`, `client`, `cash`, `usercash`, `turn`, `attentiontype`, `attentionstatus`, `attention`, `service`, `device`, `contract`, `statuscontract`, `methodpayment`, `payments` | Roles y estados son catálogos de solo lectura cargados por las migraciones: la lógica depende de sus códigos |
| Operación de caja | `cashsession` | Una fila por apertura de caja. Desde la fase 8 guarda el arqueo (fondo inicial, efectivo declarado y esperado, observación) y cada pago apunta a la sesión en que se cobró |
| Sesión y credenciales | `usersession`, `refreshtoken`, `passwordreset`, `userinvitation` | Tokens guardados como hash SHA-256, nunca en claro ([ADR 0003](adr/0003-session-tokens.md)) |
| Auditoría | `auditlog` | Solo inserción, protegida por un trigger ([ADR 0004](adr/0004-audit-log.md)) |
| Cargas masivas | `importjob`, `importjoberror` | Cola persistente y filas rechazadas ([ADR 0006](adr/0006-background-imports.md)) |
| Menú | `menu`, `rolmenu` | Menú dinámico por rol |

Las 40 claves foráneas son `NO ACTION`: ningún borrado se propaga en cascada. Los borrados de negocio son lógicos
(`isdeleted` y filtros globales de EF Core). Los únicos borrados físicos son los de mantenimiento (ver «Retención»).

## Índices

Además de las claves primarias y de un índice por cada clave foránea:

| Índice | Definición | Para qué |
|---|---|---|
| `UX_cashsession_open_cash` | Único, `cash_cashid` `WHERE enddate IS NULL` | Una sola sesión abierta por caja, garantizado por el motor |
| `UX_cashsession_open_user` | Único, `user_userid` `WHERE enddate IS NULL` | Un cajero no puede tener dos cajas abiertas |
| `UX_payments_idempotencykey_cashier` | Único, (`usercashierid`, `idempotencykey`) `WHERE idempotencykey IS NOT NULL` | Un reintento con la misma clave no duplica el pago |
| `IX_turn_description_turndate` | Único | Sin códigos de turno repetidos en el día |
| `IX_importjob_user_createdby_kind_filesha256` | Único `WHERE status <> 'Failed'` | El mismo archivo del mismo usuario no se procesa dos veces; tras un fallo sí puede reintentarse |
| `IX_user_email`, `IX_service_servicename`, `IX_methodpayment_description` | Únicos `WHERE isdeleted = 0` | Unicidad que admite reutilizar el valor de un registro eliminado |
| `IX_client_identification`, `IX_user_username`, `IX_rol_rolname` | Únicos | Claves naturales |
| `IX_client_lastname_name` | Incluye `searchtext` | Búsqueda de clientes por nombre sin búsqueda de clave por fila (fase 6: 262 → 27,5 ms) |
| `IX_turn_turndate_desc_turnid`, `IX_turn_cash_cashid_turndate_attentionstatus_statusid`, `IX_turn_turndate_attentiontype_attentiontypeid` | Compuestos | Listado paginado, cola de la caja y generación de códigos |
| `IX_payments_paymentdate`, `IX_attention_attentiondate`, `IX_cashsession_startdate` | Por fecha | Listados, reportes y resumen diario por rango |
| `IX_auditlog_occurredat`, `IX_auditlog_userid_occurredat`, `IX_auditlog_entitytype_entityid` | Por fecha, actor y entidad | Consulta de la auditoría |
| `IX_importjob_status_createdat`, `IX_userinvitation_status_nextattemptat` | Por estado | Reclamo de trabajos de las colas en segundo plano |
| `IX_refreshtoken_tokenhash`, `IX_passwordreset_tokenhash` | Únicos | Búsqueda del token por su hash |

`client.searchtext` es la columna calculada y persistida
`UPPER(CONCAT(name, ' ', lastname, ' ', email)) COLLATE Latin1_General_100_BIN2`. La búsqueda pasa el término a
mayúsculas y compara en binario, sin evaluar la intercalación `CI_AS` fila a fila. El resultado es el mismo: no
distingue mayúsculas y respeta las tildes (`ListingTests`).

## Procedimientos almacenados y función

| Objeto | Qué garantiza | Cómo |
|---|---|---|
| `sp_assign_user_cash` | Máximo 2 cajeros por caja | `UPDLOCK, HOLDLOCK` sobre las asignaciones de la caja antes de contar |
| `sp_open_cash_session` | Apertura exclusiva de caja; recupera una sesión abandonada (más de 30 min sin actividad) y devuelve a la cola sus turnos en atención | Bloqueo de la caja + índice único filtrado como red de seguridad |
| `sp_create_turn` | Código `XX0000` correlativo por tipo de atención y día, sin duplicados en concurrencia | Bloqueo de rango sobre los turnos del día y tipo + índice único |
| `sp_change_contract_service` | Cambio de servicio atómico: el contrato anterior pasa a `SUS` y se crea uno `REN` con la misma fecha fin | Una transacción, compartida con el registro de la atención |
| `fn_turns_attended` | Total de turnos atendidos según el rol (admin: todos; gestor: los asignados por él; cajero: los suyos) | Función escalar usada por inicio y dashboard |

## Concurrencia

```mermaid
sequenceDiagram
    participant A as Cajero A
    participant B as Cajero B
    participant API
    participant SQL as SQL Server
    A->>API: POST /api/payments (Idempotency-Key k1)
    B->>API: POST /api/turns/{id}/call
    API->>SQL: BEGIN; UPDATE cashsession SET lastactivity=… WHERE cashid=1 AND enddate IS NULL
    Note over SQL: Bloqueo de fila de la sesión de caja de A
    API->>SQL: INSERT payments (…, k1) [UX_payments_idempotencykey_cashier]
    API->>SQL: INSERT auditlog; COMMIT
    API-->>A: 201 Created
    A->>API: Reintento con k1 (misma petición)
    API->>SQL: SELECT payment WHERE cashier=A AND key=k1
    API-->>A: 200 OK (el mismo pago, sin duplicar)
```

- **Por sesión de caja:** cada operación de caja abre una transacción y empieza con
  `UPDATE cashsession … WHERE enddate IS NULL`. Esa sentencia verifica que la caja sigue abierta y la bloquea hasta el
  commit (`CashOperationGuard`). Un cierre, cierre de sesión o desactivación concurrentes esperan y luego reciben 409.
- **Optimista:** `rowversion` en `turn` y `contract`. Un conflicto se traduce a 409 `conflict`.
- **Interbloqueos:** no se reintentan en el servidor. La víctima recibe 503 `transient_failure` con `Retry-After: 1`
  ([ADR 0007](adr/0007-paging-idempotency-and-concurrency.md)).
- **RCSI:** `READ_COMMITTED_SNAPSHOT ON`, activado por el `CREATE DATABASE` de EF. Las lecturas no bloquean a las
  escrituras. La corrección no depende de RCSI: las reglas se apoyan en bloqueos explícitos e índices únicos.

## Migraciones

Hay 14 migraciones, de `20261203233506_InitialCreate` a `20261216183703_AuditMenu`.

| Fase | Migraciones |
|---|---|
| v1 | `InitialCreate`, `AddStoredProcedures`, `AuditFixes`, `MethodPaymentUniqueDescription` |
| 4 | `AddAuditLog` (tabla y trigger), `AddRefreshTokens` |
| 5 | `AddImportJobs` |
| 6 | `PagingIndexesAndClientSearch`, `ClientSearchCoveringIndex`, `PaymentIdempotencyAndVoid` |
| 8 | `CashCountAndPaymentSession`, `DailyIncomeMenu`, `ReportExportMenu`, `AuditMenu` |

Hay dos formas de aplicarlas:

- **Desarrollo y pruebas:** la API las aplica al arrancar (`Database:MigrateOnStartup`, `true` por defecto), con 20
  reintentos cada 5 s mientras SQL Server arranca.
- **Producción (`compose.prod.yml`):** las aplica el servicio `migrate`, que ejecuta la misma imagen con `--migrate`
  y el login migrador, y termina. La API arranca después con `Database:MigrateOnStartup=false` y un login sin
  permisos de DDL ([ADR 0010](adr/0010-deployment-least-privilege-and-recovery.md)).

Para crear una migración nueva:

```bash
./dn.sh dotnet ef migrations add <Nombre> --project src/InternetCash.Infrastructure --startup-project src/InternetCash.Api
```

EF Core 10 no aplica las migraciones si el modelo tiene cambios sin migración (`PendingModelChangesWarning` es un
error por defecto). Como cada clase de integración migra una base nueva, CI lo detecta.

## Datos iniciales

`DbInitializer` crea, solo si no existen:

- el administrador inicial (`Seed:AdminUsername`, `Seed:AdminPassword`). Las credenciales se validan con las mismas
  reglas que cualquier usuario;
- con `Seed:InitialCatalog`, 4 servicios con sus equipos y 3 cajas.

Los catálogos (roles, estados, tipos de atención, formas de pago, menú) llegan con las migraciones.

## Seguridad en la base de datos

| Login | Permisos | Uso |
|---|---|---|
| `sa` | sysadmin | Solo `dbinit` y los scripts de respaldo y restauración |
| Migrador (`DB_MIGRATOR_USER`) | `db_owner` de la base | Servicio `migrate` |
| Aplicación (`DB_USER`) | `db_datareader`, `db_datawriter`, `EXECUTE` en `dbo` | La API en producción |

`scripts/db/create-app-login.sql` crea ambos logins de forma idempotente, rota sus contraseñas y retira `db_owner`
al de la aplicación si lo tuviera. Con el login de la aplicación, el trigger `tr_auditlog_append_only` no puede
desactivarse (Msg 1088) ni la auditoría modificarse (Msg 51000). Evidencia:
[`docs/evidence/phase10/prod-profile-test.txt`](evidence/phase10/prod-profile-test.txt).

## Retención

`ExpiredTokenCleanupService` se ejecuta al arrancar y cada hora:

| Datos | Regla |
|---|---|
| `refreshtoken`, `passwordreset` | Se borran un día después de caducar |
| `importjob` + `importjoberror` | Se borran los trabajos terminados (`Completed`/`Failed`) hace más de `Imports:RetentionDays` (90 por defecto; 0 desactiva el borrado). Primero los errores, en la misma transacción. Los trabajos en cola o en curso no se tocan |
| `usersession` | Se conserva: es el historial de accesos |
| `auditlog` | Sin retención automática: es la traza financiera y administrativa. Archivarla o purgarla es una decisión de negocio y legal, no técnica |

Al borrar un trabajo terminado, el mismo archivo puede volver a cargarse: el índice de idempotencia ya no lo encuentra.

## Respaldo y restauración

Los scripts `scripts/db/backup.sh` y `scripts/db/restore.sh` hacen copias completas, diferenciales y de log con
`CHECKSUM` y `RESTORE VERIFYONLY`, y guardan un SHA-256 de cada archivo. La restauración puede llegar a un punto en
el tiempo y termina con `DBCC CHECKDB`. El procedimiento, la programación y la prueba realizada están en
[`DEPLOYMENT.md`](DEPLOYMENT.md#respaldos-y-restauración).

## Consultas de verificación

```sql
-- Índices no primarios con su filtro
SELECT t.name AS tabla, i.name AS indice, i.is_unique, i.filter_definition
FROM sys.indexes i JOIN sys.tables t ON t.object_id = i.object_id
WHERE i.type > 0 AND i.is_primary_key = 0 ORDER BY t.name, i.name;

-- RCSI y modelo de recuperación
SELECT name, is_read_committed_snapshot_on, recovery_model_desc FROM sys.databases WHERE name = DB_NAME();
```
