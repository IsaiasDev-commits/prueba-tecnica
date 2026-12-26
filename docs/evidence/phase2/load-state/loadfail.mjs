// Sirve dist con la API respondiendo 503 (salvo menú) y captura pantallas de administración con sesión simulada.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../../../audit/e2e/package.json', import.meta.url));
const { chromium } = require('playwright-core');
const [, , dist, outPrefix, role = 'ADMINISTRADOR', ...routeArgs] = process.argv;
// Archivos del build sin salir de la carpeta: la ruta se normaliza y se comprueba antes de leer, y se lee sin un
// stat previo (sin ventana entre comprobar y abrir). Cualquier otra ruta es una ruta de Angular: index.html.
const root = resolve(dist);
const staticFile = async (urlPath) => {
  try {
    const file = resolve(root, `.${decodeURIComponent(urlPath)}`);
    if (file.startsWith(root + sep)) return { file, body: await readFile(file) };
  } catch { /* ruta mal codificada, inexistente o directorio */ }
  const file = join(root, 'index.html');
  return { file, body: await readFile(file) };
};
const ROLE_IDS = { ADMINISTRADOR: 1, GESTOR: 2, CAJERO: 3 };
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
let failApi = true;
const server = createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  if (url.startsWith('/api/')) {
    if (url.startsWith('/api/menu')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('[]'); }
    if (failApi) { res.writeHead(503, { 'content-type': 'application/json' }); return res.end('{"status":503,"message":"Servicio no disponible (simulado)."}'); }
    res.writeHead(200, { 'content-type': 'application/json' }); return res.end(url.startsWith('/api/attention-types') ? '[{"id":"AC","description":"Atención"}]' : '[]');
  }
  const { file, body } = await staticFile(url);
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
  res.end(body);
}).listen(4399, 'localhost'); // solo en este equipo, no en la red
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
await page.addInitScript(([role, rolId]) => {
  localStorage.setItem('ic.token', 'x.y.z');
  localStorage.setItem('ic.expires', new Date(Date.now() + 3600e3).toISOString());
  localStorage.setItem('ic.user', JSON.stringify({ userId: 1, username: 'admin', fullName: 'Admin', email: 'a@a', rolId, rolName: role, statusId: 'ACT' }));
}, [role, ROLE_IDS[role]]);
const results = [];
const routes = routeArgs.length ? routeArgs : ['admin/users', 'admin/cashes', 'admin/services', 'admin/catalogs'];
for (const route of routes) {
  failApi = true;
  await page.goto(`http://localhost:4399/${route}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(300);
  const retry = page.getByRole('button', { name: 'Reintentar' });
  const n = await retry.count();
  const skeletons = await page.locator('app-skeleton').count();
  await page.screenshot({ path: `${outPrefix}-${route.replaceAll('/', '-')}-error.png` });
  failApi = false;
  if (n) { await retry.first().click(); await page.waitForTimeout(400); }
  const after = await page.getByRole('button', { name: 'Reintentar' }).count();
  results.push({ route, retryButtons: n, skeletonsWhileError: skeletons, retryButtonsAfterRecovery: after });
}
console.log(JSON.stringify(results, null, 1));
await browser.close(); server.close();
