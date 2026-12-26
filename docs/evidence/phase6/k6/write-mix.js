// Carga concurrente de escritura (fase 6, C4): ¿aparecen interbloqueos (SQL 1205) en el flujo real de caja?
//
// CASHIERS cajeros, cada uno con su caja abierta, repiten el ciclo completo de un turno mientras READERS usuarios
// consultan el dashboard y los listados. El gestor crea los turnos. Sobre la base Perf (seed-volume.sql).
//
//   docker run --rm --network swagnet -v <esta carpeta>:/scripts -e API=http://ic-bench-api:8080 \
//     -e ADMIN_PASSWORD=... grafana/k6:0.57.0 run /scripts/write-mix.js
//
// Variables: API, ADMIN_USER (admin2025), ADMIN_PASSWORD, CASHIERS (6), READERS (2), DURATION (60s), LABEL.
import http from 'k6/http';
import { check } from 'k6';
import { Counter, Trend } from 'k6/metrics';
import exec from 'k6/execution';

const API = __ENV.API || 'http://ic-bench-api:8080';
const CASHIERS = Number(__ENV.CASHIERS || 6);
const READERS = Number(__ENV.READERS || 2);
const DURATION = __ENV.DURATION || '60s';
const RUN = String(Date.now()).slice(-5);
const PASSWORD = 'Carga2026Xy';

const status = new Counter('status_codes');
const serverErrors = new Counter('server_errors');
const cycle = new Trend('cycle_ms', true);

export const options = {
  // Un solo escenario: los VU 1..CASHIERS son cajeros (uno por caja) y el resto lectores. Con dos escenarios k6
  // intercala los id de VU y dos VU podían compartir cajero (write-mix-6-shared-cashier.json).
  scenarios: { mix: { executor: 'constant-vus', vus: CASHIERS + READERS, duration: DURATION, exec: 'run' } },
  setupTimeout: '120s',
  // k6 solo resume las submétricas con umbral: uno neutro por operación y código para poder contarlas.
  thresholds: Object.fromEntries(
    ['turn_create', 'turn_call', 'contract_create', 'payment', 'attention', 'turn_finish', 'dashboard', 'turns_today', 'payments_page']
      .flatMap(op => [200, 201, 400, 401, 403, 404, 409, 500, 503].map(code => [`status_codes{code:${code},op:${op}}`, ['count>=0']]))),
};

const json = { headers: { 'Content-Type': 'application/json' } };
const auth = (token, extra = {}) => ({ headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...extra } });

function track(res, name) {
  status.add(1, { code: String(res.status), op: name });
  if (res.status >= 500) serverErrors.add(1, { op: name, body: String(res.body).slice(0, 200) });
  return res;
}

function must(res, name) {
  if (res.status >= 300) throw new Error(`${name} → ${res.status} ${res.body}`);
  return res.json();
}

const login = (u, p) => must(http.post(`${API}/api/auth/login`, JSON.stringify({ username: u, password: p }), json), `login ${u}`).token;

export function setup() {
  const admin = login(__ENV.ADMIN_USER || 'admin2025', __ENV.ADMIN_PASSWORD);
  const mkUser = (username, rolId) => must(http.post(`${API}/api/users`, JSON.stringify(
    { username, fullName: `Carga ${username}`, email: `${username}@carga.local`, password: PASSWORD, rolId }), auth(admin)), username);
  const manager = mkUser(`gcarga${RUN}`, 2);
  const managerToken = login(manager.username, PASSWORD);
  const cashiers = [];
  for (let i = 0; i < CASHIERS; i++) {
    const user = mkUser(`ccarga${RUN}x${i}`, 3);
    const cash = must(http.post(`${API}/api/cashes`, JSON.stringify({ cashDescription: `Carga ${RUN}-${i}`, active: true }), auth(managerToken)), 'cash');
    must(http.post(`${API}/api/cashes/${cash.cashId}/users`, JSON.stringify({ userId: user.userId }), auth(managerToken)), 'assign');
    const token = login(user.username, PASSWORD);
    must(http.post(`${API}/api/cashes/${cash.cashId}/open`, null, auth(token)), 'open');
    cashiers.push({ token, cashId: cash.cashId });
  }
  return { admin, managerToken, cashiers };
}

export function run(data) {
  if (exec.vu.idInTest <= CASHIERS) cashier(data, data.cashiers[exec.vu.idInTest - 1]);
  else reader(data);
}

function cashier(data, me) {
  const started = Date.now();
  const turn = track(http.post(`${API}/api/turns`, JSON.stringify({ cashId: me.cashId, attentionTypeId: 'AC' }), auth(data.managerToken)), 'turn_create');
  if (turn.status !== 201) return;
  const turnId = turn.json().turnId;
  if (track(http.post(`${API}/api/turns/${turnId}/call`, null, auth(me.token)), 'turn_call').status !== 200) return;
  const clientId = 100001 + Math.floor(Math.random() * 100000);
  const contract = track(http.post(`${API}/api/contracts`, JSON.stringify(
    { turnId, clientId, serviceId: 1 + Math.floor(Math.random() * 4), methodPaymentId: 1 + Math.floor(Math.random() * 4), termMonths: 12 }),
    auth(me.token)), 'contract_create');
  if (contract.status === 201) {
    const body = JSON.stringify({ turnId, contractId: contract.json().contractId, amount: null, methodPaymentId: null, reference: 'carga' });
    track(http.post(`${API}/api/payments`, body, auth(me.token, { 'Idempotency-Key': `k6-${RUN}-${exec.vu.idInTest}-${exec.vu.iterationInScenario}` })), 'payment');
  }
  track(http.post(`${API}/api/attentions`, JSON.stringify({ turnId, clientId, detail: 'Consulta' }), auth(me.token)), 'attention');
  const done = track(http.post(`${API}/api/turns/${turnId}/finish`, null, auth(me.token)), 'turn_finish');
  check(done, { 'turno finalizado': r => r.status === 200 });
  cycle.add(Date.now() - started);
}

function reader(data) {
  const today = new Date().toISOString().slice(0, 10);
  track(http.get(`${API}/api/dashboard/operations`, auth(data.admin)), 'dashboard');
  track(http.get(`${API}/api/turns?date=${today}`, auth(data.admin)), 'turns_today');
  track(http.get(`${API}/api/payments`, auth(data.admin)), 'payments_page');
}

export function handleSummary(data) {
  const byCode = {};
  for (const [k, v] of Object.entries(data.metrics)) {
    const m = k.match(/^status_codes\{code:(\d+),op:([a-z_]+)\}$/);
    if (m && v.values.count > 0) byCode[`${m[2]} ${m[1]}`] = v.values.count;
  }
  const summary = {
    label: __ENV.LABEL || 'write-mix', cashiers: CASHIERS, readers: READERS, duration: DURATION,
    cycleP50Ms: data.metrics.cycle_ms ? Math.round(data.metrics.cycle_ms.values.med) : null,
    cycleP95Ms: data.metrics.cycle_ms ? Math.round(data.metrics.cycle_ms.values['p(95)']) : null,
    serverErrors: data.metrics.server_errors ? data.metrics.server_errors.values.count : 0,
    statuses: byCode,
  };
  return { [`/scripts/${summary.label}.json`]: JSON.stringify(summary, null, 2), stdout: JSON.stringify(summary, null, 2) + '\n' };
}
