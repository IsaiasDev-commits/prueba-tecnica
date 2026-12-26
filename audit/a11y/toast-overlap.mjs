// Qué controles tapan tres avisos apilados en la posición anterior (arriba a la derecha) y en la actual (abajo al
// centro), por pantalla, con 1366 px y 390 px de ancho. Un control cuenta como tapado si el punto central de su
// caja está debajo de un aviso (ahí el aviso se lleva el clic).
//
//   WEB=http://localhost:4210 PA=clave-admin PC=clave-gestor-y-cajero node toast-overlap.mjs
import puppeteer from 'puppeteer-core';
const W = (process.env.WEB ?? 'http://localhost:4210').replace(/\/$/, '');
const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const covered = async (p, pos) => p.evaluate(pos => {
  const stack = document.querySelector('.toast-stack');
  if (pos === 'old') Object.assign(stack.style, { top: '0.875rem', right: '0.875rem', bottom: 'auto', left: 'auto', transform: 'none' });
  else stack.removeAttribute('style');
  stack.innerHTML = Array.from({ length: 3 }, (_, i) => `<div class="toast app-toast show"><div><div class="toast-title">Aviso ${i}</div><div class="toast-msg">Operación registrada correctamente.</div></div></div>`).join('');
  const hits = [...document.querySelectorAll('button, a.btn, input, select')].filter(b => b.offsetParent).map(b => {
    const r = b.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) return null;
    const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return top && top.closest('.toast-stack') ? (b.getAttribute('aria-label') || b.textContent.trim() || b.id || b.name || b.tagName).slice(0, 30) : null;
  }).filter(Boolean);
  stack.innerHTML = ''; stack.removeAttribute('style');
  return hits;
}, pos);
const roles = [['admin2025', process.env.PA, ['/dashboard', '/admin/users', '/admin/cashes', '/admin/services', '/admin/catalogs']],
  ['gestorperf1', process.env.PC, ['/manager/turns', '/manager/cashes', '/manager/users']], ['cajeroperf1', process.env.PC, ['/cashier/clients']]];
for (const vp of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
  for (const [u, pw, paths] of roles) {
    const ctx = await b.createBrowserContext(); const p = await ctx.newPage(); await p.setViewport(vp);
    await p.goto(`${W}/auth/login`, { waitUntil: 'networkidle0' });
    await p.type('#username', u); await p.type('#password', pw);
    await Promise.all([p.waitForNavigation({ waitUntil: 'networkidle0' }), p.click('form button[type=submit]')]);
    for (const path of paths) {
      await p.evaluate(x => { history.pushState({}, '', x); dispatchEvent(new PopStateEvent('popstate')); }, path);
      await new Promise(r => setTimeout(r, 1200));
      const o = await covered(p, 'old'), n = await covered(p, 'new');
      let modal = '';
      const btn = ['/cashier/clients', '/admin/users'].includes(path) ? await p.$('xpath/.//button[contains(., "Nuevo")]') : null;
      if (btn) { await btn.click(); await new Promise(r => setTimeout(r, 600)); modal = `\n      con el formulario abierto: antes ${JSON.stringify(await covered(p, 'old'))} ahora ${JSON.stringify(await covered(p, 'new'))}`; await p.keyboard.press('Escape'); }
      console.log(`${vp.width}px ${path.padEnd(17)} antes ${JSON.stringify(o)} ahora ${JSON.stringify(n)}${modal}`);
    }
    await ctx.close();
  }
}
await b.close();
