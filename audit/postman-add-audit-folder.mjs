// Añade a la colección Postman el folder "15 Auditoría de endpoints" (regresión de los defectos corregidos).
import { readFileSync, writeFileSync } from 'node:fs';

const path = process.argv[2];
const c = JSON.parse(readFileSync(path, 'utf8'));
const NAME = '15 Auditoría de endpoints: regresión de defectos corregidos';
c.item = c.item.filter((i) => i.name !== NAME);

const url = (p) => {
  const [pathPart, query] = p.split('?');
  const u = { raw: `{{baseUrl}}${p}`, host: ['{{baseUrl}}'], path: pathPart.split('/').filter(Boolean) };
  if (query) u.query = query.split('&').map((kv) => { const [key, value] = kv.split('='); return { key, value }; });
  return u;
};
const req = (name, method, p, { token, body, form, tests }) => {
  const header = [];
  if (token) header.push({ key: 'Authorization', value: `Bearer {{${token}}}` });
  const r = { method, header, url: url(p) };
  if (body !== undefined) {
    header.push({ key: 'Content-Type', value: 'application/json' });
    r.body = { mode: 'raw', raw: JSON.stringify(body, null, 2).replace(/"(\{\{[a-zA-Z0-9]+\}\})"/g, (m, v) => (/Id\}\}$/.test(v) ? v : m)), options: { raw: { language: 'json' } } };
  }
  if (form) r.body = { mode: 'formdata', formdata: form };
  return { name, event: [{ listen: 'test', script: { type: 'text/javascript', exec: tests } }], request: r };
};
const status = (code) => `pm.test("HTTP ${code}", () => pm.response.to.have.status(${code}));`;

const items = [
  req('Login cajero 1', 'POST', '/api/auth/login', { body: { username: '{{cashierUser}}', password: 'NuevaClave2026' },
    tests: [status(200), 'pm.collectionVariables.set("cashierToken", pm.response.json().token);'] }),
  req('Carga masiva de usuarios sin archivo → 400 (antes 500)', 'POST', '/api/users/bulk', { token: 'adminToken', form: [],
    tests: [status(400), 'pm.test("Error de campo file", () => pm.expect(pm.response.json().errors).to.have.property("file"));'] }),
  req('Carga masiva de clientes sin archivo → 400 (antes 500)', 'POST', '/api/clients/bulk', { token: 'cashierToken', form: [], tests: [status(400)] }),
  req('Servicio con precio 0.001 (se guardaría 0.00) → 400', 'POST', '/api/services', { token: 'adminToken',
    body: { serviceName: 'Plan inválido {{run}}', serviceDescription: 'Precio que redondea a cero', speedMbps: 5, price: 0.001, active: true, devices: [] },
    tests: [status(400), 'pm.test("Error en price", () => pm.expect(pm.response.json().errors).to.have.property("price"));'] }),
  req('Forma de pago con descripción existente → 400', 'POST', '/api/method-payments', { token: 'adminToken', body: { description: 'Efectivo' }, tests: [status(400)] }),
  req('Crear caja sin cajeros', 'POST', '/api/cashes', { token: 'managerToken', body: { cashDescription: 'Caja sin cajeros {{run}}', active: true },
    tests: [status(201), 'pm.collectionVariables.set("emptyCashId", pm.response.json().cashId);'] }),
  req('Gestor crea turno en la caja principal', 'POST', '/api/turns', { token: 'managerToken', body: { cashId: '{{cashId}}', attentionTypeId: 'PS' },
    tests: [status(201), 'pm.collectionVariables.set("turn5Id", pm.response.json().turnId);', 'pm.test("Código PS####", () => pm.expect(pm.response.json().description).to.match(/^PS\\d{4}$/));'] }),
  req('Reasignar turno a una caja sin cajeros → 400 (antes 200)', 'PUT', '/api/turns/{{turn5Id}}', { token: 'managerToken', body: { cashId: '{{emptyCashId}}' }, tests: [status(400)] }),
  req('Crear caja B', 'POST', '/api/cashes', { token: 'managerToken', body: { cashDescription: 'Caja B {{run}}', active: true },
    tests: [status(201), 'pm.collectionVariables.set("cashBId", pm.response.json().cashId);'] }),
  req('Asignar cajero 3 a la caja B', 'POST', '/api/cashes/{{cashBId}}/users', { token: 'managerToken', body: { userId: '{{cashier3Id}}' }, tests: [status(200)] }),
  req('Gestor crea turno en la caja B', 'POST', '/api/turns', { token: 'managerToken', body: { cashId: '{{cashBId}}', attentionTypeId: 'AC' },
    tests: [status(201), 'pm.collectionVariables.set("turn6Id", pm.response.json().turnId);'] }),
  req('Cajero 1 consulta un turno de una caja no asignada → 404 (antes 200)', 'GET', '/api/turns/{{turn6Id}}', { token: 'cashierToken', tests: [status(404)] }),
  req('Gestor sí puede consultar ese turno → 200', 'GET', '/api/turns/{{turn6Id}}', { token: 'managerToken', tests: [status(200)] }),
  req('Cajero 1 abre la caja', 'POST', '/api/cashes/{{cashId}}/open', { token: 'cashierToken', tests: [status(200)] }),
  req('Cajero 1 llama el turno PS', 'POST', '/api/turns/{{turn5Id}}/call', { token: 'cashierToken', tests: [status(200)] }),
  req('Gestor intenta anular el turno EN ATENCIÓN → 400 (antes 200)', 'POST', '/api/turns/{{turn5Id}}/cancel', { token: 'managerToken', tests: [status(400)] }),
  req('Cajero contrata servicio para el pago', 'POST', '/api/contracts', { token: 'cashierToken',
    body: { turnId: '{{turn5Id}}', clientId: '{{clientId}}', serviceId: '{{serviceId}}', methodPaymentId: 1, termMonths: 12 },
    tests: [status(201), 'pm.collectionVariables.set("contract3Id", pm.response.json().contractId);'] }),
  req('Pago de 0.001 (se guardaría 0.00) → 400 (antes 201)', 'POST', '/api/payments', { token: 'cashierToken',
    body: { turnId: '{{turn5Id}}', contractId: '{{contract3Id}}', amount: 0.001 },
    tests: [status(400), 'pm.test("Error en amount", () => pm.expect(pm.response.json().errors).to.have.property("amount"));'] }),
  req('Pago de 10.256 → 201 redondeado a 10.26', 'POST', '/api/payments', { token: 'cashierToken',
    body: { turnId: '{{turn5Id}}', contractId: '{{contract3Id}}', amount: 10.256 },
    tests: [status(201), 'pm.test("Monto 10.26", () => pm.expect(pm.response.json().amount).to.eql(10.26));'] }),
  req('Dashboard: la caja eliminada no aparece (antes sí)', 'GET', '/api/dashboard/operations?from=2025-01-01&to=2030-12-31', { token: 'adminToken',
    tests: [status(200), 'const tmp = Number(pm.collectionVariables.get("tmpCashId"));',
      'pm.test("Caja eliminada excluida", () => pm.expect(pm.response.json().cashes.map(c => c.cashId)).to.not.include(tmp));'] }),
  req('Cajero finaliza el turno', 'POST', '/api/turns/{{turn5Id}}/finish', { token: 'cashierToken', tests: [status(200)] }),
  req('Cajero cierra la caja', 'POST', '/api/cashes/{{cashId}}/close', { token: 'cashierToken', tests: [status(204)] }),
  req('JWT con payload manipulado (rol ADMINISTRADOR, firma original) → 401', 'GET', '/api/dashboard/users', {
    token: 'tamperedToken', tests: [status(401)] }),
  req('Logout del cajero', 'POST', '/api/auth/logout', { token: 'cashierToken', tests: [status(200)] }),
];
// El token manipulado se construye antes de enviarlo: cabecera y firma del token del cajero, payload con rol ADMINISTRADOR.
items.at(-2).event.push({ listen: 'prerequest', script: { type: 'text/javascript', exec: [
  'const [h, p, s] = pm.collectionVariables.get("cashierToken").split(".");',
  'const b64 = p.replace(/-/g, "+").replace(/_/g, "/");',
  'const payload = JSON.parse(require("atob")(b64 + "=".repeat((4 - b64.length % 4) % 4)));',
  'payload.role = "ADMINISTRADOR";',
  'const forged = require("btoa")(JSON.stringify(payload)).replace(/=+$/, "").replace(/\\+/g, "-").replace(/\\//g, "_");',
  'pm.collectionVariables.set("tamperedToken", `${h}.${forged}.${s}`);',
] } });

// Fase 2: mínimo privilegio sobre datos de clientes y login sin enumeración de usuarios.
items.push(
  req('Gestor consulta contratos (nombre e identificación de clientes) → 403', 'GET', '/api/contracts', { token: 'managerToken', tests: [status(403)] }),
  req('Gestor consulta pagos → 403', 'GET', '/api/payments', { token: 'managerToken', tests: [status(403)] }),
  req('Gestor consulta atenciones → 403', 'GET', '/api/attentions', { token: 'managerToken', tests: [status(403)] }),
  req('Administrador consulta contratos → 200', 'GET', '/api/contracts', { token: 'adminToken', tests: [status(200)] }),
  req('Login con usuario inexistente → 401 genérico', 'POST', '/api/auth/login', { body: { username: 'noexiste{{run}}', password: 'Mala1234X' },
    tests: [status(401), 'pm.collectionVariables.set("genericLoginMessage", pm.response.json().message);'] }),
  req('Login con contraseña incorrecta de un usuario existente → 401 con el mismo mensaje', 'POST', '/api/auth/login', {
    body: { username: '{{cashierUser}}', password: 'Mala1234X' },
    tests: [status(401), 'pm.test("Mismo mensaje que un usuario inexistente", () => pm.expect(pm.response.json().message).to.eql(pm.collectionVariables.get("genericLoginMessage")));'] }),
);

// Fase final: O7 — no se desactiva una caja con turnos pendientes; la reasignación sigue funcionando.
items.push(
  req('O7: crear caja con turno pendiente', 'POST', '/api/cashes', { token: 'managerToken', body: { cashDescription: 'Caja O7 {{run}}', active: true },
    tests: [status(201), 'pm.collectionVariables.set("o7CashId", pm.response.json().cashId);'] }),
  req('O7: asignar cajero 3', 'POST', '/api/cashes/{{o7CashId}}/users', { token: 'managerToken', body: { userId: '{{cashier3Id}}' }, tests: [status(200)] }),
  req('O7: crear turno en la caja', 'POST', '/api/turns', { token: 'managerToken', body: { cashId: '{{o7CashId}}', attentionTypeId: 'AC' },
    tests: [status(201), 'pm.collectionVariables.set("o7TurnId", pm.response.json().turnId);'] }),
  req('O7: desactivar la caja con turnos pendientes → 400 (antes 200)', 'PUT', '/api/cashes/{{o7CashId}}', { token: 'managerToken',
    body: { cashDescription: 'Caja O7 {{run}}', active: false },
    tests: [status(400), 'pm.test("Mensaje comprensible", () => pm.expect(pm.response.json().message).to.match(/turnos pendientes/));'] }),
  req('O7: reasignar el turno a la caja principal → 200', 'PUT', '/api/turns/{{o7TurnId}}', { token: 'managerToken', body: { cashId: '{{cashId}}' }, tests: [status(200)] }),
  req('O7: sin turnos pendientes la caja se desactiva → 200', 'PUT', '/api/cashes/{{o7CashId}}', { token: 'managerToken',
    body: { cashDescription: 'Caja O7 {{run}}', active: false },
    tests: [status(200), 'pm.test("Inactiva", () => pm.expect(pm.response.json().active).to.eql(false));'] }),
);

c.item.push({ name: NAME, item: items });
writeFileSync(path, JSON.stringify(c, null, 2) + (readFileSync(path, 'utf8').endsWith('\n') ? '\n' : ''));
console.log(`Folder añadido con ${items.length} peticiones.`);
