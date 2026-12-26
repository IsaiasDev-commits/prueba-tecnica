import { ADMIN, PASS, type World, loadWorld } from '../support/env';
import { expect, journey, test } from '../support/app';

const app = journey();
let world: World;
test.beforeAll(() => { world = loadWorld(); });

const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

test('resumen diario: los cobros del recorrido aparecen en su caja y su cajero', async () => {
  const a = app();
  await a.login(world.manager, PASS);
  const r = await a.api('GET', /\/api\/reports\/daily-income$/, () => a.go('/reports/daily-income'));
  const cash = r.body.byCash.find((c: { cashDescription: string }) => c.cashDescription === world.cash);
  expect(cash).toMatchObject({ count: 1, amount: 19.9, cashAmount: 19.9 });
  await expect(a.page.locator('table', { hasText: world.cash })).toContainText('19,90');
  await expect(a.page.locator('app-kpi', { hasText: 'Ingresos del día' })).toBeVisible();
});

test('arqueos: la sesión con faltante figura con su diferencia y la observación del cajero', async () => {
  const a = app();
  await a.go('/reports/cash-sessions');
  const row = a.page.locator('tbody tr', { hasText: world.cash }).filter({ hasText: 'Con diferencia' });
  await expect(row).toContainText('Faltante');
  await row.getByRole('button', { name: /Ver el arqueo/ }).click();
  await expect(a.page.getByRole('dialog')).toContainText('Faltan 0,50');
  await expect(a.page.locator('[role=dialog] .count-expected')).toContainText('39,90');
  await a.page.getByRole('dialog').getByRole('button', { name: 'Cerrar' }).click();
});

test('exporta los pagos del día a XLSX y los turnos a CSV', async () => {
  const a = app();
  await a.go('/reports/export');
  await a.page.fill('#exp-from', today());
  await a.page.fill('#exp-to', today());
  await a.page.check('#exp-payments');
  await a.page.check('#exp-xlsx');
  const xlsx = await a.download(() => a.page.click('#exp-submit'));
  const stamp = today().replaceAll('-', '');
  expect(xlsx.name).toBe(`pagos-${stamp}-${stamp}.xlsx`);
  expect(xlsx.bytes.subarray(0, 2).toString('latin1')).toBe('PK');
  expect(xlsx.bytes.includes(Buffer.from('xl/worksheets/sheet1.xml'))).toBe(true);
  await expect(a.page.locator('form [role=status]')).toContainText(xlsx.name);

  await a.page.check('#exp-turns');
  await a.page.check('#exp-csv');
  const csv = await a.download(() => a.page.click('#exp-submit'));
  const lines = csv.bytes.toString('utf8').replace(/^﻿/, '').split('\r\n').filter(Boolean);
  expect(lines[0]).toBe('N.º turno;Turno;Día;Creado;Caja;Tipo de atención;Estado;Gestor;Cajero;Llamado;Atendido;Espera (min)');
  const ours = lines.filter(l => l.includes(`;${world.cash};`));
  expect(ours.map(l => l.split(';')[1]).sort()).toEqual([...world.turns!].sort());
  expect(ours.find(l => l.includes(`;${world.turns![0]};`))).toContain(`;${world.manager};${world.cashier1};`);
});

test('exportación: un rango mayor que 93 días se rechaza en la pantalla sin llamar a la API', async () => {
  const a = app();
  let calls = 0;
  const count = (r: { url(): string }) => { if (r.url().includes('/api/reports/')) calls++; };
  a.page.on('request', count);
  await a.page.fill('#exp-from', '2026-01-01');
  await a.page.fill('#exp-to', '2026-04-04');
  await a.page.click('#exp-submit');
  await expect(a.page.locator('#exp-range-error')).toContainText('93 días');
  a.page.off('request', count);
  expect(calls).toBe(0);
  await a.logout();
});

test('auditoría: el administrador ve las emisiones del comprobante del recorrido y su detalle', async () => {
  const a = app();
  await a.login(ADMIN.username, ADMIN.password);
  await a.go('/admin/audit');
  await a.selectByText('#au-action', 'Emisión de comprobante');
  await a.page.fill('#au-id', String(world.paymentId));
  const r = await a.api('GET', /\/api\/audit$/, () => a.page.getByRole('search').getByRole('button', { name: 'Buscar' }).click());
  // Una al cobrar y otra desde el historial del cliente, ambas del cajero.
  expect(r.body.totalCount).toBe(2);
  await expect(a.page.locator('tbody tr')).toHaveCount(2);
  await a.page.locator('tbody tr').first().getByRole('button', { name: 'Ver' }).click();
  await expect(a.page.locator('#audit-details')).toContainText('"voided": false');
  await expect(a.page.getByRole('dialog')).toContainText(world.cashier1);
});

test('auditoría: sigue la entidad hasta el alta del pago y encuentra las exportaciones del gestor', async () => {
  const a = app();
  const followed = await a.api('GET', /\/api\/audit$/, () =>
    a.page.getByRole('button', { name: 'Ver todo lo ocurrido sobre esta entidad' }).click());
  const actions = followed.body.items.map((i: { action: string }) => i.action);
  expect(actions).toContain('create');
  expect(actions.filter((x: string) => x === 'payment.receipt')).toHaveLength(2);

  await a.page.fill('#au-type', '');
  await a.page.fill('#au-id', '');
  await a.selectByText('#au-action', 'Exportación de reporte');
  const exports = await a.api('GET', /\/api\/audit$/, () => a.page.getByRole('search').getByRole('button', { name: 'Buscar' }).click());
  const mine = exports.body.items.filter((i: { username: string }) => i.username === world.manager);
  expect(mine.map((i: { details: string }) => JSON.parse(i.details).format).sort()).toEqual(['csv', 'xlsx']);
  await a.logout();
});
