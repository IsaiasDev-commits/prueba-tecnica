// Accesibilidad con Lighthouse (fase 7) en login, inicio y caja (selección y en operación), con la sesión real de un cajero.
//
//   cd audit/a11y && npm ci
//   WEB=http://localhost:4210 CASHIER=usuario:clave LABEL=before node a11y.mjs
//
// Receta de Lighthouse para páginas con sesión: puppeteer inicia sesión en un Chrome y Lighthouse audita en ese mismo
// navegador (port) sin borrar el almacenamiento, así la aplicación restaura la sesión con la cookie de refresco (D-2).
// Resultados en docs/evidence/phase7/lighthouse/<LABEL>/.
import lighthouse from 'lighthouse';
import desktop from 'lighthouse/core/config/desktop-config.js';
import puppeteer from 'puppeteer-core';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = (process.env.WEB ?? 'http://localhost:4210').replace(/\/$/, '');
const [USER, PASS] = (process.env.CASHIER ?? 'cajeroperf1:').split(':');
const LABEL = process.env.LABEL ?? 'run';
const OUT = join(HERE, '..', '..', 'docs', 'evidence', 'phase7', 'lighthouse', LABEL);
const PORT = 9334;
mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true, args: [`--remote-debugging-port=${PORT}`], defaultViewport: null,
});

async function audit(name, path) {
  const result = await lighthouse(`${WEB}${path}`, { port: PORT, disableStorageReset: true, onlyCategories: ['accessibility'], logLevel: 'error' }, desktop);
  const { lhr } = result;
  writeFileSync(join(OUT, `${name}.json`), JSON.stringify(lhr, null, 1));
  const weighted = new Set(lhr.categories.accessibility.auditRefs.filter(r => r.weight > 0).map(r => r.id));
  const failing = Object.values(lhr.audits)
    .filter(a => weighted.has(a.id) && a.score !== null && a.score < 1)
    .map(a => ({ id: a.id, title: a.title, items: (a.details?.items ?? []).map(i => i.node?.snippet ?? '').slice(0, 10) }));
  return { page: name, path, finalUrl: lhr.finalDisplayedUrl.replace(WEB, ''), score: Math.round(lhr.categories.accessibility.score * 100), failing };
}

const results = [await audit('login', '/auth/login')];
const page = await browser.newPage();
await page.goto(`${WEB}/auth/login`, { waitUntil: 'networkidle0' });
await page.type('#username', USER);
await page.type('#password', PASS);
await Promise.all([page.waitForNavigation({ waitUntil: 'networkidle0' }), page.click('form button[type=submit]')]);
if (!page.url().endsWith('/home')) throw new Error(`El inicio de sesión no llegó a /home: ${page.url()}`);
results.push(await audit('inicio', '/home'));
results.push(await audit('caja', '/cashier/cash'));

// Caja en operación: abre la primera caja disponible (si no hay una abierta), audita el espacio de trabajo y la cierra.
await page.goto(`${WEB}/cashier/cash`, { waitUntil: 'networkidle0' });
const open = await page.$('xpath/.//button[normalize-space()="Abrir caja" and not(@disabled)]');
if (open) {
  await open.click();
  // Diálogo del fondo inicial (fase 8): se abre con el valor propuesto (0).
  await (await page.waitForSelector('xpath/.//div[@role="dialog"]//button[normalize-space()="Abrir caja"]')).click();
  await page.waitForSelector('.cash-bar');
}
results.push(await audit('caja-operando', '/cashier/cash'));
if (open) {
  await page.goto(`${WEB}/cashier/cash`, { waitUntil: 'networkidle0' });
  await (await page.waitForSelector('xpath/.//div[contains(@class,"cash-bar")]//button[normalize-space()="Cerrar caja"]')).click();
  // Arqueo (fase 8): se declara el efectivo esperado que muestra el diálogo, así que no hace falta observación.
  await page.waitForSelector('#close-declared', { visible: true });
  const expected = await page.$eval('.count-expected dd', e => e.textContent.replace(/[^\d,]/g, '').replace(',', '.'));
  await page.type('#close-declared', expected);
  await (await page.waitForSelector('xpath/.//div[@role="dialog"]//button[normalize-space()="Cerrar caja"]')).click();
  await page.waitForSelector('xpath/.//h2[normalize-space()="Seleccione la caja a operar"]');
}
await browser.close();

writeFileSync(join(OUT, 'summary.json'), JSON.stringify(results, null, 2));
for (const r of results) {
  console.log(`${r.page.padEnd(8)} ${r.score}  (${r.finalUrl})`);
  for (const f of r.failing) console.log(`   - ${f.id}: ${f.title}${f.items.length ? '\n       ' + f.items.join('\n       ') : ''}`);
}
