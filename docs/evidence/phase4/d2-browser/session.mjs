// D-2 en un navegador real contra la API real: token solo en memoria, cookie HttpOnly, recarga, pestañas y logout.
// Uso: node session.mjs <dist> <api-base> <usuario> <contraseña>
// Sirve el build en http://localhost:4398 y reenvía /api a la API (como nginx o el proxy de ng serve).
import { createServer, request } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../../../audit/e2e/package.json', import.meta.url));
const { chromium } = require('playwright-core');
const [, , dist, api, username, password] = process.argv;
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
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const apiUrl = new URL(api);
const server = createServer(async (req, res) => {
  if (req.url.startsWith('/api/')) {
    const upstream = request({ host: apiUrl.hostname, port: apiUrl.port, path: req.url, method: req.method, headers: req.headers }, r => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    return req.pipe(upstream);
  }
  const { file, body } = await staticFile(req.url.split('?')[0]);
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
  res.end(body);
}).listen(4398, 'localhost'); // solo en este equipo, no en la red

const results = [];
const check = (name, ok, detail = '') => { results.push(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); };
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  const refreshes = [];
  page.on('request', r => { if (r.url().endsWith('/api/auth/refresh')) refreshes.push(r.url()); });

  await page.goto('http://localhost:4398/auth/login');
  await page.fill('#username', username);
  await page.fill('#password', password);
  await page.click('button[type=submit]');
  await page.waitForURL('**/home');
  check('login lleva a /home', true);

  const storage = await page.evaluate(() => JSON.stringify(Object.fromEntries(Object.entries(localStorage))));
  check('localStorage sin token', !/eyJ/.test(storage) && !storage.includes('ic.token'), storage);
  const visible = await page.evaluate(() => document.cookie);
  check('document.cookie no ve la cookie de refresco', !visible.includes('ic_refresh'), JSON.stringify(visible));
  const cookie = (await context.cookies()).find(c => c.name === 'ic_refresh');
  check('cookie ic_refresh HttpOnly/Secure/SameSite=Strict/Path=/api/auth',
    cookie?.httpOnly && cookie?.secure && cookie?.sameSite === 'Strict' && cookie?.path === '/api/auth', JSON.stringify(cookie && { httpOnly: cookie.httpOnly, secure: cookie.secure, sameSite: cookie.sameSite, path: cookie.path }));

  const before = refreshes.length;
  await page.reload();
  await page.waitForLoadState('networkidle');
  check('tras recargar sigue en /home', page.url().endsWith('/home'), page.url());
  check('la recarga renovó una sola vez', refreshes.length - before === 1, `${refreshes.length - before} renovaciones`);
  const rotated = (await context.cookies()).find(c => c.name === 'ic_refresh');
  check('la cookie rotó', rotated && rotated.value !== cookie.value);

  const second = await context.newPage();
  await second.goto('http://localhost:4398/home');
  await second.waitForLoadState('networkidle');
  check('una pestaña nueva entra con la misma sesión', second.url().endsWith('/home'), second.url());
  await second.reload();
  await second.waitForLoadState('networkidle');
  await page.reload();
  await page.waitForLoadState('networkidle');
  check('recargas alternas en dos pestañas no disparan la detección de reutilización',
    page.url().endsWith('/home') && second.url().endsWith('/home'), `${page.url()} | ${second.url()}`);

  for (let i = 0; i < 3; i++) {
    await Promise.all([page.reload(), second.reload()]);
    await Promise.all([page.waitForLoadState('networkidle'), second.waitForLoadState('networkidle')]);
  }
  check('3 recargas simultáneas de las dos pestañas mantienen la sesión (Web Locks)',
    page.url().endsWith('/home') && second.url().endsWith('/home'), `${page.url()} | ${second.url()}`);

  await page.getByRole('button', { name: 'Cerrar sesión' }).first().click();
  await page.waitForURL('**/auth/login');
  check('logout borra la cookie', !(await context.cookies()).some(c => c.name === 'ic_refresh'));
  await page.goto('http://localhost:4398/home');
  await page.waitForURL('**/auth/login**');
  check('tras logout, /home redirige al login', true, page.url());
} catch (e) {
  check('ejecución', false, e.message.split('\n')[0]);
} finally {
  await browser.close();
  server.close();
  console.log(results.join('\n'));
}
