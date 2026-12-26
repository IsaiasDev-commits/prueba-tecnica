// Capturas de pantalla en Google Chrome (Playwright, canal "chrome") para la documentación, en SOLO LECTURA: solo
// navega e inicia sesión con contraseñas correctas; no crea ni modifica datos y puede usarse sobre el demo.
//   MODE=screens WEB=http://localhost:4300 ADMIN=admin2025:Admin2025 MANAGER=msalazar01:Demo2025X CASHIER=cvelez01:Demo2025X \
//     OUT=../../docs/capturas/final node e2e-walkthrough.mjs
//
// El recorrido funcional (MODE=full) se retiró en la fase 9: lo sustituye la suite Playwright Test de e2e/ (ver
// docs/TESTING.md), que cubre todos sus pasos y las funcionalidades de la fase 8.
//
// Salida: audit/evidence/e2e-screens-results.json (pasos, errores de consola, respuestas 5xx) y capturas.
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const MODE = process.env.MODE ?? 'screens';
if (MODE !== 'screens') {
  console.error('MODE=full se retiró en la fase 9: use la suite de e2e/ (cd e2e && npx playwright test).');
  process.exit(2);
}
const WEB = (process.env.WEB ?? 'http://localhost:4700').replace(/\/$/, '');
const MAILPIT = process.env.MAILPIT ?? 'http://localhost:8030';
const cred = (v, d) => (v ?? d).split(':');
const ADMIN = cred(process.env.ADMIN, 'admin2025:Admin2025');
const OUT = resolve(HERE, process.env.OUT ?? join('..', 'evidence', `e2e-${MODE}`));
const RUN = String(Date.now()).slice(-6);
const PASS = 'Clave2025X';
const VIEWPORTS = [[1920, 1080], [1366, 768], [1024, 768], [768, 1024], [390, 844]];
mkdirSync(OUT, { recursive: true });

const steps = [];
const consoleErrors = [];
const serverErrors = [];
let current = '';
let expect4xx = false;

const browser = await chromium.launch({ channel: 'chrome', headless: process.env.HEADED ? false : true });

async function newPage(viewport = [1366, 768]) {
  const context = await browser.newContext({ viewport: { width: viewport[0], height: viewport[1] }, locale: 'es-EC' });
  const page = await context.newPage();
  page.on('console', (m) => {
    // «Failed to load resource» no dice la URL: las respuestas de error se vigilan abajo, con su ruta.
    if (m.type() !== 'error' || m.text().startsWith('Failed to load resource')) return;
    consoleErrors.push({ step: current, text: m.text(), expected: false });
  });
  // Respuestas 4xx: la única esperada siempre es el 401 de /api/auth/refresh al cargar sin sesión (D-2).
  page.on('response', (r) => {
    const s = r.status(), path = new URL(r.url()).pathname;
    if (s >= 400 && s < 500 && !(s === 401 && path === '/api/auth/refresh'))
      consoleErrors.push({ step: current, text: `${s} ${r.request().method()} ${path}`, expected: expect4xx });
  });
  page.on('pageerror', (e) => consoleErrors.push({ step: current, text: `pageerror: ${e.message}`, expected: false }));
  page.on('response', (r) => { if (r.status() >= 500) serverErrors.push({ step: current, url: r.url(), status: r.status() }); });
  page.on('dialog', (d) => d.dismiss()); // no debe haber alert()/confirm() nativos (XSS)
  return { context, page };
}

async function step(name, fn, { allow4xx = false } = {}) {
  current = name;
  expect4xx = allow4xx;
  const t0 = Date.now();
  try {
    const detail = await fn();
    steps.push({ name, ok: true, ms: Date.now() - t0, detail: detail ?? '' });
    console.log(`OK   ${name}${detail ? ' — ' + detail : ''}`);
  } catch (e) {
    steps.push({ name, ok: false, ms: Date.now() - t0, detail: String(e.message ?? e).split('\n')[0].slice(0, 300) });
    console.log(`FAIL ${name} — ${String(e.message ?? e).split('\n')[0].slice(0, 300)}`);
    for (const p of activePages) await p.screenshot({ path: join(OUT, `FALLO-${steps.length}.png`), fullPage: true }).catch(() => {});
  } finally {
    expect4xx = false;
  }
}
const activePages = new Set();
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const shot = (page, name, fullPage = true) => page.screenshot({ path: join(OUT, `${name}.png`), fullPage });

/** Espera la respuesta de la API que dispara la acción y devuelve {status, body}. */
async function api(page, method, pathRe, action) {
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === method && pathRe.test(new URL(r.url()).pathname), { timeout: 15000 }),
    action(),
  ]);
  let body = null;
  try { body = await res.json(); } catch { /* sin cuerpo */ }
  return { status: res.status(), body };
}
/**
 * Token de acceso de la sesión del navegador. Desde D-2 el token vive solo en memoria de la aplicación: se obtiene
 * renovando con la cookie HttpOnly, bajo el mismo Web Lock que usa la aplicación (sin disparar la detección de
 * reutilización). Misma sesión: no la revoca.
 */
const pageToken = (page) => page.evaluate(() => navigator.locks.request('ic-auth-refresh', async () =>
  (await (await fetch('/api/auth/refresh', { method: 'POST' })).json()).token));
/** Llamada a la API con el token de la sesión del navegador. */
const inPage = async (page, method, path, body) => page.evaluate(async ([m, p, b, token]) => {
  const r = await fetch(p, { method: m, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: b ? JSON.stringify(b) : undefined });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : null };
}, [method, path, body, await pageToken(page)]);

async function login(page, username, password) {
  // Parte siempre sin sesión (si un paso anterior falló, el guard de invitado redirigiría a /home).
  await page.context().clearCookies(); // la sesión vive en la cookie de refresco (D-2)
  await page.goto(`${WEB}/auth/login`);
  await page.fill('#username', username);
  await page.fill('#password', password);
  const r = await api(page, 'POST', /\/api\/auth\/login$/, () => page.click('form button[type=submit]'));
  assert(r.status === 200, `login ${username} → ${r.status} ${r.body?.message ?? ''}`);
  await page.waitForURL(/\/home$/, { timeout: 15000 });
  await page.waitForSelector('a.nav-item', { state: 'attached' });
}
/** Selecciona la opción cuyo texto contiene `text` (las opciones de Angular usan valores "n: id"). */
async function selectByText(page, sel, text) {
  const opt = page.locator(`${sel} option`, { hasText: text }).first();
  await opt.waitFor({ state: 'attached' });
  await page.selectOption(sel, await opt.getAttribute('value'));
}
async function logout(page) {
  await page.getByRole('button', { name: 'Cerrar sesión' }).first().click();
  await page.waitForURL(/\/auth\/login/, { timeout: 15000 });
}
async function menuTitles(page) { return page.$$eval('a.nav-item .nav-label', (els) => els.map((e) => e.textContent.trim())); }
async function go(page, route) {
  await page.locator(`a.nav-item[href="${route}"]`).click();
  await page.waitForURL((u) => u.pathname === route);
  await page.waitForLoadState('networkidle');
}
const menuRoutes = (page) => page.$$eval('a.nav-item', (els) => els.map((e) => e.getAttribute('href')));
async function confirmDialog(page, text) {
  const dlg = page.locator('.confirm-dialog');
  await dlg.waitFor();
  await dlg.getByRole('button', { name: text }).click();
}
async function overflow(page) {
  return page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
}

// Rutas por rol (las del menú cargado desde la BD).
const ROUTES = {
  admin: ['/home', '/dashboard', '/admin/users', '/admin/cashes', '/admin/services', '/admin/catalogs'],
  manager: ['/home', '/manager/cashes', '/manager/turns', '/manager/users'],
  cashier: ['/home', '/cashier/cash', '/cashier/clients'],
};
const SLUG = { '/home': 'inicio', '/dashboard': 'dashboard', '/admin/users': 'usuarios', '/admin/cashes': 'cajas', '/admin/services': 'servicios',
  '/admin/catalogs': 'catalogos', '/manager/cashes': 'asignacion-cajas', '/manager/turns': 'turnos', '/manager/users': 'registro-usuarios',
  '/cashier/cash': 'procesos-caja', '/cashier/clients': 'clientes' };

/** Navega todas las rutas del rol en todos los viewports, comprueba desplazamiento horizontal y (opcional) captura. */
async function responsive(role, user, password, captureSizes = []) {
  for (const vp of VIEWPORTS) {
    const { context, page } = await newPage(vp);
    activePages.add(page);
    await step(`Responsive ${role} ${vp[0]}×${vp[1]}: login y ${ROUTES[role].length} pantallas sin desplazamiento horizontal`, async () => {
      await login(page, user, password);
      const bad = [];
      for (const r of ROUTES[role]) {
        await page.goto(`${WEB}${r}`);
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(250);
        const o = await overflow(page);
        if (o.sw > o.w + 1) bad.push(`${r} (${o.sw}px > ${o.w}px)`);
        if (captureSizes.some(([w, h]) => w === vp[0] && h === vp[1])) await shot(page, `${vp[0]}x${vp[1]}-${role}-${SLUG[r]}`, vp[0] > 500);
      }
      await logout(page);
      assert(bad.length === 0, `desplazamiento horizontal en ${bad.join(', ')}`);
      return `${ROUTES[role].length} pantallas OK`;
    });
    activePages.delete(page);
    await context.close();
  }
}

// =====================================================================================================================
if (MODE === 'screens') {
  const MANAGER = cred(process.env.MANAGER, 'msalazar01:Demo2025X');
  const CASHIER = cred(process.env.CASHIER, 'cvelez01:Demo2025X');
  const { context, page } = await newPage([1366, 768]);
  activePages.add(page);
  await step('Capturas: login y recuperación de contraseña', async () => {
    await page.goto(`${WEB}/auth/login`); await page.waitForLoadState('networkidle'); await shot(page, 'escritorio-login');
    await page.click('form button[type=submit]'); await shot(page, 'escritorio-login-validacion');
    await page.goto(`${WEB}/auth/forgot-password`); await page.waitForLoadState('networkidle'); await shot(page, 'escritorio-recuperar-contrasena');
  });
  // ROLES permite capturar solo algunos perfiles (p. ej. ROLES=admin) en otro entorno.
  const ONLY = (process.env.ROLES ?? 'admin,manager,cashier').split(',');
  const PROFILES = [['admin', ADMIN], ['manager', MANAGER], ['cashier', CASHIER]].filter(([r]) => ONLY.includes(r));
  for (const [role, [u, p]] of PROFILES) {
    await step(`Capturas escritorio (1366×768) ${role}`, async () => {
      await login(page, u, p);
      for (const r of ROUTES[role]) { await page.goto(`${WEB}${r}`); await page.waitForLoadState('networkidle'); await page.waitForTimeout(400); await shot(page, `escritorio-${role}-${SLUG[r]}`); }
      await logout(page);
      return `${ROUTES[role].length} capturas`;
    });
  }
  activePages.delete(page);
  await context.close();
  for (const [role, [u, p]] of PROFILES) await responsive(role, u, p, [[390, 844], [768, 1024]]);
  const { context: c2, page: sw } = await newPage([1366, 768]);
  await step('Captura Swagger (a través de nginx)', async () => {
    await sw.goto(`${WEB}/swagger/index.html`); await sw.waitForSelector('.opblock', { timeout: 20000 });
    const n = await sw.locator('.opblock').count(); await shot(sw, 'escritorio-swagger'); return `${n} operaciones`;
  });
  await c2.close();
}

await browser.close();

// ---------- Resumen ----------
const unexpected = consoleErrors.filter((c) => !c.expected);
const result = { mode: MODE, web: WEB, run: RUN, date: new Date().toISOString(), steps, consoleErrors, unexpectedConsoleErrors: unexpected.length, serverErrors };
mkdirSync(join(HERE, '..', 'evidence'), { recursive: true });
writeFileSync(join(HERE, '..', 'evidence', `e2e-${MODE}-results.json`), JSON.stringify(result, null, 2));
const failed = steps.filter((s) => !s.ok);
console.log(`\n=== E2E ${MODE}: ${steps.length - failed.length}/${steps.length} pasos OK · errores de consola inesperados: ${unexpected.length} (esperados por pruebas negativas: ${consoleErrors.length - unexpected.length}) · respuestas 5xx: ${serverErrors.length}`);
for (const u of unexpected) console.log(`CONSOLA [${u.step}] ${u.text.slice(0, 200)}`);
for (const s of serverErrors) console.log(`5xx [${s.step}] ${s.status} ${s.url}`);
process.exit(failed.length || unexpected.length || serverErrors.length ? 1 : 0);
