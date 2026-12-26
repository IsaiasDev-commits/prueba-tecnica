// Medición de endpoints de lectura (fase 6). Cada endpoint se mide por separado: VUS usuarios virtuales durante
// DURATION, uno tras otro, con la misma API y los mismos datos (docs/evidence/phase6/seed-volume.sql).
//
//   docker run --rm --network swagnet -v <esta carpeta>:/scripts -e API=http://ic-bench-api:8080 -e LABEL=before -e ADMIN=u:c -e CASHIER=u:c \
//     grafana/k6:0.57.0 run /scripts/endpoints.js
//
// Variables: API, LABEL (nombre del archivo de resultados), VUS (4), DURATION (15s), PAGED (1 = añade page/pageSize
// donde el contrato paginado lo admite), CLIENT_ID (150000).
import http from 'k6/http';
import { check } from 'k6';
import { Trend, Rate, Counter } from 'k6/metrics';

const API = __ENV.API || 'http://ic-bench-api:8080';
const VUS = Number(__ENV.VUS || 4);
const DURATION = __ENV.DURATION || '15s';
const CLIENT = __ENV.CLIENT_ID || '150000';
const today = new Date().toISOString().slice(0, 10);
const page = __ENV.PAGED === '1' ? 'page=1&pageSize=20' : '';
const q = (path, extra = '') => {
  const parts = [extra, page].filter(Boolean).join('&');
  return parts ? `${path}${path.includes('?') ? '&' : '?'}${parts}` : path;
};

// [nombre, rol, ruta]. La ruta de los listados recibe la paginación si PAGED=1.
const ENDPOINTS = [
  ['auth_me', 'admin', '/api/auth/me'],
  ['clients_all', 'admin', q('/api/clients')],
  ['clients_search_name', 'admin', q('/api/clients', 'search=Mora')],
  ['clients_search_ident', 'admin', q('/api/clients', 'search=2000050000')],
  ['users_all', 'admin', q('/api/users')],
  ['contracts_all', 'admin', q('/api/contracts')],
  ['contracts_client', 'admin', q('/api/contracts', `clientId=${CLIENT}`)],
  ['payments_all', 'admin', q('/api/payments')],
  ['payments_client', 'admin', q('/api/payments', `clientId=${CLIENT}`)],
  ['attentions_all', 'admin', q('/api/attentions')],
  ['attentions_client', 'admin', q('/api/attentions', `clientId=${CLIENT}`)],
  ['turns_all', 'admin', q('/api/turns')],
  ['turns_today_cashier', 'cashier', q('/api/turns', `date=${today}`)],
  ['cashes', 'admin', '/api/cashes'],
  ['dashboard_operations', 'admin', '/api/dashboard/operations'],
  ['home_summary_cashier', 'cashier', '/api/home/summary'],
];

const trends = {}, failures = {}, bytes = {};
for (const [name] of ENDPOINTS) {
  trends[name] = new Trend(`t_${name}`, true);
  failures[name] = new Rate(`f_${name}`);
  bytes[name] = new Counter(`b_${name}`);
}

const seconds = parseInt(DURATION, 10);
export const options = {
  scenarios: Object.fromEntries(ENDPOINTS.map(([name], i) => [name, {
    executor: 'constant-vus', vus: VUS, duration: DURATION, startTime: `${i * (seconds + 2)}s`, gracefulStop: '60s',
    exec: 'hit', env: { EP: String(i) },
  }])),
  summaryTrendStats: ['avg', 'med', 'p(95)', 'max', 'count'],
  // Submétricas visibles en el resumen.
  thresholds: Object.fromEntries(ENDPOINTS.flatMap(([name]) => [[`t_${name}`, ['max>=0']], [`f_${name}`, ['rate>=0']], [`b_${name}`, ['count>=0']]])),
};

function login(username, password) {
  const r = http.post(`${API}/api/auth/login`, JSON.stringify({ username, password }), { headers: { 'Content-Type': 'application/json' } });
  if (r.status !== 200) throw new Error(`login ${username}: ${r.status} ${r.body}`);
  return r.json('token');
}

export function setup() {
  // Credenciales del entorno de medición, por variables: ADMIN=usuario:clave, CASHIER=usuario:clave (cajero asignado a
  // las cajas 1 y 2 por seed-volume.sql). No se guardan en el repositorio.
  const [au, ap] = (__ENV.ADMIN || 'admin2025:').split(':');
  const [cu, cp] = (__ENV.CASHIER || 'cajeroperf1:').split(':');
  return { admin: login(au, ap), cashier: login(cu, cp) };
}

export function hit(tokens) {
  const [name, role, path] = ENDPOINTS[Number(__ENV.EP)];
  const r = http.get(`${API}${path}`, { headers: { Authorization: `Bearer ${tokens[role]}` }, timeout: '120s', tags: { ep: name } });
  const ok = check(r, { '200': (x) => x.status === 200 });
  trends[name].add(r.timings.duration);
  failures[name].add(!ok);
  bytes[name].add(r.body ? r.body.length : 0);
}

export function handleSummary(data) {
  const rows = ENDPOINTS.map(([name, role, path]) => {
    const t = data.metrics[`t_${name}`]?.values ?? {};
    const f = data.metrics[`f_${name}`]?.values ?? {};
    const b = data.metrics[`b_${name}`]?.values ?? {};
    return { endpoint: name, role, path, requests: t.count ?? 0, avgMs: round(t.avg), p50Ms: round(t.med), p95Ms: round(t['p(95)']),
      maxMs: round(t.max), errorRate: round(f.rate, 4), avgBytes: t.count ? Math.round((b.count ?? 0) / t.count) : 0 };
  });
  const label = __ENV.LABEL || 'run';
  const table = ['endpoint | req | p50 ms | p95 ms | max ms | error | bytes/resp',
    ...rows.map((r) => `${r.endpoint} | ${r.requests} | ${r.p50Ms} | ${r.p95Ms} | ${r.maxMs} | ${r.errorRate} | ${r.avgBytes}`)].join('\n');
  return { [`/scripts/${label}.json`]: JSON.stringify({ label, vus: VUS, duration: DURATION, rows }, null, 2), stdout: table + '\n' };
}

const round = (v, d = 1) => (v === undefined || v === null ? null : Math.round(v * 10 ** d) / 10 ** d);
