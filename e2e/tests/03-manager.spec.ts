import { ADMIN, PASS, type World, loadWorld, saveWorld } from '../support/env';
import { expect, journey, test } from '../support/app';
import { createUser } from '../support/forms';

const app = journey();
let world: World;
test.beforeAll(() => { world = loadWorld(); });

test('el gestor entra y solo ve las opciones de su rol y los reportes', async () => {
  const a = app();
  await a.login(world.manager, PASS);
  const routes = await a.menuRoutes();
  expect(routes.every(r => r === '/home' || r!.startsWith('/manager/') || r!.startsWith('/reports/')), routes.join(', ')).toBe(true);
});

test('asigna dos cajeros a la caja (máximo 2)', async () => {
  const a = app();
  await a.go('/manager/cashes');
  const row = a.page.locator('tr.cash-row', { hasText: world.cash });
  for (const username of [world.cashier1, world.cashier2]) {
    await a.selectByText(`select[aria-label="Cajero para ${world.cash}"]`, `(${username})`);
    const r = await a.api('POST', /\/api\/cashes\/\d+\/users$/, () => row.getByRole('button', { name: 'Asignar' }).click());
    expect(r.status, `${username}: ${r.body?.detail ?? ''}`).toBe(200);
  }
  const cash = await a.call('GET', `/api/cashes/${world.cashId}`);
  expect(cash.body.users).toHaveLength(2);
});

test('genera turnos AC y PS con el código por tipo (XX0000)', async () => {
  const a = app();
  await a.go('/manager/turns');
  const codes: string[] = [];
  for (const type of ['AC', 'PS']) {
    await a.selectByText('#t-cash', world.cash);
    await a.selectByText('#t-type', `${type} –`);
    const r = await a.api('POST', /\/api\/turns$/, () => a.page.getByRole('button', { name: 'Generar turno' }).click());
    expect(r.status).toBe(201);
    expect(r.body.description).toMatch(new RegExp(`^${type}\\d{4}$`));
    codes.push(r.body.description);
  }
  world.turns = codes;
  saveWorld(world);
});

test('registra un cajero que queda pendiente de aprobación y lo ve en su bienvenida', async () => {
  const a = app();
  await a.go('/manager/users');
  const r = await createUser(a, world.pending, 'Cajero', false);
  expect(r.status).toBe(201);
  expect(r.body.statusId).toBe('PEN');
  await a.go('/home');
  const panel = a.page.locator('.panel', { hasText: 'Mis usuarios pendientes de aprobación' });
  await expect(panel.locator('tr', { hasText: world.pending })).toBeVisible();
});

test('no entra a rutas de administrador ni de cajero, y la API le niega los contratos', async () => {
  const a = app();
  a.allowHttp(403, /\/api\/contracts$/);
  for (const route of ['/dashboard', '/admin/users', '/admin/audit', '/cashier/cash']) {
    await a.page.goto(route);
    await a.page.waitForLoadState('networkidle');
    expect(new URL(a.page.url()).pathname, route).not.toBe(route);
  }
  expect((await a.call('GET', '/api/contracts')).status).toBe(403);
});

test('el pendiente no puede entrar hasta que lo aprueben (403 con la contraseña correcta)', async () => {
  const a = app();
  a.allowHttp(403, /\/api\/auth\/login$/);
  await a.logout();
  await a.page.fill('#username', world.pending);
  await a.page.fill('#password', PASS);
  const r = await a.api('POST', /\/api\/auth\/login$/, () => a.page.click('form button[type=submit]'));
  expect(r.status).toBe(403);
  await expect(a.page.locator('.auth-alert.is-error')).toContainText('pendiente');
});

test('el administrador lo aprueba desde su bienvenida', async () => {
  const a = app();
  await a.login(ADMIN.username, ADMIN.password);
  const row = a.page.locator('tr, li, .pending-item', { hasText: world.pending }).first();
  await row.waitFor();
  const r = await a.api('POST', /\/api\/users\/\d+\/approve$/, () => row.getByRole('button', { name: 'Aprobar' }).click());
  expect(r.body.statusId).toBe('ACT');
  await a.logout();
});
