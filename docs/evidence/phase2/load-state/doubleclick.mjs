// Doble envío de «Abrir caja» con la API respondiendo en 800 ms: cuenta cuántos POST /open llegan al servidor.
// Ratón: dos clics (el overlay global de carga intercepta el segundo). Teclado: dos Enter con el botón enfocado (el overlay no lo impide).
// Uso: node doubleclick.mjs <dist>
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../../../audit/e2e/package.json', import.meta.url));
const { chromium } = require('playwright-core');
const [, , dist, mode = 'mouse'] = process.argv;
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
let opens = 0;
const json = (res, body, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
const server = createServer(async (req, res) => {
  const url = req.url.split('?')[0];
  if (url.startsWith('/api/')) {
    if (url === '/api/cashes/session') return json(res, null);
    if (url === '/api/cashes/mine') return json(res, [{ cashId: 7, cashDescription: 'Caja 7', active: true, users: [], sessionUsername: null }]);
    if (url === '/api/cashes/7/open' && req.method === 'POST') {
      opens++;
      return setTimeout(() => json(res, { cashSessionId: 1, cashId: 7, cashDescription: 'Caja 7', startDate: new Date().toISOString() }), 800);
    }
    return json(res, []);
  }
  const { file, body } = await staticFile(url);
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
  res.end(body);
}).listen(4399, 'localhost'); // solo en este equipo, no en la red
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
await page.addInitScript(() => {
  localStorage.setItem('ic.token', 'x.y.z');
  localStorage.setItem('ic.expires', new Date(Date.now() + 3600e3).toISOString());
  localStorage.setItem('ic.user', JSON.stringify({ userId: 3, username: 'cajero01', fullName: 'Cajero', email: 'c@c', rolId: 3, rolName: 'CAJERO', statusId: 'ACT' }));
});
await page.goto('http://localhost:4399/cashier/cash', { waitUntil: 'networkidle' });
const button = page.getByRole('button', { name: 'Abrir caja' });
let disabledDuringRequest;
if (mode === 'keyboard') {
  await button.focus();
  await page.keyboard.press('Enter');
  disabledDuringRequest = await button.isDisabled().catch(() => 'n/a');
  await page.keyboard.press('Enter');
} else {
  await button.click();
  disabledDuringRequest = await button.isDisabled().catch(() => 'n/a');
  await button.click({ force: true, timeout: 1000 }).catch(() => undefined);
}
await page.waitForTimeout(1500);
console.log(JSON.stringify({ mode, postOpenRequests: opens, disabledDuringRequest }));
await browser.close(); server.close();
