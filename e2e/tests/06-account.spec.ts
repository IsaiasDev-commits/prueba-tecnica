import { MAILPIT, type World, email, loadWorld } from '../support/env';
import { expect, journey, test } from '../support/app';

const app = journey();
let world: World;
test.beforeAll(() => { world = loadWorld(); });

/** Direcciones que genera newWorld(): solo estas se consultan en Mailpit, aunque lleguen leídas de .run/world.json. */
const TEST_ADDRESS = /^e2e[a-z]{4}\d{6}@e2e\.local$/;

/** Token del último correo de recuperación enviado a la dirección (Mailpit). El enlace debe llevarlo en el fragmento. */
async function resetToken(address: string): Promise<string> {
  if (!TEST_ADDRESS.test(address)) throw new Error(`Dirección de prueba inesperada: ${address}`);
  for (let i = 0; i < 30; i++) {
    const search = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${address}`)}`)).json();
    if (search.messages?.length) {
      const message = await (await fetch(`${MAILPIT}/api/v1/message/${search.messages[0].ID}`)).json();
      const token = /\/auth\/reset-password#token=([a-f0-9]{64})/.exec(message.HTML)?.[1];
      if (token) return token;
    }
    await new Promise(r => setTimeout(r, 300));
  }
  throw new Error(`No llegó el correo de recuperación a ${address}`);
}

test('bloqueo: dos fallos con el mensaje genérico y al tercero «Cuenta bloqueada»', async () => {
  const a = app();
  a.allowHttp(401, /\/api\/auth\/login$/);
  a.allowHttp(403, /\/api\/auth\/login$/);
  await a.page.goto('/auth/login');
  for (let attempt = 1; attempt <= 3; attempt++) {
    await a.page.fill('#username', world.cashier2);
    await a.page.fill('#password', 'Incorrecta1X');
    const r = await a.api('POST', /\/api\/auth\/login$/, () => a.page.click('form button[type=submit]'));
    const alert = a.page.locator('.auth-alert.is-error');
    if (attempt < 3) {
      expect(r.status).toBe(401);
      await expect(alert).toContainText('Usuario o contraseña incorrectos');
    } else {
      expect(r.status).toBe(403);
      await expect(alert).toContainText('Cuenta bloqueada. Por favor, contacte con el administrador.');
    }
  }
});

test('recuperación: correo en Mailpit, nueva contraseña, acceso y token de un solo uso', async () => {
  const a = app();
  a.allowHttp(400, /\/api\/auth\/reset-password$/);
  await a.page.goto('/auth/forgot-password');
  await a.page.fill('#email', email(world.cashier2));
  const r = await a.api('POST', /\/api\/auth\/forgot-password$/, () => a.page.click('form button[type=submit]'));
  expect(r.status).toBe(200);
  const token = await resetToken(email(world.cashier2));
  await a.page.goto(`/auth/reset-password#token=${token}`);
  // El token sale de la barra de direcciones (y del historial) en cuanto se lee.
  await expect.poll(() => a.page.url()).not.toContain(token);
  await a.page.fill('#newPassword', 'NuevaE2e2026X');
  await a.page.fill('#confirm', 'NuevaE2e2026X');
  const reset = await a.api('POST', /\/api\/auth\/reset-password$/, () => a.page.click('form button[type=submit]'));
  expect(reset.status).toBe(200);
  await a.page.waitForURL(/\/auth\/login/);
  // La recuperación también desbloquea la cuenta.
  await a.login(world.cashier2, 'NuevaE2e2026X');
  await a.logout();
  const again = await a.page.evaluate(async t => (await fetch('/api/auth/reset-password', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: t, newPassword: 'OtraE2e2026X' }),
  })).status, token);
  expect(again).toBe(400);
});
