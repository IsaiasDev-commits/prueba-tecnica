// Genera las secciones tabulares de AUDIT_REPORT.md a partir de la evidencia JSON (sin escribir resultados a mano):
//   node audit/build-report.mjs
// Lee audit/evidence/endpoint-audit-results.json, audit/evidence/swagger.json y la colección Postman, y reemplaza en
// AUDIT_REPORT.md el contenido entre los marcadores <!-- GEN:xxx:INICIO --> y <!-- GEN:xxx:FIN -->.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(readFileSync(join(ROOT, 'audit/evidence/endpoint-audit-results.json'), 'utf8'));
const results = data.results;
const swagger = JSON.parse(readFileSync(join(ROOT, 'audit/evidence/swagger.json'), 'utf8'));
const collection = JSON.parse(readFileSync(join(ROOT, 'Postman/InternetCash.postman_collection.json'), 'utf8'));

const ROLE = { Administrador: 'Admin', Gestor: 'Gestor', Cajero: 'Cajero' };
// Celda de tabla Markdown: primero la barra invertida (si no, «x\\|» anularía el escape de la barra vertical).
const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const endpoints = Object.entries(swagger.paths).flatMap(([p, ops]) => Object.keys(ops).map((m) => ({ method: m.toUpperCase(), path: p, key: `${m.toUpperCase()} ${p}` })));

// ---------- Cobertura Postman (petición → plantilla Swagger) ----------
const requests = [];
(function walk(items, folder) {
  for (const i of items) {
    if (i.item) walk(i.item, i.name);
    else requests.push({ folder, name: i.name, method: i.request.method, segs: (i.request.url.path ?? []) });
  }
})(collection.item, '');
// Entre las plantillas compatibles se prefiere la de más segmentos literales (/api/cashes/mine antes que /api/cashes/{id}).
const matchTpl = (method, segs) => endpoints
  .filter((e) => {
    if (e.method !== method) return false;
    const t = e.path.split('/').filter(Boolean);
    return t.length === segs.length && t.every((s, k) => s.startsWith('{') || s === segs[k]);
  })
  .sort((a, b) => b.path.split('/').filter((s) => s && !s.startsWith('{')).length - a.path.split('/').filter((s) => s && !s.startsWith('{')).length)[0];
const postmanByEp = {};
for (const r of requests) {
  const ep = matchTpl(r.method, r.segs);
  if (ep) (postmanByEp[ep.key] ??= []).push(r);
}

// ---------- Inventario ----------
function rolesOf(key) {
  const rs = results.filter((r) => r.endpoint === key);
  if (rs.some((r) => r.scenario.startsWith('Anónimo'))) return 'Anónimo (público)';
  const allowed = rs.filter((r) => /^Rol (\w+) autorizado/.test(r.scenario)).map((r) => ROLE[/^Rol (\w+)/.exec(r.scenario)[1]]);
  if (key === 'POST /api/auth/logout') return 'Admin, Gestor, Cajero (autenticado)';
  return allowed.length === 3 ? 'Admin, Gestor, Cajero (autenticado)' : allowed.join(', ');
}
const inv = ['| # | Método | Ruta | Roles autorizados | Escenarios auditoría | OK | Peticiones Postman |', '|---|---|---|---|---:|---:|---:|'];
endpoints.forEach((e, k) => {
  const rs = results.filter((r) => r.endpoint === e.key);
  inv.push(`| ${k + 1} | ${e.method} | \`${e.path}\` | ${rolesOf(e.key)} | ${rs.length} | ${rs.filter((r) => r.pass).length} | ${(postmanByEp[e.key] ?? []).length} |`);
});
const httpRows = results.filter((r) => /^(GET|POST|PUT|PATCH|DELETE) /.test(r.endpoint));
const totals = [
  `- Endpoints en Swagger: **${endpoints.length}**; con escenarios en la auditoría: **${endpoints.filter((e) => results.some((r) => r.endpoint === e.key)).length}**; con al menos una petición en Postman: **${endpoints.filter((e) => postmanByEp[e.key]).length}**.`,
  `- Verificaciones de la auditoría: **${results.length}** (OK **${results.filter((r) => r.pass).length}**, fallas **${results.filter((r) => !r.pass).length}**), de ellas ${httpRows.filter((r) => r.got !== 'OK' && r.got !== 'FALLA').length} comparan código HTTP esperado/obtenido y ${results.length - httpRows.filter((r) => r.got !== 'OK' && r.got !== 'FALLA').length} verifican contenido, base de datos o invariantes.`,
  `- Colección Postman: **${requests.length}** peticiones.`,
  `- Ejecución: RUN \`${data.run}\`, ${data.date}, API \`${data.api}\`.`,
];

// ---------- Escenarios por categoría ----------
const sections = {};
for (const r of results) { sections[r.section] ??= { total: 0, ok: 0 }; sections[r.section].total++; if (r.pass) sections[r.section].ok++; }
const cat = ['| Bloque de la batería | Verificaciones | OK |', '|---|---:|---:|', ...Object.entries(sections).map(([s, v]) => `| ${s} | ${v.total} | ${v.ok} |`)];

// ---------- Detalle por endpoint ----------
const det = [];
for (const e of endpoints) {
  const rs = results.filter((r) => r.endpoint === e.key);
  det.push(`#### ${e.method} \`${e.path}\``, '', `Roles: ${rolesOf(e.key)} · ${rs.length} escenarios · ${rs.filter((r) => r.pass).length} OK`, '',
    '| Escenario | Esperado | Obtenido | Resultado |', '|---|---|---|---|',
    ...rs.map((r) => `| ${esc(r.scenario)}${r.detail ? ` <br><sub>${esc(r.detail).slice(0, 160)}</sub>` : ''} | ${esc(r.expected)} | ${esc(r.got)} | ${r.pass ? '✅' : '❌'} |`), '');
}
const other = results.filter((r) => !/^(GET|POST|PUT|PATCH|DELETE) /.test(r.endpoint));
det.push('#### Verificaciones transversales (inventario, base de datos, errores 5xx)', '', '| Ámbito | Verificación | Resultado |', '|---|---|---|',
  ...other.map((r) => `| ${esc(r.endpoint)} | ${esc(r.scenario)}${r.detail ? ` <br><sub>${esc(r.detail).slice(0, 160)}</sub>` : ''} | ${r.pass ? '✅' : '❌'} |`), '');

// ---------- Escritura ----------
const file = join(ROOT, 'AUDIT_REPORT.md');
let md = readFileSync(file, 'utf8');
const put = (name, content) => {
  const re = new RegExp(`(<!-- GEN:${name}:INICIO -->)[\\s\\S]*?(<!-- GEN:${name}:FIN -->)`);
  if (!re.test(md)) throw new Error(`Marcador ${name} no encontrado`);
  md = md.replace(re, `$1\n${content}\n$2`);
};
put('TOTALES', totals.join('\n'));
put('INVENTARIO', inv.join('\n'));
put('CATEGORIAS', cat.join('\n'));
put('DETALLE', det.join('\n'));
writeFileSync(file, md);
console.log(`AUDIT_REPORT.md actualizado: ${endpoints.length} endpoints, ${results.length} verificaciones, ${requests.length} peticiones Postman.`);
