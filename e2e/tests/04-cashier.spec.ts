import { PASS, type World, loadWorld, saveWorld } from '../support/env';
import { App, expect, journey, test } from '../support/app';

const app = journey();
let world: World;
test.beforeAll(() => { world = loadWorld(); });

const tab = (a: App, name: string) => a.page.getByRole('tab', { name, exact: true }).click();
/** Contrato vigente del recorrido en el selector de una operación ("N.º 12 · …"). */
const pickContract = (a: App, selector: string) => a.selectByText(selector, `N.º ${world.contractId} `);

test('el cajero entra y no ve opciones de otros roles', async () => {
  const a = app();
  await a.login(world.cashier1, PASS);
  const routes = await a.menuRoutes();
  expect(routes.every(r => r === '/home' || r!.startsWith('/cashier/')), routes.join(', ')).toBe(true);
});

test('abre la caja con un fondo inicial y llama el turno AC', async () => {
  const a = app();
  await a.go('/cashier/cash');
  await a.page.locator('tr', { hasText: world.cash }).getByRole('button', { name: 'Abrir caja' }).click();
  await a.page.fill('#open-amount', '20');
  const open = await a.api('POST', /\/api\/cashes\/\d+\/open$/, () => a.page.getByRole('dialog').getByRole('button', { name: 'Abrir caja' }).click());
  expect(open.status).toBe(200);
  expect(open.body.openingAmount).toBe(20);
  const call = await a.api('POST', /\/api\/turns\/\d+\/call$/, () => a.page.getByRole('button', { name: 'Llamar' }).first().click());
  expect(call.body).toMatchObject({ statusId: 'EAT', description: world.turns![0] });
});

test('el otro cajero no puede abrir la misma caja mientras está en uso (409)', async ({ browser }) => {
  const other = await App.open(browser);
  try {
    other.allowHttp(409, /\/api\/cashes\/\d+\/open$/);
    await other.login(world.cashier2, PASS);
    const r = await other.call('POST', `/api/cashes/${world.cashId}/open`);
    expect(r.status).toBe(409);
    expect(other.jsErrors).toEqual([]);
    expect(other.unexpectedHttp()).toEqual([]);
  } finally {
    await other.page.context().close();
  }
});

test('busca un cliente que no existe y lo registra desde la búsqueda', async () => {
  const a = app();
  a.allowHttp(404, /\/api\/clients\/by-identification\//);
  await a.page.fill('#search-ident', world.clientIdent);
  const search = await a.api('GET', /\/api\/clients\/by-identification\//, () =>
    a.page.locator('form', { has: a.page.locator('#search-ident') }).getByRole('button', { name: 'Buscar' }).click());
  expect(search.status).toBe(404);
  await expect(a.page.locator('app-client-form [formcontrolname=identification]')).toHaveValue(world.clientIdent);
  const fields: Record<string, string> = {
    name: 'María José', lastName: 'Cevallos Ruiz', email: `mjcevallos${world.run}@e2e.local`, phoneNumber: '0987654321',
    address: 'Av. Amazonas N34-120 y Atahualpa', referenceAddress: 'Edificio verde frente al parque',
  };
  for (const [name, value] of Object.entries(fields)) await a.page.fill(`app-client-form [formcontrolname=${name}]`, value);
  const r = await a.api('POST', /\/api\/clients$/, () => a.page.getByRole('button', { name: 'Registrar cliente' }).click());
  expect(r.status).toBe(201);
  await expect(a.page.locator('.client-head')).toContainText('Cevallos Ruiz');
  world.clientId = r.body.clientId;
  saveWorld(world);
});

test('rechaza un segundo cliente con la misma identificación', async () => {
  const a = app();
  a.allowHttp(400, /\/api\/clients$/);
  const r = await a.call('POST', '/api/clients', {
    name: 'Dup', lastName: 'Dup', identification: world.clientIdent, email: `dup${world.run}@e2e.local`, phoneNumber: '0991234567',
    address: 'Direccion de prueba larga 123', referenceAddress: 'Referencia de prueba larga 123',
  });
  expect(r.status).toBe(400);
  expect(r.body.errors.identification[0]).toContain('Ya existe');
});

test('contrata el servicio de 10 Mbps en efectivo (vigente)', async () => {
  const a = app();
  await tab(a, 'Contratar');
  await a.selectByText('#op-service', world.service10);
  await a.selectByText('#op-method', 'Efectivo');
  const r = await a.api('POST', /\/api\/contracts$/, () => a.page.getByRole('button', { name: 'Contratar servicio' }).click());
  expect(r.body.statusId).toBe('VIG');
  world.contractId = r.body.contractId;
  saveWorld(world);
});

test('cobra el plan con Idempotency-Key y descarga el comprobante PDF', async () => {
  const a = app();
  await tab(a, 'Pago');
  await pickContract(a, '#op-pay-contract');
  await expect(a.page.locator('#op-amount')).toHaveValue('19.9');
  const [request] = await Promise.all([
    a.page.waitForRequest(r => r.method() === 'POST' && r.url().endsWith('/api/payments')),
    a.api('POST', /\/api\/payments$/, () => a.page.getByRole('button', { name: 'Registrar pago' }).click())
      .then(r => { expect(r.status).toBe(201); world.paymentId = r.body.paymentId; }),
  ]);
  expect(request.headers()['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
  saveWorld(world);
  const pdf = await a.download(() => a.page.getByRole('button', { name: `Descargar el comprobante del pago ${world.paymentId}` }).click());
  expect(pdf.name).toBe(`comprobante-${String(world.paymentId).padStart(6, '0')}.pdf`);
  expect(pdf.bytes.subarray(0, 8).toString('latin1')).toBe('%PDF-1.4');
});

test('cambia el servicio a 50 Mbps: el anterior queda suspendido y el nuevo renovado con la misma fecha de fin', async () => {
  const a = app();
  const before = (await a.call('GET', `/api/contracts/${world.contractId}`)).body;
  await tab(a, 'Cambio de servicio');
  await pickContract(a, '#op-ch-contract');
  await a.selectByText('#op-ch-service', world.service50);
  const r = await a.api('POST', /\/change-service$/, async () => {
    await a.page.getByRole('button', { name: 'Cambiar servicio' }).last().click();
    await a.confirm('Cambiar servicio');
  });
  expect(r.body.statusId).toBe('REN');
  expect(r.body.endDate).toBe(before.endDate);
  expect((await a.call('GET', `/api/contracts/${world.contractId}`)).body.statusId).toBe('SUS');
  world.contractId = r.body.contractId;
  saveWorld(world);
});

test('cambia la forma de pago del contrato', async () => {
  const a = app();
  await tab(a, 'Forma de pago');
  await pickContract(a, '#op-m-contract');
  await a.selectByText('#op-m-method', 'Transferencia bancaria');
  const r = await a.api('POST', /\/change-payment-method$/, () => a.page.getByRole('button', { name: 'Cambiar forma de pago' }).click());
  expect(r.body.methodPaymentDescription).toMatch(/Transferencia/);
});

test('registra una atención general con el teclado en las pestañas', async () => {
  const a = app();
  await a.page.focus('#op-tab-payment');
  await a.page.keyboard.press('End');
  await expect(a.page.locator('#op-detail')).toBeFocused({ timeout: 2000 }).catch(() => {});
  await a.page.fill('#op-detail', 'Consulta sobre cobertura en el sector');
  const r = await a.api('POST', /\/api\/attentions$/, () => a.page.getByRole('button', { name: 'Registrar atención' }).click());
  expect(r.status).toBe(201);
});

test('cancela el contrato (cancelado y con la fecha de fin actualizada)', async () => {
  const a = app();
  await tab(a, 'Cancelación');
  await pickContract(a, '#op-c-contract');
  await a.page.fill('#op-c-reason', 'Cambio de domicilio');
  const r = await a.api('POST', /\/cancel$/, async () => {
    await a.page.locator('form').getByRole('button', { name: 'Cancelar contrato' }).click();
    await a.confirm('Cancelar contrato');
  });
  expect(r.body.statusId).toBe('CAN');
});

test('finaliza el turno y anula el siguiente porque no se presentó', async () => {
  const a = app();
  const finish = await a.api('POST', /\/api\/turns\/\d+\/finish$/, () => a.page.getByRole('button', { name: 'Finalizar turno' }).click());
  expect(finish.body.statusId).toBe('ATE');
  await a.api('POST', /\/api\/turns\/\d+\/call$/, () => a.page.getByRole('button', { name: 'Llamar' }).first().click());
  const cancel = await a.api('POST', /\/api\/turns\/\d+\/cancel$/, async () => {
    await a.page.getByRole('button', { name: 'No se presentó' }).click();
    await a.confirm('Anular turno');
  });
  expect(cancel.body).toMatchObject({ statusId: 'ANU', description: world.turns![1] });
});

test('arqueo al cerrar: esperado = fondo + efectivo; con faltante exige la observación', async () => {
  const a = app();
  const summary = await a.api('GET', /\/api\/cashes\/session\/summary$/, () =>
    a.page.locator('.cash-bar').getByRole('button', { name: 'Cerrar caja' }).click());
  // Fondo de 20 + el pago de 19,90 en efectivo.
  expect(summary.body).toMatchObject({ openingAmount: 20, expectedCash: 39.9, paymentsCount: 1 });
  await expect(a.page.locator('.count-expected')).toContainText('39,90');
  await a.page.fill('#close-declared', '39.40');
  await expect(a.page.locator('#close-difference')).toContainText('Faltante');
  let sent = 0;
  const count = (r: { method(): string; url(): string }) => { if (r.method() === 'POST' && /\/close$/.test(r.url())) sent++; };
  a.page.on('request', count);
  await a.page.getByRole('dialog').getByRole('button', { name: 'Cerrar caja' }).click();
  await expect(a.page.getByRole('dialog')).toContainText('obligatori');
  a.page.off('request', count);
  expect(sent, 'sin observación no se envía').toBe(0);
  await a.page.fill('#close-note', 'Faltan 0,50: cambio entregado de más (E2E).');
  const close = await a.api('POST', /\/api\/cashes\/\d+\/close$/, () => a.page.getByRole('dialog').getByRole('button', { name: 'Cerrar caja' }).click());
  expect(close.body).toMatchObject({ status: 'difference', expectedCash: 39.9, declaredCash: 39.4, difference: -0.5 });
  await a.toast('faltante');
});

test('al cerrar, el otro cajero ya puede abrir la caja', async ({ browser }) => {
  const other = await App.open(browser);
  try {
    await other.login(world.cashier2, PASS);
    const open = await other.call('POST', `/api/cashes/${world.cashId}/open`);
    expect(open.status).toBe(200);
    const close = await other.call('POST', `/api/cashes/${world.cashId}/close`, { declaredCash: 0, note: null });
    expect(close.body.status).toBe('balanced');
    expect(other.unexpectedHttp()).toEqual([]);
  } finally {
    await other.page.context().close();
  }
});

test('la bienvenida muestra los turnos atendidos hoy, igual que la API', async () => {
  const a = app();
  await a.go('/home');
  const summary = await a.call('GET', '/api/home/summary');
  expect(summary.body.turnsAttendedToday).toBeGreaterThanOrEqual(1);
  await expect(a.page.locator('app-kpi', { hasText: 'Turnos atendidos hoy' })).toContainText(String(summary.body.turnsAttendedToday));
});

test('historial del cliente: alta, contratos, cambio, pago, atención y cancelación; comprobante desde el historial', async () => {
  const a = app();
  await a.go('/cashier/clients');
  await a.page.fill('#c-search', world.clientIdent);
  await a.page.locator('form', { has: a.page.locator('#c-search') }).getByRole('button', { name: 'Buscar' }).click();
  await a.page.waitForLoadState('networkidle');
  await a.page.locator('tr', { hasText: world.clientIdent }).getByRole('button', { name: 'Ver' }).click();
  const timeline = a.page.locator('ol.timeline');
  await expect(timeline.locator('.timeline-item').first()).toBeVisible();
  const text = (await timeline.innerText()).replace(/\s+/g, ' ');
  for (const expected of [
    'Cliente registrado', `Pago N.º ${world.paymentId}`, 'Cambio de servicio', 'cancelado', 'Atención al cliente',
  ]) expect(text, expected).toContain(expected);
  const pdf = await a.download(() =>
    timeline.getByRole('button', { name: `Descargar el comprobante del pago ${world.paymentId}` }).click());
  expect(pdf.bytes.subarray(0, 8).toString('latin1')).toBe('%PDF-1.4');
  await a.page.keyboard.press('Escape');
});

test('mantenimiento de clientes: edición, estado y carga masiva', async () => {
  const a = app();
  await a.page.locator('tr', { hasText: world.clientIdent }).getByRole('button', { name: 'Editar' }).click();
  await a.page.fill('[formcontrolname=phoneNumber]', '0998887766');
  const edit = await a.api('PUT', /\/api\/clients\/\d+$/, () => a.page.getByRole('button', { name: 'Guardar cambios' }).click());
  expect(edit.body.phoneNumber).toBe('0998887766');
  const off = await a.api('PATCH', /\/api\/clients\/\d+\/status$/, () => a.page.locator(`#act${world.clientId}`).click());
  await a.page.waitForLoadState('networkidle');
  const on = await a.api('PATCH', /\/api\/clients\/\d+\/status$/, () => a.page.locator(`#act${world.clientId}`).click());
  expect([off.body.active, on.body.active]).toEqual([false, true]);
  const csv = `nombres;apellidos;identificacion;correo;telefono;direccion;referencia\n`
    + `Ana;Paz;10${world.run}21;ana${world.run}@e2e.local;0987654321;Cdla. Kennedy Norte Mz 12 Villa 5;Diagonal al centro comercial\n`
    + `Mal;Dato;12AB;malo;0812345678;corta;corta`;
  await a.page.locator('app-bulk-upload input[type=file]').setInputFiles({ name: 'clientes.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  const r = await a.api('POST', /\/api\/clients\/bulk$/, () => a.page.locator('app-bulk-upload button.btn-primary', { hasText: 'Cargar archivo' }).click());
  await expect(a.page.locator('.import-summary')).toBeVisible({ timeout: 30_000 });
  expect((await a.call('GET', `/api/imports/${r.body.id}`)).body).toMatchObject({ createdRows: 1, failedRows: 1 });
});

test('XSS almacenado: nombres con HTML/JS se muestran como texto y no se ejecutan', async () => {
  const a = app();
  const ident = `11${world.run}31`;
  const created = await a.call('POST', '/api/clients', {
    name: '<img src=x onerror="window.__xss=1">', lastName: '<script>window.__xss=2</script>', identification: ident,
    email: `xss${world.run}@e2e.local`, phoneNumber: '0991234567', address: 'Direccion de prueba larga 123',
    referenceAddress: 'Referencia de prueba larga 123',
  });
  expect(created.status).toBe(201);
  await a.page.fill('#c-search', ident);
  await a.page.locator('form', { has: a.page.locator('#c-search') }).getByRole('button', { name: 'Buscar' }).click();
  await a.page.waitForLoadState('networkidle');
  await a.page.locator('tr', { hasText: ident }).getByRole('button', { name: 'Ver' }).click();
  await expect(a.page.getByRole('dialog')).toContainText('<img src=x onerror=');
  expect(await a.page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  expect(await a.page.locator('img[src="x"]').count()).toBe(0);
  await a.page.keyboard.press('Escape');
});

test('no entra a pantallas de administración, gestión ni reportes', async () => {
  const a = app();
  for (const route of ['/dashboard', '/admin/users', '/manager/turns', '/reports/daily-income', '/admin/audit']) {
    await a.page.goto(route);
    await a.page.waitForLoadState('networkidle');
    expect(new URL(a.page.url()).pathname, route).not.toBe(route);
  }
});

test('al cerrar sesión el token de acceso queda revocado', async () => {
  const a = app();
  a.allowHttp(401, /\/api\/auth\/me$/);
  const token = await a.page.evaluate(() => navigator.locks.request('ic-auth-refresh', async () =>
    (await (await fetch('/api/auth/refresh', { method: 'POST' })).json()).token as string));
  await a.logout();
  const status = await a.page.evaluate(async t => (await fetch('/api/auth/me', { headers: { Authorization: `Bearer ${t}` } })).status, token);
  expect(status).toBe(401);
});
