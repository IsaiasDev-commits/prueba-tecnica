import { ADMIN, type World, loadWorld, saveWorld } from '../support/env';
import { expect, journey, test } from '../support/app';
import { createUser } from '../support/forms';

const app = journey();
let world: World;
test.beforeAll(() => { world = loadWorld(); });


test('el administrador entra y su menú es el que devuelve la API', async () => {
  const a = app();
  await a.login(ADMIN.username, ADMIN.password);
  await expect(a.page.locator('h1.page-title', { hasText: 'Bienvenido' })).toBeVisible();
  // El menú lateral agrupa por módulo (fase 8): mismas opciones que la API, y dentro de cada módulo, su orden.
  const menu = await a.call<{ title: string; route: string }[]>('GET', '/api/menu');
  const shown = await a.menuRoutes();
  expect([...shown].sort()).toEqual(menu.body.map(m => m.route).sort());
  const module = (r: string | null) => (r ?? '').split('/')[1];
  for (const m of new Set(shown.map(module))) {
    expect(shown.filter(r => module(r) === m), `orden de ${m}`).toEqual(menu.body.map(x => x.route).filter(r => module(r) === m));
  }
});

test('dashboard con indicadores y filtro de fechas', async () => {
  const a = app();
  const [users, ops] = await Promise.all([
    a.page.waitForResponse(r => /\/api\/dashboard\/users/.test(r.url())),
    a.page.waitForResponse(r => /\/api\/dashboard\/operations/.test(r.url())),
    a.go('/dashboard'),
  ]);
  expect([users.status(), ops.status()]).toEqual([200, 200]);
  await a.page.fill('#dash-from', '2026-01-01');
  await a.page.fill('#dash-to', '2026-12-31');
  const [res] = await Promise.all([
    a.page.waitForResponse(r => /\/api\/dashboard\/operations\?/.test(r.url()) && /from=2026-01-01/.test(r.url())),
    a.page.getByRole('button', { name: 'Filtrar' }).click(),
  ]);
  const body = await res.json();
  expect([body.from, body.to]).toEqual(['2026-01-01', '2026-12-31']);
});

test('crea un gestor y dos cajeros desde el formulario y quedan activos', async () => {
  const a = app();
  await a.go('/admin/users');
  for (const [username, role] of [[world.manager, 'Gestor'], [world.cashier1, 'Cajero'], [world.cashier2, 'Cajero']]) {
    const r = await createUser(a, username, role, true);
    expect(r.status, `${username}: ${r.body?.detail ?? ''}`).toBe(201);
    expect(r.body.statusId).toBe('ACT');
    await a.toast(/registrado|creado/i);
  }
});

test('las validaciones del formulario de usuario bloquean el envío', async () => {
  const a = app();
  await a.page.getByRole('button', { name: 'Nuevo usuario' }).click();
  await a.page.fill('[formcontrolname=username]', 'sinnumero');
  await a.page.fill('[formcontrolname=password]', 'debil');
  await a.page.locator('[formcontrolname=fullName]').click();
  let sent = 0;
  const count = (r: { method(): string; url(): string }) => { if (r.method() === 'POST' && /\/api\/users$/.test(r.url())) sent++; };
  a.page.on('request', count);
  await a.page.getByRole('button', { name: 'Registrar usuario' }).click();
  await expect(a.page.locator('app-field-error').first()).toBeVisible();
  a.page.off('request', count);
  expect(sent).toBe(0);
  await a.page.getByRole('button', { name: 'Cancelar' }).first().click();
});

test('carga masiva de usuarios en segundo plano: crea las válidas e informa la inválida', async () => {
  const a = app();
  const csv = `username,fullname,email,rol\nbulka${world.run},Carga Uno,bulka${world.run}@e2e.local,CAJERO\n`
    + `bulkb${world.run},Carga Dos,bulkb${world.run}@e2e.local,GESTOR\nsinnumero,Invalida,inv${world.run}@e2e.local,CAJERO`;
  await a.page.locator('app-bulk-upload input[type=file]').setInputFiles({ name: 'usuarios.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  const r = await a.api('POST', /\/api\/users\/bulk$/, () =>
    a.page.locator('app-bulk-upload button.btn-primary', { hasText: 'Cargar archivo' }).click());
  expect(r.status).toBe(202);
  await expect(a.page.locator('.import-summary')).toBeVisible({ timeout: 30_000 });
  const job = await a.call('GET', `/api/imports/${r.body.id}`);
  expect(job.body).toMatchObject({ status: 'Completed', createdRows: 2, failedRows: 1 });
  // Fase 8: el CSV de errores se descarga íntegro (antes, el interceptor de fechas vaciaba los Blob).
  const file = await a.download(() => a.page.locator('app-bulk-upload').getByRole('button', { name: /errores/i }).first().click());
  const lines = file.bytes.toString('utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  expect(lines[0]).toBe('fila;error');
  expect(lines.slice(1).map(l => l.split(';')[0])).toEqual(['4']); // la 3.ª fila de datos es la 4.ª del archivo
});

test('cambia el estado de un usuario (inactivo y de nuevo activo) y edita su nombre', async () => {
  const a = app();
  await a.page.reload();
  await a.page.waitForLoadState('networkidle');
  await a.page.fill('#u-search', `bulka${world.run}`);
  await a.page.keyboard.press('Enter');
  await a.page.waitForLoadState('networkidle');
  const row = a.page.locator('tr', { hasText: `bulka${world.run}` });
  const setStatus = async (label: RegExp) => {
    const options = await row.locator('select option').evaluateAll(os => os.map(o => ({ v: (o as HTMLOptionElement).value, t: o.textContent!.trim() })));
    const option = options.find(o => label.test(o.t))!;
    return a.api('PATCH', /\/api\/users\/\d+\/status$/, () => row.locator('select').selectOption(option.v));
  };
  expect((await setStatus(/^Inactiv/i)).body.statusId).toBe('INA');
  await a.page.waitForLoadState('networkidle');
  expect((await setStatus(/^Activ/i)).body.statusId).toBe('ACT');
  await row.getByRole('button', { name: 'Editar' }).click();
  await a.page.fill('[formcontrolname=fullName]', 'Carga Uno Editado');
  const r = await a.api('PUT', /\/api\/users\/\d+$/, () => a.page.getByRole('button', { name: 'Guardar cambios' }).click());
  expect(r.body.fullName).toBe('Carga Uno Editado');
});

test('crea una caja', async () => {
  const a = app();
  await a.go('/admin/cashes');
  await a.page.getByRole('button', { name: 'Nueva caja' }).click();
  await a.page.fill('#cash-desc', world.cash);
  const r = await a.api('POST', /\/api\/cashes$/, () => a.page.getByRole('button', { name: 'Guardar' }).click());
  expect(r.status).toBe(201);
  world.cashId = r.body.cashId;
  saveWorld(world);
});

test('el indicador de carga aparece mientras la API tarda y desaparece al terminar', async () => {
  const a = app();
  await a.page.route('**/api/services**', async route => { await new Promise(r => setTimeout(r, 1500)); await route.continue(); });
  await a.page.locator('a.nav-item[href="/admin/services"]').click();
  await expect(a.page.locator('.loading-overlay')).toBeVisible({ timeout: 3000 });
  await expect(a.page.locator('.loading-overlay')).toBeHidden({ timeout: 10_000 });
  await a.page.unroute('**/api/services**');
});

test('crea dos servicios (10 y 50 Mbps) con equipos', async () => {
  const a = app();
  await a.page.waitForURL(/\/admin\/services$/);
  for (const [name, speed, price] of [[world.service10, 10, 19.9], [world.service50, 50, 34.5]] as const) {
    await a.page.getByRole('button', { name: 'Nuevo servicio' }).click();
    await a.page.fill('#svc-name', name);
    await a.page.fill('#svc-desc', 'Plan de fibra óptica hogar');
    await a.page.fill('#svc-speed', String(speed));
    await a.page.fill('#svc-price', String(price));
    await a.page.fill('#svc-devices', 'Router WiFi, ONT');
    const r = await a.api('POST', /\/api\/services$/, () => a.page.getByRole('button', { name: 'Guardar' }).click());
    expect(r.status, name).toBe(201);
    expect(r.body.devices.length).toBeGreaterThan(0);
  }
});

test('alta de una forma de pago en catálogos', async () => {
  const a = app();
  await a.go('/admin/catalogs');
  await a.page.fill('#mp-new', `Billetera E2E ${world.run}`);
  const r = await a.api('POST', /\/api\/method-payments$/, () => a.page.getByRole('button', { name: 'Agregar' }).first().click());
  expect(r.status).toBe(201);
  await a.logout();
});
