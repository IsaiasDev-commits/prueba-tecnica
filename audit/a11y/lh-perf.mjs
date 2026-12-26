// Rendimiento de carga de /auth/login con Lighthouse (fase 12): n ejecuciones por perfil y mediana. Sirvió para medir
// el coste de desactivar inlineCritical al introducir la CSP (docs/PERFORMANCE.md, «CSP y CSS crítico»).
//
//   cd audit/a11y && npm ci
//   node lh-perf.mjs http://localhost:4700/auth/login despues ../../docs/evidence/phase12/lighthouse-login-after.json
import lighthouse from 'lighthouse';
import desktop from 'lighthouse/core/config/desktop-config.js';
import { launch } from 'chrome-launcher'; // dependencia directa de lighthouse
import { writeFileSync } from 'node:fs';

const [url, label, out] = process.argv.slice(2);
const N = 5, res = {};
const chrome = await launch({ chromePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', chromeFlags: ['--headless=new', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--window-size=1350,940'] });
// «red lenta»: perfil de escritorio con la limitación simulada de un móvil 4G lento (la emulación móvil de Lighthouse
// no pinta en Chrome sin interfaz en este equipo: NO_FCP).
const slow = { ...desktop, settings: { ...desktop.settings, throttling: { rttMs: 150, throughputKbps: 1638.4, cpuSlowdownMultiplier: 4, requestLatencyMs: 562.5, downloadThroughputKbps: 1474.56, uploadThroughputKbps: 675 } } };
for (const [profile, config] of [['red_lenta', slow], ['escritorio', desktop]]) {
  const runs = [];
  for (let i = 0; i < N; i++) {
    const { lhr } = await lighthouse(url, { port: chrome.port, onlyCategories: ['performance'], logLevel: 'error' }, config);
    const a = lhr.audits;
    if (lhr.runtimeError) console.log('runtimeError', JSON.stringify(lhr.runtimeError));
    runs.push({ score: Math.round(lhr.categories.performance.score * 100), fcp: a['first-contentful-paint'].numericValue, lcp: a['largest-contentful-paint'].numericValue, tbt: a['total-blocking-time'].numericValue, cls: a['cumulative-layout-shift'].numericValue ?? NaN });
  }
  const med = k => { const v = runs.map(r => r[k]).sort((x, y) => x - y); return v[Math.floor(v.length / 2)]; };
  res[profile] = { mediana: { score: med('score'), fcp_ms: Math.round(med('fcp')), lcp_ms: Math.round(med('lcp')), tbt_ms: Math.round(med('tbt')), cls: Number(med('cls')) }, runs };
  console.log(label, profile, JSON.stringify(res[profile].mediana));
}
await chrome.kill();
writeFileSync(out, JSON.stringify({ url, label, fecha: new Date().toISOString(), n: N, ...res }, null, 1));
