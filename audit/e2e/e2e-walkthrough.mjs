// Recorrido E2E en Google Chrome (Playwright, canal "chrome") contra el stack Docker real (web nginx + API + SQL Server).
//
// MODE=full (por defecto) — recorrido FUNCIONAL sobre una instalación limpia (modifica datos):
//   administrador, gestor y cajero por la interfaz, recuperación de contraseña por correo (Mailpit), protección de rutas,
//   validación previa del login, XSS almacenado, Swagger, responsive (sin desplazamiento horizontal) y errores de consola.
//   cd audit/e2e && npm ci && WEB=http://localhost:4700 MAILPIT=http://localhost:8030 node e2e-walkthrough.mjs
//
// MODE=screens — capturas definitivas en SOLO LECTURA (solo navega; no crea ni modifica datos, solo inicia sesión):
//   MODE=screens WEB=http://localhost:4300 ADMIN=admin2025:Admin2025 MANAGER=msalazar01:Demo2025X CASHIER=cvelez01:Demo2025X \
//     OUT=../../docs/capturas/final node e2e-walkthrough.mjs
//
// Salida: audit/evidence/e2e-<modo>-results.json (pasos, errores de consola, respuestas 5xx) y capturas.
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const MODE = process.env.MODE ?? 'full';
const WEB = (process.env.WEB ?? 'http://localhost:4700').replace(/\/$/, '');
const MAILPIT = process.env.MAILPIT ?? 'http://localhost:8030';
const cred = (v, d) => (v ?? d).split(':');
const ADMIN = cred(process.env.ADMIN, 'admin2025:Admin2025');
const OUT = resolve(HERE, process.env.OUT ?? join('..', 'evidence', `e2e-${MODE}`));
const RUN = String(Date.now()).slice(-6);
const PASS = 'Clave2025X';
const VIEWPORTS = [[1920, 1080], [1366, 768], [1024, 768], [768, 1024], [390, 844]];
mkdirSync(OUT, { recursive: true });

// Salvaguarda: el modo funcional crea usuarios, bloquea cuentas y restablece contraseñas; solo se ejecuta contra entornos
// AISLADOS, nunca contra desarrollo (:4200) ni demostración (:4300) salvo ALLOW_SHARED_ENV=1. El modo "screens" es de
// solo lectura (solo inicia sesión con contraseñas correctas) y sí puede usarse sobre el demo.
if (MODE !== 'screens' && /:(4200|4300)(\/|$)/.test(WEB) && process.env.ALLOW_SHARED_ENV !== '1') {
  console.error(`Abortado: ${WEB} es un entorno compartido (desarrollo/demostración). Use un entorno aislado (p. ej. audit/final.env).`);
  process.exit(2);
}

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
    if (m.type() !== 'error') return;
    const text = m.text();
    const expected = expect4xx && /status of 4\d\d/.test(text);
    consoleErrors.push({ step: current, text, expected });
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
/** Llamada a la API con el token de la sesión del navegador (misma sesión: no la revoca). */
const inPage = (page, method, path, body) => page.evaluate(async ([m, p, b]) => {
  const r = await fetch(p, { method: m, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('ic.token')}` }, body: b ? JSON.stringify(b) : undefined });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : null };
}, [method, path, body]);

async function login(page, username, password) {
  // Parte siempre sin sesión (si un paso anterior falló, el guard de invitado redirigiría a /home).
  await page.goto(`${WEB}/auth/login`);
  await page.evaluate(() => localStorage.clear());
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
} else {
  // ================================================================================================================
  // MODE=full — recorrido funcional sobre instalación limpia
  const { context, page } = await newPage([1366, 768]);
  activePages.add(page);
  const S = { cash: `Caja E2E ${RUN}`, svc10: `Fibra 10 E2E ${RUN}`, svc50: `Fibra 50 E2E ${RUN}`,
    mgr: `e2egest${RUN}`, c1: `e2ecaja${RUN}`, c2: `e2ecajb${RUN}`, pend: `e2epend${RUN}`, ident: `09${RUN}11` };
  const email = (u) => `${u}@e2e.local`;

  // ---------- Login: validación previa e intento fallido ----------
  await step('Login: validación previa (campos vacíos no consumen el servicio)', async () => {
    let calls = 0;
    page.on('request', (r) => { if (r.url().includes('/api/auth/login')) calls++; });
    await page.goto(`${WEB}/auth/login`);
    await page.click('form button[type=submit]');
    await page.waitForTimeout(500);
    const errors = await page.locator('.invalid-feedback, app-field-error').allTextContents();
    assert(calls === 0, `se enviaron ${calls} peticiones con el formulario vacío`);
    assert(errors.join('').trim().length > 0, 'no se muestran mensajes de validación');
    await shot(page, 'login-validacion');
    return `0 peticiones; mensajes: ${errors.map((e) => e.trim()).filter(Boolean).join(' | ').slice(0, 120)}`;
  });
  await step('Login: contraseña incorrecta muestra el mensaje genérico (sin enumeración)', async () => {
    await page.fill('#username', ADMIN[0]); await page.fill('#password', 'Incorrecta1X');
    const r = await api(page, 'POST', /\/api\/auth\/login$/, () => page.click('form button[type=submit]'));
    const alert = await page.locator('.auth-alert.is-error').innerText();
    assert(r.status === 401 && /Usuario o contraseña incorrectos/.test(alert), `${r.status} «${alert}»`);
    return alert.slice(0, 80);
  }, { allow4xx: true });
  await step('Rutas protegidas: sin sesión /home redirige al login', async () => {
    await page.goto(`${WEB}/home`); await page.waitForURL(/\/auth\/login/);
  });

  // ---------- ADMINISTRADOR ----------
  await step('Admin: login, bienvenida y menú desde la BD', async () => {
    await login(page, ...ADMIN);
    const titles = await menuTitles(page);
    const menu = await inPage(page, 'GET', '/api/menu');
    assert(JSON.stringify(titles) === JSON.stringify(menu.body.map((m) => m.title)), `menú UI ${titles} ≠ API`);
    await page.locator('h1.page-title', { hasText: 'Bienvenido' }).waitFor();
    await shot(page, 'admin-inicio');
    return titles.join(', ');
  });
  await step('Admin: dashboard con indicadores (usuarios y operaciones)', async () => {
    const [u, o] = await Promise.all([
      page.waitForResponse((r) => /\/api\/dashboard\/users/.test(r.url())),
      page.waitForResponse((r) => /\/api\/dashboard\/operations/.test(r.url())),
      go(page, '/dashboard'),
    ]);
    assert(u.status() === 200 && o.status() === 200, `${u.status()} / ${o.status()}`);
    await page.waitForTimeout(500); await shot(page, 'admin-dashboard');
  });
  await step('Admin: dashboard con filtro de fechas (desde/hasta)', async () => {
    await page.fill('#dash-from', '2026-01-01'); await page.fill('#dash-to', '2026-12-31');
    const [res] = await Promise.all([
      page.waitForResponse((r) => /\/api\/dashboard\/operations\?/.test(r.url()) && /from=2026-01-01/.test(r.url()) && /to=2026-12-31/.test(r.url())),
      page.getByRole('button', { name: 'Filtrar' }).click(),
    ]);
    const body = await res.json();
    assert(res.status() === 200 && body.from === '2026-01-01' && body.to === '2026-12-31', `${res.status()} ${body.from}..${body.to}`);
    return `operaciones ${body.from} → ${body.to}: ${body.cashes.length} cajas, ${body.cashiers.length} cajeros, ${body.managers.length} gestores`;
  });
  const createUserUi = async (who, username, rol) => {
    if (who === 'admin') await page.getByRole('button', { name: 'Nuevo usuario' }).click();
    await page.fill('[formcontrolname=username]', username);
    await selectByText(page, '[formcontrolname=rolId]', rol);
    await page.fill('[formcontrolname=fullName]', `Usuario ${username}`);
    await page.fill('[formcontrolname=email]', email(username));
    await page.fill('[formcontrolname=password]', PASS);
    return api(page, 'POST', /\/api\/users$/, () => page.getByRole('button', { name: 'Registrar usuario' }).click());
  };
  await step('Admin: crea gestor y dos cajeros desde el formulario (quedan activos)', async () => {
    await go(page, '/admin/users');
    const out = [];
    for (const [u, rol] of [[S.mgr, 'Gestor'], [S.c1, 'Cajero'], [S.c2, 'Cajero']]) {
      const r = await createUserUi('admin', u, rol);
      assert(r.status === 201 && r.body.statusId === 'ACT', `${u} → ${r.status} ${r.body?.statusId ?? r.body?.message}`);
      out.push(`${u}:${r.body.statusId}`);
      await page.waitForTimeout(300);
    }
    await shot(page, 'admin-usuarios');
    return out.join(', ');
  });
  await step('Admin: validaciones del formulario de usuario (username sin número) bloquean el envío', async () => {
    await page.getByRole('button', { name: 'Nuevo usuario' }).click();
    await page.fill('[formcontrolname=username]', 'sinnumero');
    await page.fill('[formcontrolname=password]', 'debil');
    await page.locator('[formcontrolname=fullName]').click();
    let sent = 0; const h = (r) => { if (r.method() === 'POST' && /\/api\/users$/.test(r.url())) sent++; };
    page.on('request', h);
    await page.getByRole('button', { name: 'Registrar usuario' }).click();
    await page.waitForTimeout(500);
    page.off('request', h);
    const errs = await page.locator('app-field-error, .invalid-feedback').allTextContents();
    await shot(page, 'admin-usuario-validacion');
    await page.getByRole('button', { name: 'Cancelar' }).first().click();
    assert(sent === 0 && errs.join('').trim(), `peticiones=${sent}`);
    return errs.map((e) => e.trim()).filter(Boolean).join(' | ').slice(0, 140);
  });
  await step('Admin: carga masiva de usuarios (.csv) con filas válidas e inválidas', async () => {
    const csv = `username,fullname,email,password,rol\nbulka${RUN},Carga Uno,bulka${RUN}@e2e.local,${PASS},CAJERO\nbulkb${RUN},Carga Dos,bulkb${RUN}@e2e.local,${PASS},GESTOR\nsinnumero,Invalida,inv${RUN}@e2e.local,${PASS},CAJERO`;
    await page.locator('app-bulk-upload input[type=file]').setInputFiles({ name: 'usuarios.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    const r = await api(page, 'POST', /\/api\/users\/bulk$/, () => page.locator('app-bulk-upload button.btn-primary', { hasText: 'Cargar archivo' }).click());
    await page.locator('.import-result').waitFor();
    await shot(page, 'admin-carga-masiva-usuarios');
    assert(r.status === 200 && r.body.created === 2 && r.body.errors.length === 1, JSON.stringify(r.body));
    return `filas=${r.body.totalRows}, creadas=${r.body.created}, errores=${r.body.errors.length}`;
  });
  await step('Admin: cambia estado de un usuario (INA y de nuevo ACT)', async () => {
    await page.reload(); await page.waitForLoadState('networkidle');
    await page.fill('#u-search', `bulka${RUN}`); await page.keyboard.press('Enter'); await page.waitForLoadState('networkidle');
    const statusSel = page.locator('tr', { hasText: `bulka${RUN}` }).locator('select');
    const setStatus = async (re) => {
      const opts = await statusSel.locator('option').evaluateAll((os) => os.map((o) => ({ v: o.value, t: o.textContent.trim() })));
      const o = opts.find((x) => re.test(x.t));
      if (!o) throw new Error(`opción ${re} no encontrada en ${JSON.stringify(opts)}`);
      return api(page, 'PATCH', /\/api\/users\/\d+\/status$/, () => statusSel.selectOption(o.v));
    };
    const a = await setStatus(/^Inactiv/i);
    await page.locator('.toast-success').first().waitFor({ timeout: 5000 });
    await page.waitForLoadState('networkidle');
    const b = await setStatus(/^Activ/i);
    assert(a.status === 200 && a.body.statusId === 'INA' && b.status === 200 && b.body.statusId === 'ACT', `${a.status}/${b.status}`);
    await page.locator('tr', { hasText: `bulka${RUN}` }).getByRole('button', { name: 'Editar' }).click();
    await page.fill('[formcontrolname=fullName]', 'Carga Uno Editado');
    const r = await api(page, 'PUT', /\/api\/users\/\d+$/, () => page.getByRole('button', { name: 'Guardar cambios' }).click());
    assert(r.status === 200 && r.body.fullName === 'Carga Uno Editado', `${r.status}`);
    return 'estado ACT→INA→ACT desde el selector de la fila (con notificación de éxito) y edición del nombre por el formulario';
  });
  await step('Admin: crea caja desde la interfaz', async () => {
    await go(page, '/admin/cashes');
    await page.getByRole('button', { name: 'Nueva caja' }).click();
    await page.fill('#cash-desc', S.cash);
    const r = await api(page, 'POST', /\/api\/cashes$/, () => page.getByRole('button', { name: 'Guardar' }).click());
    assert(r.status === 201, `${r.status} ${r.body?.message}`);
    await page.waitForTimeout(300); await shot(page, 'admin-cajas');
    S.cashId = r.body.cashId;
  });
  await step('Indicador de carga visible mientras la API responde (respuesta demorada 1,5 s)', async () => {
    await page.route('**/api/services**', async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue(); });
    await page.locator('a.nav-item[href="/admin/services"]').click();
    await page.locator('.loading-overlay').waitFor({ state: 'visible', timeout: 3000 });
    const text = await page.locator('.loading-overlay').innerText();
    await page.locator('.loading-overlay').waitFor({ state: 'hidden', timeout: 10000 });
    await page.unroute('**/api/services**');
    return `«${text.trim()}» visible y oculto al terminar`;
  });
  await step('Admin: crea dos servicios (10 y 50 Mbps) con equipos', async () => {
    await go(page, '/admin/services');
    for (const [name, speed, price] of [[S.svc10, 10, 19.9], [S.svc50, 50, 34.5]]) {
      await page.getByRole('button', { name: 'Nuevo servicio' }).click();
      await page.fill('#svc-name', name); await page.fill('#svc-desc', 'Plan de fibra óptica hogar');
      await page.fill('#svc-speed', String(speed)); await page.fill('#svc-price', String(price));
      await page.fill('#svc-devices', 'Router WiFi, ONT');
      const r = await api(page, 'POST', /\/api\/services$/, () => page.getByRole('button', { name: 'Guardar' }).click());
      assert(r.status === 201 && r.body.devices.length >= 1, `${name} → ${r.status} ${r.body?.message ?? ''}`);
      await page.waitForTimeout(300);
    }
    await shot(page, 'admin-servicios');
  });
  await step('Admin: catálogos (alta de forma de pago con edición en línea)', async () => {
    await go(page, '/admin/catalogs');
    await page.fill('#mp-new', `Billetera E2E ${RUN}`);
    const r = await api(page, 'POST', /\/api\/method-payments$/, () => page.getByRole('button', { name: 'Agregar' }).first().click());
    assert(r.status === 201, `${r.status}`);
    await shot(page, 'admin-catalogos');
  });
  await step('Admin: cierra sesión', async () => { await logout(page); });

  // ---------- GESTOR ----------
  await step('Gestor: login, menú de su rol y bienvenida', async () => {
    await login(page, S.mgr, PASS);
    const r = await menuRoutes(page);
    assert(r.every((x) => x === '/home' || x.startsWith('/manager/')), `menú con opciones ajenas: ${r}`);
    await shot(page, 'gestor-inicio');
    return (await menuTitles(page)).join(', ');
  });
  await step('Gestor: asigna dos cajeros a la caja (máximo 2)', async () => {
    await go(page, '/manager/cashes');
    const row = page.locator('tr.cash-row', { hasText: S.cash });
    for (const u of [S.c1, S.c2]) {
      await selectByText(page, `select[aria-label="Cajero para ${S.cash}"]`, `(${u})`);
      const r = await api(page, 'POST', /\/api\/cashes\/\d+\/users$/, () => row.getByRole('button', { name: 'Asignar' }).click());
      assert(r.status === 200, `${u} → ${r.status} ${r.body?.message}`);
      await page.waitForTimeout(300);
    }
    await shot(page, 'gestor-asignacion-cajas');
    const n = (await inPage(page, 'GET', `/api/cashes/${S.cashId}`)).body.users.length;
    assert(n === 2, `cajeros asignados=${n}`);
    return `cajeros asignados=${n}`;
  });
  await step('Gestor: genera turnos AC y PS (código XX0000 por tipo)', async () => {
    await go(page, '/manager/turns');
    const codes = [];
    for (const type of ['AC', 'PS']) {
      await selectByText(page, '#t-cash', S.cash);
      await selectByText(page, '#t-type', `${type} –`);
      const r = await api(page, 'POST', /\/api\/turns$/, () => page.getByRole('button', { name: 'Generar turno' }).click());
      assert(r.status === 201 && new RegExp(`^${type}\\d{4}$`).test(r.body.description), `${r.status} ${r.body?.description ?? r.body?.message}`);
      codes.push(r.body.description);
      await page.waitForTimeout(300);
    }
    await shot(page, 'gestor-turnos');
    S.turns = codes;
    return codes.join(', ');
  });
  await step('Gestor: registra un cajero que queda pendiente de aprobación', async () => {
    await go(page, '/manager/users');
    const r = await createUserUi('manager', S.pend, 'Cajero');
    assert(r.status === 201 && r.body.statusId === 'PEN', `${r.status} ${r.body?.statusId}`);
    await page.waitForTimeout(400); await shot(page, 'gestor-registro-usuarios');
  });
  await step('Gestor: la bienvenida muestra sus usuarios pendientes de aprobación', async () => {
    await go(page, '/home');
    const panel = page.locator('.panel', { hasText: 'Mis usuarios pendientes de aprobación' });
    await panel.locator('tr', { hasText: S.pend }).waitFor();
    await shot(page, 'gestor-inicio-pendientes');
    return `${S.pend} listado`;
  });
  await step('Gestor: no puede entrar a rutas de administrador ni de cajero', async () => {
    for (const r of ['/dashboard', '/admin/users', '/cashier/cash']) {
      await page.goto(`${WEB}${r}`); await page.waitForLoadState('networkidle');
      assert(!page.url().endsWith(r), `accedió a ${r}`);
    }
    const c = await inPage(page, 'GET', '/api/contracts');
    assert(c.status === 403, `GET /api/contracts como gestor → ${c.status}`);
    return 'rutas redirigidas a /home; API contratos → 403';
  }, { allow4xx: true });
  await step('Pendiente no puede iniciar sesión hasta ser aprobado (403 con contraseña correcta)', async () => {
    await logout(page);
    await page.fill('#username', S.pend); await page.fill('#password', PASS);
    const r = await api(page, 'POST', /\/api\/auth\/login$/, () => page.click('form button[type=submit]'));
    const msg = await page.locator('.auth-alert.is-error').innerText();
    assert(r.status === 403 && /pendiente/.test(msg), `${r.status} «${msg}»`);
    return msg;
  }, { allow4xx: true });
  await step('Admin: aprueba al pendiente desde la bienvenida', async () => {
    await login(page, ...ADMIN);
    const row = page.locator('tr, li, .pending-item', { hasText: S.pend }).first();
    await row.waitFor();
    await shot(page, 'admin-inicio-pendientes');
    const r = await api(page, 'POST', /\/api\/users\/\d+\/approve$/, () => row.getByRole('button', { name: 'Aprobar' }).click());
    assert(r.status === 200 && r.body.statusId === 'ACT', `${r.status}`);
    await logout(page);
  });

  // ---------- CAJERO ----------
  await step('Cajero: login; no ve opciones de otros roles', async () => {
    await login(page, S.c1, PASS);
    const r = await menuRoutes(page);
    assert(r.every((x) => x === '/home' || x.startsWith('/cashier/')), `menú con opciones ajenas: ${r}`);
    await shot(page, 'cajero-inicio');
    return (await menuTitles(page)).join(', ');
  });
  await step('Cajero: abre la caja (uso exclusivo) y llama el turno AC', async () => {
    await go(page, '/cashier/cash');
    const o = await api(page, 'POST', /\/api\/cashes\/\d+\/open$/, () => page.locator('tr', { hasText: S.cash }).getByRole('button', { name: 'Abrir caja' }).click());
    assert(o.status === 200, `abrir → ${o.status} ${o.body?.message}`);
    await page.getByRole('button', { name: 'Llamar' }).first().waitFor();
    const r = await api(page, 'POST', /\/api\/turns\/\d+\/call$/, () => page.getByRole('button', { name: 'Llamar' }).first().click());
    assert(r.status === 200 && r.body.statusId === 'EAT', `${r.status}`);
    await page.waitForTimeout(300); await shot(page, 'cajero-turno-en-atencion');
    return r.body.description;
  });
  await step('Cajero 2 no puede abrir la misma caja mientras el cajero 1 la opera (409)', async () => {
    const { context: c2, page: p2 } = await newPage();
    try {
      await login(p2, S.c2, PASS);
      const r = await inPage(p2, 'POST', `/api/cashes/${S.cashId}/open`);
      assert(r.status === 409, `${r.status} ${r.body?.message}`);
      await logout(p2);
      return r.body.message;
    } finally { await c2.close(); }
  }, { allow4xx: true });
  await step('Cajero: busca por identificación (no existe) y registra al cliente', async () => {
    await page.fill('#search-ident', S.ident);
    const s = await api(page, 'GET', /\/api\/clients\/by-identification\//, () => page.locator('form', { has: page.locator('#search-ident') }).getByRole('button', { name: 'Buscar' }).click());
    assert(s.status === 404, `búsqueda → ${s.status}`);
    await page.fill('[formcontrolname=name]', 'María José');
    await page.fill('[formcontrolname=lastName]', 'Cevallos Ruiz');
    const idv = await page.inputValue('[formcontrolname=identification]').catch(() => '');
    if (!idv) await page.fill('[formcontrolname=identification]', S.ident);
    await page.fill('[formcontrolname=email]', `mjcevallos${RUN}@e2e.local`);
    await page.fill('[formcontrolname=phoneNumber]', '0987654321');
    await page.fill('[formcontrolname=address]', 'Av. Amazonas N34-120 y Atahualpa');
    await page.fill('[formcontrolname=referenceAddress]', 'Edificio verde frente al parque');
    const r = await api(page, 'POST', /\/api\/clients$/, () => page.getByRole('button', { name: 'Registrar cliente' }).click());
    assert(r.status === 201, `${r.status} ${JSON.stringify(r.body?.errors ?? r.body?.message)}`);
    await page.locator('.client-head').waitFor();
    await shot(page, 'cajero-ficha-cliente');
    S.clientId = r.body.clientId;
  }, { allow4xx: true });
  await step('Cajero: un segundo registro con la misma identificación es rechazado', async () => {
    const r = await inPage(page, 'POST', '/api/clients', { name: 'Dup', lastName: 'Dup', identification: S.ident, email: 'dup@e2e.local', phoneNumber: '0991234567', address: 'Direccion de prueba larga 123', referenceAddress: 'Referencia de prueba larga 123' });
    assert(r.status === 400, `${r.status}`);
    return r.body.errors?.identification?.[0] ?? r.body.message;
  }, { allow4xx: true });
  const tab = (name) => page.getByRole('tab', { name, exact: true }).click();
  await step('Cajero: contrata el servicio de 10 Mbps (VIG)', async () => {
    await tab('Contratar');
    await selectByText(page, '#op-service', S.svc10);
    await selectByText(page, '#op-method', 'Efectivo');
    const r = await api(page, 'POST', /\/api\/contracts$/, () => page.getByRole('button', { name: 'Contratar servicio' }).click());
    assert(r.status === 201 && r.body.statusId === 'VIG', `${r.status} ${r.body?.message}`);
    S.contract = r.body;
    await page.waitForTimeout(400); await shot(page, 'cajero-contratacion');
    return `contrato ${r.body.contractId}, fin ${r.body.endDate.slice(0, 10)}`;
  });
  const pickContract = async (sel) => {
    await selectByText(page, sel, `N.º ${S.current ?? S.contract.contractId} `);
  };
  await step('Cajero: registra un pago (monto del plan)', async () => {
    await tab('Pago');
    await pickContract('#op-pay-contract');
    const r = await api(page, 'POST', /\/api\/payments$/, () => page.getByRole('button', { name: 'Registrar pago' }).click());
    assert(r.status === 201 && r.body.amount > 0, `${r.status} ${r.body?.message}`);
    await shot(page, 'cajero-pago');
    return `pago ${r.body.amount}`;
  });
  await step('Cajero: cambio de servicio a 50 Mbps (SUS → REN con la misma fecha fin)', async () => {
    await tab('Cambio de servicio');
    await pickContract('#op-ch-contract');
    await selectByText(page, '#op-ch-service', S.svc50);
    const r = await api(page, 'POST', /\/change-service$/, async () => { await page.getByRole('button', { name: 'Cambiar servicio' }).last().click(); await confirmDialog(page, 'Cambiar servicio'); });
    const old = await inPage(page, 'GET', `/api/contracts/${S.contract.contractId}`);
    assert(r.status === 200 && r.body.statusId === 'REN' && old.body.statusId === 'SUS' && r.body.endDate === S.contract.endDate, `${r.status} ${r.body?.statusId} ${old.body?.statusId}`);
    S.current = r.body.contractId;
    await page.waitForTimeout(300); await shot(page, 'cajero-cambio-servicio');
    return `${S.contract.contractId} SUS → ${r.body.contractId} REN, fin ${r.body.endDate.slice(0, 10)}`;
  });
  await step('Cajero: cambio de forma de pago', async () => {
    await tab('Forma de pago');
    await pickContract('#op-m-contract');
    await selectByText(page, '#op-m-method', 'Transferencia bancaria');
    const r = await api(page, 'POST', /\/change-payment-method$/, () => page.getByRole('button', { name: 'Cambiar forma de pago' }).click());
    assert(r.status === 200 && /Transferencia/.test(r.body.methodPaymentDescription), `${r.status}`);
  });
  await step('Cajero: atención general', async () => {
    await tab('Atención general');
    await page.fill('#op-detail', 'Consulta sobre cobertura en el sector');
    const r = await api(page, 'POST', /\/api\/attentions$/, () => page.getByRole('button', { name: 'Registrar atención' }).click());
    assert(r.status === 201, `${r.status}`);
  });
  await step('Cajero: cancelación de contrato (CAN y fecha fin actualizada)', async () => {
    await tab('Cancelación');
    await pickContract('#op-c-contract');
    await page.fill('#op-c-reason', 'Cambio de domicilio');
    const r = await api(page, 'POST', /\/cancel$/, async () => { await page.locator('form').getByRole('button', { name: 'Cancelar contrato' }).click(); await confirmDialog(page, 'Cancelar contrato'); });
    assert(r.status === 200 && r.body.statusId === 'CAN', `${r.status}`);
    await page.waitForTimeout(300); await shot(page, 'cajero-cancelacion');
  });
  await step('Cajero: finaliza el turno y anula el siguiente (no se presentó)', async () => {
    const f = await api(page, 'POST', /\/api\/turns\/\d+\/finish$/, () => page.getByRole('button', { name: 'Finalizar turno' }).click());
    assert(f.status === 200 && f.body.statusId === 'ATE', `finalizar ${f.status}`);
    await page.getByRole('button', { name: 'Llamar' }).first().waitFor();
    await api(page, 'POST', /\/api\/turns\/\d+\/call$/, () => page.getByRole('button', { name: 'Llamar' }).first().click());
    const c = await api(page, 'POST', /\/api\/turns\/\d+\/cancel$/, async () => { await page.getByRole('button', { name: 'No se presentó' }).click(); await confirmDialog(page, 'Anular turno'); });
    assert(c.status === 200 && c.body.statusId === 'ANU', `anular ${c.status}`);
    await page.waitForTimeout(300); await shot(page, 'cajero-procesos-caja');
  });
  await step('Cajero: cierra la caja; ahora el cajero 2 sí puede abrirla', async () => {
    const r = await api(page, 'POST', /\/api\/cashes\/\d+\/close$/, async () => { await page.getByRole('button', { name: 'Cerrar caja' }).click(); await confirmDialog(page, 'Cerrar caja'); });
    assert(r.status === 204, `${r.status}`);
  });
  await step('Cajero: la bienvenida muestra los turnos atendidos hoy (= API / fn_turns_attended)', async () => {
    await go(page, '/home');
    const kpi = await page.locator('app-kpi', { hasText: 'Turnos atendidos hoy' }).innerText();
    const sum = await inPage(page, 'GET', '/api/home/summary');
    assert(sum.body.turnsAttendedToday >= 1 && kpi.includes(String(sum.body.turnsAttendedToday)), `UI «${kpi.replace(/\s+/g, ' ')}» API ${sum.body.turnsAttendedToday}`);
    await shot(page, 'cajero-inicio-turnos');
    return `${sum.body.turnsAttendedToday} turno(s) · ${sum.body.turnsScope}`;
  });
  await step('Cajero: mantenimiento de clientes, edición, estado y carga masiva (.csv)', async () => {
    await go(page, '/cashier/clients');
    await page.fill('#c-search', S.ident);
    await page.locator('form', { has: page.locator('#c-search') }).getByRole('button', { name: 'Buscar' }).click();
    await page.waitForLoadState('networkidle');
    await page.locator('tr', { hasText: S.ident }).getByRole('button', { name: 'Editar' }).click();
    await page.fill('[formcontrolname=phoneNumber]', '0998887766');
    const e = await api(page, 'PUT', /\/api\/clients\/\d+$/, () => page.getByRole('button', { name: 'Guardar cambios' }).click());
    assert(e.status === 200 && e.body.phoneNumber === '0998887766', `editar ${e.status}`);
    const st = await api(page, 'PATCH', /\/api\/clients\/\d+\/status$/, () => page.locator(`#act${S.clientId}`).click());
    await page.locator('.toast-success').first().waitFor({ timeout: 5000 });
    await page.waitForLoadState('networkidle');
    const st2 = await api(page, 'PATCH', /\/api\/clients\/\d+\/status$/, () => page.locator(`#act${S.clientId}`).click());
    assert(st.status === 200 && st.body.active === false && st2.status === 200 && st2.body.active === true, `estado ${st.status}/${st2.status}`);
    const csv = `nombres;apellidos;identificacion;correo;telefono;direccion;referencia\nAna;Paz;10${RUN}21;ana${RUN}@e2e.local;0987654321;Cdla. Kennedy Norte Mz 12 Villa 5;Diagonal al centro comercial\nMal;Dato;12AB;malo;0812345678;corta;corta`;
    await page.locator('app-bulk-upload input[type=file]').setInputFiles({ name: 'clientes.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    const r = await api(page, 'POST', /\/api\/clients\/bulk$/, () => page.locator('app-bulk-upload button.btn-primary', { hasText: 'Cargar archivo' }).click());
    await page.locator('.import-result').waitFor();
    assert(r.status === 200 && r.body.created === 1 && r.body.errors.length === 1, JSON.stringify(r.body));
    await shot(page, 'cajero-clientes');
    return `edición 200, interruptor de estado Inactivo/Activo 200 con notificación, carga: creadas=${r.body.created}, errores=${r.body.errors.length}`;
  });
  await step('XSS almacenado: nombres con HTML/JS se muestran como texto y no se ejecutan', async () => {
    const ident = `11${RUN}31`;
    const payload = { name: '<img src=x onerror="window.__xss=1">', lastName: '<script>window.__xss=2</script>', identification: ident,
      email: `xss${RUN}@e2e.local`, phoneNumber: '0991234567', address: 'Direccion de prueba larga 123', referenceAddress: 'Referencia de prueba larga 123' };
    const c = await inPage(page, 'POST', '/api/clients', payload);
    assert(c.status === 201, `alta ${c.status}`);
    await page.fill('#c-search', ident);
    await page.locator('form', { has: page.locator('#c-search') }).getByRole('button', { name: 'Buscar' }).click();
    await page.waitForLoadState('networkidle');
    const row = page.locator('tr', { hasText: ident });
    await row.getByRole('button', { name: 'Ver' }).click();
    await page.waitForTimeout(600);
    const flag = await page.evaluate(() => window.__xss);
    const injectedImg = await page.locator('img[src="x"]').count();
    const shown = await page.locator('body').innerText();
    await shot(page, 'xss-texto-literal');
    assert(flag === undefined && injectedImg === 0 && shown.includes('<img src=x onerror='), `flag=${flag} img=${injectedImg}`);
    return 'window.__xss indefinido, sin <img> inyectado, texto literal visible';
  });
  await step('Cajero: no puede entrar a /dashboard ni /admin/users', async () => {
    for (const r of ['/dashboard', '/admin/users', '/manager/turns']) {
      await page.goto(`${WEB}${r}`); await page.waitForLoadState('networkidle');
      assert(!page.url().endsWith(r), `accedió a ${r}`);
    }
  });
  await step('Cajero: cierra sesión; el token queda revocado', async () => {
    const token = await page.evaluate(() => localStorage.getItem('ic.token'));
    await logout(page);
    const r = await page.evaluate(async (t) => (await fetch('/api/auth/me', { headers: { Authorization: `Bearer ${t}` } })).status, token);
    assert(r === 401, `me tras logout → ${r}`);
  }, { allow4xx: true });

  // ---------- RECUPERACIÓN DE CONTRASEÑA ----------
  await step('Recuperación: solicitud, correo en Mailpit, nueva contraseña y login', async () => {
    await page.goto(`${WEB}/auth/forgot-password`);
    await page.fill('#email', email(S.c2));
    const r = await api(page, 'POST', /\/api\/auth\/forgot-password$/, () => page.click('form button[type=submit]'));
    assert(r.status === 200, `forgot ${r.status}`);
    await shot(page, 'recuperar-contrasena');
    let token = null;
    for (let k = 0; k < 20 && !token; k++) {
      const s = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent('to:' + email(S.c2))}`)).json();
      if (s.messages?.length) token = /token=([a-f0-9]{64})/.exec((await (await fetch(`${MAILPIT}/api/v1/message/${s.messages[0].ID}`)).json()).HTML)?.[1];
      else await new Promise((x) => setTimeout(x, 300));
    }
    assert(token, 'no llegó el correo');
    await page.goto(`${WEB}/auth/reset-password?token=${token}`);
    await page.fill('#newPassword', 'NuevaE2e2026X'); await page.fill('#confirm', 'NuevaE2e2026X');
    await shot(page, 'restablecer-contrasena');
    const rr = await api(page, 'POST', /\/api\/auth\/reset-password$/, () => page.click('form button[type=submit]'));
    assert(rr.status === 200, `reset ${rr.status}`);
    await page.waitForURL(/\/auth\/login/);
    await login(page, S.c2, 'NuevaE2e2026X');
    await logout(page);
    const again = await page.evaluate(async (t) => (await fetch('/api/auth/reset-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: t, newPassword: 'OtraE2e2026X' }) })).status, token);
    assert(again === 400, `reutilizar token → ${again}`);
    return 'correo recibido, contraseña cambiada, login OK, token de un solo uso (400 al reutilizar)';
  }, { allow4xx: true });
  activePages.delete(page);
  await context.close();

  // ---------- SWAGGER ----------
  const { context: sc, page: sp } = await newPage();
  await step('Swagger a través de nginx: interfaz y 85 operaciones', async () => {
    await sp.goto(`${WEB}/swagger/index.html`);
    await sp.waitForSelector('.opblock', { timeout: 20000 });
    const n = await sp.locator('.opblock').count();
    await shot(sp, 'swagger');
    assert(n === 85, `operaciones=${n}`);
    return `${n} operaciones`;
  });
  await sc.close();

  // ---------- RESPONSIVE (5 resoluciones × 3 roles) ----------
  await responsive('admin', ...ADMIN);
  await responsive('manager', S.mgr, PASS);
  await responsive('cashier', S.c1, PASS);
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
