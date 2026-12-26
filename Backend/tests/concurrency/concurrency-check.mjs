// Pruebas de concurrencia contra la API real + SQL Server (docker compose levantado).
// Uso: node Backend/tests/concurrency/concurrency-check.mjs
// Variables opcionales: API (http://localhost:5000), MAILPIT (http://localhost:8025),
//                       ADMIN_USER / ADMIN_PASSWORD, SQL_CONTAINER (internetcash-sqlserver-1), SA_PASSWORD.
import { execFileSync } from 'node:child_process';

const API = process.env.API ?? 'http://localhost:5000';
const MAILPIT = process.env.MAILPIT ?? 'http://localhost:8025';
const ADMIN = [process.env.ADMIN_USER ?? 'admin2025', process.env.ADMIN_PASSWORD ?? 'Admin2025'];
const SQL_CONTAINER = process.env.SQL_CONTAINER ?? 'internetcash-sqlserver-1';
const SA_PASSWORD = process.env.SA_PASSWORD ?? 'InternetCash#2025';
const RUN = String(Date.now()).slice(-6);
const PASS = 'Clave2025X';
let failures = 0;

// Salvaguarda: esta suite crea usuarios, bloquea cuentas y restablece contraseñas. Solo se ejecuta contra entornos
// AISLADOS; nunca contra desarrollo (:5000) ni demostración (:5100), salvo ALLOW_SHARED_ENV=1 explícito.
if (/:(5000|5100)(\/|$)/.test(API) && process.env.ALLOW_SHARED_ENV !== '1') {
  console.error(`Abortado: ${API} es un entorno compartido (desarrollo/demostración). Use un entorno aislado (p. ej. audit/final.env).`);
  process.exit(2);
}

function check(name, condition, detail = '') {
  console.log(`${condition ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!condition) failures++;
}

async function call(method, path, token, body) {
  const res = await fetch(API + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function ok(method, path, token, body) {
  const r = await call(method, path, token, body);
  if (r.status >= 300) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}

/** Desde la fase 8 el cierre es un arqueo: efectivo contado (sin cobros, el esperado es el fondo 0) y observación. */
const CLOSE_COUNT = { declaredCash: 0, note: 'Arqueo de la prueba de concurrencia' };

const login = async (u, p = PASS) => (await ok('POST', '/api/auth/login', null, { username: u, password: p })).token;

function sql(query) {
  const out = execFileSync('docker', ['exec', SQL_CONTAINER, '/opt/mssql-tools18/bin/sqlcmd', '-C', '-S', 'localhost', '-U', 'sa',
    '-P', SA_PASSWORD, '-d', 'InternetCash', '-I', '-b', '-h', '-1', '-W', '-Q', `SET NOCOUNT ON; ${query}`], { encoding: 'utf8' });
  return out.trim();
}

// ---------- Preparación ----------
const admin = await login(...ADMIN);
const manager = await ok('POST', '/api/users', admin, { username: `gcon${RUN}`, fullName: 'Gestor concurrencia', email: `gcon${RUN}@test.local`, password: PASS, rolId: 2 });
const c1 = await ok('POST', '/api/users', admin, { username: `ccona${RUN}`, fullName: 'Cajero A', email: `ccona${RUN}@test.local`, password: PASS, rolId: 3 });
const c2 = await ok('POST', '/api/users', admin, { username: `cconb${RUN}`, fullName: 'Cajero B', email: `cconb${RUN}@test.local`, password: PASS, rolId: 3 });
const mgr = await login(manager.username);
const cash = await ok('POST', '/api/cashes', mgr, { cashDescription: `Caja Conc ${RUN}`, active: true });
await ok('POST', `/api/cashes/${cash.cashId}/users`, mgr, { userId: c1.userId });
await ok('POST', `/api/cashes/${cash.cashId}/users`, mgr, { userId: c2.userId });
const newTurn = async () => (await ok('POST', '/api/turns', mgr, { cashId: cash.cashId, attentionTypeId: 'AC' })).turnId;

// ---------- 1. Apertura concurrente de la misma caja por dos cajeros ----------
{
  const [t1, t2] = await Promise.all([login(c1.username), login(c2.username)]);
  const results = await Promise.all([...Array(5)].flatMap(() => [
    call('POST', `/api/cashes/${cash.cashId}/open`, t1), call('POST', `/api/cashes/${cash.cashId}/open`, t2)]));
  const owners = new Set(results.filter(r => r.status === 200).map(r => r.body.userId));
  check('Apertura concurrente: un solo cajero obtiene la caja', owners.size === 1, `dueños=${[...owners]}`);
  check('Apertura concurrente: el otro recibe 409', results.some(r => r.status === 409));
  const open = Number(sql(`SELECT COUNT(*) FROM dbo.cashsession WHERE cash_cashid = ${cash.cashId} AND enddate IS NULL`));
  check('Apertura concurrente: una sola sesión abierta en BD', open === 1, `abiertas=${open}`);
  const holderToken = owners.has(c1.userId) ? t1 : t2;
  await ok('POST', `/api/cashes/${cash.cashId}/close`, holderToken, CLOSE_COUNT);
}

// ---------- 2. Llamadas concurrentes de turnos por el mismo cajero ----------
let cashier = await login(c1.username);
await ok('POST', `/api/cashes/${cash.cashId}/open`, cashier);
{
  const ids = [await newTurn(), await newTurn(), await newTurn()];
  const results = await Promise.all(ids.flatMap(id => [call('POST', `/api/turns/${id}/call`, cashier), call('POST', `/api/turns/${id}/call`, cashier)]));
  const eat = Number(sql(`SELECT COUNT(*) FROM dbo.turn WHERE usercashierid = ${c1.userId} AND attentionstatus_statusid = 'EAT'`));
  check('Llamadas concurrentes: el cajero queda con un solo turno en atención', eat === 1, `EAT=${eat}, 200=${results.filter(r => r.status === 200).length}`);
}

// ---------- 3. Operaciones de caja concurrentes con el logout ----------
{
  const turnId = Number(sql(`SELECT turnid FROM dbo.turn WHERE usercashierid = ${c1.userId} AND attentionstatus_statusid = 'EAT'`));
  const client = await ok('POST', '/api/clients', cashier, {
    name: 'Cliente', lastName: 'Concurrencia', identification: `07${RUN}${String(Date.now()).slice(-2)}`, email: `cli${RUN}@test.local`,
    phoneNumber: '0991112233', address: 'Avenida de pruebas 123 y calle concurrente', referenceAddress: 'Junto al edificio de pruebas',
  });
  const ops = [...Array(15)].map((_, i) => call('POST', '/api/attentions', cashier, { turnId, clientId: client.clientId, detail: `op ${i}` }));
  const logout = call('POST', '/api/auth/logout', cashier);
  const results = await Promise.all([...ops, logout]);
  const created = results.slice(0, -1).filter(r => r.status === 201).length;
  const unexpected = results.slice(0, -1).filter(r => ![201, 401, 409].includes(r.status)).map(r => r.status);
  const afterClose = Number(sql(`SELECT COUNT(*) FROM dbo.attention a JOIN dbo.cashsession s ON s.cash_cashid = ${cash.cashId} AND s.user_userid = ${c1.userId}
      WHERE a.turn_turnid = ${turnId} AND s.enddate IS NOT NULL AND a.attentiondate > s.enddate
        AND s.cashsessionid = (SELECT MAX(cashsessionid) FROM dbo.cashsession WHERE user_userid = ${c1.userId})`));
  const status = sql(`SELECT attentionstatus_statusid FROM dbo.turn WHERE turnid = ${turnId}`);
  check('Logout concurrente: ninguna operación registrada después del cierre de la caja', afterClose === 0, `creadas=${created}, posteriores=${afterClose}`);
  check('Logout concurrente: sin respuestas inesperadas (solo 201/401/409)', unexpected.length === 0, unexpected.join(','));
  check('Logout concurrente: el turno vuelve a PEN', status === 'PEN', status);
  const after = await call('POST', '/api/attentions', cashier, { turnId, clientId: client.clientId, detail: 'tras logout' });
  check('Tras el logout el JWT ya no opera (401)', after.status === 401, String(after.status));
}

// ---------- 4. Sesión de caja abandonada: el SP devuelve el turno EAT a la cola ----------
{
  cashier = await login(c1.username);
  await ok('POST', `/api/cashes/${cash.cashId}/open`, cashier);
  const turnId = await newTurn();
  await ok('POST', `/api/turns/${turnId}/call`, cashier);
  sql(`UPDATE dbo.cashsession SET lastactivity = DATEADD(MINUTE, -45, SYSUTCDATETIME()) WHERE cash_cashid = ${cash.cashId} AND enddate IS NULL`);
  const other = await login(c2.username);
  const opened = await call('POST', `/api/cashes/${cash.cashId}/open`, other);
  const status = sql(`SELECT attentionstatus_statusid FROM dbo.turn WHERE turnid = ${turnId}`);
  check('Sesión abandonada (>30 min): otro cajero puede abrir la caja', opened.status === 200, String(opened.status));
  check('Sesión abandonada: su turno EAT vuelve a PEN', status === 'PEN', status);
  const stale = await call('POST', `/api/turns/${turnId}/call`, cashier);
  check('Sesión abandonada: el cajero anterior ya no puede operar (409)', stale.status === 409, String(stale.status));
  await ok('POST', `/api/cashes/${cash.cashId}/close`, other, CLOSE_COUNT);
}

// ---------- 5. Token de recuperación consumido en paralelo ----------
{
  await ok('POST', '/api/auth/forgot-password', null, { email: c2.email });
  // El correo sale de una cola en segundo plano (EmailQueue): se espera a que llegue a Mailpit.
  let search = { messages: [] };
  for (let i = 0; i < 30 && !search.messages?.length; i++) {
    if (i) await new Promise((r) => setTimeout(r, 500));
    search = await (await fetch(`${MAILPIT}/api/v1/search?query=to:${c2.email}`)).json();
  }
  if (!search.messages?.length) throw new Error(`No llegó el correo de recuperación a ${c2.email} en 15 s`);
  const msg = await (await fetch(`${MAILPIT}/api/v1/message/${search.messages[0].ID}`)).json();
  const token = (msg.HTML || msg.Text).match(/token=([0-9a-f]+)/)[1];
  const passwords = [...Array(10)].map((_, i) => `Paralela${i}X`);
  const results = await Promise.all(passwords.map(p => call('POST', '/api/auth/reset-password', null, { token, newPassword: p })));
  const winners = results.map((r, i) => (r.status === 200 ? passwords[i] : null)).filter(Boolean);
  check('Reset concurrente: exactamente una petición consume el token', winners.length === 1, `200=${winners.length}`);
  check('Reset concurrente: el resto recibe 400', results.filter(r => r.status === 400).length === passwords.length - 1);
  const loginWinner = await call('POST', '/api/auth/login', null, { username: c2.username, password: winners[0] });
  check('Reset concurrente: la contraseña vigente es la de la petición ganadora', loginWinner.status === 200, String(loginWinner.status));
}

console.log(failures === 0 ? '\nTodas las verificaciones de concurrencia OK' : `\n${failures} verificación(es) fallida(s)`);
process.exit(failures === 0 ? 0 : 1);
