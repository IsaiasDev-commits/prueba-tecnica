// Comprobación visual de la fase 6 en Chrome sobre la base de volumen (100 000 clientes, seed-volume.sql):
// listados paginados en el servidor, filtros, conteos y evolución diaria del dashboard.
//
//   WEB=http://localhost:4210 ADMIN=admin2025:<clave> node docs/evidence/phase6/ui-check.mjs
//
// Usa playwright-core de audit/e2e (npm ci allí). Escribe capturas y ui-check.json junto a este archivo.
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(HERE, '..', '..', '..', 'audit', 'e2e', 'package.json'));
const { chromium } = require('playwright-core');

const WEB = (process.env.WEB ?? 'http://localhost:4210').replace(/\/$/, '');
const [USER, PASS] = (process.env.ADMIN ?? 'admin2025:').split(':');
// Cajero del sembrado de volumen (seed-volume.sql + contraseña fijada para la medición): la pantalla de clientes es del cajero.
const [CUSER, CPASS] = (process.env.CASHIER ?? 'cajeroperf1:').split(':');
const OUT = join(HERE, 'ui');
mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); };

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
const requests = [];
page.on('request', r => { if (r.url().includes('/api/')) requests.push({ method: r.method(), url: r.url().replace(WEB, ''), headers: r.headers() }); });
const responses = [];
page.on('response', async r => {
  if (!r.url().includes('/api/')) return;
  responses.push({ url: r.url().replace(WEB, ''), status: r.status(), bytes: Number(r.headers()['content-length'] ?? 0) });
});
let step = 'inicio';
const waitApi = (re, action) => (step = String(re), 0) || Promise.all([page.waitForResponse(r => re.test(r.url()), { timeout: 30000 }), action()]).then(([r]) => r);
const text = async sel => (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ').trim();

try {
  // Navegación por el menú (como un usuario), sin recargar la aplicación.
  const login = async (u, p) => {
    await page.context().clearCookies();
    await page.goto(`${WEB}/auth/login`);
    await page.fill('#username', u);
    await page.fill('#password', p);
    await waitApi(/\/api\/auth\/login$/, () => page.click('form button[type=submit]'));
    await page.waitForURL(/\/home$/);
  };
  const nav = route => page.click(`a.nav-item[href="${route}"]`);

  await login(CUSER, CPASS);
  // Clientes: 100 000 registros, una página de 20 desde el servidor.
  const first = await waitApi(/\/api\/clients\?/, () => nav('/cashier/clients'));
  const firstBody = await first.json();
  check('Clientes: la API devuelve una página (20 de 100 000)', firstBody.items.length === 20 && firstBody.totalCount === 100000,
    `items=${firstBody.items.length} total=${firstBody.totalCount}`);
  await page.waitForSelector('nav.paginator');
  check('Clientes: el paginador muestra el total del servidor', /de 100000/.test(await text('nav.paginator')), await text('nav.paginator'));
  await page.screenshot({ path: join(OUT, 'clientes-pagina-1.png') });
  const second = await waitApi(/\/api\/clients\?.*page=2/, () => page.click('nav.paginator button:has-text("Siguiente")'));
  check('Clientes: "Siguiente" pide la página 2 al servidor', second.status() === 200 && (await second.json()).page === 2);
  await page.waitForFunction(() => /Página 2 de/.test(document.querySelector('nav.paginator')?.textContent ?? ''));
  await page.screenshot({ path: join(OUT, 'clientes-pagina-2.png') });

  // Búsqueda por nombre en el servidor.
  await page.fill('#c-search', 'Mora');
  const search = await waitApi(/\/api\/clients\?.*search=Mora/, () => page.click('form[role=search] button[type=submit]'));
  const searchBody = await search.json();
  check('Clientes: la búsqueda va al servidor y vuelve a la página 1', searchBody.page === 1 && searchBody.totalCount > 0 &&
    searchBody.items.every(c => /mora/i.test(`${c.name} ${c.lastName} ${c.email}`)), `total=${searchBody.totalCount}`);
  await page.screenshot({ path: join(OUT, 'clientes-busqueda.png') });

  // Usuarios: filtros y conteos del servidor.
  await login(USER, PASS);
  const users = await waitApi(/\/api\/users\?/, () => nav('/admin/users'));
  const usersBody = await users.json();
  check('Usuarios: página de 20 con el total del servidor', usersBody.items.length === 20 && usersBody.totalCount > 2000, `total=${usersBody.totalCount}`);
  await page.waitForSelector('[role=tablist] button .n');
  const allTab = await text('[role=tablist] button:first-child .n');
  check('Usuarios: el conteo "Todos" viene del dashboard, no de la página', Number(allTab) > 2000, `Todos=${allTab}`);
  const filtered = await waitApi(/\/api\/users\?.*search=usrperf12/, () => page.fill('#u-search', 'usrperf12'));
  check('Usuarios: la búsqueda (con espera) filtra en el servidor', (await filtered.json()).items.every(u => u.username.includes('usrperf12')));
  await page.screenshot({ path: join(OUT, 'usuarios.png') });

  // Dashboard: evolución diaria desde `daily`, sin descargar turnos ni pagos.
  responses.length = 0;
  const ops = await waitApi(/\/api\/dashboard\/operations/, () => nav('/dashboard'));
  const opsBody = await ops.json();
  check('Dashboard: operations incluye la actividad diaria', Array.isArray(opsBody.daily) && opsBody.daily.length > 0, `días=${opsBody.daily.length}`);
  await page.waitForTimeout(1500);
  const heavy = responses.filter(r => /\/api\/(turns|payments)(\?|$)/.test(r.url));
  check('Dashboard: no descarga los listados de turnos ni pagos', heavy.length === 0, heavy.map(r => r.url).join(', '));
  await page.screenshot({ path: join(OUT, 'dashboard.png'), fullPage: true });
} catch (e) {
  check('Recorrido sin excepciones', false, `${step}: ${String(e).slice(0, 300)}`);
  await page.screenshot({ path: join(OUT, 'error.png') }).catch(() => {});
} finally {
  await browser.close();
}

const failed = results.filter(r => !r.ok).length;
writeFileSync(join(HERE, 'ui-check.json'), JSON.stringify({ web: WEB, date: new Date().toISOString(), failed, results }, null, 2));
console.log(`${results.length - failed}/${results.length} OK`);
process.exit(failed ? 1 : 0);
