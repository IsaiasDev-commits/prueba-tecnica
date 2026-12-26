-- Volumen para medir rendimiento (fase 6): unos dos años de operación de una oficina mediana.
-- Se ejecuta sobre una base ya migrada y sembrada por la API (catálogos, admin = 1, cajero de prueba = 2, gestor = 3).
-- Determinista: los mismos datos en cada ejecución. No contiene contraseñas (los usuarios generados usan la marca '!').
-- Catálogos sembrados por la API: 4 servicios, 4 formas de pago y 3 cajas.
SET NOCOUNT ON;
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON; -- obligatorio con índices filtrados (sqlcmd lo desactiva por defecto)

DECLARE @today date = CAST(SYSUTCDATETIME() AS date);

-- Números 1..300000
IF OBJECT_ID('tempdb..#n') IS NOT NULL DROP TABLE #n;
SELECT TOP (300000) n = ROW_NUMBER() OVER (ORDER BY (SELECT NULL))
INTO #n FROM sys.all_objects a CROSS JOIN sys.all_objects b CROSS JOIN sys.all_objects c;
CREATE UNIQUE CLUSTERED INDEX ix ON #n(n);

-- Apellidos variados para que la ordenación y la búsqueda se parezcan a datos reales.
DECLARE @surnames TABLE (i int PRIMARY KEY, s nvarchar(40));
INSERT @surnames VALUES (0,N'Andrade'),(1,N'Benítez'),(2,N'Cedeño'),(3,N'Delgado'),(4,N'Espinoza'),(5,N'Flores'),
  (6,N'García'),(7,N'Herrera'),(8,N'Intriago'),(9,N'Jaramillo'),(10,N'León'),(11,N'Mora'),(12,N'Navarrete'),
  (13,N'Ortiz'),(14,N'Paredes'),(15,N'Quiñónez'),(16,N'Ramírez'),(17,N'Salazar'),(18,N'Torres'),(19,N'Vera');

BEGIN TRANSACTION;

-- 2000 usuarios: 1/4 gestores, 3/4 cajeros, sin contraseña.
INSERT [user] (username, fullname, email, password, rol_rolid, creationdate, usercreate, userstatus_statusid, failedattempts, isdeleted)
SELECT CONCAT('usrperf', n), CONCAT(N'Usuario Perf ', n), CONCAT('usrperf', n, '@perf.local'), '!',
       CASE WHEN n % 4 = 0 THEN 2 ELSE 3 END, DATEADD(day, -(n % 700), SYSUTCDATETIME()), 1, 'ACT', 0, 0
FROM #n WHERE n <= 2000;
DECLARE @firstUser int = (SELECT MIN(userid) FROM [user] WHERE username LIKE 'usrperf%');

-- Cajero de prueba (id 2) asignado a las cajas 1 y 2.
INSERT usercash (user_userid, cash_cashid, assigndate, assignedby)
SELECT 2, cashid, SYSUTCDATETIME(), 1 FROM cash WHERE cashid BETWEEN 1 AND 2;

-- 100 000 clientes.
INSERT client (name, lastname, identification, email, phonenumber, address, referenceaddress, active, creationdate, usercreate, isdeleted)
SELECT CONCAT(N'Nombre', n), CONCAT(s.s, N' ', (n % 997)), CONCAT('2', RIGHT(CONCAT('000000000', n), 9)),
       CONCAT('cliente', n, '@perf.local'), CONCAT('09', RIGHT(CONCAT('00000000', n), 8)),
       CONCAT(N'Av. Principal ', n, N' y Calle Secundaria'), CONCAT(N'Frente al parque número ', n % 500),
       CASE WHEN n % 20 = 0 THEN 0 ELSE 1 END, DATEADD(minute, -n * 7, SYSUTCDATETIME()), 2, 0
FROM #n JOIN @surnames s ON s.i = n % 20 WHERE n <= 100000;
DECLARE @firstClient int = (SELECT MIN(clientid) FROM client WHERE email LIKE 'cliente%@perf.local');

-- 100 000 contratos (uno por cliente).
INSERT contract (startdate, enddate, service_serviceid, statuscontract_statusid, client_clientid, methodpayment_methodpaymentid,
                 usercreate, creationdate, isdeleted)
SELECT DATEADD(day, -(n % 700), SYSUTCDATETIME()), DATEADD(day, 365 - (n % 700), SYSUTCDATETIME()),
       1 + n % 4, CASE WHEN n % 25 = 0 THEN 'CAN' WHEN n % 40 = 0 THEN 'SUS' ELSE 'VIG' END,
       @firstClient + n - 1, 1 + n % 4, 1, DATEADD(day, -(n % 700), SYSUTCDATETIME()), 0
FROM #n WHERE n <= 100000;
DECLARE @firstContract int = (SELECT MIN(contractid) FROM contract WHERE client_clientid >= @firstClient);

-- 300 000 pagos (tres por contrato), repartidos en dos años y entre los cajeros generados.
INSERT payments (paymentdate, client_clientid, contract_contractid, amount, methodpayment_methodpaymentid, usercashierid, reference, isdeleted)
SELECT DATEADD(minute, -(n * 3), SYSUTCDATETIME()), @firstClient + (n - 1) % 100000, @firstContract + (n - 1) % 100000,
       CAST(20 + (n % 60) AS decimal(10, 2)), 1 + n % 4, @firstUser + (n % 1500) + 500, CONCAT('REF', n), 0
FROM #n WHERE n <= 300000;

-- 200 000 turnos en los últimos 365 días, en las 3 cajas sembradas; código único por día y tipo.
;WITH base AS (
    SELECT n, d = DATEADD(day, -(n % 365), @today), cash = 1 + n % 3,
           t = CASE n % 6 WHEN 0 THEN 'AC' WHEN 1 THEN 'CA' WHEN 2 THEN 'CC' WHEN 3 THEN 'CF' WHEN 4 THEN 'CS' ELSE 'PS' END
    FROM #n WHERE n <= 200000)
INSERT turn (description, date, turndate, cash_cashid, usergestorid, attentiontype_attentiontypeid, attentionstatus_statusid,
             usercashierid, calledat, attendedat, isdeleted)
SELECT CONCAT(t, RIGHT(CONCAT('0000', ROW_NUMBER() OVER (PARTITION BY d, t ORDER BY n)), 4)),
       DATEADD(minute, 480 + n % 540, CAST(d AS datetime2)), d, cash, 3, t,
       CASE WHEN d = @today AND n % 3 = 0 THEN 'PEN' WHEN n % 50 = 0 THEN 'ANU' ELSE 'ATE' END,
       CASE WHEN d = @today AND n % 3 = 0 THEN NULL ELSE @firstUser + (n % 1500) + 500 END,
       NULL, NULL, 0
FROM base;

-- 150 000 atenciones sobre turnos atendidos.
;WITH t AS (SELECT TOP (150000) turnid, turndate, attentiontype_attentiontypeid, usercashierid,
                   r = ROW_NUMBER() OVER (ORDER BY turnid)
            FROM turn WHERE attentionstatus_statusid = 'ATE' ORDER BY turnid)
INSERT attention (turn_turnid, client_clientid, attentiontype_attentiontypeid, attentionstatus_statusid, usercashierid,
                  attentiondate, detail, isdeleted)
SELECT turnid, @firstClient + (r * 7) % 100000, attentiontype_attentiontypeid, 'ATE', usercashierid,
       DATEADD(hour, 10, CAST(turndate AS datetime2)), CONCAT(N'Atención generada ', r), 0
FROM t;

COMMIT;

UPDATE STATISTICS client; UPDATE STATISTICS contract; UPDATE STATISTICS payments;
UPDATE STATISTICS turn; UPDATE STATISTICS attention; UPDATE STATISTICS [user];

SELECT 'user' t, COUNT(*) c FROM [user] UNION ALL SELECT 'client', COUNT(*) FROM client
UNION ALL SELECT 'contract', COUNT(*) FROM contract UNION ALL SELECT 'payments', COUNT(*) FROM payments
UNION ALL SELECT 'turn', COUNT(*) FROM turn UNION ALL SELECT 'attention', COUNT(*) FROM attention;
