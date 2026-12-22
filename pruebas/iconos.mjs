// Junta docs/iconos/*.svg en docs/iconos.css para que los símbolos lleguen con la primera pintura y no en
// pedidos aparte. Al agregar o cambiar un ícono: node pruebas/iconos.mjs
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const docs = fileURLToPath(new URL('../docs/', import.meta.url));

export function hoja() {
  const reglas = readdirSync(join(docs, 'iconos')).filter((f) => f.endsWith('.svg')).sort().map((f) => {
    const svg = readFileSync(join(docs, 'iconos', f), 'utf8').trim().replace(/\r?\n\s*/g, ' ').replace(/"/g, "'");
    const dato = svg.replace(/[%#<>{}"]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    return `[data-icono='${f.slice(0, -4)}'] { --i: url("data:image/svg+xml,${dato}"); }`;
  });
  return `/* Generado con node pruebas/iconos.mjs. Íconos de Phosphor y propios; licencia en iconos/LICENSE-phosphor. */\n${reglas.join('\n')}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(join(docs, 'iconos.css'), hoja());
