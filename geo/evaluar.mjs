// Mide el error de buscar() contra geo/muestra.json. Uso: node geo/evaluar.mjs [ajuste|medida] [--fallos]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { crearBuscador, metros } from '../docs/direcciones.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const leer = (...p) => JSON.parse(readFileSync(path.join(repo, ...p), 'utf8'));

export function evaluar(buscar, casos) {
  const filas = casos.map((c) => {
    const r = buscar(c.texto);
    const d = r.map((x) => metros(c.lat, c.lon, x.lat, x.lon));
    return { ...c, r, primero: d.length ? d[0] : null, mejor: d.length ? Math.min(...d) : null };
  });
  const cuantil = (v, q) => (v.length ? Math.round(v[Math.min(v.length - 1, Math.ceil(q * v.length) - 1)]) : null);
  const resumen = (campo) => {
    const v = filas.map((f) => f[campo]).filter((x) => x !== null).sort((a, b) => a - b);
    return { mediana: cuantil(v, 0.5), p90: cuantil(v, 0.9), a150: `${v.filter((x) => x <= 150).length}/${filas.length}`, pct150: Math.round((1000 * v.filter((x) => x <= 150).length) / filas.length) / 10, mas1km: v.filter((x) => x > 1000).length };
  };
  return { filas, casos: filas.length, no_encontrados: filas.filter((f) => f.primero === null).length, primera_opcion: resumen('primero'), mejor_de_6: resumen('mejor') };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const cual = process.argv[2] ?? 'medida';
  const b = crearBuscador(leer('docs', 'geo', 'calles.idx.json'), leer('docs', 'geo', 'limites.json'));
  const e = evaluar(b.buscar, leer('geo', 'muestra.json')[cual]);
  const { filas, ...res } = e;
  console.log(cual, JSON.stringify(res));
  for (const tipo of ['direccion', 'aprox']) {
    const v = filas.filter((f) => f.r.length && (tipo === 'aprox') === f.r[0].precisionM >= 270).map((f) => f.primero).sort((a, b) => a - b);
    console.log(`${tipo}: n=${v.length} mediana ${Math.round(v[v.length >> 1])} p75 ${Math.round(v[(v.length * 3) >> 2])}`);
  }
  if (process.argv.includes('--fallos')) {
    for (const f of filas.filter((f) => f.primero === null || f.mejor > 300).slice(0, 40)) {
      console.log(f.primero === null ? 'NO' : `${Math.round(f.primero)}/${Math.round(f.mejor)}`, f.texto, '|', f.r.map((x) => `${x.nombre} [${x.detalle.split('.')[0]}]`).slice(0, 2).join(' ; '));
    }
  }
}
