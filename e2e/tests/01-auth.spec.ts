import { ADMIN, newWorld, saveWorld } from '../support/env';
import { expect, journey, test } from '../support/app';

const app = journey();

test.beforeAll(() => saveWorld(newWorld()));

test('el login valida en el navegador: campos vacíos no consumen el servicio', async () => {
  const { page } = app();
  let calls = 0;
  page.on('request', r => { if (r.url().includes('/api/auth/login')) calls++; });
  await page.goto('/auth/login');
  await page.click('form button[type=submit]');
  await expect(page.locator('app-field-error').first()).toBeVisible();
  expect(calls).toBe(0);
});

test('una contraseña incorrecta muestra el mensaje genérico (sin revelar si el usuario existe)', async () => {
  const a = app();
  a.allowHttp(401, /\/api\/auth\/login$/);
  await a.page.fill('#username', ADMIN.username);
  await a.page.fill('#password', 'Incorrecta1X');
  const r = await a.api('POST', /\/api\/auth\/login$/, () => a.page.click('form button[type=submit]'));
  expect(r.status).toBe(401);
  await expect(a.page.locator('.auth-alert.is-error')).toContainText('Usuario o contraseña incorrectos');
});

test('sin sesión, una ruta protegida lleva al login', async () => {
  const { page } = app();
  await page.goto('/home');
  await page.waitForURL(/\/auth\/login/);
});

test('el documento llega con CSP estricta y cabeceras de seguridad', async () => {
  const { page } = app();
  const response = await page.goto('/auth/login');
  const headers = response!.headers();
  const csp = headers['content-security-policy'] ?? '';
  // Sin 'unsafe-inline' ni 'unsafe-eval' para scripts; ningún origen externo. Cualquier violación sería un error de
  // consola, que hace fallar todas las pruebas de esta suite.
  expect(csp).toContain("script-src 'self';");
  expect(csp).not.toMatch(/script-src[^;]*unsafe/);
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("object-src 'none'");
  expect(headers['permissions-policy']).toContain('camera=()');
  expect(headers['x-content-type-options']).toBe('nosniff');
  await expect(page.locator('#username')).toBeVisible();
});

test('Swagger a través de nginx muestra todas las operaciones del contrato', async () => {
  const { page } = app();
  const spec = await (await page.request.get('/swagger/v1/swagger.json')).json();
  const operations = Object.values(spec.paths as Record<string, object>).reduce((n, ops) => n + Object.keys(ops).length, 0);
  await page.goto('/swagger/index.html');
  await expect(page.locator('.opblock').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.opblock')).toHaveCount(operations);
  expect(operations).toBeGreaterThanOrEqual(85);
  test.info().annotations.push({ type: 'operaciones', description: String(operations) });
});
