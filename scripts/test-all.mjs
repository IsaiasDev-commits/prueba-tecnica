#!/usr/bin/env node
// Runner único de pruebas de InternetCash, por niveles (detalle en docs/TESTING.md).
//
//   node scripts/test-all.mjs                      backend + frontend
//   node scripts/test-all.mjs backend              solo backend (build, unitarias, integración con SQL Server real)
//   node scripts/test-all.mjs frontend             solo frontend (tipos, vitest, arquitectura, build de producción)
//   node scripts/test-all.mjs stack                stack Docker limpio + E2E Playwright, Newman, batería de endpoints
//                                                  y concurrencia; al terminar se destruye (--keep-stack lo conserva)
//   node scripts/test-all.mjs backend frontend stack
//
// Requisitos: Docker (integración con Testcontainers y el stack), Node 22, Google Chrome (Playwright, canal chrome),
// dependencias instaladas en Frontend/ y e2e/ (npm ci). Sin un SDK de .NET 10 local, el backend se ejecuta en el
// contenedor mcr.microsoft.com/dotnet/sdk:10.0, como dn.sh.
// Salida: un registro por paso y summary.json en test-results/<fecha>/. Código de salida 1 si algún paso falla.
import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream, mkdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Unidad en mayúscula: vitest no encuentra su runner si la ruta llega como c:\ (se carga dos veces).
const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url))).replace(/^([a-z]):/, (_, d) => `${d.toUpperCase()}:`);
const WIN = process.platform === 'win32';
const args = process.argv.slice(2);
const KEEP_STACK = args.includes('--keep-stack');
const LEVELS = ['backend', 'frontend', 'stack'];
const unknown = args.filter((a) => !a.startsWith('--') && !LEVELS.includes(a));
if (unknown.length) {
  console.error(`Nivel desconocido: ${unknown.join(', ')}. Use: ${LEVELS.join(' | ')} [--keep-stack]`);
  process.exit(2);
}
const selected = LEVELS.filter((l) => args.includes(l));
const levels = selected.length ? selected : ['backend', 'frontend'];

const STAMP = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const OUT = join(ROOT, 'test-results', STAMP);
mkdirSync(OUT, { recursive: true });

// Stack aislado de pruebas: proyecto Docker propio (red, volumen y BD propios) y puertos de audit/final.env.
const STACK = { project: 'icash-e2e', web: 'http://localhost:4700', api: 'http://localhost:5500', mailpit: 'http://localhost:8030' };
const COMPOSE = ['compose', '-p', STACK.project, '--env-file', 'audit/final.env', '-f', 'docker-compose.yml', '-f', 'e2e/compose.e2e.yml'];

// ------------------------------------------------------------------ .NET: SDK local o contenedor (como dn.sh)
function hasLocalDotnet10() {
  const r = spawnSync('dotnet', ['--list-sdks'], { encoding: 'utf8', shell: WIN });
  return r.status === 0 && /^10\./m.test(r.stdout);
}
const LOCAL_DOTNET = levels.includes('backend') && hasLocalDotnet10();
function dotnet(...dotnetArgs) {
  if (LOCAL_DOTNET) return { cmd: 'dotnet', args: dotnetArgs, cwd: join(ROOT, 'Backend') };
  return {
    cmd: 'docker',
    args: ['run', '--rm', '-v', `${join(ROOT, 'Backend')}:/src`, '-v', 'nuget-cache:/root/.nuget/packages',
      '-v', '/var/run/docker.sock:/var/run/docker.sock', '-e', 'TESTCONTAINERS_HOST_OVERRIDE=host.docker.internal',
      '--add-host=host.docker.internal:host-gateway', '-w', '/src', 'mcr.microsoft.com/dotnet/sdk:10.0', 'dotnet', ...dotnetArgs],
    cwd: ROOT,
    env: { MSYS_NO_PATHCONV: '1' },
  };
}
const npx = (cwd, ...npxArgs) => ({ cmd: 'npx', args: npxArgs, cwd: join(ROOT, cwd), shell: WIN });
const node = (script, env) => ({ cmd: process.execPath, args: [script], cwd: ROOT, env });

// ------------------------------------------------------------------ pasos por nivel
// summary: expresión cuyo último resultado resume el paso en la tabla final.
// gate: si falla, se omiten los pasos siguientes del mismo nivel (no tiene sentido probar lo que no compila).
const TEST_ARGS = ['-c', 'Release', '--no-build', '--nologo', '--blame-hang', '--blame-hang-timeout', '4m'];
const PLAN = {
  backend: [
    { name: 'build', gate: true, ...dotnet('build', 'InternetCash.sln', '-c', 'Release', '-nologo', '-v', 'q'), summary: /(\d+ Warning\(s\)|\d+ Advertencia\(s\))/g },
    { name: 'unitarias (xUnit)', ...dotnet('test', 'tests/InternetCash.Tests', ...TEST_ARGS), summary: /(Passed!|Failed!|Correcto!|Con errores!).*$/gm },
    { name: 'integración (SQL Server real)', ...dotnet('test', 'tests/InternetCash.IntegrationTests', ...TEST_ARGS), summary: /(Passed!|Failed!|Correcto!|Con errores!).*$/gm },
  ],
  frontend: [
    { name: 'tipos app', gate: true, ...npx('Frontend', 'tsc', '-p', 'tsconfig.app.json', '--noEmit') },
    { name: 'tipos specs', ...npx('Frontend', 'tsc', '-p', 'tsconfig.spec.json', '--noEmit') },
    { name: 'vitest', ...npx('Frontend', 'ng', 'test', '--watch=false'), summary: /Tests\s+\d+ passed.*$/gm },
    { name: 'arquitectura', cmd: 'npm', args: ['run', 'check:arch'], cwd: join(ROOT, 'Frontend'), shell: WIN },
    { name: 'build de producción', ...npx('Frontend', 'ng', 'build'), summary: /Application bundle generation (complete|failed).*$/gm },
  ],
  stack: [
    { name: 'stack limpio (down -v)', cmd: 'docker', args: [...COMPOSE, 'down', '-v', '--remove-orphans'], cwd: ROOT, gate: true },
    { name: 'stack: build + up', cmd: 'docker', args: [...COMPOSE, 'up', '-d', '--build'], cwd: ROOT, gate: true },
    { name: 'stack: salud', fn: waitForStack, gate: true },
    { name: 'E2E Playwright (3 perfiles)', ...npx('e2e', 'playwright', 'test'), env: { WEB: STACK.web, MAILPIT: STACK.mailpit }, summary: /^\s*\d+ (passed|failed|flaky|skipped).*$/gm },
    { name: 'Newman (colección Postman)', cmd: 'npx', shell: WIN, cwd: ROOT,
      args: ['--yes', 'newman', 'run', 'Postman/InternetCash.postman_collection.json', '--working-dir', 'Postman',
        '--env-var', `baseUrl=${STACK.api}`, '--env-var', `mailpitUrl=${STACK.mailpit}`],
      summary: /│\s+(requests|assertions)\s+│\s+(\d+)\s+│\s+(\d+)\s+│/gm,
      label: (m) => `${m[2]} ${m[1] === 'requests' ? 'peticiones' : 'aserciones'}, ${m[3]} fallos` },
    { name: 'batería de endpoints', ...node('audit/endpoint-audit.mjs', {
      API: STACK.api, MAILPIT: STACK.mailpit, SQL_CONTAINER: `${STACK.project}-sqlserver-1`, API_CONTAINER: `${STACK.project}-api-1`,
      OUT: join(OUT, 'endpoint-audit-results.json') }), summary: /^(Verificaciones|Endpoints Swagger):.*$/gm },
    { name: 'concurrencia (stack real)', ...node('Backend/tests/concurrency/concurrency-check.mjs', {
      API: STACK.api, MAILPIT: STACK.mailpit, SQL_CONTAINER: `${STACK.project}-sqlserver-1` }),
      summary: /^(Todas las verificaciones.*|\d+ verificaci.*)$/gm },
  ],
};

async function waitForStack(log) {
  for (const url of [`${STACK.api}/health`, `${STACK.web}/`]) {
    let last = '';
    for (let i = 0; i < 90; i++) {
      try {
        const r = await fetch(url);
        last = String(r.status);
        if (r.ok) break;
      } catch (e) { last = e.cause?.code ?? e.message; }
      await new Promise((r) => setTimeout(r, 2000));
    }
    log.write(`${url} → ${last}\n`);
    if (last !== '200') throw new Error(`${url} no respondió 200 en 3 min (último: ${last})`);
  }
  return `${STACK.web} y ${STACK.api} responden`;
}

function runStep(step, logPath) {
  const log = createWriteStream(logPath);
  if (step.fn) {
    return step.fn(log).then((s) => ({ ok: true, text: s }), (e) => ({ ok: false, text: e.message })).finally(() => log.end());
  }
  log.write(`$ ${step.cmd} ${step.args.join(' ')}\n(cwd ${step.cwd})\n\n`);
  return new Promise((done) => {
    const child = spawn(step.cmd, step.args, {
      cwd: step.cwd, shell: step.shell ?? false, env: { ...process.env, ...(step.env ?? {}) }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let text = '';
    const keep = (d) => { log.write(d); text += d; if (text.length > 4_000_000) text = text.slice(-2_000_000); };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('error', (e) => { log.write(`\n${e.message}\n`); });
    child.on('close', (code) => { log.end(); done({ ok: code === 0, code, text }); });
  });
}

const fmt = (ms) => (ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`);
const clean = (s) => s.replace(/\x1b\[[0-9;]*m/g, '').replace(/[│┌┐└┘├┤─]/g, ' ').replace(/\s+/g, ' ').trim();

console.log(`InternetCash · pruebas: ${levels.join(' + ')}${levels.includes('backend') ? ` · .NET ${LOCAL_DOTNET ? 'local' : 'en contenedor'}` : ''}`);
// Rutas relativas al repositorio: la salida se guarda como evidencia y no debe llevar rutas del equipo.
const rel = (p) => relative(ROOT, p);
console.log(`Registros: ${rel(OUT)}\n`);
const results = [];
const started = Date.now();
for (const level of levels) {
  let skip = false;
  for (const step of PLAN[level]) {
    const id = `${level}-${String(results.length + 1).padStart(2, '0')}`;
    const logPath = join(OUT, `${id}.log`);
    if (skip) {
      results.push({ level, name: step.name, status: 'omitido', ms: 0, summary: 'un paso previo del nivel falló' });
      console.log(`  -    ${level} · ${step.name} (omitido)`);
      continue;
    }
    process.stdout.write(`  ...  ${level} · ${step.name}`);
    const t0 = Date.now();
    const r = await runStep(step, logPath);
    const ms = Date.now() - t0;
    const plain = (r.text ?? '').replace(/\x1b\[[0-9;]*m/g, '');
    const matches = step.summary ? [...plain.matchAll(step.summary)].map((m) => (step.label ? step.label(m) : clean(m[0]))) : [];
    const summary = step.fn ? r.text : matches.slice(step.name.startsWith('Newman') || step.name.startsWith('batería') ? -2 : -1).join(' · ');
    results.push({ level, name: step.name, status: r.ok ? 'OK' : 'FALLA', ms, summary, log: rel(logPath) });
    process.stdout.write(`\r  ${r.ok ? 'OK  ' : 'FAIL'} ${level} · ${step.name} (${fmt(ms)})${summary ? ` — ${summary}` : ''}${r.ok ? '' : ` → ${rel(logPath)}`}\n`);
    if (!r.ok && step.gate) skip = true;
  }
  if (level === 'stack' && !KEEP_STACK) {
    const r = spawnSync('docker', [...COMPOSE, 'down', '-v', '--remove-orphans'], { cwd: ROOT, encoding: 'utf8' });
    console.log(`  ${r.status === 0 ? 'OK  ' : 'FAIL'} stack · destruido (down -v)`);
  }
}

const failed = results.filter((r) => r.status !== 'OK');
writeFileSync(join(OUT, 'summary.json'), JSON.stringify({
  date: new Date().toISOString(), levels, dotnet: LOCAL_DOTNET ? 'local' : 'container', totalMs: Date.now() - started,
  commit: spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim(), results,
}, null, 2));
console.log(`\n${failed.length ? `${failed.length} paso(s) con fallo u omitidos` : 'Todos los pasos OK'} · ${results.length} pasos · ${fmt(Date.now() - started)}`);
process.exit(failed.length ? 1 : 0);
