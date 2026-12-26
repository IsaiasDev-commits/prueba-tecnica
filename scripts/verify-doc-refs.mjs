#!/usr/bin/env node
// Verifica las referencias a código de la documentación: enlaces Markdown con rango de líneas, por ejemplo
//   [`PaymentAppService.CreateAsync`](../Backend/src/InternetCash.Application/Services/PaymentAppService.cs#L74-L125)
//
// Para cada enlace comprueba que:
//  1. el archivo existe y el rango está dentro del archivo;
//  2. si el texto del enlace tiene un identificador entre comillas invertidas, su último segmento (CreateAsync)
//     aparece en la primera línea del rango;
//  3. en C# y TypeScript, si el rango tiene más de una línea, las llaves están equilibradas dentro de él y llegan a
//     cerrarse: el rango cubre el bloque completo, ni más corto ni cortado a la mitad.
//
// Uso: node scripts/verify-doc-refs.mjs [docs/TECHNICAL_DEFENSE.md ...]   (código de salida 1 si algo falla)
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const docs = process.argv.slice(2).length ? process.argv.slice(2) : ['docs/TECHNICAL_DEFENSE.md'];
const LINK = /\[([^\]]+)\]\(([^)#\s]+)#L(\d+)(?:-L(\d+))?\)/g;

const stripLiterals = line =>
  line.replace(/@?"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\/\/.*$/g, '');

let total = 0;
const failures = [];
const cache = new Map();
const linesOf = file => {
  if (!cache.has(file)) cache.set(file, readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/));
  return cache.get(file);
};

for (const doc of docs) {
  const docPath = resolve(root, doc);
  const text = readFileSync(docPath, 'utf8');
  for (const m of text.matchAll(LINK)) {
    total++;
    const [, label, target, fromStr, toStr] = m;
    const from = Number(fromStr);
    const to = Number(toStr ?? fromStr);
    const file = resolve(dirname(docPath), target);
    const where = `${doc}: ${label} → ${relative(root, file).replaceAll('\\', '/')}#L${from}${toStr ? `-L${to}` : ''}`;
    if (!existsSync(file)) { failures.push(`${where}: el archivo no existe`); continue; }
    const lines = linesOf(file);
    if (from < 1 || to < from || to > lines.length) { failures.push(`${where}: rango fuera del archivo (${lines.length} líneas)`); continue; }

    const code = label.match(/`([^`]+)`/)?.[1];
    if (code) {
      const ident = code.replace(/\(.*$/, '').split(/[.:]/).filter(Boolean).pop();
      // Escapa todos los metacaracteres: el identificador sale del texto del documento, no solo de nombres C#/TS.
      if (ident && !new RegExp(`\\b${ident.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(lines[from - 1])) {
        failures.push(`${where}: «${ident}» no está en la línea ${from}: ${lines[from - 1].trim()}`);
        continue;
      }
    }

    if (/\.(cs|ts)$/.test(file) && to > from) {
      let depth = 0;
      let opened = false;
      let broken = false;
      for (let i = from - 1; i < to; i++) {
        for (const ch of stripLiterals(lines[i])) {
          if (ch === '{') { depth++; opened = true; }
          else if (ch === '}') { depth--; if (depth < 0) broken = true; }
        }
        if (opened && depth === 0 && i < to - 1 && !/^\s*$/.test(lines.slice(i + 1, to).join(''))) {
          // El bloque se cerró antes del final: solo se admite si lo que sigue no abre otro bloque (expresiones).
          const rest = lines.slice(i + 1, to).map(stripLiterals).join('');
          if (rest.includes('{')) { broken = true; break; }
        }
      }
      if (broken || depth !== 0) failures.push(`${where}: el rango no cubre un bloque completo (llaves ${depth >= 0 ? '+' : ''}${depth})`);
    }
  }
}

if (failures.length) {
  console.error(`Referencias: ${total} · fallos: ${failures.length}`);
  for (const f of failures) console.error('  ✗ ' + f);
  process.exit(1);
}
console.log(`Referencias verificadas: ${total} · fallos: 0`);
