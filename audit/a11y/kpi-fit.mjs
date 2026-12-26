// ¿Se corta el importe de la tarjeta "Recaudación" del dashboard? Mide el valor real y uno de 13 caracteres en 5 anchos.
//   PW=clave-admin [SHOT=captura.png] node kpi-fit.mjs
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const p = await b.newPage();
await p.goto('http://localhost:4210/auth/login', { waitUntil: 'networkidle0' });
await p.type('#username', 'admin2025'); await p.type('#password', process.env.PW);
await Promise.all([p.waitForNavigation({ waitUntil: 'networkidle0' }), p.click('form button[type=submit]')]);
await p.evaluate(() => { history.pushState({}, '', '/dashboard'); dispatchEvent(new PopStateEvent('popstate')); });
await p.waitForSelector('.kpi-feature .kpi-value');
for (const width of [1366, 1024, 768, 390, 320]) {
  await p.setViewport({ width, height: 900 }); await new Promise(r => setTimeout(r, 400));
  // Además del valor real, se prueba un importe de 13 caracteres.
  const r = await p.evaluate(() => [...document.querySelectorAll('.kpi-value')].map(v => ({ text: v.textContent.trim(), clipped: v.scrollWidth > v.clientWidth + 1 || v.getBoundingClientRect().right > v.closest('.kpi').getBoundingClientRect().right, font: getComputedStyle(v).fontSize })).filter(x => x.text.includes('$')));
  const big = await p.evaluate(() => { const v = document.querySelector('.kpi-feature .kpi-value'); const old = v.textContent; v.textContent = '$12.345.678,90'; const k = v.closest('.kpi').getBoundingClientRect(); const res = { clipped: v.scrollWidth > v.clientWidth + 1 || v.getBoundingClientRect().right > k.right, h: Math.round(v.getBoundingClientRect().height) }; v.textContent = old; return res; });
  console.log(width, JSON.stringify(r), 'grande:', JSON.stringify(big));
}
if (process.env.SHOT) { await p.setViewport({ width: 1366, height: 900 }); await (await p.$('.kpi-grid:nth-of-type(2)') ?? p).screenshot({ path: process.env.SHOT }); }
await b.close();
