// Arma docs/geo/edificios/centro.bin: los edificios de mayor volumen de todos los cuadros, para la vista completa del valle.
// Sale de los cuadros ya publicados (mismo formato de 10 bytes): node geo/centro.mjs
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const CUANTOS = 45000;
const carpeta = new URL('../docs/geo/edificios/', import.meta.url);
const todos = [];
for (const f of readdirSync(carpeta).filter((x) => /^\d+_\d+\.bin$/.test(x))) {
  const b = readFileSync(new URL(f, carpeta));
  for (let i = 0; i + 10 <= b.length; i += 10) todos.push([b.readUInt16LE(i + 4) * b.readUInt16LE(i + 6) * b[i + 9], b.subarray(i, i + 10)]);
}
todos.sort((p, q) => q[0] - p[0]);
writeFileSync(new URL('centro.bin', carpeta), Buffer.concat(todos.slice(0, CUANTOS).map(([, r]) => r)));
console.log(`${CUANTOS} de ${todos.length} edificios`);
