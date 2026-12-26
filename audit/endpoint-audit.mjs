// Auditoría exhaustiva de endpoints de InternetCash contra la API REAL + SQL Server (sin mocks).
// Se ejecuta contra el entorno AISLADO de auditoría (otro proyecto Docker y otra base de datos):
//   docker compose -p internetcash-audit --env-file audit/audit.env up -d --build sqlserver mailpit api
//   node audit/endpoint-audit.mjs
// Variables opcionales: API (http://localhost:5200), MAILPIT (http://localhost:8027),
//   SQL_CONTAINER (internetcash-audit-sqlserver-1), API_CONTAINER (internetcash-audit-api-1),
//   SA_PASSWORD, JWT_KEY (clave de DESARROLLO pública de docker-compose), SKIP_RESTART=1, OUT (ruta del JSON de resultados).
// Salida: tabla por consola + audit/evidence/endpoint-audit-results.json (cada petición, esperado y obtenido).
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { writeFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const API = process.env.API ?? 'http://localhost:5200';
const MAILPIT = process.env.MAILPIT ?? 'http://localhost:8027';
// Los filtros de fecha de la API son días de negocio en App:TimeZone. «Hoy» en UTC fallaba entre las 19:00 y las 24:00
// de Ecuador: pedía el día siguiente y no encontraba lo creado en la ejecución.
const BUSINESS_TZ = process.env.BUSINESS_TZ ?? 'America/Guayaquil';
const businessToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TZ }).format(new Date());
const SQL_CONTAINER = process.env.SQL_CONTAINER ?? 'internetcash-audit-sqlserver-1';
const API_CONTAINER = process.env.API_CONTAINER ?? 'internetcash-audit-api-1';
const SA_PASSWORD = process.env.SA_PASSWORD ?? 'InternetCash#2025';
const JWT_KEY = process.env.JWT_KEY ?? 'cambie-esta-clave-jwt-de-desarrollo-por-una-segura-2025';
const ADMIN = ['admin2025', 'Admin2025'];
const RUN = String(Date.now()).slice(-6);
const PASS = 'Clave2025X';
const NOID = 999999;
const NOGUID = '00000000-0000-4000-8000-000000000000';

// Salvaguarda: esta suite crea usuarios, bloquea cuentas y restablece contraseñas. Solo se ejecuta contra entornos
// AISLADOS; nunca contra desarrollo (:5000) ni demostración (:5100), salvo ALLOW_SHARED_ENV=1 explícito.
if (/:(5000|5100)(\/|$)/.test(API) && process.env.ALLOW_SHARED_ENV !== '1') {
  console.error(`Abortado: ${API} es un entorno compartido (desarrollo/demostración). Use un entorno aislado (p. ej. audit/final.env).`);
  process.exit(2);
}

// ------------------------------------------------------------------ registro de resultados
const results = [];
const unexpected500 = [];
let section = '';

function record(endpoint, scenario, expected, got, extra = {}) {
  const exp = Array.isArray(expected) ? expected : [expected];
  const pass = extra.pass ?? (typeof got === 'boolean' ? got : exp.includes(got));
  delete extra.pass;
  results.push({ section, endpoint, scenario, expected: exp.join('|'), got: typeof got === 'boolean' ? (got ? 'OK' : 'FALLA') : got, pass, ...extra });
  console.log(`${pass ? 'OK  ' : 'FAIL'} [${endpoint}] ${scenario} — esperado ${exp.join('|')}, obtenido ${typeof got === 'boolean' ? (got ? 'OK' : 'FALLA') : got}${extra.detail ? ' · ' + extra.detail : ''}`);
  return pass;
}
const check = (endpoint, scenario, condition, detail = '') =>
  record(endpoint, scenario, 'OK', !!condition, detail ? { detail } : {});

/** Cuerpo del cierre de caja desde la fase 8: arqueo con efectivo contado y observación (el esperado varía). */
const CLOSE_COUNT = { declaredCash: 0, note: 'Arqueo de la auditoría de endpoints' };

async function call(method, path, token, body, opts = {}) {
  const headers = { ...(opts.headers ?? {}) };
  if (token) headers.Authorization = token.startsWith('RAW ') ? token.slice(4) : `Bearer ${token}`;
  let payload;
  if (opts.form) payload = opts.form;
  else if (opts.raw !== undefined) { payload = opts.raw; headers['Content-Type'] ??= 'application/json'; }
  else if (body !== undefined) { payload = JSON.stringify(body); headers['Content-Type'] = 'application/json'; }
  const res = await fetch(API + path, { method, headers, body: payload });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  if (res.status >= 500) unexpected500.push({ method, path, status: res.status, body: json });
  return { status: res.status, body: json, headers: res.headers };
}

/** Ejecuta la petición y registra el resultado. Devuelve la respuesta. */
/** Mensaje de error: ProblemDetails (RFC 9457, fase 4) lo lleva en «detail»; «message» era el formato de la v1. */
const errText = (r) => (r.body && typeof r.body === 'object' ? (r.body.detail ?? r.body.message ?? '') : '');

/** Las cargas masivas son asíncronas desde la fase 5: 202 con el trabajo; se espera a que termine. */
async function waitImport(job, token) {
  for (let i = 0; i < 120 && job && !['Completed', 'Failed'].includes(job.status); i++) {
    await new Promise((r) => setTimeout(r, 500));
    job = (await call('GET', `/api/imports/${job.id}`, token)).body;
  }
  return job;
}

async function t(endpoint, scenario, expected, method, path, token, body, opts) {
  const r = await call(method, path, token, body, opts);
  const msg = r.body && typeof r.body === 'object' ? (r.body.detail ?? r.body.message ?? '') : '';
  record(endpoint, scenario, expected, r.status, msg && !(Array.isArray(expected) ? expected : [expected]).includes(r.status) ? { detail: String(msg).slice(0, 160) } : {});
  return r;
}

async function ok(method, path, token, body, opts) {
  const r = await call(method, path, token, body, opts);
  if (r.status >= 300) throw new Error(`${method} ${path} → ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}

const login = async (u, p = PASS) => (await ok('POST', '/api/auth/login', null, { username: u, password: p })).token;

function sql(query) {
  const out = execFileSync('docker', ['exec', SQL_CONTAINER, '/opt/mssql-tools18/bin/sqlcmd', '-C', '-S', 'localhost', '-U', 'sa',
    '-P', SA_PASSWORD, '-d', 'InternetCash', '-I', '-b', '-h', '-1', '-W', '-s', '|', '-Q', `SET NOCOUNT ON; ${query}`], { encoding: 'utf8' });
  return out.trim();
}
const sqlInt = (q) => Number(sql(q).split(/\s+/)[0]);

// ------------------------------------------------------------------ JWT de prueba (clave pública de DESARROLLO)
const b64u = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
function signJwt(payload, key = JWT_KEY, alg = 'HS256') {
  const head = b64u({ alg, typ: 'JWT' });
  const body = b64u(payload);
  if (alg === 'none') return `${head}.${body}.`;
  const sig = createHmac('sha256', key).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}
const decodeJwt = (tok) => JSON.parse(Buffer.from(tok.split('.')[1], 'base64url').toString());

// ------------------------------------------------------------------ utilidades de datos
let idSeq = 0;
const newIdentification = () => `17${RUN}${String(++idSeq).padStart(2, '0')}`; // 10 dígitos únicos
const clientBody = (over = {}) => ({
  name: 'Cliente', lastName: 'Auditoria', identification: newIdentification(), email: `cli${RUN}${idSeq}@test.local`,
  phoneNumber: '0991234567', address: 'Av. Principal 123 y Secundaria', referenceAddress: 'Frente al parque central azul', ...over,
});
async function mailToken(email) {
  for (let i = 0; i < 20; i++) {
    const search = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent('to:' + email)}`)).json();
    if (search.messages?.length) {
      const msg = await (await fetch(`${MAILPIT}/api/v1/message/${search.messages[0].ID}`)).json();
      return /token=([a-f0-9]{64})/.exec(msg.HTML)?.[1];
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return null;
}
const mailCount = async (email) =>
  (await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent('to:' + email)}`)).json()).messages_count ?? 0;
const csvFile = (name, text) => { const f = new FormData(); f.append('file', new Blob([text], { type: 'text/csv' }), name); return f; };

// =================================================================== PREPARACIÓN
section = '00 Preparación';
let admin = await login(...ADMIN);
const mkUser = (prefix, rolId, token = admin) =>
  ok('POST', '/api/users', token, { username: `${prefix}${RUN}`, fullName: `Usuario ${prefix}`, email: `${prefix}${RUN}@test.local`, password: PASS, rolId });
const m1 = await mkUser('audma', 2);
const m2 = await mkUser('audmb', 2);
const c1 = await mkUser('audca', 3);
const c2 = await mkUser('audcb', 3);
const c3 = await mkUser('audcc', 3);
const c4 = await mkUser('audcd', 3);
const tM1 = await login(m1.username);
const tM2 = await login(m2.username);
let tC1 = await login(c1.username);
let tC2 = await login(c2.username);
const tC3 = await login(c3.username);
const cashA = await ok('POST', '/api/cashes', tM1, { cashDescription: `Caja A ${RUN}`, active: true });
const cashB = await ok('POST', '/api/cashes', tM1, { cashDescription: `Caja B ${RUN}`, active: true });
await ok('POST', `/api/cashes/${cashA.cashId}/users`, tM1, { userId: c1.userId });
await ok('POST', `/api/cashes/${cashA.cashId}/users`, tM1, { userId: c2.userId });
await ok('POST', `/api/cashes/${cashB.cashId}/users`, tM1, { userId: c3.userId });
const s10 = await ok('POST', '/api/services', admin, { serviceName: `Plan 10 ${RUN}`, serviceDescription: 'Plan básico', speedMbps: 10, price: 20, active: true, devices: ['Router'] });
const s50 = await ok('POST', '/api/services', admin, { serviceName: `Plan 50 ${RUN}`, serviceDescription: 'Plan medio', speedMbps: 50, price: 35.5, active: true, devices: ['Router', 'ONT'] });
const s10b = await ok('POST', '/api/services', admin, { serviceName: `Plan 10 bis ${RUN}`, serviceDescription: 'Misma velocidad', speedMbps: 10, price: 22, active: true });
const sOff = await ok('POST', '/api/services', admin, { serviceName: `Plan inactivo ${RUN}`, serviceDescription: 'Inactivo', speedMbps: 100, price: 60, active: false });
const methods = await ok('GET', '/api/method-payments', admin);
const mCash = methods.find((m) => /efectivo/i.test(m.description)).methodPaymentId;
const mCard = methods.find((m) => /cr[eé]dito/i.test(m.description)).methodPaymentId;
console.log(`Preparación lista (RUN=${RUN}).`);

// =================================================================== 1. MATRIZ DE AUTENTICACIÓN Y ROLES (todos los endpoints de Swagger)
section = '01 Matriz de autenticación y roles';
const ANON = 'anon', ANY = ['A', 'M', 'C'];
const A = ['A'], AM = ['A', 'M'], C = ['C'], AC = ['A', 'C'];
// [método, plantilla Swagger, ruta de prueba (ids inexistentes, sin efectos), roles permitidos]
const MATRIX = [
  ['POST', '/api/auth/login', '/api/auth/login', ANON],
  ['POST', '/api/auth/forgot-password', '/api/auth/forgot-password', ANON],
  ['POST', '/api/auth/reset-password', '/api/auth/reset-password', ANON],
  ['POST', '/api/auth/refresh', '/api/auth/refresh', ANON],
  ['POST', '/api/auth/logout', null, ANY],
  ['GET', '/api/auth/me', '/api/auth/me', ANY],
  ['GET', '/api/menu', '/api/menu', ANY],
  ['GET', '/api/home/summary', '/api/home/summary', ANY],
  ['GET', '/api/dashboard/users', '/api/dashboard/users', A],
  ['GET', '/api/dashboard/operations', '/api/dashboard/operations', A],
  ['GET', '/api/catalogs/roles', '/api/catalogs/roles', ANY],
  ['GET', '/api/catalogs/user-statuses', '/api/catalogs/user-statuses', ANY],
  ['GET', '/api/catalogs/attention-statuses', '/api/catalogs/attention-statuses', ANY],
  ['GET', '/api/catalogs/contract-statuses', '/api/catalogs/contract-statuses', ANY],
  ['GET', '/api/services', '/api/services', ANY],
  ['POST', '/api/services', '/api/services', A],
  ['GET', '/api/services/{id}', `/api/services/${NOID}`, ANY],
  ['PUT', '/api/services/{id}', `/api/services/${NOID}`, A],
  ['DELETE', '/api/services/{id}', `/api/services/${NOID}`, A],
  ['GET', '/api/services/{id}/devices', `/api/services/${NOID}/devices`, ANY],
  ['POST', '/api/services/{id}/devices', `/api/services/${NOID}/devices`, A],
  ['PUT', '/api/services/{id}/devices/{deviceId}', `/api/services/${NOID}/devices/${NOID}`, A],
  ['DELETE', '/api/services/{id}/devices/{deviceId}', `/api/services/${NOID}/devices/${NOID}`, A],
  ['GET', '/api/method-payments', '/api/method-payments', ANY],
  ['POST', '/api/method-payments', '/api/method-payments', A],
  ['GET', '/api/method-payments/{id}', `/api/method-payments/${NOID}`, ANY],
  ['PUT', '/api/method-payments/{id}', `/api/method-payments/${NOID}`, A],
  ['DELETE', '/api/method-payments/{id}', `/api/method-payments/${NOID}`, A],
  ['GET', '/api/attention-types', '/api/attention-types', ANY],
  ['POST', '/api/attention-types', '/api/attention-types', A],
  ['GET', '/api/attention-types/{id}', '/api/attention-types/QQ', ANY],
  ['PUT', '/api/attention-types/{id}', '/api/attention-types/QQ', A],
  ['DELETE', '/api/attention-types/{id}', '/api/attention-types/QQ', A],
  ['GET', '/api/cashes', '/api/cashes', AM],
  ['POST', '/api/cashes', '/api/cashes', AM],
  ['GET', '/api/cashes/{id}', `/api/cashes/${NOID}`, AM],
  ['PUT', '/api/cashes/{id}', `/api/cashes/${NOID}`, AM],
  ['DELETE', '/api/cashes/{id}', `/api/cashes/${NOID}`, AM],
  ['POST', '/api/cashes/{id}/users', `/api/cashes/${NOID}/users`, AM],
  ['DELETE', '/api/cashes/{id}/users/{userId}', `/api/cashes/${NOID}/users/${NOID}`, AM],
  ['GET', '/api/cashes/mine', '/api/cashes/mine', C],
  ['GET', '/api/cashes/session', '/api/cashes/session', C],
  ['POST', '/api/cashes/{id}/open', `/api/cashes/${NOID}/open`, C],
  ['POST', '/api/cashes/{id}/close', `/api/cashes/${NOID}/close`, C],
  ['GET', '/api/turns', '/api/turns', ANY],
  ['POST', '/api/turns', '/api/turns', AM],
  ['GET', '/api/turns/{id}', `/api/turns/${NOID}`, ANY],
  ['PUT', '/api/turns/{id}', `/api/turns/${NOID}`, AM],
  ['DELETE', '/api/turns/{id}', `/api/turns/${NOID}`, AM],
  ['GET', '/api/turns/queue/{cashId}', `/api/turns/queue/${NOID}`, C],
  ['POST', '/api/turns/{id}/call', `/api/turns/${NOID}/call`, C],
  ['POST', '/api/turns/{id}/finish', `/api/turns/${NOID}/finish`, C],
  ['POST', '/api/turns/{id}/cancel', `/api/turns/${NOID}/cancel`, ANY],
  ['GET', '/api/attentions', '/api/attentions', AC],
  ['POST', '/api/attentions', '/api/attentions', C],
  ['GET', '/api/attentions/{id}', `/api/attentions/${NOID}`, AC],
  ['DELETE', '/api/attentions/{id}', `/api/attentions/${NOID}`, A],
  ['GET', '/api/contracts', '/api/contracts', AC],
  ['POST', '/api/contracts', '/api/contracts', C],
  ['GET', '/api/contracts/{id}', `/api/contracts/${NOID}`, AC],
  ['DELETE', '/api/contracts/{id}', `/api/contracts/${NOID}`, A],
  ['POST', '/api/contracts/{id}/change-service', `/api/contracts/${NOID}/change-service`, C],
  ['POST', '/api/contracts/{id}/change-payment-method', `/api/contracts/${NOID}/change-payment-method`, C],
  ['POST', '/api/contracts/{id}/cancel', `/api/contracts/${NOID}/cancel`, C],
  ['GET', '/api/payments', '/api/payments', AC],
  ['POST', '/api/payments', '/api/payments', C],
  ['GET', '/api/payments/{id}', `/api/payments/${NOID}`, AC],
  ['POST', '/api/payments/{id}/void', `/api/payments/${NOID}/void`, A],
  ['GET', '/api/users', '/api/users', AM],
  ['POST', '/api/users', '/api/users', AM],
  ['GET', '/api/users/pending', '/api/users/pending', AM],
  ['GET', '/api/users/{id}', `/api/users/${NOID}`, AM],
  ['PUT', '/api/users/{id}', `/api/users/${NOID}`, A],
  ['DELETE', '/api/users/{id}', `/api/users/${NOID}`, A],
  ['PATCH', '/api/users/{id}/status', `/api/users/${NOID}/status`, A],
  ['POST', '/api/users/{id}/approve', `/api/users/${NOID}/approve`, A],
  ['POST', '/api/users/{id}/reject', `/api/users/${NOID}/reject`, A],
  ['POST', '/api/users/bulk', '/api/users/bulk', AM],
  ['GET', '/api/clients', '/api/clients', AC],
  ['POST', '/api/clients', '/api/clients', C],
  ['GET', '/api/clients/{id}', `/api/clients/${NOID}`, AC],
  ['PUT', '/api/clients/{id}', `/api/clients/${NOID}`, C],
  ['DELETE', '/api/clients/{id}', `/api/clients/${NOID}`, C],
  ['GET', '/api/clients/by-identification/{identification}', '/api/clients/by-identification/0000000000', C],
  ['PATCH', '/api/clients/{id}/status', `/api/clients/${NOID}/status`, C],
  ['POST', '/api/clients/bulk', '/api/clients/bulk', C],
  ['GET', '/api/audit', '/api/audit', A],
  ['GET', '/api/imports', '/api/imports', ANY],
  ['GET', '/api/imports/{id}', `/api/imports/${NOGUID}`, ANY],
  ['GET', '/api/imports/{id}/errors', `/api/imports/${NOGUID}/errors`, ANY],
  ['GET', '/api/imports/{id}/errors.csv', `/api/imports/${NOGUID}/errors.csv`, ANY],
  // Fase 8 (MVP): arqueo, ingresos diarios, comprobante, historial, exportación y pantalla de auditoría.
  ['GET', '/api/audit/actions', '/api/audit/actions', A],
  ['GET', '/api/cashes/session/summary', '/api/cashes/session/summary', C],
  ['GET', '/api/cash-sessions', '/api/cash-sessions', AM],
  ['GET', '/api/cash-sessions/{id}', `/api/cash-sessions/${NOID}`, AM],
  ['GET', '/api/clients/{id}/history', `/api/clients/${NOID}/history`, AC],
  ['GET', '/api/payments/{id}/receipt', `/api/payments/${NOID}/receipt`, AC],
  ['GET', '/api/reports/daily-income', '/api/reports/daily-income', AM],
  ['GET', '/api/reports/payments', '/api/reports/payments', AM],
  ['GET', '/api/reports/turns', '/api/reports/turns', AM],
];
// Cobertura: la matriz debe contener exactamente los endpoints de Swagger.
const swagger = await (await fetch(`${API}/swagger/v1/swagger.json`)).json();
const swaggerKeys = Object.entries(swagger.paths).flatMap(([p, ops]) => Object.keys(ops).map((m) => `${m.toUpperCase()} ${p}`));
const matrixKeys = MATRIX.map(([m, p]) => `${m} ${p}`);
check('Swagger', `Inventario: ${swaggerKeys.length} endpoints en Swagger, ${matrixKeys.length} en la matriz`,
  swaggerKeys.length === matrixKeys.length && swaggerKeys.every((k) => matrixKeys.includes(k)),
  swaggerKeys.filter((k) => !matrixKeys.includes(k)).join(', '));

const roleTokens = { A: admin, M: tM2, C: tC3 }; // tokens sin estado relevante para la matriz
const BODY_METHODS = ['POST', 'PUT', 'PATCH'];
for (const [method, tpl, path, roles] of MATRIX) {
  const ep = `${method} ${tpl}`;
  if (roles === ANON) {
    // Renovación sin cookie de sesión: 401 (no hay sesión que renovar), nunca 5xx.
    if (path === '/api/auth/refresh') await t(ep, 'Anónimo sin cookie de renovación → 401', 401, method, path, null, {});
    else await t(ep, 'Anónimo con cuerpo vacío → validación (no requiere token)', 400, method, path, null, {});
    continue;
  }
  const probe = path ?? '/api/auth/logout';
  // Sin token / tokens inválidos
  await t(ep, 'Sin token → 401', 401, method, probe, null, BODY_METHODS.includes(method) ? {} : undefined,
    probe.endsWith('/bulk') ? { form: new FormData() } : undefined);
  if (!path) continue; // logout: el resto se prueba en su sección (cerraría la sesión)
  for (const r of ['A', 'M', 'C']) {
    const allowed = roles.includes(r);
    const res = await call(method, path, roleTokens[r], BODY_METHODS.includes(method) ? {} : undefined,
      path.endsWith('/bulk') ? { form: new FormData() } : undefined);
    const label = { A: 'Administrador', M: 'Gestor', C: 'Cajero' }[r];
    if (allowed) record(ep, `Rol ${label} autorizado (id inexistente / cuerpo vacío)`, 'distinto de 401/403/5xx', res.status,
      { pass: ![401, 403].includes(res.status) && res.status < 500 });
    else record(ep, `Rol ${label} NO autorizado → 403`, 403, res.status);
  }
}

// =================================================================== 2. JWT: inválido, manipulado, expirado, revocado
section = '02 JWT';
{
  const ep = 'GET /api/auth/me';
  const claims = decodeJwt(tC3);
  const now = Math.floor(Date.now() / 1000);
  await t(ep, 'Cabecera Authorization sin esquema Bearer', 401, 'GET', '/api/auth/me', `RAW ${tC3}`);
  await t(ep, 'Token mal formado ("abc.def")', 401, 'GET', '/api/auth/me', 'abc.def');
  const parts = tC3.split('.');
  const tampered = `${parts[0]}.${b64u({ ...claims, role: 'ADMINISTRADOR' })}.${parts[2]}`;
  await t(ep, 'Payload manipulado (rol → ADMINISTRADOR) con firma original', 401, 'GET', '/api/auth/me', tampered);
  await t('GET /api/dashboard/users', 'Escalada de privilegios con payload manipulado', 401, 'GET', '/api/dashboard/users', tampered);
  await t(ep, 'Firmado con otra clave', 401, 'GET', '/api/auth/me', signJwt({ ...claims }, 'otra-clave-distinta-de-al-menos-32-bytes!!'));
  await t(ep, 'Algoritmo "none" sin firma', 401, 'GET', '/api/auth/me', signJwt({ ...claims }, '', 'none'));
  // Control: el mismo contenido firmado con la clave correcta y vigente es aceptado (valida el método de firma del script).
  await t(ep, 'Control: token re-firmado con la clave correcta y vigente → 200', 200, 'GET', '/api/auth/me', signJwt({ ...claims, nbf: now - 60, exp: now + 600 }));
  await t(ep, 'Token expirado (exp hace 5 min) con sesión activa', 401, 'GET', '/api/auth/me', signJwt({ ...claims, nbf: now - 3600, iat: now - 3600, exp: now - 300 }));
  await t(ep, 'Emisor (iss) incorrecto', 401, 'GET', '/api/auth/me', signJwt({ ...claims, iss: 'Otro', exp: now + 600 }));
  await t(ep, 'Audiencia (aud) incorrecta', 401, 'GET', '/api/auth/me', signJwt({ ...claims, aud: 'Otro', exp: now + 600 }));
  await t(ep, 'Session id (sid) inexistente', 401, 'GET', '/api/auth/me', signJwt({ ...claims, sid: '00000000-0000-0000-0000-000000000001', exp: now + 600 }));
  await t(ep, 'sid de otro usuario (sub ≠ dueño de la sesión)', 401, 'GET', '/api/auth/me', signJwt({ ...claims, sub: String(c1.userId), exp: now + 600 }));
  // Revocación por nuevo inicio de sesión (una sola sesión por usuario)
  const u = await mkUser('audjwt', 3);
  const first = await login(u.username);
  const second = await login(u.username);
  globalThis.revokedToken = first;
  await t(ep, 'Revocado: token anterior tras un nuevo login del mismo usuario', 401, 'GET', '/api/auth/me', first);
  await t(ep, 'Token del login más reciente sigue válido', 200, 'GET', '/api/auth/me', second);
  // Revocación por logout
  await t('POST /api/auth/logout', 'Logout válido → 200', 200, 'POST', '/api/auth/logout', second);
  await t(ep, 'Revocado: token tras logout', 401, 'GET', '/api/auth/me', second);
  await t('POST /api/auth/logout', 'Logout con token ya revocado → 401', 401, 'POST', '/api/auth/logout', second);
  check('POST /api/auth/logout', 'Persistencia: la sesión queda inactiva en BD con fecha de fin',
    sqlInt(`SELECT COUNT(*) FROM usersession WHERE user_userid=${u.userId} AND active=1`) === 0 &&
    sqlInt(`SELECT COUNT(*) FROM usersession WHERE user_userid=${u.userId} AND enddate IS NOT NULL`) === 2);
}

// =================================================================== 3. AUTH: login, bloqueo, estados
section = '03 Login y estados de usuario';
{
  const ep = 'POST /api/auth/login';
  await t(ep, 'Credenciales válidas (admin) → 200 + token', 200, 'POST', '/api/auth/login', null, { username: ADMIN[0], password: ADMIN[1] })
    .then(async (r) => { check(ep, 'Respuesta incluye token, expiración y usuario', r.body?.token && r.body?.expiresAt && r.body?.user?.rolName === 'ADMINISTRADOR'); });
  // re-login del admin invalidó el token anterior → se renueva
  admin = await login(...ADMIN);
  globalThis.adminToken = admin;
  await t(ep, 'Usuario vacío y contraseña vacía', 400, 'POST', '/api/auth/login', null, { username: '', password: '' });
  await t(ep, 'Valores nulos', 400, 'POST', '/api/auth/login', null, { username: null, password: null });
  await t(ep, 'Cuerpo ausente', 400, 'POST', '/api/auth/login', null, undefined, { raw: '' });
  await t(ep, 'JSON mal formado', 400, 'POST', '/api/auth/login', null, undefined, { raw: '{"username":' });
  await t(ep, 'Tipo de dato incorrecto (username numérico como objeto)', 400, 'POST', '/api/auth/login', null, { username: { a: 1 }, password: 'x' });
  await t(ep, 'Content-Type no soportado (text/plain)', 415, 'POST', '/api/auth/login', null, undefined, { raw: 'hola', headers: { 'Content-Type': 'text/plain' } });
  await t(ep, 'Usuario inexistente → 401', 401, 'POST', '/api/auth/login', null, { username: 'noexiste999', password: PASS });
  await t(ep, "Inyección SQL en usuario (' OR '1'='1' --)", 401, 'POST', '/api/auth/login', null, { username: "' OR '1'='1' --", password: "' OR '1'='1' --" });
  await t(ep, 'Inyección SQL en contraseña de usuario válido', 401, 'POST', '/api/auth/login', null, { username: c4.username, password: "x' OR 1=1 --" });
  await t(ep, 'Login por correo electrónico → 200', 200, 'POST', '/api/auth/login', null, { username: c4.email, password: PASS });
  await t(ep, 'Usuario en mayúsculas (collation CI) → 200', 200, 'POST', '/api/auth/login', null, { username: c4.username.toUpperCase(), password: PASS });
  // Bloqueo tras 3 intentos
  const b = await mkUser('audblk', 3);
  // Sin enumeración: todas las respuestas sin contraseña correcta son idénticas a la de un usuario inexistente.
  const generic = (await call('POST', '/api/auth/login', null, { username: `noexiste${RUN}`, password: 'Mala1234X' })).body?.detail;
  const same = async (scenario, body) => {
    const r = await t(ep, `${scenario} → 401 genérico`, 401, 'POST', '/api/auth/login', null, body);
    check(ep, `${scenario}: mismo mensaje que un usuario inexistente (sin enumeración)`, r.body?.detail === generic, r.body?.detail);
  };
  await same('Intento fallido 1', { username: b.username, password: 'Mala1234X' });
  await same('Intento fallido 2', { username: b.username, password: 'Mala1234X' });
  // Cuenta bloqueada: aviso explícito (decisión de negocio), igual acierte o no la contraseña.
  const BLOCKED = 'Cuenta bloqueada. Por favor, contacte con el administrador.';
  const blockedMsg = async (scenario, body) => {
    const r = await t(ep, `${scenario} → 403 «Cuenta bloqueada…»`, 403, 'POST', '/api/auth/login', null, body);
    check(ep, `${scenario}: mensaje «${BLOCKED}»`, errText(r) === BLOCKED, errText(r));
  };
  await blockedMsg('Intento fallido 3 (bloquea la cuenta)', { username: b.username, password: 'Mala1234X' });
  check(ep, 'Persistencia: estado BLO y failedattempts=3 en BD', sql(`SELECT userstatus_statusid + '|' + CAST(failedattempts AS varchar) FROM [user] WHERE userid=${b.userId}`) === 'BLO|3');
  await blockedMsg('Usuario bloqueado con contraseña incorrecta', { username: b.username, password: 'Mala1234X' });
  await blockedMsg('Usuario bloqueado con contraseña CORRECTA (mismo aviso: no revela la contraseña)', { username: b.username, password: PASS });
  await blockedMsg('Usuario bloqueado entrando por correo', { username: b.email, password: 'Mala1234X' });
  check(ep, 'Intentos sobre una cuenta bloqueada no incrementan el contador', sqlInt(`SELECT failedattempts FROM [user] WHERE userid=${b.userId}`) === 3);
  // Canal de tiempo: un usuario inexistente cuesta lo mismo (BCrypt de relleno) que uno existente.
  const median = async (body) => { const a = []; for (let k = 0; k < 7; k++) { const s = performance.now(); await call('POST', '/api/auth/login', null, body); a.push(performance.now() - s); } return a.sort((x, y) => x - y)[3]; };
  const tMissing = await median({ username: `noexiste${RUN}`, password: 'Mala1234X' });
  const tExisting = await median({ username: b.username, password: 'Mala1234X' });
  check(ep, 'Tiempo de respuesta: usuario inexistente ≥ 50 % del de un usuario existente (sin canal de tiempo evidente)',
    tMissing >= tExisting * 0.5, `mediana inexistente=${tMissing.toFixed(0)} ms, existente=${tExisting.toFixed(0)} ms`);
  // Reinicio del contador tras login exitoso
  const r = await mkUser('audrst', 3);
  await call('POST', '/api/auth/login', null, { username: r.username, password: 'Mala1234X' });
  await call('POST', '/api/auth/login', null, { username: r.username, password: 'Mala1234X' });
  await t(ep, 'Login correcto tras 2 fallos → 200', 200, 'POST', '/api/auth/login', null, { username: r.username, password: PASS });
  check(ep, 'El contador de intentos se reinicia tras login correcto', sqlInt(`SELECT failedattempts FROM [user] WHERE userid=${r.userId}`) === 0);
  // Pendiente (creado por gestor)
  const p = await ok('POST', '/api/users', tM1, { username: `audpen${RUN}`, fullName: 'Pendiente', email: `audpen${RUN}@test.local`, password: PASS, rolId: 3 });
  await same('Usuario pendiente con contraseña incorrecta', { username: p.username, password: 'Mala1234X' });
  await t(ep, 'Usuario pendiente con contraseña correcta → 403 (estado solo tras acreditar la contraseña)', 403, 'POST', '/api/auth/login', null, { username: p.username, password: PASS });
  // Inactivo
  const i = await mkUser('audina', 3);
  const tI = await login(i.username);
  await ok('PATCH', `/api/users/${i.userId}/status`, adminToken, { statusId: 'INA' });
  await same('Usuario inactivo con contraseña incorrecta', { username: i.username, password: 'Mala1234X' });
  await t(ep, 'Usuario inactivo con contraseña correcta → 403', 403, 'POST', '/api/auth/login', null, { username: i.username, password: PASS });
  await t('GET /api/auth/me', 'JWT de usuario desactivado después de emitido → 401', 401, 'GET', '/api/auth/me', tI);
  // Bloqueado por el administrador con sesión abierta
  const bb = await mkUser('audblq', 3);
  const tBB = await login(bb.username);
  await ok('PATCH', `/api/users/${bb.userId}/status`, adminToken, { statusId: 'BLO' });
  await t('GET /api/auth/me', 'JWT de usuario bloqueado por el admin → 401', 401, 'GET', '/api/auth/me', tBB);
  await blockedMsg('Usuario bloqueado por el administrador intenta entrar', { username: bb.username, password: PASS });
  // Eliminado
  const d = await mkUser('auddel', 3);
  const tD = await login(d.username);
  await ok('DELETE', `/api/users/${d.userId}`, adminToken);
  await same('Usuario eliminado lógicamente con contraseña correcta', { username: d.username, password: PASS });
  await t('GET /api/auth/me', 'JWT de usuario eliminado → 401', 401, 'GET', '/api/auth/me', tD);

  // Concurrencia: contraseñas incorrectas simultáneas no deben evadir el bloqueo
  const cb = await mkUser('audcbk', 3);
  const par = await Promise.all([...Array(8)].map(() => call('POST', '/api/auth/login', null, { username: cb.username, password: 'Mala1234X' })));
  const statuses = par.map((x) => x.status);
  const row = sql(`SELECT userstatus_statusid + '|' + CAST(failedattempts AS varchar) FROM [user] WHERE userid=${cb.userId}`);
  check(ep, 'Concurrencia: 8 contraseñas incorrectas simultáneas → usuario BLO', row.startsWith('BLO'), `BD=${row}; respuestas=${statuses.join(',')}`);
  check(ep, 'Concurrencia: se cuentan exactamente 3 fallos (sin actualizaciones perdidas): 2 × 401 genéricos y el resto 403 «Cuenta bloqueada…»',
    row === 'BLO|3' && statuses.filter((s) => s === 401).length === 2 && statuses.filter((s) => s === 403).length === 6
      && par.filter((x) => x.status === 403).every((x) => errText(x) === 'Cuenta bloqueada. Por favor, contacte con el administrador.'),
    `BD=${row}; respuestas=${statuses.join(',')}`);
  // Concurrencia: inicios de sesión correctos simultáneos → una sola sesión activa
  const cs = await mkUser('audcss', 3);
  const logins = await Promise.all([...Array(6)].map(() => call('POST', '/api/auth/login', null, { username: cs.username, password: PASS })));
  const active = sqlInt(`SELECT COUNT(*) FROM usersession WHERE user_userid=${cs.userId} AND active=1`);
  check(ep, 'Concurrencia: 6 logins correctos simultáneos → una sola sesión activa en BD', active === 1,
    `activas=${active}; respuestas=${logins.map((x) => x.status).join(',')}`);
  const valid = (await Promise.all(logins.filter((x) => x.status === 200).map((x) => call('GET', '/api/auth/me', x.body.token)))).filter((x) => x.status === 200).length;
  check('GET /api/auth/me', 'Concurrencia: solo un JWT de los logins simultáneos sigue siendo válido', valid === 1, `válidos=${valid}`);
}
const adminT = globalThis.adminToken;

// =================================================================== 4. RECUPERACIÓN DE CONTRASEÑA
section = '04 Recuperación de contraseña';
{
  const fp = 'POST /api/auth/forgot-password', rp = 'POST /api/auth/reset-password';
  const u = await mkUser('audrec', 3);
  const tU = await login(u.username);
  await t(fp, 'Correo vacío → 400', 400, 'POST', '/api/auth/forgot-password', null, { email: '' });
  await t(fp, 'Correo nulo → 400', 400, 'POST', '/api/auth/forgot-password', null, { email: null });
  await t(fp, 'Formato de correo inválido → 400', 400, 'POST', '/api/auth/forgot-password', null, { email: 'no-es-correo' });
  await t(fp, 'Correo no registrado → 200 (no revela existencia)', 200, 'POST', '/api/auth/forgot-password', null, { email: `nadie${RUN}@test.local` });
  check(fp, 'Correo no registrado: no se envía correo', (await mailCount(`nadie${RUN}@test.local`)) === 0);
  await t(fp, 'Correo registrado → 200', 200, 'POST', '/api/auth/forgot-password', null, { email: u.email });
  const tok1 = await mailToken(u.email);
  check(fp, 'Se recibe el correo con token de 64 hex en Mailpit', !!tok1);
  check(fp, 'Persistencia: solo se guarda el hash SHA-256 del token (no el token en claro)',
    sqlInt(`SELECT COUNT(*) FROM passwordreset WHERE tokenhash = '${tok1}'`) === 0 &&
    sqlInt(`SELECT COUNT(*) FROM passwordreset WHERE user_userid=${u.userId}`) === 1);
  await t(fp, 'Segunda solicitud → 200 (invalida el token anterior)', 200, 'POST', '/api/auth/forgot-password', null, { email: u.email });
  await new Promise((r) => setTimeout(r, 500));
  const msgs = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent('to:' + u.email)}`)).json();
  const latest = await (await fetch(`${MAILPIT}/api/v1/message/${msgs.messages[0].ID}`)).json();
  const tok2 = /token=([a-f0-9]{64})/.exec(latest.HTML)?.[1];
  check(fp, 'Se emitió un token distinto', tok2 && tok2 !== tok1);
  await t(rp, 'Token anterior (invalidado por nueva solicitud) → 400', 400, 'POST', '/api/auth/reset-password', null, { token: tok1, newPassword: 'Nueva2025X' });
  await t(rp, 'Token vacío → 400', 400, 'POST', '/api/auth/reset-password', null, { token: '', newPassword: 'Nueva2025X' });
  await t(rp, 'Token inexistente → 400', 400, 'POST', '/api/auth/reset-password', null, { token: 'a'.repeat(64), newPassword: 'Nueva2025X' });
  await t(rp, 'Contraseña débil (sin mayúscula) → 400', 400, 'POST', '/api/auth/reset-password', null, { token: tok2, newPassword: 'nueva2025x' });
  await t(rp, 'Contraseña de 31 caracteres → 400', 400, 'POST', '/api/auth/reset-password', null, { token: tok2, newPassword: 'A1' + 'x'.repeat(29) });
  await t(rp, 'Token válido → 200', 200, 'POST', '/api/auth/reset-password', null, { token: tok2, newPassword: 'Nueva2025X' });
  await t(rp, 'Reutilizar el mismo token (un solo uso) → 400', 400, 'POST', '/api/auth/reset-password', null, { token: tok2, newPassword: 'Otra2025X' });
  await t('GET /api/auth/me', 'El restablecimiento revoca las sesiones previas → 401', 401, 'GET', '/api/auth/me', tU);
  await t('POST /api/auth/login', 'Contraseña anterior ya no sirve → 401', 401, 'POST', '/api/auth/login', null, { username: u.username, password: PASS });
  await t('POST /api/auth/login', 'Nueva contraseña → 200', 200, 'POST', '/api/auth/login', null, { username: u.username, password: 'Nueva2025X' });
  // Token expirado
  await ok('POST', '/api/auth/forgot-password', null, { email: u.email });
  await new Promise((r) => setTimeout(r, 500));
  const msgs3 = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent('to:' + u.email)}`)).json();
  const tok3 = /token=([a-f0-9]{64})/.exec((await (await fetch(`${MAILPIT}/api/v1/message/${msgs3.messages[0].ID}`)).json()).HTML)?.[1];
  sql(`UPDATE passwordreset SET expiresat = DATEADD(MINUTE, -1, SYSUTCDATETIME()) WHERE user_userid=${u.userId} AND usedat IS NULL`);
  await t(rp, 'Token expirado (> 30 min) → 400', 400, 'POST', '/api/auth/reset-password', null, { token: tok3, newPassword: 'Tercera2025X' });
  // Recuperación desbloquea un usuario bloqueado
  const b = await mkUser('audrbl', 3);
  for (let k = 0; k < 3; k++) await call('POST', '/api/auth/login', null, { username: b.username, password: 'Mala1234X' });
  await ok('POST', '/api/auth/forgot-password', null, { email: b.email });
  const tb = await mailToken(b.email);
  await t(rp, 'Usuario bloqueado restablece su contraseña → 200', 200, 'POST', '/api/auth/reset-password', null, { token: tb, newPassword: 'Desbloq2025X' });
  await t('POST /api/auth/login', 'Usuario desbloqueado inicia sesión → 200', 200, 'POST', '/api/auth/login', null, { username: b.username, password: 'Desbloq2025X' });
  // Usuario pendiente: no recibe correo
  const p = await ok('POST', '/api/users', tM1, { username: `audrpn${RUN}`, fullName: 'Pendiente', email: `audrpn${RUN}@test.local`, password: PASS, rolId: 3 });
  await t(fp, 'Usuario pendiente → 200 genérico', 200, 'POST', '/api/auth/forgot-password', null, { email: p.email });
  check(fp, 'Usuario pendiente: no se envía correo', (await mailCount(p.email)) === 0);
}

// =================================================================== 5. USUARIOS
section = '05 Usuarios';
{
  const ep = 'POST /api/users';
  const body = (over = {}) => ({ username: `audu${++idSeq}${RUN}`.slice(0, 20), fullName: 'Usuario Prueba', email: `audu${idSeq}${RUN}@test.local`, password: PASS, rolId: 3, ...over });
  const created = await t(ep, 'Admin crea cajero válido → 201', 201, 'POST', '/api/users', adminT, body());
  check(ep, 'Creado por admin queda ACT y aprobado', created.body?.statusId === 'ACT' && created.body?.userApproval);
  check(ep, 'La respuesta no expone el hash de la contraseña', !JSON.stringify(created.body).toLowerCase().includes('password'));
  check(ep, 'Persistencia: contraseña almacenada como hash BCrypt', /^\$2[aby]\$11\$/.test(sql(`SELECT password FROM [user] WHERE userid=${created.body.userId}`)));
  await t(ep, 'Admin crea gestor válido → 201', 201, 'POST', '/api/users', adminT, body({ rolId: 2 }));
  await t(ep, 'Rol administrador (1) no permitido → 400', 400, 'POST', '/api/users', adminT, body({ rolId: 1 }));
  await t(ep, 'Rol inexistente (99) → 400', 400, 'POST', '/api/users', adminT, body({ rolId: 99 }));
  await t(ep, 'Cuerpo vacío {} → 400', 400, 'POST', '/api/users', adminT, {});
  await t(ep, 'Todos los campos nulos → 400', 400, 'POST', '/api/users', adminT, { username: null, fullName: null, email: null, password: null, rolId: null });
  await t(ep, 'JSON mal formado → 400', 400, 'POST', '/api/users', adminT, undefined, { raw: '{"username": "x",' });
  await t(ep, 'rolId con tipo incorrecto ("tres") → 400', 400, 'POST', '/api/users', adminT, { ...body(), rolId: 'tres' });
  await t(ep, 'Username de 7 caracteres → 400', 400, 'POST', '/api/users', adminT, body({ username: 'abcd123' }));
  await t(ep, 'Username de 8 caracteres (mínimo) → 201', 201, 'POST', '/api/users', adminT, body({ username: `a${RUN}b`.slice(0, 8) }));
  await t(ep, 'Username de 20 caracteres (máximo) → 201', 201, 'POST', '/api/users', adminT, body({ username: `u${RUN}${'x'.repeat(13)}` }));
  await t(ep, 'Username de 21 caracteres → 400', 400, 'POST', '/api/users', adminT, body({ username: `u${RUN}${'x'.repeat(14)}` }));
  await t(ep, 'Username solo letras → 400', 400, 'POST', '/api/users', adminT, body({ username: 'soloLetras' }));
  await t(ep, 'Username solo números → 400', 400, 'POST', '/api/users', adminT, body({ username: '1234567890' }));
  await t(ep, 'Username con carácter especial (_) → 400', 400, 'POST', '/api/users', adminT, body({ username: 'user_1234' }));
  await t(ep, 'Username con espacio → 400', 400, 'POST', '/api/users', adminT, body({ username: 'user 1234' }));
  await t(ep, 'Username con tilde/ñ → 400', 400, 'POST', '/api/users', adminT, body({ username: 'usuarioñ12' }));
  await t(ep, "Username con inyección SQL (a1' OR '1'='1) → 400", 400, 'POST', '/api/users', adminT, body({ username: "a1' OR '1'='1" }));
  await t(ep, 'Contraseña de 7 caracteres → 400', 400, 'POST', '/api/users', adminT, body({ password: 'Abc1234' }));
  await t(ep, 'Contraseña de 8 caracteres (mínimo) → 201', 201, 'POST', '/api/users', adminT, body({ password: 'Abcd1234' }));
  await t(ep, 'Contraseña de 30 caracteres (máximo) → 201', 201, 'POST', '/api/users', adminT, body({ password: 'A1' + 'x'.repeat(28) }));
  await t(ep, 'Contraseña de 31 caracteres → 400', 400, 'POST', '/api/users', adminT, body({ password: 'A1' + 'x'.repeat(29) }));
  await t(ep, 'Contraseña sin número → 400', 400, 'POST', '/api/users', adminT, body({ password: 'Abcdefghi' }));
  await t(ep, 'Contraseña sin mayúscula → 400', 400, 'POST', '/api/users', adminT, body({ password: 'abcd12345' }));
  await t(ep, 'Correo con formato inválido → 400', 400, 'POST', '/api/users', adminT, body({ email: 'correo-invalido' }));
  await t(ep, 'Correo de 101 caracteres → 400', 400, 'POST', '/api/users', adminT, body({ email: `${'a'.repeat(90)}@test.local` }));
  await t(ep, 'Nombre completo vacío → 400', 400, 'POST', '/api/users', adminT, body({ fullName: '   ' }));
  await t(ep, 'Nombre completo de 101 caracteres → 400', 400, 'POST', '/api/users', adminT, body({ fullName: 'N'.repeat(101) }));
  await t(ep, 'Username duplicado → 400', 400, 'POST', '/api/users', adminT, body({ username: c1.username }));
  await t(ep, 'Username duplicado con distinta capitalización → 400', 400, 'POST', '/api/users', adminT, body({ username: c1.username.toUpperCase() }));
  await t(ep, 'Correo duplicado → 400', 400, 'POST', '/api/users', adminT, body({ email: c1.email }));
  const delUser = await mkUser('audrus', 3);
  await ok('DELETE', `/api/users/${delUser.userId}`, adminT);
  await t(ep, 'Username de un usuario eliminado lógicamente (no reutilizable) → 400', 400, 'POST', '/api/users', adminT, body({ username: delUser.username }));
  await t(ep, 'Correo de un usuario eliminado lógicamente (reutilizable) → 201', 201, 'POST', '/api/users', adminT, body({ email: delUser.email }));
  const xss = await t(ep, 'Nombre con contenido HTML/XSS se almacena como texto → 201', 201, 'POST', '/api/users', adminT, body({ fullName: '<script>alert(1)</script>' }));
  check(ep, 'XSS: la API devuelve JSON (application/json), sin interpretar HTML', (xss.headers.get('content-type') ?? '').includes('application/json') && xss.body?.fullName === '<script>alert(1)</script>');
  // Gestor → pendiente
  const pm = await t(ep, 'Gestor crea cajero → 201 pendiente (PEN)', 201, 'POST', '/api/users', tM1, body());
  check(ep, 'Usuario creado por gestor queda PEN sin aprobación', pm.body?.statusId === 'PEN' && pm.body?.userApproval === null);
  const pg = await t(ep, 'Gestor crea gestor → 201 pendiente (PEN)', 201, 'POST', '/api/users', tM1, body({ rolId: 2 }));
  await t(ep, 'Gestor intenta crear administrador → 400', 400, 'POST', '/api/users', tM1, body({ rolId: 1 }));
  // Concurrencia: mismo username simultáneo
  const dupName = `audcon${RUN}`;
  const par = await Promise.all([...Array(6)].map((_, k) => call('POST', '/api/users', adminT, body({ username: dupName, email: `dup${k}${RUN}@test.local` }))));
  check(ep, 'Concurrencia: 6 altas simultáneas con el mismo username → exactamente 1 creada, sin 5xx',
    par.filter((x) => x.status === 201).length === 1 && par.every((x) => [201, 400, 409].includes(x.status)), par.map((x) => x.status).join(','));
  check(ep, 'Concurrencia: un solo registro en BD', sqlInt(`SELECT COUNT(*) FROM [user] WHERE username='${dupName}'`) === 1);

  // GET list / pending / get
  const lst = 'GET /api/users';
  const la = await t(lst, 'Admin lista usuarios → 200', 200, 'GET', '/api/users', adminT);
  check(lst, 'Admin ve al administrador en el listado', la.body.items.some((x) => x.rolId === 1));
  const lm = await t(lst, 'Gestor lista usuarios → 200', 200, 'GET', '/api/users', tM1);
  check(lst, 'Gestor NO ve usuarios administradores', lm.body.items.every((x) => x.rolId !== 1));
  check(lst, 'Usuarios eliminados no aparecen en el listado', la.body.items.every((x) => x.userId !== delUser.userId));
  const sqli = await t(lst, "Inyección SQL en search (' OR 1=1 --) → 200 sin resultados", 200, 'GET', `/api/users?search=${encodeURIComponent("' OR 1=1 --")}`, adminT);
  check(lst, 'Inyección SQL en search no devuelve registros', Array.isArray(sqli.body.items) && sqli.body.items.length === 0 && sqli.body.totalCount === 0);
  await t(lst, 'Filtro rolId con tipo incorrecto → 400', 400, 'GET', '/api/users?rolId=abc', adminT);
  const fil = await t(lst, 'Filtro por rol y estado → 200', 200, 'GET', '/api/users?rolId=3&statusId=PEN', adminT);
  check(lst, 'Filtro devuelve solo cajeros pendientes', fil.body.items.every((x) => x.rolId === 3 && x.statusId === 'PEN'));
  const pend = 'GET /api/users/pending';
  const pa = await t(pend, 'Admin ve todos los pendientes → 200', 200, 'GET', '/api/users/pending', adminT);
  check(pend, 'Admin ve pendientes del gestor 1', pa.body.some((x) => x.userId === pm.body.userId));
  const pm1 = await t(pend, 'Gestor 1 ve sus pendientes → 200', 200, 'GET', '/api/users/pending', tM1);
  check(pend, 'Gestor 1 ve únicamente pendientes creados por él', pm1.body.length > 0 && pm1.body.every((x) => x.userCreate === m1.userId));
  const pm2 = await t(pend, 'Gestor 2 consulta pendientes → 200', 200, 'GET', '/api/users/pending', tM2);
  check(pend, 'Gestor 2 NO ve pendientes del gestor 1 (recurso de otro usuario)', pm2.body.every((x) => x.userCreate === m2.userId));
  const g = 'GET /api/users/{id}';
  await t(g, 'Obtener usuario existente → 200', 200, 'GET', `/api/users/${c1.userId}`, adminT);
  await t(g, 'Id inexistente → 404', 404, 'GET', `/api/users/${NOID}`, adminT);
  await t(g, 'Id no numérico → 404 (restricción de ruta)', 404, 'GET', '/api/users/abc', adminT);
  await t(g, 'Usuario eliminado lógicamente → 404', 404, 'GET', `/api/users/${delUser.userId}`, adminT);
  await t(g, 'Gestor consulta al administrador → 403', 403, 'GET', '/api/users/1', tM1);

  // PUT
  const up = 'PUT /api/users/{id}';
  const target = await mkUser('audupd', 3);
  const tTarget = await login(target.username);
  const upd = (over = {}) => ({ username: target.username, fullName: 'Nombre Actualizado', email: target.email, rolId: 3, password: null, ...over });
  await t(up, 'Actualización válida sin cambio de rol/contraseña → 200', 200, 'PUT', `/api/users/${target.userId}`, adminT, upd());
  await t('GET /api/auth/me', 'Actualizar datos sin rol/contraseña mantiene la sesión → 200', 200, 'GET', '/api/auth/me', tTarget);
  check(up, 'Persistencia: nombre actualizado en BD', sql(`SELECT fullname FROM [user] WHERE userid=${target.userId}`) === 'Nombre Actualizado');
  await t(up, 'Username duplicado de otro usuario → 400', 400, 'PUT', `/api/users/${target.userId}`, adminT, upd({ username: c1.username }));
  await t(up, 'Correo duplicado de otro usuario → 400', 400, 'PUT', `/api/users/${target.userId}`, adminT, upd({ email: c1.email }));
  await t(up, 'Username inválido → 400', 400, 'PUT', `/api/users/${target.userId}`, adminT, upd({ username: 'corto1' }));
  await t(up, 'Contraseña inválida → 400', 400, 'PUT', `/api/users/${target.userId}`, adminT, upd({ password: 'debil' }));
  await t(up, 'Cambio a rol administrador → 400', 400, 'PUT', `/api/users/${target.userId}`, adminT, upd({ rolId: 1 }));
  await t(up, 'Campos nulos → 400', 400, 'PUT', `/api/users/${target.userId}`, adminT, { username: null, fullName: null, email: null, rolId: 3 });
  await t(up, 'Id inexistente → 404', 404, 'PUT', `/api/users/${NOID}`, adminT, upd());
  await t(up, 'Modificar al usuario administrador → 403', 403, 'PUT', '/api/users/1', adminT, upd());
  await t(up, 'Gestor intenta actualizar → 403', 403, 'PUT', `/api/users/${target.userId}`, tM1, upd());
  await t(up, 'Cambio de rol (cajero → gestor) → 200', 200, 'PUT', `/api/users/${target.userId}`, adminT, upd({ rolId: 2 }));
  await t('GET /api/auth/me', 'Cambio de rol revoca el JWT emitido → 401', 401, 'GET', '/api/auth/me', tTarget);

  // PATCH status
  const st = 'PATCH /api/users/{id}/status';
  const su = await mkUser('audsta', 3);
  await t(st, 'Cambiar a INA → 200', 200, 'PATCH', `/api/users/${su.userId}/status`, adminT, { statusId: 'INA' });
  await t(st, 'Cambiar a BLO → 200', 200, 'PATCH', `/api/users/${su.userId}/status`, adminT, { statusId: 'BLO' });
  await t(st, 'Cambiar a ACT → 200 (reinicia intentos)', 200, 'PATCH', `/api/users/${su.userId}/status`, adminT, { statusId: 'ACT' });
  await t(st, 'Estado PEN no asignable → 400', 400, 'PATCH', `/api/users/${su.userId}/status`, adminT, { statusId: 'PEN' });
  await t(st, 'Estado inexistente → 400', 400, 'PATCH', `/api/users/${su.userId}/status`, adminT, { statusId: 'XXX' });
  await t(st, 'Estado nulo → 400', 400, 'PATCH', `/api/users/${su.userId}/status`, adminT, { statusId: null });
  await t(st, 'Estado en minúsculas (act) → 400', 400, 'PATCH', `/api/users/${su.userId}/status`, adminT, { statusId: 'act' });
  await t(st, 'Usuario pendiente: cambiar estado sin aprobar → 400', 400, 'PATCH', `/api/users/${pm.body.userId}/status`, adminT, { statusId: 'ACT' });
  await t(st, 'Id inexistente → 404', 404, 'PATCH', `/api/users/${NOID}/status`, adminT, { statusId: 'INA' });
  await t(st, 'Administrador cambia su propio estado → 403', 403, 'PATCH', '/api/users/1/status', adminT, { statusId: 'INA' });

  // Approve / reject
  const ap = 'POST /api/users/{id}/approve', rj = 'POST /api/users/{id}/reject';
  await t(ap, 'Gestor intenta aprobar → 403', 403, 'POST', `/api/users/${pm.body.userId}/approve`, tM1);
  const apr = await t(ap, 'Admin aprueba usuario pendiente → 200', 200, 'POST', `/api/users/${pm.body.userId}/approve`, adminT);
  check(ap, 'Aprobado: estado ACT, userApproval = admin y fecha de aprobación', apr.body?.statusId === 'ACT' && apr.body?.userApproval === 1 && apr.body?.dateApproval);
  await t('POST /api/auth/login', 'Usuario aprobado puede iniciar sesión → 200', 200, 'POST', '/api/auth/login', null, { username: pm.body.username, password: PASS });
  await t(ap, 'Aprobar usuario ya activo → 400', 400, 'POST', `/api/users/${pm.body.userId}/approve`, adminT);
  await t(ap, 'Aprobar id inexistente → 404', 404, 'POST', `/api/users/${NOID}/approve`, adminT);
  await t(rj, 'Admin rechaza pendiente → 204', 204, 'POST', `/api/users/${pg.body.userId}/reject`, adminT);
  await t(g, 'Usuario rechazado (eliminado lógicamente) → 404', 404, 'GET', `/api/users/${pg.body.userId}`, adminT);
  check(rj, 'Persistencia: rechazado queda INA + isdeleted=1 (eliminación lógica, el registro existe)',
    sql(`SELECT userstatus_statusid + '|' + CAST(isdeleted AS varchar) FROM [user] WHERE userid=${pg.body.userId}`) === 'INA|1');
  await t(rj, 'Rechazar usuario no pendiente → 400', 400, 'POST', `/api/users/${c1.userId}/reject`, adminT);
  await t(rj, 'Rechazar id inexistente → 404', 404, 'POST', `/api/users/${NOID}/reject`, adminT);
  // Aprobación concurrente
  const pc = await ok('POST', '/api/users', tM1, body());
  const apar = await Promise.all([...Array(4)].map(() => call('POST', `/api/users/${pc.userId}/approve`, adminT)));
  check(ap, 'Concurrencia: 4 aprobaciones simultáneas → sin 5xx y usuario ACT', apar.every((x) => x.status < 500) &&
    sql(`SELECT userstatus_statusid FROM [user] WHERE userid=${pc.userId}`) === 'ACT', apar.map((x) => x.status).join(','));

  // DELETE
  const de = 'DELETE /api/users/{id}';
  const du = await mkUser('audelu', 3);
  await ok('POST', `/api/cashes/${cashB.cashId}/users`, adminT, { userId: du.userId });
  await t(de, 'Gestor intenta eliminar → 403', 403, 'DELETE', `/api/users/${du.userId}`, tM1);
  await t(de, 'Admin elimina (lógico) → 204', 204, 'DELETE', `/api/users/${du.userId}`, adminT);
  check(de, 'Eliminación lógica: el registro persiste con isdeleted=1', sqlInt(`SELECT isdeleted FROM [user] WHERE userid=${du.userId}`) === 1);
  check(de, 'Eliminación libera sus asignaciones de caja', sqlInt(`SELECT COUNT(*) FROM usercash WHERE user_userid=${du.userId}`) === 0);
  await t(de, 'Eliminar de nuevo → 404', 404, 'DELETE', `/api/users/${du.userId}`, adminT);
  await t(de, 'Eliminar al administrador → 403', 403, 'DELETE', '/api/users/1', adminT);

  // BULK
  const bk = 'POST /api/users/bulk';
  const csv = `username,fullname,email,rol\nbk1a${RUN},Carga Uno,bk1a${RUN}@test.local,CAJERO\nbk2a${RUN},Carga Dos,bk2a${RUN}@test.local,GESTOR\nsinnumero,Invalida,inv${RUN}@test.local,CAJERO\nbk1a${RUN},Duplicada,bkdup${RUN}@test.local,CAJERO\nbk3a${RUN},Admin,bk3a${RUN}@test.local,ADMINISTRADOR`;
  const bres = await t(bk, 'CSV con filas válidas e inválidas → 202 (trabajo en cola)', 202, 'POST', '/api/users/bulk', adminT, undefined, { form: csvFile('u.csv', csv) });
  const bjob = await waitImport(bres.body, adminT);
  check(bk, 'Resultado: 5 filas, 2 creadas, 3 errores (formato, duplicado en archivo, rol admin)',
    bjob?.status === 'Completed' && bjob.totalRows === 5 && bjob.createdRows === 2 && bjob.failedRows === 3, JSON.stringify(bjob));
  check(bk, 'Usuarios cargados sin contraseña utilizable (la establecen por correo)',
    sqlInt(`SELECT COUNT(*) FROM [user] WHERE username IN ('bk1a${RUN}','bk2a${RUN}') AND password='!'`) === 2);
  await t('GET /api/imports/{id}/errors', 'Errores del trabajo → 200 con 3 filas', 200, 'GET', `/api/imports/${bres.body?.id}/errors`, adminT)
    .then((r) => check('GET /api/imports/{id}/errors', 'Detalle: 3 errores con número de fila', r.body?.totalCount === 3 && r.body.items.every((e) => e.row > 1 && e.message), JSON.stringify(r.body?.items?.map((e) => e.row))));
  await t('GET /api/imports/{id}', 'Otro usuario (gestor) no ve el trabajo del administrador → 404', 404, 'GET', `/api/imports/${bres.body?.id}`, tM1);
  // Idempotencia (fase 5): el mismo archivo del mismo usuario devuelve el trabajo existente, no encola otro.
  const again = await t(bk, 'Reenviar el mismo CSV → 200 con el trabajo existente', 200, 'POST', '/api/users/bulk', adminT, undefined, { form: csvFile('u.csv', csv) });
  check(bk, 'Reenvío: mismo trabajo y ningún usuario duplicado', again.body?.id === bres.body?.id &&
    sqlInt(`SELECT COUNT(*) FROM [user] WHERE username='bk1a${RUN}'`) === 1, JSON.stringify(again.body?.id));
  const xlsx = readFileSync(join(HERE, '..', 'Postman', 'samples', 'usuarios.xlsx'));
  const fx = new FormData(); fx.append('file', new Blob([xlsx]), 'usuarios.xlsx');
  const bx = await t(bk, 'Archivo XLSX → 202 (200 si ya se cargó: idempotencia)', [202, 200], 'POST', '/api/users/bulk', adminT, undefined, { form: fx });
  await waitImport(bx.body, adminT).then((j) => check(bk, 'XLSX procesado (Completed)', j?.status === 'Completed', JSON.stringify(j)));
  const bm = await t(bk, 'Gestor carga CSV → 202 (usuarios quedan PEN)', 202, 'POST', '/api/users/bulk', tM1, undefined,
    { form: csvFile('g.csv', `username,fullname,email,rol\nbkg1${RUN},Gestor Carga,bkg1${RUN}@test.local,CAJERO`) });
  await waitImport(bm.body, tM1);
  check(bk, 'Carga del gestor queda pendiente de aprobación', sql(`SELECT userstatus_statusid FROM [user] WHERE username='bkg1${RUN}'`) === 'PEN', JSON.stringify(bm.body));
  await t(bk, 'Archivo con columna de contraseña → 400 (no se aceptan contraseñas en archivos)', 400, 'POST', '/api/users/bulk', adminT, undefined,
    { form: csvFile('p.csv', `username,fullname,email,password,rol\nbkp1${RUN},Con Clave,bkp1${RUN}@test.local,${PASS},CAJERO`) });
  check(bk, 'El archivo rechazado no crea usuarios', sqlInt(`SELECT COUNT(*) FROM [user] WHERE username='bkp1${RUN}'`) === 0);
  // ADR 0006: la recepción valida tamaño, firma y cabeceras; las filas las cuenta el trabajo en segundo plano.
  const hdr = await t(bk, 'CSV solo con cabecera → 202 (las filas se cuentan en segundo plano)', 202, 'POST', '/api/users/bulk', adminT, undefined,
    { form: csvFile('v.csv', 'username,fullname,email,rol\n') }); // un trabajo Failed no cuenta para la idempotencia
  await waitImport(hdr.body, adminT).then((j) => check(bk, 'CSV solo con cabecera: el trabajo falla con «El archivo no contiene filas de datos.» y no crea nada',
    j?.status === 'Failed' && j.failureReason === 'El archivo no contiene filas de datos.' && j.createdRows === 0, JSON.stringify(j)));
  await t(bk, 'Extensión no soportada (.txt) → 400', 400, 'POST', '/api/users/bulk', adminT, undefined, { form: csvFile('u.txt', csv) });
  await t(bk, 'XLSX corrupto → 400', 400, 'POST', '/api/users/bulk', adminT, undefined, { form: csvFile('roto.xlsx', 'no es un zip') });
  await t(bk, 'Sin archivo (multipart vacío) → 400', 400, 'POST', '/api/users/bulk', adminT, undefined, { form: new FormData() });
  await t(bk, 'JSON en lugar de multipart → 415', 415, 'POST', '/api/users/bulk', adminT, {});
  // fetch de Node aborta la escritura cuando el servidor responde antes de leer todo el cuerpo: se mide con curl.
  const bigPath = join(HERE, 'evidence', 'grande.csv');
  writeFileSync(bigPath, Buffer.alloc(6 * 1024 * 1024, 65));
  const bigStatus = Number(execFileSync('curl', ['-s', '-o', process.platform === 'win32' ? 'NUL' : '/dev/null', '-w', '%{http_code}',
    '-H', `Authorization: Bearer ${adminT}`, '-F', `file=@${bigPath};filename=grande.csv`, `${API}/api/users/bulk`], { encoding: 'utf8' }));
  rmSync(bigPath);
  record(bk, 'Archivo > 5 MB (límite RequestSizeLimit) → 413 o 400', [413, 400], bigStatus);
}

// =================================================================== 6. CATÁLOGOS, FORMAS DE PAGO, TIPOS DE ATENCIÓN
section = '06 Catálogos';
{
  const rr = await t('GET /api/catalogs/roles', 'Listar roles → 200', 200, 'GET', '/api/catalogs/roles', tC3);
  check('GET /api/catalogs/roles', 'Roles: ADMINISTRADOR, GESTOR, CAJERO', ['ADMINISTRADOR', 'GESTOR', 'CAJERO'].every((r) => rr.body.some((x) => x.rolName === r)));
  const us = await t('GET /api/catalogs/user-statuses', 'Estados de usuario → 200', 200, 'GET', '/api/catalogs/user-statuses', tC3);
  check('GET /api/catalogs/user-statuses', 'Estados ACT, INA, BLO, PEN', ['ACT', 'INA', 'BLO', 'PEN'].every((s) => us.body.some((x) => x.id === s)));
  const as = await t('GET /api/catalogs/attention-statuses', 'Estados de atención → 200', 200, 'GET', '/api/catalogs/attention-statuses', tC3);
  check('GET /api/catalogs/attention-statuses', 'Estados PEN, EAT, ATE, ANU', ['PEN', 'EAT', 'ATE', 'ANU'].every((s) => as.body.some((x) => x.id === s)));
  const cs = await t('GET /api/catalogs/contract-statuses', 'Estados de contrato → 200', 200, 'GET', '/api/catalogs/contract-statuses', tC3);
  check('GET /api/catalogs/contract-statuses', 'Estados VIG, REN, SUS, CAN', ['VIG', 'REN', 'SUS', 'CAN'].every((s) => cs.body.some((x) => x.id === s)));

  // Formas de pago
  const mp = '/api/method-payments';
  await t('GET /api/method-payments', 'Listar → 200', 200, 'GET', mp, tC3);
  const nm = await t('POST /api/method-payments', 'Crear válida → 201', 201, 'POST', mp, adminT, { description: `Billetera ${RUN}` });
  const mid = nm.body.methodPaymentId;
  await t('POST /api/method-payments', 'Descripción duplicada → 400', 400, 'POST', mp, adminT, { description: `Billetera ${RUN}` });
  await t('POST /api/method-payments', 'Descripción vacía → 400', 400, 'POST', mp, adminT, { description: ' ' });
  await t('POST /api/method-payments', 'Descripción nula → 400', 400, 'POST', mp, adminT, { description: null });
  await t('POST /api/method-payments', 'Descripción de 51 caracteres → 400', 400, 'POST', mp, adminT, { description: 'D'.repeat(51) });
  await t('POST /api/method-payments', 'Descripción de 50 caracteres (máximo) → 201', 201, 'POST', mp, adminT, { description: `M${RUN}`.padEnd(50, 'x') });
  await t('GET /api/method-payments/{id}', 'Obtener → 200', 200, 'GET', `${mp}/${mid}`, tC3);
  await t('GET /api/method-payments/{id}', 'Inexistente → 404', 404, 'GET', `${mp}/${NOID}`, tC3);
  await t('PUT /api/method-payments/{id}', 'Actualizar → 200', 200, 'PUT', `${mp}/${mid}`, adminT, { description: `Billetera digital ${RUN}` });
  await t('PUT /api/method-payments/{id}', 'Actualizar con descripción de otra → 400', 400, 'PUT', `${mp}/${mid}`, adminT, { description: methods[0].description });
  await t('PUT /api/method-payments/{id}', 'Actualizar inexistente → 404', 404, 'PUT', `${mp}/${NOID}`, adminT, { description: 'X' });
  await t('PUT /api/method-payments/{id}', 'Actualizar vacía → 400', 400, 'PUT', `${mp}/${mid}`, adminT, { description: '' });
  await t('DELETE /api/method-payments/{id}', 'Eliminar (lógico) → 204', 204, 'DELETE', `${mp}/${mid}`, adminT);
  await t('GET /api/method-payments/{id}', 'Eliminada → 404', 404, 'GET', `${mp}/${mid}`, adminT);
  check('DELETE /api/method-payments/{id}', 'Persistencia: isdeleted=1', sqlInt(`SELECT isdeleted FROM methodpayment WHERE methodpaymentid=${mid}`) === 1);
  await t('DELETE /api/method-payments/{id}', 'Eliminar de nuevo → 404', 404, 'DELETE', `${mp}/${mid}`, adminT);
  const dupDesc = `Concurrente ${RUN}`;
  const mpar = await Promise.all([...Array(6)].map(() => call('POST', mp, adminT, { description: dupDesc })));
  check('POST /api/method-payments', 'Concurrencia: 6 altas simultáneas con la misma descripción → 1 sola en BD, sin 5xx',
    sqlInt(`SELECT COUNT(*) FROM methodpayment WHERE description='${dupDesc}' AND isdeleted=0`) === 1 && mpar.every((x) => x.status < 500),
    `201=${mpar.filter((x) => x.status === 201).length}; BD=${sqlInt(`SELECT COUNT(*) FROM methodpayment WHERE description='${dupDesc}' AND isdeleted=0`)}`);

  // Tipos de atención
  const at = '/api/attention-types';
  await t('GET /api/attention-types', 'Listar → 200', 200, 'GET', at, tC3);
  const code = String.fromCharCode(65 + (Number(RUN) % 20)) + 'Z'; // p. ej. "KZ"
  sql(`DELETE FROM attentiontype WHERE attentiontypeid='${code}' AND NOT EXISTS (SELECT 1 FROM turn WHERE attentiontype_attentiontypeid='${code}')`);
  const ct = await t('POST /api/attention-types', 'Crear con código en minúsculas (se normaliza) → 201', 201, 'POST', at, adminT, { attentionTypeId: code.toLowerCase(), description: 'Reclamos' });
  check('POST /api/attention-types', 'Código normalizado a mayúsculas', ct.body?.id === code);
  await t('POST /api/attention-types', 'Código duplicado → 400', 400, 'POST', at, adminT, { attentionTypeId: code, description: 'Otro' });
  await t('POST /api/attention-types', 'Código de 3 letras → 400', 400, 'POST', at, adminT, { attentionTypeId: 'ABC', description: 'X' });
  await t('POST /api/attention-types', 'Código con número → 400', 400, 'POST', at, adminT, { attentionTypeId: 'A1', description: 'X' });
  await t('POST /api/attention-types', 'Código nulo → 400', 400, 'POST', at, adminT, { attentionTypeId: null, description: 'X' });
  await t('POST /api/attention-types', 'Descripción de 101 caracteres → 400', 400, 'POST', at, adminT, { attentionTypeId: 'QX', description: 'D'.repeat(101) });
  await t('GET /api/attention-types/{id}', 'Obtener → 200', 200, 'GET', `${at}/${code}`, tC3);
  await t('GET /api/attention-types/{id}', 'Inexistente → 404', 404, 'GET', `${at}/QQ`, tC3);
  await t('GET /api/attention-types/{id}', "Inyección SQL en la ruta (' OR 1=1--) → 404", 404, 'GET', `${at}/${encodeURIComponent("' OR 1=1--")}`, tC3);
  await t('PUT /api/attention-types/{id}', 'Actualizar descripción → 200', 200, 'PUT', `${at}/${code}`, adminT, { attentionTypeId: code, description: 'Reclamos y quejas' });
  await t('PUT /api/attention-types/{id}', 'Descripción vacía → 400', 400, 'PUT', `${at}/${code}`, adminT, { attentionTypeId: code, description: '' });
  await t('PUT /api/attention-types/{id}', 'Inexistente → 404', 404, 'PUT', `${at}/QQ`, adminT, { attentionTypeId: 'QQ', description: 'X' });
  await t('DELETE /api/attention-types/{id}', 'Tipo del sistema (AC) no se elimina → 400', 400, 'DELETE', `${at}/AC`, adminT);
  await t('DELETE /api/attention-types/{id}', 'Eliminar tipo propio (lógico) → 204', 204, 'DELETE', `${at}/${code}`, adminT);
  await t('GET /api/attention-types/{id}', 'Eliminado → 404', 404, 'GET', `${at}/${code}`, adminT);
  await t('POST /api/turns', 'Crear turno con tipo eliminado → 404', 404, 'POST', '/api/turns', tM1, { cashId: cashA.cashId, attentionTypeId: code });
  await t('POST /api/attention-types', 'Recrear código eliminado (reactivación) → 201', 201, 'POST', at, adminT, { attentionTypeId: code, description: 'Reactivado' });
  await t('DELETE /api/attention-types/{id}', 'Inexistente → 404', 404, 'DELETE', `${at}/QQ`, adminT);
}

// =================================================================== 7. SERVICIOS Y EQUIPOS
section = '07 Servicios y equipos';
{
  const sv = '/api/services';
  const body = (over = {}) => ({ serviceName: `Srv ${RUN} ${++idSeq}`, serviceDescription: 'Descripción', speedMbps: 20, price: 25, active: true, devices: ['Router'], ...over });
  const cr = await t('POST /api/services', 'Crear válido con equipos → 201', 201, 'POST', sv, adminT, body());
  check('POST /api/services', 'Servicio incluye nombre, descripción, equipos, velocidad y precio',
    cr.body?.serviceName && cr.body?.serviceDescription && cr.body?.devices?.length === 1 && cr.body?.speedMbps === 20 && cr.body?.price === 25);
  await t('POST /api/services', 'Nombre duplicado → 400', 400, 'POST', sv, adminT, body({ serviceName: s10.serviceName }));
  await t('POST /api/services', 'Nombre vacío → 400', 400, 'POST', sv, adminT, body({ serviceName: '' }));
  await t('POST /api/services', 'Campos nulos → 400', 400, 'POST', sv, adminT, { serviceName: null, serviceDescription: null, speedMbps: 10, price: 10, active: true });
  await t('POST /api/services', 'Nombre de 101 caracteres → 400', 400, 'POST', sv, adminT, body({ serviceName: 'N'.repeat(101) }));
  await t('POST /api/services', 'Descripción de 151 caracteres → 400', 400, 'POST', sv, adminT, body({ serviceDescription: 'D'.repeat(151) }));
  await t('POST /api/services', 'Velocidad 0 → 400', 400, 'POST', sv, adminT, body({ speedMbps: 0 }));
  await t('POST /api/services', 'Velocidad negativa → 400', 400, 'POST', sv, adminT, body({ speedMbps: -5 }));
  await t('POST /api/services', 'Velocidad no numérica → 400', 400, 'POST', sv, adminT, body({ speedMbps: 'rápido' }));
  await t('POST /api/services', 'Precio 0 → 400', 400, 'POST', sv, adminT, body({ price: 0 }));
  await t('POST /api/services', 'Precio negativo → 400', 400, 'POST', sv, adminT, body({ price: -1 }));
  await t('POST /api/services', 'Precio 0.001 (se redondearía a 0.00) → 400', 400, 'POST', sv, adminT, body({ price: 0.001 }));
  await t('POST /api/services', 'Precio que excede DECIMAL(10,2) → 400', 400, 'POST', sv, adminT, body({ price: 100000000 }));
  await t('POST /api/services', 'Equipo de 51 caracteres → 400', 400, 'POST', sv, adminT, body({ devices: ['E'.repeat(51)] }));
  const dn = await t('POST /api/services', 'Equipos duplicados/vacíos se depuran → 201', 201, 'POST', sv, adminT, body({ devices: ['ONT', 'ont', ' ', 'Router'] }));
  check('POST /api/services', 'Equipos depurados = 2', dn.body?.devices?.length === 2);
  await t('GET /api/services', 'Listar → 200', 200, 'GET', sv, tC3);
  const act = await t('GET /api/services', 'Filtrar activos → 200', 200, 'GET', `${sv}?active=true`, tC3);
  check('GET /api/services', 'Filtro active=true excluye inactivos', act.body.every((x) => x.active) && !act.body.some((x) => x.serviceId === sOff.serviceId));
  await t('GET /api/services/{id}', 'Obtener → 200', 200, 'GET', `${sv}/${cr.body.serviceId}`, tC3);
  await t('GET /api/services/{id}', 'Inexistente → 404', 404, 'GET', `${sv}/${NOID}`, tC3);
  await t('PUT /api/services/{id}', 'Actualizar y sincronizar equipos → 200', 200, 'PUT', `${sv}/${cr.body.serviceId}`, adminT, body({ serviceName: cr.body.serviceName, devices: ['ONT'] }))
    .then((r) => check('PUT /api/services/{id}', 'Equipo retirado eliminado lógicamente', r.body?.devices?.length === 1 && r.body.devices[0].deviceName === 'ONT' &&
      sqlInt(`SELECT COUNT(*) FROM device WHERE service_serviceid=${cr.body.serviceId} AND isdeleted=1`) === 1));
  await t('PUT /api/services/{id}', 'Nombre de otro servicio → 400', 400, 'PUT', `${sv}/${cr.body.serviceId}`, adminT, body({ serviceName: s10.serviceName }));
  await t('PUT /api/services/{id}', 'Inexistente → 404', 404, 'PUT', `${sv}/${NOID}`, adminT, body());
  await t('PUT /api/services/{id}', 'Precio inválido → 400', 400, 'PUT', `${sv}/${cr.body.serviceId}`, adminT, body({ serviceName: cr.body.serviceName, price: -3 }));
  // Equipos
  const dv = `${sv}/${cr.body.serviceId}/devices`;
  const nd = await t('POST /api/services/{id}/devices', 'Agregar equipo → 200', [200, 201], 'POST', dv, adminT, { deviceName: 'Repetidor' });
  await t('POST /api/services/{id}/devices', 'Nombre vacío → 400', 400, 'POST', dv, adminT, { deviceName: '' });
  await t('POST /api/services/{id}/devices', 'Nombre de 51 caracteres → 400', 400, 'POST', dv, adminT, { deviceName: 'E'.repeat(51) });
  await t('POST /api/services/{id}/devices', 'Servicio inexistente → 404', 404, 'POST', `${sv}/${NOID}/devices`, adminT, { deviceName: 'X' });
  await t('GET /api/services/{id}/devices', 'Listar equipos → 200', 200, 'GET', dv, tC3);
  await t('PUT /api/services/{id}/devices/{deviceId}', 'Actualizar equipo → 200', 200, 'PUT', `${dv}/${nd.body.deviceId}`, adminT, { deviceName: 'Repetidor WiFi 6' });
  await t('PUT /api/services/{id}/devices/{deviceId}', 'Equipo de otro servicio → 404', 404, 'PUT', `${sv}/${s10.serviceId}/devices/${nd.body.deviceId}`, adminT, { deviceName: 'X' });
  await t('PUT /api/services/{id}/devices/{deviceId}', 'Nombre vacío → 400', 400, 'PUT', `${dv}/${nd.body.deviceId}`, adminT, { deviceName: ' ' });
  await t('DELETE /api/services/{id}/devices/{deviceId}', 'Eliminar equipo (lógico) → 204', 204, 'DELETE', `${dv}/${nd.body.deviceId}`, adminT);
  await t('DELETE /api/services/{id}/devices/{deviceId}', 'Eliminar de nuevo → 404', 404, 'DELETE', `${dv}/${nd.body.deviceId}`, adminT);
  // Eliminar servicio
  const tmp = await ok('POST', sv, adminT, body());
  await t('DELETE /api/services/{id}', 'Eliminar servicio sin contratos (lógico) → 204', 204, 'DELETE', `${sv}/${tmp.serviceId}`, adminT);
  await t('GET /api/services/{id}', 'Eliminado → 404', 404, 'GET', `${sv}/${tmp.serviceId}`, adminT);
  check('DELETE /api/services/{id}', 'Persistencia: isdeleted=1, inactivo y equipos eliminados',
    sql(`SELECT CAST(isdeleted AS varchar)+'|'+CAST(active AS varchar) FROM service WHERE serviceid=${tmp.serviceId}`) === '1|0' &&
    sqlInt(`SELECT COUNT(*) FROM device WHERE service_serviceid=${tmp.serviceId} AND isdeleted=0`) === 0);
  await t('POST /api/services', 'Reutilizar el nombre de un servicio eliminado → 201', 201, 'POST', sv, adminT, body({ serviceName: tmp.serviceName }));
  await t('DELETE /api/services/{id}', 'Inexistente → 404', 404, 'DELETE', `${sv}/${NOID}`, adminT);
  // Concurrencia
  const cname = `Srv concurrente ${RUN}`;
  const spar = await Promise.all([...Array(6)].map(() => call('POST', sv, adminT, body({ serviceName: cname }))));
  check('POST /api/services', 'Concurrencia: 6 altas simultáneas con el mismo nombre → 1 creada, resto 400/409, sin 5xx',
    spar.filter((x) => x.status === 201).length === 1 && spar.every((x) => [201, 400, 409].includes(x.status)), spar.map((x) => x.status).join(','));
}

// =================================================================== 8. CAJAS, ASIGNACIÓN Y SESIÓN DE CAJA
section = '08 Cajas';
{
  const cb = '/api/cashes';
  const nc = await t('POST /api/cashes', 'Gestor crea caja → 201', 201, 'POST', cb, tM1, { cashDescription: `Caja X ${RUN}`, active: true });
  await t('POST /api/cashes', 'Admin crea caja → 201', 201, 'POST', cb, adminT, { cashDescription: `Caja Adm ${RUN}`, active: true });
  await t('POST /api/cashes', 'Descripción vacía → 400', 400, 'POST', cb, tM1, { cashDescription: '', active: true });
  await t('POST /api/cashes', 'Descripción nula → 400', 400, 'POST', cb, tM1, { cashDescription: null, active: true });
  await t('POST /api/cashes', 'Descripción de 51 caracteres → 400', 400, 'POST', cb, tM1, { cashDescription: 'C'.repeat(51), active: true });
  await t('POST /api/cashes', 'active con tipo incorrecto → 400', 400, 'POST', cb, tM1, { cashDescription: 'Caja', active: 'si' });
  await t('GET /api/cashes', 'Listar → 200', 200, 'GET', cb, tM1);
  await t('GET /api/cashes/{id}', 'Obtener → 200', 200, 'GET', `${cb}/${nc.body.cashId}`, tM1);
  await t('GET /api/cashes/{id}', 'Inexistente → 404', 404, 'GET', `${cb}/${NOID}`, tM1);
  await t('PUT /api/cashes/{id}', 'Actualizar → 200', 200, 'PUT', `${cb}/${nc.body.cashId}`, tM1, { cashDescription: `Caja X2 ${RUN}`, active: true });
  await t('PUT /api/cashes/{id}', 'Inexistente → 404', 404, 'PUT', `${cb}/${NOID}`, tM1, { cashDescription: 'X', active: true });
  await t('PUT /api/cashes/{id}', 'Descripción vacía → 400', 400, 'PUT', `${cb}/${nc.body.cashId}`, tM1, { cashDescription: ' ', active: true });
  // Asignación (máximo 2)
  const as = 'POST /api/cashes/{id}/users';
  await t(as, 'Asignar cajero 1 → 200', 200, 'POST', `${cb}/${nc.body.cashId}/users`, tM1, { userId: c3.userId });
  await t(as, 'Asignar el mismo cajero otra vez → 409', 409, 'POST', `${cb}/${nc.body.cashId}/users`, tM1, { userId: c3.userId });
  await t(as, 'Asignar cajero 2 → 200', 200, 'POST', `${cb}/${nc.body.cashId}/users`, tM1, { userId: c4.userId });
  await t(as, 'Asignar un 3er cajero → 409 (máximo 2 por caja)', 409, 'POST', `${cb}/${nc.body.cashId}/users`, tM1, { userId: c1.userId });
  check(as, 'Persistencia: la caja tiene exactamente 2 cajeros', sqlInt(`SELECT COUNT(*) FROM usercash WHERE cash_cashid=${nc.body.cashId}`) === 2);
  await t(as, 'Asignar un gestor (no cajero) → 400', 400, 'POST', `${cb}/${cashB.cashId}/users`, tM1, { userId: m2.userId });
  const inactiveCashier = await mkUser('audinc', 3);
  await ok('PATCH', `/api/users/${inactiveCashier.userId}/status`, adminT, { statusId: 'INA' });
  await t(as, 'Asignar cajero inactivo → 400', 400, 'POST', `${cb}/${cashB.cashId}/users`, tM1, { userId: inactiveCashier.userId });
  const pendCashier = await ok('POST', '/api/users', tM1, { username: `audpca${RUN}`, fullName: 'Pend', email: `audpca${RUN}@test.local`, password: PASS, rolId: 3 });
  await t(as, 'Asignar cajero pendiente de aprobación → 400', 400, 'POST', `${cb}/${cashB.cashId}/users`, tM1, { userId: pendCashier.userId });
  await t(as, 'Usuario inexistente → 404', 404, 'POST', `${cb}/${cashB.cashId}/users`, tM1, { userId: NOID });
  await t(as, 'Caja inexistente → 404', 404, 'POST', `${cb}/${NOID}/users`, tM1, { userId: c4.userId });
  await t(as, 'userId nulo → 400/404', [400, 404], 'POST', `${cb}/${cashB.cashId}/users`, tM1, { userId: null });
  const off = await ok('POST', cb, tM1, { cashDescription: `Caja Off ${RUN}`, active: false });
  await t(as, 'Caja inactiva → 400', 400, 'POST', `${cb}/${off.cashId}/users`, tM1, { userId: c4.userId });
  // Concurrencia: 5 cajeros a la vez sobre una caja vacía
  const empty = await ok('POST', cb, tM1, { cashDescription: `Caja Conc ${RUN}`, active: true });
  const pool = [];
  for (let k = 0; k < 5; k++) pool.push(await mkUser(`audpo${k}`, 3));
  const apar = await Promise.all(pool.map((u) => call('POST', `${cb}/${empty.cashId}/users`, tM1, { userId: u.userId })));
  check(as, 'Concurrencia: 5 asignaciones simultáneas → exactamente 2 éxitos y 3 × 409',
    apar.filter((x) => x.status === 200).length === 2 && apar.filter((x) => x.status === 409).length === 3, apar.map((x) => x.status).join(','));
  check(as, 'Concurrencia: BD con 2 asignaciones', sqlInt(`SELECT COUNT(*) FROM usercash WHERE cash_cashid=${empty.cashId}`) === 2);
  // Desasignar
  const un = 'DELETE /api/cashes/{id}/users/{userId}';
  await t(un, 'Desasignar cajero → 200', 200, 'DELETE', `${cb}/${nc.body.cashId}/users/${c4.userId}`, tM1);
  await t(un, 'Desasignar cajero no asignado → 404', 404, 'DELETE', `${cb}/${nc.body.cashId}/users/${c4.userId}`, tM1);
  // Mis cajas / sesión / abrir / cerrar
  const mine = await t('GET /api/cashes/mine', 'Cajero ve sus cajas → 200', 200, 'GET', `${cb}/mine`, tC1);
  check('GET /api/cashes/mine', 'Solo cajas asignadas al cajero (recurso propio)', mine.body.length > 0 && mine.body.every((x) => x.users.some((u) => u.userId === c1.userId)));
  const ses0 = await t('GET /api/cashes/session', 'Sin caja abierta → 204', 204, 'GET', `${cb}/session`, tC1);
  const op = 'POST /api/cashes/{id}/open';
  await t(op, 'Abrir caja no asignada → 400', 400, 'POST', `${cb}/${cashB.cashId}/open`, tC1);
  await t(op, 'Abrir caja inexistente → 400', [400, 404], 'POST', `${cb}/${NOID}/open`, tC1);
  await t(op, 'Abrir caja inactiva → 400', 400, 'POST', `${cb}/${off.cashId}/open`, tC1);
  await t(op, 'Cajero 1 abre caja A → 200', 200, 'POST', `${cb}/${cashA.cashId}/open`, tC1);
  await t(op, 'Reabrir la misma caja (mismo cajero) → 200 (reutiliza la sesión)', 200, 'POST', `${cb}/${cashA.cashId}/open`, tC1);
  await t(op, 'Cajero 2 abre caja A ocupada → 409 (uso exclusivo)', 409, 'POST', `${cb}/${cashA.cashId}/open`, tC2);
  await t('GET /api/cashes/session', 'Con caja abierta → 200', 200, 'GET', `${cb}/session`, tC1);
  await t(op, 'Cajero 3 abre caja X (asignado) → 200', 200, 'POST', `${cb}/${nc.body.cashId}/open`, tC3);
  await t(op, 'Cajero 3 abre otra caja teniendo una abierta → 409', 409, 'POST', `${cb}/${cashB.cashId}/open`, tC3);
  check(op, 'Persistencia: una sola sesión abierta por caja y por cajero',
    sqlInt('SELECT COUNT(*) FROM (SELECT cash_cashid FROM cashsession WHERE enddate IS NULL GROUP BY cash_cashid HAVING COUNT(*)>1) x') === 0 &&
    sqlInt('SELECT COUNT(*) FROM (SELECT user_userid FROM cashsession WHERE enddate IS NULL GROUP BY user_userid HAVING COUNT(*)>1) x') === 0);
  await t('PUT /api/cashes/{id}', 'Desactivar caja en uso → 400', 400, 'PUT', `${cb}/${cashA.cashId}`, tM1, { cashDescription: cashA.cashDescription, active: false });
  await t('DELETE /api/cashes/{id}', 'Eliminar caja en uso → 400', 400, 'DELETE', `${cb}/${cashA.cashId}`, tM1);
  await t(un, 'Desasignar cajero que está operando → 400', 400, 'DELETE', `${cb}/${cashA.cashId}/users/${c1.userId}`, tM1);
  const cl = 'POST /api/cashes/{id}/close';
  // Fase 8: el cierre lleva el arqueo (efectivo contado y, si no cuadra, observación).
  const count = CLOSE_COUNT;
  await t(cl, 'Cajero 2 cierra caja que no tiene abierta → 404', 404, 'POST', `${cb}/${cashA.cashId}/close`, tC2, count);
  await t(cl, 'Cajero 3 cierra sin arqueo → 400', 400, 'POST', `${cb}/${nc.body.cashId}/close`, tC3, {});
  await t(cl, 'Cajero 3 cierra su caja con arqueo → 200', 200, 'POST', `${cb}/${nc.body.cashId}/close`, tC3, count);
  await t(cl, 'Cerrar de nuevo → 404', 404, 'POST', `${cb}/${nc.body.cashId}/close`, tC3, count);
  // Eliminar caja
  const de = 'DELETE /api/cashes/{id}';
  await t(de, 'Eliminar caja sin uso (lógico) → 204', 204, 'DELETE', `${cb}/${empty.cashId}`, tM1);
  await t('GET /api/cashes/{id}', 'Caja eliminada → 404', 404, 'GET', `${cb}/${empty.cashId}`, tM1);
  check(de, 'Persistencia: isdeleted=1 y asignaciones liberadas',
    sqlInt(`SELECT isdeleted FROM cash WHERE cashid=${empty.cashId}`) === 1 && sqlInt(`SELECT COUNT(*) FROM usercash WHERE cash_cashid=${empty.cashId}`) === 0);
  await t(de, 'Eliminar inexistente → 404', 404, 'DELETE', `${cb}/${NOID}`, tM1);
  await t(op, 'Abrir caja eliminada → 400', [400, 404], 'POST', `${cb}/${empty.cashId}/open`, await login(pool.find((u) => true).username));
}

// =================================================================== 9. TURNOS
section = '09 Turnos';
const turns = {};
{
  const tb = '/api/turns';
  const mk = (type = 'AC', cash = cashA.cashId, tok = tM1) => call('POST', tb, tok, { cashId: cash, attentionTypeId: type });
  const r1 = await t('POST /api/turns', 'Gestor crea turno AC → 201', 201, 'POST', tb, tM1, { cashId: cashA.cashId, attentionTypeId: 'AC' });
  check('POST /api/turns', 'Código del turno: 2 letras del tipo + 4 dígitos (AC####)', /^AC\d{4}$/.test(r1.body?.description ?? ''), r1.body?.description);
  check('POST /api/turns', 'Turno nuevo en estado PEN asignado por el gestor', r1.body?.statusId === 'PEN' && r1.body?.userGestorId === m1.userId);
  const r2 = await t('POST /api/turns', 'Admin crea turno PS → 201', 201, 'POST', tb, adminT, { cashId: cashA.cashId, attentionTypeId: 'PS' });
  check('POST /api/turns', 'Código PS####', /^PS\d{4}$/.test(r2.body?.description ?? ''), r2.body?.description);
  const r3 = await mk('AC');
  check('POST /api/turns', 'Secuencia: el siguiente AC incrementa en 1', Number(r3.body.description.slice(2)) === Number(r1.body.description.slice(2)) + 1, `${r1.body.description} → ${r3.body.description}`);
  for (const ty of ['CS', 'CC', 'CF', 'CA']) {
    const r = await t('POST /api/turns', `Turno tipo ${ty} → 201 con prefijo ${ty}`, 201, 'POST', tb, tM1, { cashId: cashA.cashId, attentionTypeId: ty });
    check('POST /api/turns', `Prefijo ${ty}`, r.body?.description?.startsWith(ty), r.body?.description);
    turns[ty] = r.body;
  }
  await t('POST /api/turns', 'Tipo en minúsculas (ac) → 400', 400, 'POST', tb, tM1, { cashId: cashA.cashId, attentionTypeId: 'ac' });
  await t('POST /api/turns', 'Tipo inexistente (ZQ) → 404', 404, 'POST', tb, tM1, { cashId: cashA.cashId, attentionTypeId: 'ZQ' });
  await t('POST /api/turns', 'Tipo de 3 letras → 400', 400, 'POST', tb, tM1, { cashId: cashA.cashId, attentionTypeId: 'ACC' });
  await t('POST /api/turns', 'Tipo nulo → 400', 400, 'POST', tb, tM1, { cashId: cashA.cashId, attentionTypeId: null });
  await t('POST /api/turns', "Inyección SQL en el tipo → 400", 400, 'POST', tb, tM1, { cashId: cashA.cashId, attentionTypeId: "A'; DROP TABLE turn;--" });
  await t('POST /api/turns', 'Caja inexistente → 404', 404, 'POST', tb, tM1, { cashId: NOID, attentionTypeId: 'AC' });
  const lonely = await ok('POST', '/api/cashes', tM1, { cashDescription: `Caja sin cajeros ${RUN}`, active: true });
  await t('POST /api/turns', 'Caja sin cajeros asignados → 400', 400, 'POST', tb, tM1, { cashId: lonely.cashId, attentionTypeId: 'AC' });
  const offc = await ok('POST', '/api/cashes', tM1, { cashDescription: `Caja inactiva T ${RUN}`, active: false });
  await t('POST /api/turns', 'Caja inactiva → 400', 400, 'POST', tb, tM1, { cashId: offc.cashId, attentionTypeId: 'AC' });
  // Concurrencia: 20 turnos simultáneos del mismo tipo
  const par = await Promise.all([...Array(20)].map((_, k) => mk('CA', cashA.cashId, k % 2 ? tM1 : tM2)));
  const codes = par.filter((x) => x.status === 201).map((x) => x.body.description);
  const nums = codes.map((c) => Number(c.slice(2))).sort((a, b) => a - b);
  check('POST /api/turns', 'Concurrencia: 20 turnos simultáneos → 20 creados con códigos únicos',
    codes.length === 20 && new Set(codes).size === 20, `creados=${codes.length}; únicos=${new Set(codes).size}; estados=${[...new Set(par.map((x) => x.status))]}`);
  check('POST /api/turns', 'Concurrencia: códigos consecutivos sin huecos', nums.every((n, k) => k === 0 || n === nums[k - 1] + 1), `${codes[0]}..${codes.at(-1)}`);
  check('POST /api/turns', 'Integridad BD: ningún código repetido en el mismo día',
    sqlInt('SELECT COUNT(*) FROM (SELECT description, turndate FROM turn GROUP BY description, turndate HAVING COUNT(*)>1) x') === 0);
  // Listados / get
  const lt = await t('GET /api/turns', 'Gestor lista sus turnos (onlyMine) → 200', 200, 'GET', `${tb}?onlyMine=true`, tM1);
  check('GET /api/turns', 'onlyMine: solo turnos asignados por el gestor', lt.body.items.length > 0 && lt.body.items.every((x) => x.userGestorId === m1.userId));
  const tB = await ok('POST', tb, tM1, { cashId: cashB.cashId, attentionTypeId: 'AC' });
  const lc = await t('GET /api/turns', 'Cajero lista turnos → 200', 200, 'GET', tb, tC1);
  check('GET /api/turns', 'Cajero solo ve turnos de sus cajas (no los de la caja B)', lc.body.items.every((x) => x.cashId !== cashB.cashId));
  await t('GET /api/turns', 'Filtro de fecha inválida → 400', 400, 'GET', `${tb}?date=2026-13-45`, tM1);
  await t('GET /api/turns', "Inyección SQL en statusId → 200 sin resultados", 200, 'GET', `${tb}?statusId=${encodeURIComponent("PEN' OR '1'='1")}`, tM1)
    .then((r) => check('GET /api/turns', 'statusId con inyección no devuelve registros', r.body.items.length === 0));
  await t('GET /api/turns/{id}', 'Obtener → 200', 200, 'GET', `${tb}/${r1.body.turnId}`, tM1);
  await t('GET /api/turns/{id}', 'Inexistente → 404', 404, 'GET', `${tb}/${NOID}`, tM1);
  const other = await call('GET', `${tb}/${tB.turnId}`, tC1);
  record('GET /api/turns/{id}', 'Cajero consulta un turno de una caja que no tiene asignada → 404/403', [403, 404], other.status);
  // PUT (reasignar) y DELETE
  const tmp = await ok('POST', tb, tM1, { cashId: cashA.cashId, attentionTypeId: 'AC' });
  await t('PUT /api/turns/{id}', 'Reasignar turno pendiente a otra caja → 200', 200, 'PUT', `${tb}/${tmp.turnId}`, tM1, { cashId: cashB.cashId });
  await t('PUT /api/turns/{id}', 'Caja destino inexistente → 404', 404, 'PUT', `${tb}/${tmp.turnId}`, tM1, { cashId: NOID });
  await t('PUT /api/turns/{id}', 'Caja destino inactiva → 400', 400, 'PUT', `${tb}/${tmp.turnId}`, tM1, { cashId: offc.cashId });
  await t('PUT /api/turns/{id}', 'Caja destino sin cajeros → 400', 400, 'PUT', `${tb}/${tmp.turnId}`, tM1, { cashId: lonely.cashId });
  await t('PUT /api/turns/{id}', 'Turno inexistente → 404', 404, 'PUT', `${tb}/${NOID}`, tM1, { cashId: cashA.cashId });
  await t('DELETE /api/turns/{id}', 'Eliminar turno pendiente (lógico) → 204', 204, 'DELETE', `${tb}/${tmp.turnId}`, tM1);
  await t('GET /api/turns/{id}', 'Turno eliminado → 404', 404, 'GET', `${tb}/${tmp.turnId}`, tM1);
  check('DELETE /api/turns/{id}', 'Persistencia: isdeleted=1 y estado ANU', sql(`SELECT CAST(isdeleted AS varchar)+'|'+attentionstatus_statusid FROM turn WHERE turnid=${tmp.turnId}`) === '1|ANU');
  await t('DELETE /api/turns/{id}', 'Eliminar de nuevo → 404', 404, 'DELETE', `${tb}/${tmp.turnId}`, tM1);
  // O7: una caja con turnos pendientes no se desactiva; la reasignación sigue funcionando.
  const o7 = await ok('POST', '/api/cashes', tM1, { cashDescription: `Caja O7 ${RUN}`, active: true });
  await ok('POST', `/api/cashes/${o7.cashId}/users`, tM1, { userId: c4.userId });
  const o7turn = await ok('POST', tb, tM1, { cashId: o7.cashId, attentionTypeId: 'AC' });
  const deact = await t('PUT /api/cashes/{id}', 'Desactivar caja con turnos pendientes → 400 (O7)', 400, 'PUT', `/api/cashes/${o7.cashId}`, tM1, { cashDescription: o7.cashDescription, active: false });
  check('PUT /api/cashes/{id}', 'O7: mensaje comprensible que indica reasignar o anular los turnos', /turnos pendientes o en atenci[oó]n/.test(errText(deact)) && /Reas[ií]gnelos/.test(errText(deact)), errText(deact));
  await t('PUT /api/cashes/{id}', 'Renombrar (sigue activa) una caja con turnos pendientes → 200', 200, 'PUT', `/api/cashes/${o7.cashId}`, tM1, { cashDescription: `Caja O7 bis ${RUN}`, active: true });
  await t('PUT /api/turns/{id}', 'O7: reasignar el turno pendiente a otra caja → 200', 200, 'PUT', `${tb}/${o7turn.turnId}`, tM1, { cashId: cashA.cashId });
  await t('PUT /api/cashes/{id}', 'O7: sin turnos pendientes la caja se desactiva → 200', 200, 'PUT', `/api/cashes/${o7.cashId}`, tM1, { cashDescription: `Caja O7 bis ${RUN}`, active: false });
  check('PUT /api/turns/{id}', 'O7: el turno reasignado sigue PEN en la caja destino', sql(`SELECT attentionstatus_statusid + '|' + CAST(cash_cashid AS varchar) FROM turn WHERE turnid=${o7turn.turnId}`) === `PEN|${cashA.cashId}`);
  turns.ac1 = r1.body; turns.ps = r2.body; turns.ac2 = r3.body; turns.b = tB; turns.lonely = lonely; turns.offc = offc;
}

// =================================================================== 10. OPERACIÓN DE CAJA: cola, llamar, finalizar, anular
section = '10 Operación de turnos';
{
  const tb = '/api/turns';
  // c1 tiene la caja A abierta (sección 8)
  await t('GET /api/turns/queue/{cashId}', 'Cola de la caja abierta → 200', 200, 'GET', `${tb}/queue/${cashA.cashId}`, tC1)
    .then((r) => check('GET /api/turns/queue/{cashId}', 'Cola: solo turnos PEN/EAT de hoy de la caja', r.body.length > 0 && r.body.every((x) => x.cashId === cashA.cashId && ['PEN', 'EAT'].includes(x.statusId))));
  await t('GET /api/turns/queue/{cashId}', 'Cola de una caja que el cajero no tiene abierta → 409', 409, 'GET', `${tb}/queue/${cashA.cashId}`, tC2);
  await t('POST /api/turns/{id}/call', 'Cajero 2 (sin caja abierta) llama turno → 409', 409, 'POST', `${tb}/${turns.ac1.turnId}/call`, tC2);
  await t('POST /api/turns/{id}/call', 'Cajero 1 llama turno de una caja ajena (B) → 409', 409, 'POST', `${tb}/${turns.b.turnId}/call`, tC1);
  await t('POST /api/turns/{id}/call', 'Llamar turno inexistente → 404', 404, 'POST', `${tb}/${NOID}/call`, tC1);
  const call1 = await t('POST /api/turns/{id}/call', 'Cajero 1 llama turno AC → 200 (EAT)', 200, 'POST', `${tb}/${turns.ac1.turnId}/call`, tC1);
  check('POST /api/turns/{id}/call', 'Turno EAT con cajero y hora de llamado', call1.body?.statusId === 'EAT' && call1.body?.userCashierId === c1.userId && call1.body?.calledAt);
  await t('POST /api/turns/{id}/call', 'Llamar el mismo turno otra vez → 400', 400, 'POST', `${tb}/${turns.ac1.turnId}/call`, tC1);
  await t('POST /api/turns/{id}/call', 'Llamar otro turno con uno en atención → 400', 400, 'POST', `${tb}/${turns.ps.turnId}/call`, tC1);
  await t('PUT /api/turns/{id}', 'Reasignar un turno en atención → 400', 400, 'PUT', `${tb}/${turns.ac1.turnId}`, tM1, { cashId: cashB.cashId });
  await t('DELETE /api/turns/{id}', 'Eliminar un turno en atención → 400', 400, 'DELETE', `${tb}/${turns.ac1.turnId}`, tM1);
  await t('POST /api/turns/{id}/finish', 'Cajero 2 finaliza turno de cajero 1 → 409', 409, 'POST', `${tb}/${turns.ac1.turnId}/finish`, tC2);
  await t('POST /api/turns/{id}/finish', 'Finalizar turno no llamado → 400', 400, 'POST', `${tb}/${turns.ps.turnId}/finish`, tC1);
  await t('POST /api/cashes/{id}/close', 'Cerrar caja con turno en atención → 400', 400, 'POST', `/api/cashes/${cashA.cashId}/close`, tC1, CLOSE_COUNT);
  globalThis.ac1 = turns.ac1;
}

// =================================================================== 11. CLIENTES
section = '11 Clientes';
let client, client2;
{
  const cb = '/api/clients';
  const cr = await t('POST /api/clients', 'Crear cliente válido → 201', 201, 'POST', cb, tC1, clientBody());
  client = cr.body;
  check('POST /api/clients', 'Cliente con nombres, apellidos, identificación, correo, teléfono, dirección y referencia',
    ['name', 'lastName', 'identification', 'email', 'phoneNumber', 'address', 'referenceAddress'].every((k) => client?.[k]));
  await t('POST /api/clients', 'Identificación duplicada (registro único) → 400', 400, 'POST', cb, tC2, clientBody({ identification: client.identification }));
  await t('POST /api/clients', 'Cuerpo vacío → 400', 400, 'POST', cb, tC1, {});
  await t('POST /api/clients', 'Campos nulos → 400', 400, 'POST', cb, tC1, { name: null, lastName: null, identification: null, email: null, phoneNumber: null, address: null, referenceAddress: null });
  await t('POST /api/clients', 'Identificación de 9 dígitos → 400', 400, 'POST', cb, tC1, clientBody({ identification: '123456789' }));
  await t('POST /api/clients', 'Identificación de 10 dígitos (mínimo) → 201', 201, 'POST', cb, tC1, clientBody());
  await t('POST /api/clients', 'Identificación de 13 dígitos (máximo) → 201', 201, 'POST', cb, tC1, clientBody({ identification: `${newIdentification()}001` }));
  await t('POST /api/clients', 'Identificación de 14 dígitos → 400', 400, 'POST', cb, tC1, clientBody({ identification: '12345678901234' }));
  await t('POST /api/clients', 'Identificación con letras → 400', 400, 'POST', cb, tC1, clientBody({ identification: '12345A7890' }));
  await t('POST /api/clients', 'Identificación con guion → 400', 400, 'POST', cb, tC1, clientBody({ identification: '1234567-890' }));
  await t('POST /api/clients', 'Identificación con espacios internos → 400', 400, 'POST', cb, tC1, clientBody({ identification: '12345 67890' }));
  await t('POST /api/clients', 'Teléfono que no inicia con 09 → 400', 400, 'POST', cb, tC1, clientBody({ phoneNumber: '0812345678' }));
  await t('POST /api/clients', 'Teléfono de 9 dígitos → 400', 400, 'POST', cb, tC1, clientBody({ phoneNumber: '099123456' }));
  await t('POST /api/clients', 'Teléfono de 10 dígitos (mínimo) → 201', 201, 'POST', cb, tC1, clientBody({ phoneNumber: '0991234567' }));
  await t('POST /api/clients', 'Teléfono de 13 dígitos (máximo de columna) → 201', 201, 'POST', cb, tC1, clientBody({ phoneNumber: '0991234567890' }));
  await t('POST /api/clients', 'Teléfono de 14 dígitos → 400', 400, 'POST', cb, tC1, clientBody({ phoneNumber: '09912345678901' }));
  await t('POST /api/clients', 'Teléfono con letras → 400', 400, 'POST', cb, tC1, clientBody({ phoneNumber: '09912345a7' }));
  await t('POST /api/clients', 'Teléfono con prefijo +593 → 400', 400, 'POST', cb, tC1, clientBody({ phoneNumber: '+593991234567' }));
  await t('POST /api/clients', 'Dirección de 19 caracteres → 400', 400, 'POST', cb, tC1, clientBody({ address: 'D'.repeat(19) }));
  await t('POST /api/clients', 'Dirección de 20 caracteres (mínimo) → 201', 201, 'POST', cb, tC1, clientBody({ address: 'D'.repeat(20) }));
  await t('POST /api/clients', 'Dirección de 100 caracteres (máximo) → 201', 201, 'POST', cb, tC1, clientBody({ address: 'D'.repeat(100) }));
  await t('POST /api/clients', 'Dirección de 101 caracteres → 400', 400, 'POST', cb, tC1, clientBody({ address: 'D'.repeat(101) }));
  await t('POST /api/clients', 'Dirección de 19 caracteres con espacios alrededor → 400', 400, 'POST', cb, tC1, clientBody({ address: `   ${'D'.repeat(19)}   ` }));
  await t('POST /api/clients', 'Referencia de 19 caracteres → 400', 400, 'POST', cb, tC1, clientBody({ referenceAddress: 'R'.repeat(19) }));
  await t('POST /api/clients', 'Referencia de 101 caracteres → 400', 400, 'POST', cb, tC1, clientBody({ referenceAddress: 'R'.repeat(101) }));
  await t('POST /api/clients', 'Referencia de 20 caracteres (mínimo) → 201', 201, 'POST', cb, tC1, clientBody({ referenceAddress: 'R'.repeat(20) }));
  await t('POST /api/clients', 'Correo inválido → 400', 400, 'POST', cb, tC1, clientBody({ email: 'correo@' }));
  await t('POST /api/clients', 'Correo de 121 caracteres → 400', 400, 'POST', cb, tC1, clientBody({ email: `${'a'.repeat(110)}@test.local` }));
  await t('POST /api/clients', 'Nombre vacío → 400', 400, 'POST', cb, tC1, clientBody({ name: '' }));
  await t('POST /api/clients', 'Nombre de 51 caracteres → 400', 400, 'POST', cb, tC1, clientBody({ name: 'N'.repeat(51) }));
  await t('POST /api/clients', 'Apellido de 51 caracteres → 400', 400, 'POST', cb, tC1, clientBody({ lastName: 'A'.repeat(51) }));
  const sq = await t('POST /api/clients', "Nombre con inyección SQL se guarda como texto → 201", 201, 'POST', cb, tC1, clientBody({ name: "Robert'); DROP TABLE client;--" }));
  check('POST /api/clients', 'Inyección SQL: la tabla client sigue existiendo y el valor se guardó literal',
    sqlInt('SELECT COUNT(*) FROM client') > 0 && sq.body?.name === "Robert'); DROP TABLE client;--");
  const xs = await t('POST /api/clients', 'Nombre con XSS (<img onerror>) se guarda como texto → 201', 201, 'POST', cb, tC1, clientBody({ name: '<img src=x onerror=alert(1)>' }));
  check('POST /api/clients', 'XSS: respuesta JSON con el valor literal (el frontend escapa al renderizar)', xs.body?.name === '<img src=x onerror=alert(1)>' && (xs.headers.get('content-type') ?? '').includes('application/json'));
  // by-identification
  const bi = 'GET /api/clients/by-identification/{identification}';
  await t(bi, 'Buscar por identificación existente → 200', 200, 'GET', `${cb}/by-identification/${client.identification}`, tC2);
  await t(bi, 'Identificación no registrada → 404', 404, 'GET', `${cb}/by-identification/0000000000`, tC2);
  await t(bi, 'Identificación con letras → 400', 400, 'GET', `${cb}/by-identification/ABCDEFGHIJ`, tC2);
  await t(bi, 'Identificación corta → 400', 400, 'GET', `${cb}/by-identification/123`, tC2);
  await t(bi, "Inyección SQL en la ruta (1' OR '1'='1) → 400", 400, 'GET', `${cb}/by-identification/${encodeURIComponent("1' OR '1'='1")}`, tC2);
  // listado / get
  await t('GET /api/clients', 'Cajero lista clientes → 200', 200, 'GET', cb, tC1);
  await t('GET /api/clients', 'Admin lista clientes → 200', 200, 'GET', cb, adminT);
  await t('GET /api/clients', "Inyección SQL en search → 200 sin resultados", 200, 'GET', `${cb}?search=${encodeURIComponent("%' OR 1=1 --")}`, tC1)
    .then((r) => check('GET /api/clients', 'search con inyección no devuelve registros', r.body.items.length === 0));
  await t('GET /api/clients', 'Filtro active inválido → 400', 400, 'GET', `${cb}?active=quizas`, tC1);
  await t('GET /api/clients/{id}', 'Obtener → 200', 200, 'GET', `${cb}/${client.clientId}`, tC1);
  await t('GET /api/clients/{id}', 'Inexistente → 404', 404, 'GET', `${cb}/${NOID}`, tC1);
  // update
  const upd = (over = {}) => ({ ...clientBody({ identification: client.identification }), name: 'Cliente', lastName: 'Editado', ...over });
  await t('PUT /api/clients/{id}', 'Actualizar → 200', 200, 'PUT', `${cb}/${client.clientId}`, tC1, upd());
  check('PUT /api/clients/{id}', 'Persistencia: apellido actualizado en BD', sql(`SELECT lastname FROM client WHERE clientid=${client.clientId}`) === 'Editado');
  client2 = await ok('POST', cb, tC1, clientBody());
  await t('PUT /api/clients/{id}', 'Cambiar identificación a una existente → 400', 400, 'PUT', `${cb}/${client2.clientId}`, tC1, { ...upd(), identification: client.identification });
  await t('PUT /api/clients/{id}', 'Datos inválidos → 400', 400, 'PUT', `${cb}/${client.clientId}`, tC1, upd({ phoneNumber: '123' }));
  await t('PUT /api/clients/{id}', 'Inexistente → 404', 404, 'PUT', `${cb}/${NOID}`, tC1, upd());
  // estado
  const stp = 'PATCH /api/clients/{id}/status';
  await t(stp, 'Desactivar → 200', 200, 'PATCH', `${cb}/${client2.clientId}/status`, tC1, { active: false });
  await t(stp, 'Activar → 200', 200, 'PATCH', `${cb}/${client2.clientId}/status`, tC1, { active: true });
  await t(stp, 'Valor no booleano → 400', 400, 'PATCH', `${cb}/${client2.clientId}/status`, tC1, { active: 'no' });
  await t(stp, 'Inexistente → 404', 404, 'PATCH', `${cb}/${NOID}/status`, tC1, { active: false });
  // delete
  const tmp = await ok('POST', cb, tC1, clientBody());
  await t('DELETE /api/clients/{id}', 'Eliminar (lógico) → 204', 204, 'DELETE', `${cb}/${tmp.clientId}`, tC1);
  await t('GET /api/clients/{id}', 'Eliminado → 404', 404, 'GET', `${cb}/${tmp.clientId}`, tC1);
  check('DELETE /api/clients/{id}', 'Persistencia: isdeleted=1', sqlInt(`SELECT isdeleted FROM client WHERE clientid=${tmp.clientId}`) === 1);
  await t('POST /api/clients', 'Re-registrar identificación de cliente eliminado → 400 (registro único)', 400, 'POST', cb, tC1, clientBody({ identification: tmp.identification }));
  await t('DELETE /api/clients/{id}', 'Eliminar de nuevo → 404', 404, 'DELETE', `${cb}/${tmp.clientId}`, tC1);
  // concurrencia
  const ident = newIdentification();
  const par = await Promise.all([...Array(8)].map(() => call('POST', cb, tC1, clientBody({ identification: ident }))));
  check('POST /api/clients', 'Concurrencia: 8 registros simultáneos con la misma identificación → 1 creado, resto 400/409, sin 5xx',
    par.filter((x) => x.status === 201).length === 1 && par.every((x) => [201, 400, 409].includes(x.status)), par.map((x) => x.status).join(','));
  check('POST /api/clients', 'Concurrencia: un solo cliente en BD', sqlInt(`SELECT COUNT(*) FROM client WHERE identification='${ident}'`) === 1);
  // bulk
  const bk = 'POST /api/clients/bulk';
  const i1 = newIdentification(), i2 = newIdentification();
  const csv = `nombres;apellidos;identificacion;correo;telefono;direccion;referencia\nAna;Paz;${i1};ana${RUN}@t.local;0987654321;Cdla. Kennedy Norte Mz 12 Villa 5;Diagonal al centro comercial\nLuis;Rey;${i2};luis${RUN}@t.local;0976543210;Av. 6 de Diciembre N24-150 y Colon;Edificio azul junto a la farmacia\nMal;Dato;12AB;malo;0812345678;corta;corta\nDup;Archivo;${i1};dup${RUN}@t.local;0987654321;Cdla. Kennedy Norte Mz 12 Villa 5;Diagonal al centro comercial\nYa;Existe;${client.identification};ya${RUN}@t.local;0987654321;Cdla. Kennedy Norte Mz 12 Villa 5;Diagonal al centro comercial`;
  const br = await t(bk, 'CSV (;) con encabezados en español, válidos e inválidos → 202 (trabajo en cola)', 202, 'POST', `${cb}/bulk`, tC1, undefined, { form: csvFile('c.csv', csv) });
  const cjob = await waitImport(br.body, tC1);
  check(bk, 'Resultado: 5 filas, 2 creadas, 3 errores (formato, duplicado en archivo, ya registrado)',
    cjob?.status === 'Completed' && cjob.totalRows === 5 && cjob.createdRows === 2 && cjob.failedRows === 3, JSON.stringify(cjob));
  await t('GET /api/imports/{id}/errors.csv', 'Reporte de errores en CSV → 200', 200, 'GET', `/api/imports/${br.body?.id}/errors.csv`, tC1)
    .then((r) => check('GET /api/imports/{id}/errors.csv', 'CSV de errores: cabecera fila;error y 3 filas',
      typeof r.body === 'string' && /^\uFEFF?fila;error/.test(r.body) && r.body.trim().split(/\r?\n/).length === 4, String(r.body).slice(0, 120)));
  const xlsx = readFileSync(join(HERE, '..', 'Postman', 'samples', 'clientes.xlsx'));
  const fx = new FormData(); fx.append('file', new Blob([xlsx]), 'clientes.xlsx');
  const cx = await t(bk, 'Archivo XLSX → 202 (200 si ya se cargó: idempotencia)', [202, 200], 'POST', `${cb}/bulk`, tC1, undefined, { form: fx });
  await waitImport(cx.body, tC1).then((j) => check(bk, 'XLSX procesado (Completed)', j?.status === 'Completed', JSON.stringify(j)));
  await t(bk, 'Archivo vacío → 400', 400, 'POST', `${cb}/bulk`, tC1, undefined, { form: csvFile('v.csv', '') });
  await t(bk, 'Extensión no soportada (.json) → 400', 400, 'POST', `${cb}/bulk`, tC1, undefined, { form: csvFile('c.json', '{}') });
  await t(bk, 'Sin archivo → 400', 400, 'POST', `${cb}/bulk`, tC1, undefined, { form: new FormData() });
}

// =================================================================== 12. CONTRATOS, PAGOS, ATENCIONES
section = '12 Contratos, pagos y atenciones';
let contract, renContract;
{
  const kb = '/api/contracts';
  const turnId = globalThis.ac1.turnId; // EAT por c1 en caja A
  const body = (over = {}) => ({ turnId, clientId: client.clientId, serviceId: s10.serviceId, methodPaymentId: mCash, termMonths: 12, ...over });
  // Integridad transaccional: operación fallida no deja registros parciales
  const before = sql('SELECT CAST((SELECT COUNT(*) FROM contract) AS varchar)+\'|\'+CAST((SELECT COUNT(*) FROM attention) AS varchar)');
  await t('POST /api/contracts', 'Forma de pago inexistente → 404', 404, 'POST', kb, tC1, body({ methodPaymentId: NOID }));
  await t('POST /api/contracts', 'Servicio inexistente → 404', 404, 'POST', kb, tC1, body({ serviceId: NOID }));
  await t('POST /api/contracts', 'Servicio inactivo → 400', 400, 'POST', kb, tC1, body({ serviceId: sOff.serviceId }));
  await t('POST /api/contracts', 'Cliente inexistente → 404', 404, 'POST', kb, tC1, body({ clientId: NOID }));
  await ok('PATCH', `/api/clients/${client2.clientId}/status`, tC1, { active: false });
  await t('POST /api/contracts', 'Cliente inactivo → 400', 400, 'POST', kb, tC1, body({ clientId: client2.clientId }));
  await ok('PATCH', `/api/clients/${client2.clientId}/status`, tC1, { active: true });
  await t('POST /api/contracts', 'Plazo 0 meses → 400', 400, 'POST', kb, tC1, body({ termMonths: 0 }));
  await t('POST /api/contracts', 'Plazo 61 meses → 400', 400, 'POST', kb, tC1, body({ termMonths: 61 }));
  await t('POST /api/contracts', 'Turno no en atención por el cajero → 400', 400, 'POST', kb, tC1, body({ turnId: turns.ps.turnId }));
  await t('POST /api/contracts', 'Turno inexistente → 404', 404, 'POST', kb, tC1, body({ turnId: NOID }));
  await t('POST /api/contracts', 'Otro cajero (sin la caja) usa el turno → 409', 409, 'POST', kb, tC2, body());
  await t('POST /api/contracts', 'Cuerpo vacío → 404/400', [400, 404], 'POST', kb, tC1, {});
  const after = sql('SELECT CAST((SELECT COUNT(*) FROM contract) AS varchar)+\'|\'+CAST((SELECT COUNT(*) FROM attention) AS varchar)');
  check('POST /api/contracts', 'Integridad transaccional: operaciones rechazadas no dejan contratos ni atenciones', before === after, `${before} → ${after}`);
  const cr = await t('POST /api/contracts', 'Contratar servicio → 201 (VIG)', 201, 'POST', kb, tC1, body());
  contract = cr.body;
  check('POST /api/contracts', 'Contrato VIG con fecha fin = inicio + 12 meses', contract?.statusId === 'VIG' &&
    new Date(contract.endDate).getUTCMonth() === (new Date(contract.startDate).getUTCMonth() + 12) % 12 &&
    new Date(contract.endDate).getUTCFullYear() === new Date(contract.startDate).getUTCFullYear() + 1);
  check('POST /api/contracts', 'Atención CS registrada en la misma transacción', sqlInt(`SELECT COUNT(*) FROM attention WHERE turn_turnid=${turnId} AND attentiontype_attentiontypeid='CS'`) === 1);
  await t('GET /api/contracts/{id}', 'Obtener → 200', 200, 'GET', `${kb}/${contract.contractId}`, tC2);
  await t('GET /api/contracts/{id}', 'Inexistente → 404', 404, 'GET', `${kb}/${NOID}`, tC2);
  await t('GET /api/contracts', 'Listar por cliente → 200', 200, 'GET', `${kb}?clientId=${client.clientId}`, tC1)
    .then((r) => check('GET /api/contracts', 'Filtro por cliente', r.body.items.length > 0 && r.body.items.every((x) => x.clientId === client.clientId)));
  await t('GET /api/contracts', 'Filtro clientId inválido → 400', 400, 'GET', `${kb}?clientId=abc`, tC1);

  // Cambio de servicio
  const cs = 'POST /api/contracts/{id}/change-service';
  await t(cs, 'Mismo servicio → 400', 400, 'POST', `${kb}/${contract.contractId}/change-service`, tC1, { turnId, newServiceId: s10.serviceId });
  await t(cs, 'Servicio de igual velocidad → 400', 400, 'POST', `${kb}/${contract.contractId}/change-service`, tC1, { turnId, newServiceId: s10b.serviceId });
  await t(cs, 'Servicio inactivo → 400', 400, 'POST', `${kb}/${contract.contractId}/change-service`, tC1, { turnId, newServiceId: sOff.serviceId });
  await t(cs, 'Servicio inexistente → 404', 404, 'POST', `${kb}/${contract.contractId}/change-service`, tC1, { turnId, newServiceId: NOID });
  await t(cs, 'Contrato inexistente → 404', 404, 'POST', `${kb}/${NOID}/change-service`, tC1, { turnId, newServiceId: s50.serviceId });
  await t(cs, 'Sin turno en atención → 400', 400, 'POST', `${kb}/${contract.contractId}/change-service`, tC1, { turnId: turns.ps.turnId, newServiceId: s50.serviceId });
  // concurrencia: dos cambios simultáneos sobre el mismo contrato
  const par = await Promise.all([s50.serviceId, s50.serviceId, s50.serviceId].map((sid) => call('POST', `${kb}/${contract.contractId}/change-service`, tC1, { turnId, newServiceId: sid })));
  check(cs, 'Concurrencia: 3 cambios simultáneos del mismo contrato → 1 éxito, resto 400/409, sin 5xx',
    par.filter((x) => x.status === 200).length === 1 && par.every((x) => [200, 400, 409].includes(x.status)), par.map((x) => x.status).join(','));
  renContract = par.find((x) => x.status === 200).body;
  check(cs, 'Concurrencia: un solo contrato REN derivado', sqlInt(`SELECT COUNT(*) FROM contract WHERE previouscontractid=${contract.contractId}`) === 1);
  const old = await ok('GET', `${kb}/${contract.contractId}`, tC1);
  check(cs, 'Contrato original queda SUS', old.statusId === 'SUS');
  check(cs, 'Nuevo contrato REN, mismo cliente y forma de pago, servicio nuevo, previousContractId',
    renContract.statusId === 'REN' && renContract.clientId === client.clientId && renContract.methodPaymentId === contract.methodPaymentId &&
    renContract.serviceId === s50.serviceId && renContract.previousContractId === contract.contractId);
  check(cs, 'La fecha fin del contrato se mantiene', renContract.endDate === old.endDate, `${old.endDate} vs ${renContract.endDate}`);
  check(cs, 'Persistencia BD: enddate idéntico entre SUS y REN',
    sqlInt(`SELECT COUNT(*) FROM contract n JOIN contract o ON o.contractid=n.previouscontractid WHERE n.contractid=${renContract.contractId} AND n.enddate=o.enddate AND o.statuscontract_statusid='SUS'`) === 1);
  check(cs, 'Atención CC registrada', sqlInt(`SELECT COUNT(*) FROM attention WHERE turn_turnid=${turnId} AND attentiontype_attentiontypeid='CC'`) === 1);
  await t(cs, 'Cambiar un contrato SUS → 400', 400, 'POST', `${kb}/${contract.contractId}/change-service`, tC1, { turnId, newServiceId: s10.serviceId });
  // Cambio de forma de pago
  const cp = 'POST /api/contracts/{id}/change-payment-method';
  await t(cp, 'Misma forma de pago → 400', 400, 'POST', `${kb}/${renContract.contractId}/change-payment-method`, tC1, { turnId, methodPaymentId: mCash });
  await t(cp, 'Forma de pago inexistente → 404', 404, 'POST', `${kb}/${renContract.contractId}/change-payment-method`, tC1, { turnId, methodPaymentId: NOID });
  await t(cp, 'Contrato SUS → 400', 400, 'POST', `${kb}/${contract.contractId}/change-payment-method`, tC1, { turnId, methodPaymentId: mCard });
  await t(cp, 'Contrato inexistente → 404', 404, 'POST', `${kb}/${NOID}/change-payment-method`, tC1, { turnId, methodPaymentId: mCard });
  await t(cp, 'Otro cajero → 409', 409, 'POST', `${kb}/${renContract.contractId}/change-payment-method`, tC2, { turnId, methodPaymentId: mCard });
  const pm = await t(cp, 'Cambiar forma de pago (contrato REN) → 200', 200, 'POST', `${kb}/${renContract.contractId}/change-payment-method`, tC1, { turnId, methodPaymentId: mCard });
  check(cp, 'Forma de pago actualizada; estado y fechas intactos', pm.body?.methodPaymentId === mCard && pm.body?.statusId === 'REN' && pm.body?.endDate === renContract.endDate);
  check(cp, 'Atención CF registrada', sqlInt(`SELECT COUNT(*) FROM attention WHERE turn_turnid=${turnId} AND attentiontype_attentiontypeid='CF'`) === 1);
  // Pagos
  const pb = '/api/payments';
  const pay = await t('POST /api/payments', 'Pago con monto por defecto (precio del servicio) → 201', 201, 'POST', pb, tC1, { turnId, contractId: renContract.contractId });
  check('POST /api/payments', 'Monto = precio del servicio, forma de pago del contrato, cajero', pay.body?.amount === s50.price && pay.body?.methodPaymentId === mCard && pay.body?.userCashierId === c1.userId);
  check('POST /api/payments', 'Persistencia BD: pago y atención PS', sql(`SELECT CAST(amount AS varchar) FROM payments WHERE paymentid=${pay.body.paymentId}`) === '35.50' &&
    sqlInt(`SELECT COUNT(*) FROM attention WHERE turn_turnid=${turnId} AND attentiontype_attentiontypeid='PS'`) === 1);
  await t('POST /api/payments', 'Pago con monto y forma de pago explícitos → 201', 201, 'POST', pb, tC1, { turnId, contractId: renContract.contractId, amount: 10.256, methodPaymentId: mCash, reference: 'REF-001' })
    .then((r) => check('POST /api/payments', 'Monto redondeado a 2 decimales', r.body?.amount === 10.26, String(r.body?.amount)));
  await t('POST /api/payments', 'Monto 0 → 400', 400, 'POST', pb, tC1, { turnId, contractId: renContract.contractId, amount: 0 });
  await t('POST /api/payments', 'Monto negativo → 400', 400, 'POST', pb, tC1, { turnId, contractId: renContract.contractId, amount: -5 });
  await t('POST /api/payments', 'Monto 0.001 (se redondearía a 0.00) → 400', 400, 'POST', pb, tC1, { turnId, contractId: renContract.contractId, amount: 0.001 });
  await t('POST /api/payments', 'Monto que excede DECIMAL(10,2) → 400', 400, 'POST', pb, tC1, { turnId, contractId: renContract.contractId, amount: 100000000 });
  await t('POST /api/payments', 'Monto no numérico → 400', 400, 'POST', pb, tC1, { turnId, contractId: renContract.contractId, amount: 'diez' });
  await t('POST /api/payments', 'Referencia de 101 caracteres → 400', 400, 'POST', pb, tC1, { turnId, contractId: renContract.contractId, reference: 'R'.repeat(101) });
  await t('POST /api/payments', 'Forma de pago inexistente → 404', 404, 'POST', pb, tC1, { turnId, contractId: renContract.contractId, methodPaymentId: NOID });
  await t('POST /api/payments', 'Contrato SUS (no vigente) → 400', 400, 'POST', pb, tC1, { turnId, contractId: contract.contractId });
  await t('POST /api/payments', 'Contrato inexistente → 404', 404, 'POST', pb, tC1, { turnId, contractId: NOID });
  await t('POST /api/payments', 'Otro cajero → 409', 409, 'POST', pb, tC2, { turnId, contractId: renContract.contractId });
  // Idempotencia (C1)
  const idemKey = { headers: { 'Idempotency-Key': `aud-${RUN}` } };
  const idemBody = { turnId, contractId: renContract.contractId, amount: 1.5, reference: 'IDEM' };
  const first = await t('POST /api/payments', 'Con Idempotency-Key → 201', 201, 'POST', pb, tC1, idemBody, idemKey);
  const again = await t('POST /api/payments', 'Misma clave y contenido → 200 (mismo pago)', 200, 'POST', pb, tC1, idemBody, idemKey);
  check('POST /api/payments', 'Reintento: mismo paymentId, Idempotent-Replayed y un solo registro en BD',
    again.body?.paymentId === first.body?.paymentId && again.headers.get('Idempotent-Replayed') === 'true' &&
    sqlInt(`SELECT COUNT(*) FROM payments WHERE idempotencykey='aud-${RUN}'`) === 1);
  await t('POST /api/payments', 'Misma clave con otro monto → 409', 409, 'POST', pb, tC1, { ...idemBody, amount: 2 }, idemKey)
    .then((r) => check('POST /api/payments', 'Código idempotency_key_reused', r.body?.code === 'idempotency_key_reused'));
  await t('POST /api/payments', 'Clave con caracteres no permitidos → 400', 400, 'POST', pb, tC1, idemBody, { headers: { 'Idempotency-Key': 'clave con espacios' } });
  const sameKeyRace = await Promise.all([...Array(5)].map(() => call('POST', pb, tC1, { ...idemBody, reference: 'IDEM2' }, { headers: { 'Idempotency-Key': `aud2-${RUN}` } })));
  check('POST /api/payments', 'Concurrencia: 5 envíos simultáneos con la misma clave → un solo pago',
    sameKeyRace.filter((x) => x.status === 201).length === 1 && sameKeyRace.every((x) => [200, 201].includes(x.status)) &&
    sqlInt(`SELECT COUNT(*) FROM payments WHERE idempotencykey='aud2-${RUN}'`) === 1, sameKeyRace.map((x) => x.status).join(','));
  await t('POST /api/payments', 'Turno no en atención → 400', 400, 'POST', pb, tC1, { turnId: turns.ps.turnId, contractId: renContract.contractId });
  await t('GET /api/payments', 'Listar por contrato → 200', 200, 'GET', `${pb}?contractId=${renContract.contractId}`, tC1)
    .then((r) => check('GET /api/payments', 'Lista solo los pagos (no anulados) del contrato = BD', r.body.totalCount === sqlInt(`SELECT COUNT(*) FROM payments WHERE contract_contractid=${renContract.contractId} AND isdeleted=0`) && r.body.items.every((x) => x.contractId === renContract.contractId), String(r.body.totalCount)));
  const paysBefore = sqlInt(`SELECT COUNT(*) FROM payments WHERE contract_contractid=${renContract.contractId} AND isdeleted=0`);
  await t('GET /api/payments/{id}', 'Obtener → 200', 200, 'GET', `${pb}/${pay.body.paymentId}`, tC1);
  await t('GET /api/payments/{id}', 'Inexistente → 404', 404, 'GET', `${pb}/${NOID}`, tC1);
  // Pagos concurrentes: todos deben registrarse (operaciones independientes, serializadas por la caja)
  const ppar = await Promise.all([...Array(5)].map(() => call('POST', pb, tC1, { turnId, contractId: renContract.contractId, amount: 1 })));
  check('POST /api/payments', 'Concurrencia: 5 pagos simultáneos → 5 registrados, sin 5xx', ppar.every((x) => x.status === 201) &&
    sqlInt(`SELECT COUNT(*) FROM payments WHERE contract_contractid=${renContract.contractId} AND isdeleted=0`) === paysBefore + 5, ppar.map((x) => x.status).join(','));
  // Atenciones
  const ab = '/api/attentions';
  const att = await t('POST /api/attentions', 'Atención general → 201', 201, 'POST', ab, tC1, { turnId, clientId: client.clientId, detail: 'Consulta de cobertura' });
  await t('POST /api/attentions', 'Detalle vacío → 400', 400, 'POST', ab, tC1, { turnId, clientId: client.clientId, detail: ' ' });
  await t('POST /api/attentions', 'Detalle nulo → 400', 400, 'POST', ab, tC1, { turnId, clientId: client.clientId, detail: null });
  await t('POST /api/attentions', 'Detalle de 501 caracteres → 400', 400, 'POST', ab, tC1, { turnId, clientId: client.clientId, detail: 'D'.repeat(501) });
  await t('POST /api/attentions', 'Detalle de 500 caracteres (máximo) → 201', 201, 'POST', ab, tC1, { turnId, clientId: client.clientId, detail: 'D'.repeat(500) });
  await t('POST /api/attentions', 'Cliente inexistente → 404', 404, 'POST', ab, tC1, { turnId, clientId: NOID, detail: 'X' });
  await t('POST /api/attentions', 'Turno no en atención → 400', 400, 'POST', ab, tC1, { turnId: turns.ps.turnId, clientId: client.clientId, detail: 'X' });
  await t('POST /api/attentions', 'Otro cajero → 409', 409, 'POST', ab, tC2, { turnId, clientId: client.clientId, detail: 'X' });
  await t('GET /api/attentions', 'Listar por turno → 200', 200, 'GET', `${ab}?turnId=${turnId}`, tC1)
    .then((r) => check('GET /api/attentions', 'Atenciones del turno = BD (CS, CC, CF, PS y AC)', r.body.totalCount === sqlInt(`SELECT COUNT(*) FROM attention WHERE turn_turnid=${turnId} AND isdeleted=0`) &&
      ['CS', 'CC', 'CF', 'PS', 'AC'].every((ty) => r.body.items.some((x) => x.attentionTypeId === ty)), String(r.body.totalCount)));
  await t('GET /api/attentions/{id}', 'Obtener → 200', 200, 'GET', `${ab}/${att.body.attentionId}`, tC1);
  await t('GET /api/attentions/{id}', 'Inexistente → 404', 404, 'GET', `${ab}/${NOID}`, tC1);
  // Cancelación
  const ca = 'POST /api/contracts/{id}/cancel';
  await t(ca, 'Otro cajero → 409', 409, 'POST', `${kb}/${renContract.contractId}/cancel`, tC2, { turnId, reason: 'x' });
  await t(ca, 'Contrato inexistente → 404', 404, 'POST', `${kb}/${NOID}/cancel`, tC1, { turnId, reason: 'x' });
  const before2 = Date.now();
  const can = await t(ca, 'Cancelar contrato (motivo de 1000 caracteres, se recorta) → 200', 200, 'POST', `${kb}/${renContract.contractId}/cancel`, tC1, { turnId, reason: 'M'.repeat(1000) });
  check(ca, 'Estado CAN y fecha fin actualizada a la fecha de cancelación',
    // La API devuelve fechas UTC sin designador de zona (el frontend añade "Z" en UtcDatesInterceptor).
    can.body?.statusId === 'CAN' && Math.abs(new Date(`${can.body.endDate}Z`).getTime() - before2) < 120000 && can.body.endDate !== renContract.endDate, can.body?.endDate);
  check(ca, 'Atención CA registrada (detalle ≤ 500)', sqlInt(`SELECT COUNT(*) FROM attention WHERE turn_turnid=${turnId} AND attentiontype_attentiontypeid='CA' AND LEN(detail)<=500`) === 1);
  await t(ca, 'Cancelar contrato ya cancelado → 400', 400, 'POST', `${kb}/${renContract.contractId}/cancel`, tC1, { turnId });
  await t('POST /api/payments', 'Pago sobre contrato cancelado → 400', 400, 'POST', pb, tC1, { turnId, contractId: renContract.contractId });
  await t(cs, 'Cambio de servicio sobre contrato cancelado → 400', 400, 'POST', `${kb}/${renContract.contractId}/change-service`, tC1, { turnId, newServiceId: s10.serviceId });
  await t(cp, 'Cambio de forma de pago sobre contrato cancelado → 400', 400, 'POST', `${kb}/${renContract.contractId}/change-payment-method`, tC1, { turnId, methodPaymentId: mCash });
  // Cancelación vs. cambio de servicio simultáneos sobre un contrato nuevo
  const k2 = await ok('POST', kb, tC1, body({ clientId: client2.clientId }));
  const race = await Promise.all([
    call('POST', `${kb}/${k2.contractId}/cancel`, tC1, { turnId, reason: 'carrera' }),
    call('POST', `${kb}/${k2.contractId}/change-service`, tC1, { turnId, newServiceId: s50.serviceId }),
  ]);
  const k2state = sql(`SELECT statuscontract_statusid FROM contract WHERE contractid=${k2.contractId}`);
  check(ca, 'Concurrencia cancelación vs. cambio de servicio: exactamente una gana, sin 5xx y estado coherente',
    race.filter((x) => x.status === 200).length === 1 && race.every((x) => x.status < 500) &&
    ((k2state === 'CAN' && sqlInt(`SELECT COUNT(*) FROM contract WHERE previouscontractid=${k2.contractId}`) === 0) ||
     (k2state === 'SUS' && sqlInt(`SELECT COUNT(*) FROM contract WHERE previouscontractid=${k2.contractId}`) === 1)),
    `${race.map((x) => x.status).join(',')} estado=${k2state}`);
  // Eliminación lógica de contratos/pagos/atenciones (admin)
  const de = 'DELETE /api/contracts/{id}';
  await t(de, 'Contrato con pagos no se elimina → 400', 400, 'DELETE', `${kb}/${renContract.contractId}`, adminT);
  await t(de, 'Gestor intenta eliminar → 403', 403, 'DELETE', `${kb}/${contract.contractId}`, tM1);
  await t(de, 'Admin elimina contrato sin pagos (lógico) → 204', 204, 'DELETE', `${kb}/${contract.contractId}`, adminT);
  await t('GET /api/contracts/{id}', 'Contrato eliminado → 404', 404, 'GET', `${kb}/${contract.contractId}`, adminT);
  check(de, 'Persistencia: isdeleted=1', sqlInt(`SELECT isdeleted FROM contract WHERE contractid=${contract.contractId}`) === 1);
  await t(de, 'Eliminar inexistente → 404', 404, 'DELETE', `${kb}/${NOID}`, adminT);
  const pv = 'POST /api/payments/{id}/void';
  await t(pv, 'Anular sin motivo → 400', 400, 'POST', `${pb}/${pay.body.paymentId}/void`, adminT, { reason: ' ' });
  await t(pv, 'Cajero intenta anular → 403', 403, 'POST', `${pb}/${pay.body.paymentId}/void`, tC1, { reason: 'Error' });
  await t(pv, 'Admin anula pago con motivo → 200', 200, 'POST', `${pb}/${pay.body.paymentId}/void`, adminT, { reason: 'Cobro registrado por error' });
  await t('GET /api/payments/{id}', 'Pago anulado → 404', 404, 'GET', `${pb}/${pay.body.paymentId}`, adminT);
  check(pv, 'Persistencia: isdeleted=1, motivo, usuario y fecha',
    sql(`SELECT CONCAT(isdeleted, '|', voidreason, '|', voidedby, '|', IIF(voidedat IS NULL, 0, 1)) FROM payments WHERE paymentid=${pay.body.paymentId}`) === `1|Cobro registrado por error|${sql(`SELECT userid FROM [user] WHERE username='${ADMIN[0]}'`)}|1`);
  await t(pv, 'Anular de nuevo → 409', 409, 'POST', `${pb}/${pay.body.paymentId}/void`, adminT, { reason: 'Otra vez' });
  await t('DELETE /api/payments/{id}', 'El DELETE sin motivo ya no existe → 405', 405, 'DELETE', `${pb}/${pay.body.paymentId}`, adminT);
  await t('DELETE /api/attentions/{id}', 'Admin elimina atención (lógico) → 204', 204, 'DELETE', `${ab}/${att.body.attentionId}`, adminT);
  await t('GET /api/attentions/{id}', 'Atención eliminada → 404', 404, 'GET', `${ab}/${att.body.attentionId}`, adminT);
  await t('DELETE /api/attentions/{id}', 'Eliminar de nuevo → 404', 404, 'DELETE', `${ab}/${att.body.attentionId}`, adminT);
  // Cliente con contrato vigente no se elimina; servicio/forma de pago en uso tampoco
  const k3 = await ok('POST', kb, tC1, body({ clientId: client2.clientId, serviceId: s10.serviceId, methodPaymentId: mCard }));
  await t('DELETE /api/clients/{id}', 'Cliente con contrato vigente no se elimina → 400', 400, 'DELETE', `/api/clients/${client2.clientId}`, tC1);
  await t('DELETE /api/services/{id}', 'Servicio con contratos vigentes no se elimina → 400', 400, 'DELETE', `/api/services/${s10.serviceId}`, adminT);
  await t('DELETE /api/method-payments/{id}', 'Forma de pago en uso por contratos vigentes → 400', 400, 'DELETE', `/api/method-payments/${mCard}`, adminT);
  globalThis.k3 = k3;
  // Finalizar turno
  const fin = await t('POST /api/turns/{id}/finish', 'Finalizar turno en atención → 200 (ATE)', 200, 'POST', `/api/turns/${turnId}/finish`, tC1);
  check('POST /api/turns/{id}/finish', 'Turno ATE con hora de atención', fin.body?.statusId === 'ATE' && fin.body?.attendedAt);
  await t('POST /api/turns/{id}/finish', 'Finalizar de nuevo → 400', 400, 'POST', `/api/turns/${turnId}/finish`, tC1);
  await t('POST /api/turns/{id}/cancel', 'Anular un turno ya atendido → 400', 400, 'POST', `/api/turns/${turnId}/cancel`, tM1);
  await t('POST /api/contracts', 'Operar con turno ya finalizado → 400', 400, 'POST', kb, tC1, body());
  // Anulación de turnos
  const tc = 'POST /api/turns/{id}/cancel';
  await t(tc, 'Cajero con la caja abierta anula turno PEN → 200', 200, 'POST', `/api/turns/${turns.ps.turnId}/cancel`, tC1);
  await t(tc, 'Anular turno ya anulado → 400', 400, 'POST', `/api/turns/${turns.ps.turnId}/cancel`, tC1);
  await t(tc, 'Cajero sin la caja abierta anula turno → 409', 409, 'POST', `/api/turns/${turns.CS.turnId}/cancel`, tC2);
  await t(tc, 'Gestor anula turno PEN → 200', 200, 'POST', `/api/turns/${turns.CS.turnId}/cancel`, tM1);
  await t(tc, 'Admin anula turno PEN → 200', 200, 'POST', `/api/turns/${turns.CC.turnId}/cancel`, adminT);
  await t(tc, 'Anular inexistente → 404', 404, 'POST', `/api/turns/${NOID}/cancel`, tM1);
  // Llamadas simultáneas del mismo cajero: un solo turno en atención
  const q = await ok('GET', `/api/turns/queue/${cashA.cashId}`, tC1);
  const pend = q.filter((x) => x.statusId === 'PEN').slice(0, 5);
  const cpar = await Promise.all(pend.map((x) => call('POST', `/api/turns/${x.turnId}/call`, tC1)));
  check('POST /api/turns/{id}/call', 'Concurrencia: 5 llamadas simultáneas → 1 turno EAT, resto 400', cpar.filter((x) => x.status === 200).length === 1 &&
    sqlInt(`SELECT COUNT(*) FROM turn WHERE usercashierid=${c1.userId} AND attentionstatus_statusid='EAT'`) === 1, cpar.map((x) => x.status).join(','));
  globalThis.eatTurn = cpar.find((x) => x.status === 200).body;
  globalThis.voidedPaymentId = pay.body.paymentId;
}

// =================================================================== 12b. FUNCIONALIDADES MVP (fase 8)
section = '12b Arqueo, ingresos, comprobante, historial, exportación y auditoría';
{
  const today = businessToday();
  const ps = globalThis.voidedPaymentId;
  const pdf = await fetch(`${API}/api/payments/${ps}/receipt`, { headers: { Authorization: `Bearer ${tC1}` } });
  const pdfBytes = Buffer.from(await pdf.arrayBuffer());
  record('GET /api/payments/{id}/receipt', 'Comprobante de un pago anulado → 200 (se marca como anulado)', 200, pdf.status);
  check('GET /api/payments/{id}/receipt', 'Es un PDF (application/pdf, firma %PDF)',
    pdf.headers.get('content-type') === 'application/pdf' && pdfBytes.subarray(0, 4).toString() === '%PDF', pdf.headers.get('content-type'));
  await t('GET /api/payments/{id}/receipt', 'Pago inexistente → 404', 404, 'GET', `/api/payments/${NOID}/receipt`, tC1);
  const hist = await t('GET /api/clients/{id}/history', 'Historial del cliente → 200', 200, 'GET', `/api/clients/${client.clientId}/history`, tC1);
  check('GET /api/clients/{id}/history', 'Historial con contratos y pagos, del más reciente al más antiguo',
    hist.body?.items?.length > 0 && hist.body.items.every((e, i, a) => i === 0 || a[i - 1].occurredAt >= e.occurredAt), JSON.stringify(hist.body?.items?.map((e) => e.kind)));
  await t('GET /api/clients/{id}/history', 'Cliente inexistente → 404', 404, 'GET', `/api/clients/${NOID}/history`, tC1);
  const sum = await t('GET /api/cashes/session/summary', 'Arqueo previo con la caja abierta → 200', 200, 'GET', '/api/cashes/session/summary', tC1);
  check('GET /api/cashes/session/summary', 'Arqueo previo: efectivo esperado numérico', typeof sum.body?.expectedCash === 'number', JSON.stringify(sum.body));
  await t('GET /api/cashes/session/summary', 'Cajero sin caja abierta → 4xx (no 5xx)', [404, 409, 400], 'GET', '/api/cashes/session/summary', tC3);
  const list = await t('GET /api/cash-sessions', 'Sesiones de caja de hoy → 200', 200, 'GET', `/api/cash-sessions?from=${today}&to=${today}`, adminT);
  check('GET /api/cash-sessions', 'Incluye la sesión abierta de la caja A', list.body?.items?.some((x) => x.cashId === cashA.cashId), JSON.stringify(list.body?.totalCount));
  const sid = list.body?.items?.[0]?.cashSessionId;
  if (sid) await t('GET /api/cash-sessions/{id}', 'Detalle de una sesión → 200', 200, 'GET', `/api/cash-sessions/${sid}`, tM1);
  await t('GET /api/cash-sessions', 'Rango invertido → 400', 400, 'GET', `/api/cash-sessions?from=${today}&to=2000-01-01`, adminT);
  const di = await t('GET /api/reports/daily-income', 'Ingresos del día → 200', 200, 'GET', `/api/reports/daily-income?date=${today}`, tM1);
  check('GET /api/reports/daily-income', 'Ingresos del día: total numérico', typeof di.body?.total === 'number', JSON.stringify(di.body)?.slice(0, 200));
  for (const [kind, fmt, type] of [['payments', 'csv', 'text/csv'], ['turns', 'xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']]) {
    const ep = `GET /api/reports/${kind}`;
    const r = await fetch(`${API}/api/reports/${kind}?from=${today}&to=${today}&format=${fmt}`, { headers: { Authorization: `Bearer ${adminT}` } });
    const bytes = Buffer.from(await r.arrayBuffer());
    record(ep, `Exportar ${fmt.toUpperCase()} de hoy → 200`, 200, r.status);
    check(ep, `Tipo ${type} y contenido no vacío`, (r.headers.get('content-type') ?? '').startsWith(type) && bytes.length > 0, r.headers.get('content-type'));
    await t(ep, 'Rango mayor de 93 días → 400', 400, 'GET', `/api/reports/${kind}?from=2020-01-01&to=${today}&format=${fmt}`, adminT);
    await t(ep, 'Formato no soportado → 400', 400, 'GET', `/api/reports/${kind}?from=${today}&to=${today}&format=pdf`, adminT);
  }
  const acts = await t('GET /api/audit/actions', 'Catálogo de acciones auditadas → 200', 200, 'GET', '/api/audit/actions', adminT);
  check('GET /api/audit/actions', 'Incluye report.export y payment.receipt', ['report.export', 'payment.receipt'].every((a) => acts.body?.includes(a)), JSON.stringify(acts.body));
  const au = await t('GET /api/audit', 'Auditoría de la exportación → 200', 200, 'GET', '/api/audit?action=report.export', adminT);
  check('GET /api/audit', 'La exportación quedó auditada', au.body?.items?.some((x) => x.action === 'report.export'), JSON.stringify(au.body?.totalCount));
}

// =================================================================== 13. CAJA EXCLUSIVA: el segundo cajero no opera mientras el primero tiene la caja
section = '13 Exclusividad de caja';
{
  const eat = globalThis.eatTurn;
  await t('POST /api/turns/{id}/call', 'Cajero 2 (asignado a la misma caja) intenta llamar mientras cajero 1 la opera → 409', 409, 'POST', `/api/turns/${eat.turnId}/call`, tC2);
  await t('POST /api/payments', 'Cajero 2 intenta registrar pago en la caja ocupada → 409', 409, 'POST', '/api/payments', tC2, { turnId: eat.turnId, contractId: globalThis.k3.contractId });
  // Un gestor no debe anular un turno que un cajero está atendiendo (la caja es del cajero)
  const mc = await t('POST /api/turns/{id}/cancel', 'Gestor intenta anular un turno EN ATENCIÓN por un cajero → 400', 400, 'POST', `/api/turns/${eat.turnId}/cancel`, tM1);
  if (mc.status !== 200) await t('POST /api/turns/{id}/finish', 'Cajero 1 finaliza su turno → 200', 200, 'POST', `/api/turns/${eat.turnId}/finish`, tC1);
  // Aperturas simultáneas por ambos cajeros tras liberar
  await ok('POST', `/api/cashes/${cashA.cashId}/close`, tC1, CLOSE_COUNT);
  const op = await Promise.all([...Array(4)].flatMap(() => [call('POST', `/api/cashes/${cashA.cashId}/open`, tC1), call('POST', `/api/cashes/${cashA.cashId}/open`, tC2)]));
  const owners = new Set(op.filter((x) => x.status === 200).map((x) => x.body.userId));
  check('POST /api/cashes/{id}/open', 'Concurrencia: 8 aperturas simultáneas de 2 cajeros → un único dueño; el otro recibe 409',
    owners.size === 1 && op.every((x) => [200, 409].includes(x.status)), `dueños=${[...owners]}; ${op.map((x) => x.status).join(',')}`);
  check('POST /api/cashes/{id}/open', 'BD: una sola sesión abierta para la caja', sqlInt(`SELECT COUNT(*) FROM cashsession WHERE cash_cashid=${cashA.cashId} AND enddate IS NULL`) === 1);
  const ownerToken = owners.has(c1.userId) ? tC1 : tC2;
  await ok('POST', `/api/cashes/${cashA.cashId}/close`, ownerToken, CLOSE_COUNT);
  await ok('POST', `/api/cashes/${cashA.cashId}/open`, tC1);
}

// =================================================================== 14. MENÚ DINÁMICO, BIENVENIDA Y DASHBOARD
section = '14 Menú, bienvenida y dashboard';
{
  for (const [label, tok, rol] of [['Administrador', adminT, 'ADMINISTRADOR'], ['Gestor', tM1, 'GESTOR'], ['Cajero', tC1, 'CAJERO']]) {
    const r = await t('GET /api/menu', `Menú del ${label} → 200`, 200, 'GET', '/api/menu', tok);
    const db = sql(`SELECT m.route FROM rolmenu rm JOIN menu m ON m.menuid=rm.menu_menuid JOIN rol r ON r.rolid=rm.rol_rolid WHERE r.rolname='${rol}' AND m.active=1 ORDER BY m.menuorder`).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    check('GET /api/menu', `Menú del ${label} = filas de rolmenu en BD (${db.length} opciones, mismo orden)`, JSON.stringify(r.body.map((x) => x.route)) === JSON.stringify(db), r.body.map((x) => x.route).join(','));
  }
  const routes = async (tok) => (await ok('GET', '/api/menu', tok)).map((x) => x.route);
  const [ra, rm, rc] = [await routes(adminT), await routes(tM1), await routes(tC1)];
  check('GET /api/menu', 'Dashboard solo en el menú del administrador', ra.some((x) => /dashboard/.test(x)) && !rm.some((x) => /dashboard/.test(x)) && !rc.some((x) => /dashboard/.test(x)));
  check('GET /api/menu', 'Procesos de caja y clientes solo en el menú del cajero', rc.some((x) => /cashier/.test(x)) && !ra.some((x) => /cashier/.test(x)) && !rm.some((x) => /cashier/.test(x)));
  // Cambio en BD → cambio inmediato del menú (se carga desde BD)
  const someMenu = sqlInt("SELECT TOP 1 m.menuid FROM rolmenu rm JOIN menu m ON m.menuid=rm.menu_menuid JOIN rol r ON r.rolid=rm.rol_rolid WHERE r.rolname='CAJERO' ORDER BY m.menuorder DESC");
  sql(`UPDATE menu SET active=0 WHERE menuid=${someMenu}`);
  const after = await routes(tC1);
  sql(`UPDATE menu SET active=1 WHERE menuid=${someMenu}`);
  check('GET /api/menu', 'Desactivar una opción en BD la retira del menú sin redeploy', after.length === rc.length - 1, `${rc.length} → ${after.length}`);
  // Bienvenida
  const hs = 'GET /api/home/summary';
  const hc = await t(hs, 'Bienvenida cajero → 200', 200, 'GET', '/api/home/summary', tC1);
  const hm = await t(hs, 'Bienvenida gestor → 200', 200, 'GET', '/api/home/summary', tM1);
  const ha = await t(hs, 'Bienvenida admin → 200', 200, 'GET', '/api/home/summary', adminT);
  const dbAll = sqlInt("SELECT COUNT(*) FROM turn WHERE isdeleted=0 AND attentionstatus_statusid='ATE' AND CAST(SWITCHOFFSET(CAST(attendedat AS datetimeoffset), '-05:00') AS date) = CAST(SWITCHOFFSET(SYSDATETIMEOFFSET(), '-05:00') AS date)");
  const dbMgr = sqlInt(`SELECT COUNT(*) FROM turn WHERE isdeleted=0 AND attentionstatus_statusid='ATE' AND usergestorid=${m1.userId} AND CAST(SWITCHOFFSET(CAST(attendedat AS datetimeoffset), '-05:00') AS date) = CAST(SWITCHOFFSET(SYSDATETIMEOFFSET(), '-05:00') AS date)`);
  const dbCash = sqlInt(`SELECT COUNT(*) FROM turn WHERE isdeleted=0 AND attentionstatus_statusid='ATE' AND usercashierid=${c1.userId} AND CAST(SWITCHOFFSET(CAST(attendedat AS datetimeoffset), '-05:00') AS date) = CAST(SWITCHOFFSET(SYSDATETIMEOFFSET(), '-05:00') AS date)`);
  check(hs, 'Cajero: turnos atendidos hoy por él = BD', hc.body.turnsAttendedToday === dbCash && dbCash >= 1, `api=${hc.body.turnsAttendedToday} bd=${dbCash}`);
  check(hs, 'Gestor: turnos asignados por él y atendidos hoy = BD', hm.body.turnsAttendedToday === dbMgr, `api=${hm.body.turnsAttendedToday} bd=${dbMgr}`);
  check(hs, 'Admin: total de turnos atendidos hoy = BD', ha.body.turnsAttendedToday === dbAll && dbAll >= dbMgr, `api=${ha.body.turnsAttendedToday} bd=${dbAll}`);
  check(hs, 'Bienvenida incluye los datos del usuario', hc.body.user?.username === c1.username && ha.body.user?.rolName === 'ADMINISTRADOR');
  check(hs, 'Gestor: muestra sus usuarios pendientes de aprobación', Array.isArray(hm.body.pendingApprovals) && hm.body.pendingApprovals.every((u) => u.userCreate === m1.userId && u.statusId === 'PEN'));
  check(hs, 'Cajero: no recibe pendientes; recibe sus cajas', hc.body.pendingApprovals.length === 0 && hc.body.assignedCashes.length > 0);
  // Dashboard
  const du = await t('GET /api/dashboard/users', 'Indicadores de usuarios → 200', 200, 'GET', '/api/dashboard/users', adminT);
  const n = (q) => sqlInt(q);
  check('GET /api/dashboard/users', 'Bloqueados = BD', du.body.blocked === n("SELECT COUNT(*) FROM [user] WHERE isdeleted=0 AND userstatus_statusid='BLO'"), `api=${du.body.blocked}`);
  check('GET /api/dashboard/users', 'Pendientes = BD', du.body.pending === n("SELECT COUNT(*) FROM [user] WHERE isdeleted=0 AND userstatus_statusid='PEN'"), `api=${du.body.pending}`);
  check('GET /api/dashboard/users', 'Inactivos = BD', du.body.inactive === n("SELECT COUNT(*) FROM [user] WHERE isdeleted=0 AND userstatus_statusid='INA'"), `api=${du.body.inactive}`);
  check('GET /api/dashboard/users', 'Eliminados = BD', du.body.deleted === n('SELECT COUNT(*) FROM [user] WHERE isdeleted=1'), `api=${du.body.deleted}`);
  check('GET /api/dashboard/users', 'Total = BD (no eliminados)', du.body.totalUsers === n('SELECT COUNT(*) FROM [user] WHERE isdeleted=0'), `api=${du.body.totalUsers}`);
  check('GET /api/dashboard/users', 'Sesión activa + sin sesión = activos', du.body.activeSessions + du.body.withoutSession === du.body.active);
  const dop = '/api/dashboard/operations';
  const today = businessToday();
  const o = await t('GET /api/dashboard/operations', 'Indicadores de operación con filtro de fechas → 200', 200, 'GET', `${dop}?from=2025-01-01&to=2030-12-31`, adminT);
  const ca = o.body.cashes.find((x) => x.cashId === cashA.cashId);
  check('GET /api/dashboard/operations', 'Caja A: turnos creados = BD (sin eliminados)', ca?.turnsCreated === n(`SELECT COUNT(*) FROM turn WHERE cash_cashid=${cashA.cashId} AND isdeleted=0`), `api=${ca?.turnsCreated}`);
  const cc1 = o.body.cashiers.find((x) => x.userId === c1.userId);
  check('GET /api/dashboard/operations', 'Cajero 1: pagos e importe = BD (excluye anulados)',
    cc1?.payments === n(`SELECT COUNT(*) FROM payments WHERE usercashierid=${c1.userId} AND isdeleted=0`), `api=${cc1?.payments}/${cc1?.paymentsAmount}`);
  check('GET /api/dashboard/operations', 'Cajas eliminadas no aparecen en el dashboard',
    o.body.cashes.length === n('SELECT COUNT(*) FROM cash WHERE isdeleted=0'), `api=${o.body.cashes.length} bd=${n('SELECT COUNT(*) FROM cash WHERE isdeleted=0')}`);
  check('GET /api/dashboard/operations', 'Cajeros eliminados no aparecen en el dashboard',
    o.body.cashiers.length === n('SELECT COUNT(*) FROM [user] WHERE rol_rolid=3 AND isdeleted=0'), `api=${o.body.cashiers.length}`);
  check('GET /api/dashboard/operations', 'Importe total de pagos = BD sin anulados',
    Math.abs(o.body.cashiers.reduce((a, c) => a + c.paymentsAmount, 0) - Number(sql('SELECT CAST(ISNULL(SUM(amount),0) AS varchar) FROM payments WHERE isdeleted=0'))) < 0.001,
    `api=${o.body.cashiers.reduce((a, c) => a + c.paymentsAmount, 0)} bd=${sql('SELECT CAST(ISNULL(SUM(amount),0) AS varchar) FROM payments WHERE isdeleted=0')}`);
  check('GET /api/dashboard/operations', 'Gestor 1: turnos asignados = BD (sin eliminados)', o.body.managers.find((x) => x.userId === m1.userId)?.turnsAssigned === n(`SELECT COUNT(*) FROM turn WHERE usergestorid=${m1.userId} AND isdeleted=0`));
  check('GET /api/dashboard/operations', 'Gestor 1: usuarios creados = BD (incluye rechazados)', o.body.managers.find((x) => x.userId === m1.userId)?.usersCreated === n(`SELECT COUNT(*) FROM [user] WHERE usercreate=${m1.userId}`),
    `api=${o.body.managers.find((x) => x.userId === m1.userId)?.usersCreated}`);
  const empty = await t('GET /api/dashboard/operations', 'Rango futuro sin datos → 200 con ceros', 200, 'GET', `${dop}?from=2030-01-01&to=2030-01-31`, adminT);
  check('GET /api/dashboard/operations', 'Rango sin datos: todos los contadores de turnos en 0', empty.body.cashes.every((x) => x.turnsCreated === 0));
  await t('GET /api/dashboard/operations', 'Sin filtros (últimos 30 días) → 200', 200, 'GET', dop, adminT);
  await t('GET /api/dashboard/operations', 'Desde > hasta → 400', 400, 'GET', `${dop}?from=2026-12-31&to=2026-01-01`, adminT);
  await t('GET /api/dashboard/operations', 'Fecha con formato inválido → 400', 400, 'GET', `${dop}?from=31-12-2026`, adminT);
  await t('GET /api/dashboard/operations', `Solo "hasta" (${today}) → 200`, 200, 'GET', `${dop}?to=${today}`, adminT);
}

// =================================================================== 15. INTEGRIDAD GLOBAL EN BD
section = '15 Integridad de datos (SQL Server)';
{
  const k = 'BD';
  check(k, 'Ninguna caja con más de 2 cajeros asignados', sqlInt('SELECT COUNT(*) FROM (SELECT cash_cashid FROM usercash GROUP BY cash_cashid HAVING COUNT(*)>2) x') === 0);
  check(k, 'Solo cajeros en usercash', sqlInt('SELECT COUNT(*) FROM usercash uc JOIN [user] u ON u.userid=uc.user_userid WHERE u.rol_rolid<>3') === 0);
  check(k, 'Ninguna caja con más de una sesión abierta', sqlInt('SELECT COUNT(*) FROM (SELECT cash_cashid FROM cashsession WHERE enddate IS NULL GROUP BY cash_cashid HAVING COUNT(*)>1) x') === 0);
  check(k, 'Ningún cajero con más de una caja abierta', sqlInt('SELECT COUNT(*) FROM (SELECT user_userid FROM cashsession WHERE enddate IS NULL GROUP BY user_userid HAVING COUNT(*)>1) x') === 0);
  check(k, 'Ningún usuario con más de una sesión de login activa', sqlInt('SELECT COUNT(*) FROM (SELECT user_userid FROM usersession WHERE active=1 GROUP BY user_userid HAVING COUNT(*)>1) x') === 0,
    sql('SELECT CAST(COUNT(*) AS varchar) FROM (SELECT user_userid FROM usersession WHERE active=1 GROUP BY user_userid HAVING COUNT(*)>1) x'));
  check(k, 'Códigos de turno con formato XX0000 (CHECK) y únicos por día', sqlInt("SELECT COUNT(*) FROM turn WHERE description COLLATE Latin1_General_BIN NOT LIKE '[A-Z][A-Z][0-9][0-9][0-9][0-9]'") === 0 &&
    sqlInt('SELECT COUNT(*) FROM (SELECT description, turndate FROM turn GROUP BY description, turndate HAVING COUNT(*)>1) x') === 0);
  check(k, 'Prefijo del turno = tipo de atención', sqlInt('SELECT COUNT(*) FROM turn WHERE LEFT(description,2) <> attentiontype_attentiontypeid') === 0);
  check(k, 'Ningún cajero con más de un turno EAT', sqlInt("SELECT COUNT(*) FROM (SELECT usercashierid FROM turn WHERE attentionstatus_statusid='EAT' GROUP BY usercashierid HAVING COUNT(*)>1) x") === 0);
  check(k, 'Todo contrato REN tiene un antecesor SUS con la misma fecha fin',
    sqlInt("SELECT COUNT(*) FROM contract n LEFT JOIN contract o ON o.contractid=n.previouscontractid WHERE n.statuscontract_statusid='REN' AND (o.contractid IS NULL OR o.statuscontract_statusid NOT IN ('SUS','CAN') OR o.enddate<>n.enddate)") === 0);
  check(k, 'Ningún contrato SUS sin sucesor', sqlInt("SELECT COUNT(*) FROM contract o WHERE o.statuscontract_statusid='SUS' AND NOT EXISTS (SELECT 1 FROM contract n WHERE n.previouscontractid=o.contractid)") === 0);
  check(k, 'Identificaciones de cliente únicas (incluye eliminados)', sqlInt('SELECT COUNT(*) FROM (SELECT identification FROM client GROUP BY identification HAVING COUNT(*)>1) x') === 0);
  check(k, 'Usernames únicos (incluye eliminados)', sqlInt('SELECT COUNT(*) FROM (SELECT username FROM [user] GROUP BY username HAVING COUNT(*)>1) x') === 0);
  check(k, 'Todos los pagos con monto > 0', sqlInt('SELECT COUNT(*) FROM payments WHERE amount <= 0') === 0, sql('SELECT CAST(COUNT(*) AS varchar) FROM payments WHERE amount <= 0'));
  check(k, 'Todos los precios de servicio > 0', sqlInt('SELECT COUNT(*) FROM service WHERE price <= 0') === 0, sql('SELECT CAST(COUNT(*) AS varchar) FROM service WHERE price <= 0'));
  check(k, 'Cada pago tiene su atención PS en un turno', sqlInt("SELECT COUNT(*) FROM payments p WHERE NOT EXISTS (SELECT 1 FROM attention a WHERE a.client_clientid=p.client_clientid AND a.attentiontype_attentiontypeid='PS')") === 0);
  check(k, 'Contraseñas almacenadas como hash BCrypt (o «!»: usuario cargado en lote que aún no la establece)',
    sqlInt("SELECT COUNT(*) FROM [user] WHERE password NOT LIKE '$2%' AND password <> '!'") === 0);
  check(k, 'Tokens de recuperación guardados como hash SHA-256 (64 hex)', sqlInt("SELECT COUNT(*) FROM passwordreset WHERE LEN(tokenhash)<>64") === 0);
  check(k, 'Los 4 SP y la función existen', sqlInt("SELECT COUNT(*) FROM sys.objects WHERE name IN ('sp_assign_user_cash','sp_open_cash_session','sp_create_turn','sp_change_contract_service','fn_turns_attended')") === 5);
}

// =================================================================== 16. PERSISTENCIA TRAS REINICIO
section = '16 Persistencia tras reinicio de la API';
if (!process.env.SKIP_RESTART) {
  execFileSync('docker', ['restart', API_CONTAINER]);
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`${API}/health`)).status === 200) break; } catch { /* reiniciando */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  await t('GET /api/clients/{id}', 'Tras reiniciar la API: el cliente sigue existiendo → 200', 200, 'GET', `/api/clients/${client.clientId}`, tC1);
  await t('GET /api/auth/me', 'Tras reiniciar la API: el JWT sigue válido (sesión persistida en BD) → 200', 200, 'GET', '/api/auth/me', tC1);
  await t('GET /api/cashes/session', 'Tras reiniciar la API: la sesión de caja persiste → 200', 200, 'GET', '/api/cashes/session', tC1);
  await t('GET /api/contracts/{id}', 'Tras reiniciar la API: contrato cancelado persiste → 200', 200, 'GET', `/api/contracts/${renContract.contractId}`, tC1)
    .then((r) => check('GET /api/contracts/{id}', 'Tras reiniciar: estado CAN intacto', r.body?.statusId === 'CAN'));
  await t('GET /api/auth/me', 'Tras reiniciar: un JWT revocado sigue revocado → 401', 401, 'GET', '/api/auth/me', globalThis.revokedToken);
}
// Cierre: dejar la caja libre
await call('POST', `/api/cashes/${cashA.cashId}/close`, tC1, CLOSE_COUNT);

// =================================================================== 17. RESPUESTAS 5xx
section = '17 Errores no controlados';
check('Global', `Ninguna respuesta 5xx en toda la batería (${unexpected500.length})`, unexpected500.length === 0, JSON.stringify(unexpected500).slice(0, 600));

// =================================================================== RESUMEN
const passed = results.filter((r) => r.pass).length;
const failed = results.filter((r) => !r.pass);
const byEndpoint = {};
for (const r of results) {
  if (!r.endpoint.match(/^(GET|POST|PUT|PATCH|DELETE) /)) continue;
  byEndpoint[r.endpoint] ??= { total: 0, pass: 0 };
  byEndpoint[r.endpoint].total++;
  if (r.pass) byEndpoint[r.endpoint].pass++;
}
const uncovered = swaggerKeys.filter((k) => !byEndpoint[k]);
// OUT permite guardar el resultado fuera de audit/evidence (que conserva la evidencia de la versión 1).
const OUT = process.env.OUT ?? join(HERE, 'evidence', 'endpoint-audit-results.json');
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify({
  run: RUN, api: API, date: new Date().toISOString(), total: results.length, passed, failed: failed.length,
  swaggerEndpoints: swaggerKeys.length, coveredEndpoints: swaggerKeys.length - uncovered.length, uncovered, byEndpoint, unexpected500, results,
}, null, 2));
console.log('\n================ RESUMEN ================');
console.log(`Verificaciones: ${results.length} · OK: ${passed} · FALLAS: ${failed.length}`);
console.log(`Endpoints Swagger: ${swaggerKeys.length} · cubiertos: ${swaggerKeys.length - uncovered.length}${uncovered.length ? ' · sin cubrir: ' + uncovered.join(', ') : ''}`);
for (const f of failed) console.log(`FALLA [${f.section}] ${f.endpoint} — ${f.scenario} (esperado ${f.expected}, obtenido ${f.got})${f.detail ? ' · ' + f.detail : ''}`);
process.exit(failed.length ? 1 : 0);
