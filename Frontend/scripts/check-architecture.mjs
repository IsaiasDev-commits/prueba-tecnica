// Reglas de arquitectura del frontend que el compilador no comprueba (fase 7). Uso: npm run check:arch
//
//  1. Ningún componente supera 250 líneas de TypeScript.
//  2. Sin `any` explícito.
//  3. Sin NgModules ni componentes `standalone: false` (D-6).
//  4. Toda suscripción manual (`.subscribe(`) maneja el error (`error:` en el observador) o está ligada al ciclo de
//     vida (`takeUntilDestroyed` en la misma cadena). Las cargas usan Loadable/serverPage y las operaciones
//     submission(), que ya lo hacen (shared/state queda fuera de la regla).
//  5. Las fechas de negocio se calculan solo en shared/utils/dates.ts: fuera de él no se usa getTimezoneOffset ni
//     toISOString().slice(0, 10), que dan el día del navegador o el de UTC.
//  6. La zona del negocio del frontend (environment.businessTimeZone) es la de App:TimeZone en appsettings.json.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../src/app', import.meta.url));
const MAX_COMPONENT_LINES = 250;

const files = [];
(function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (p.endsWith('.ts') && !p.endsWith('.spec.ts') && !p.endsWith('.testing.ts')) files.push(p);
  }
})(ROOT);

const violations = [];
const report = (file, line, rule, detail) => violations.push(`${relative(ROOT, file).replaceAll('\\', '/')}:${line}  [${rule}] ${detail}`);
const lineOf = (text, index) => text.slice(0, index).split('\n').length;

/** Texto del argumento de `.subscribe(` (hasta el paréntesis que lo cierra). */
function argumentAt(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return text.slice(open + 1, i);
  }
  return text.slice(open + 1);
}

/** Inicio de la sentencia que contiene `index`: tras el último `;`, `{` o `}` a profundidad cero de paréntesis. */
function statementStart(text, index) {
  let depth = 0;
  for (let i = index - 1; i >= 0; i--) {
    const c = text[i];
    if (c === ')') depth++;
    else if (c === '(') { if (depth === 0) return i + 1; depth--; }
    else if (depth === 0 && (c === ';' || c === '{' || c === '}')) return i + 1;
  }
  return 0;
}

for (const file of files) {
  const text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const rel = relative(ROOT, file).replaceAll('\\', '/');

  const lines = text.split('\n').length - (text.endsWith('\n') ? 1 : 0);
  if (file.endsWith('.component.ts') && lines > MAX_COMPONENT_LINES) report(file, 1, 'tamaño', `${lines} líneas (máximo ${MAX_COMPONENT_LINES})`);

  for (const m of text.matchAll(/(?::\s*any\b|<any>|\bas any\b|any\[\])/g)) report(file, lineOf(text, m.index), 'any', m[0]);
  for (const m of text.matchAll(/standalone:\s*false|@NgModule\(/g)) report(file, lineOf(text, m.index), 'standalone', m[0]);

  if (rel !== 'shared/utils/dates.ts')
    for (const m of text.matchAll(/getTimezoneOffset\(|toISOString\(\)\.slice\(0,\s*10\)/g))
      report(file, lineOf(text, m.index), 'fecha', `${m[0]}: use los helpers de shared/utils/dates.ts`);

  if (rel.startsWith('shared/state/')) continue;
  for (const m of text.matchAll(/\.subscribe\(/g)) {
    const open = m.index + '.subscribe'.length;
    const arg = argumentAt(text, open);
    const chain = text.slice(statementStart(text, m.index), m.index);
    if (/\berror\s*:/.test(arg) || chain.includes('takeUntilDestroyed(')) continue;
    report(file, lineOf(text, m.index), 'suscripción', 'sin manejo de error ni takeUntilDestroyed; use Loadable, submission() o un observador con error');
  }
}

const environmentFile = fileURLToPath(new URL('../src/environments/environment.ts', import.meta.url));
const appSettings = JSON.parse(readFileSync(fileURLToPath(new URL('../../Backend/src/InternetCash.Api/appsettings.json', import.meta.url)), 'utf8'));
const frontendZone = /businessTimeZone:\s*'([^']+)'/.exec(readFileSync(environmentFile, 'utf8'))?.[1];
if (frontendZone !== appSettings.App?.TimeZone)
  violations.push(`environments/environment.ts  [zona] businessTimeZone ${frontendZone ?? '(sin definir)'} ≠ App:TimeZone ${appSettings.App?.TimeZone ?? '(sin definir)'} de la API`);

const components = files.filter(f => f.endsWith('.component.ts'));
const largest = components.map(f => [relative(ROOT, f).replaceAll('\\', '/'), readFileSync(f, 'utf8').split('\n').length]).sort((a, b) => b[1] - a[1])[0];
console.log(`${files.length} archivos, ${components.length} componentes; el mayor: ${largest[0]} (${largest[1]} líneas).`);
if (violations.length) {
  console.error(`\n${violations.length} incumplimiento(s):\n  ${violations.join('\n  ')}`);
  process.exit(1);
}
console.log('Reglas de arquitectura: sin incumplimientos.');
