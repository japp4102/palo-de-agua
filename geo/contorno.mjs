// Arma docs/contorno.js: el contorno de los diez municipios del Área Metropolitana en una malla de unos 165 m,
// para saber sin bajar nada si un punto queda dentro. Uso: node geo/contorno.mjs (lee docs/geo/limites.json).
import { readFileSync, writeFileSync } from 'node:fs';
import { crearBuscador } from '../docs/direcciones.js';

const url = (p) => new URL(`../${p}`, import.meta.url);
const json = (p) => JSON.parse(readFileSync(url(p), 'utf8'));
const { zonaDe } = crearBuscador(json('docs/geo/calles.idx.json'), json('docs/geo/limites.json'));
const PASO = 0.0015;
const LAT0 = 5.97;
const LON0 = -75.76;
const filas = [];
for (let i = 0; i < 370; i += 1) {
  const f = [];
  let abierta = false;
  for (let j = 0; j <= 440; j += 1) {
    const hay = j < 440 && zonaDe(LAT0 + (i + 0.5) * PASO, LON0 + (j + 0.5) * PASO).municipio !== null;
    if (hay !== abierta) { f.push(j); abierta = hay; }
  }
  filas.push(f);
}
if (!filas[0].length && !filas.at(-1).length && filas.every((f) => f[0] !== 0 && f.at(-1) !== 440)) {
  writeFileSync(url('docs/contorno.js'), `// Generado por geo/contorno.mjs con límites de © OpenStreetMap contributors (ODbL). No editar a mano.
// Cada fila es una franja de latitud: dónde empieza y dónde termina cada tramo que cae en uno de los diez municipios.
const PASO = ${PASO};
const FILAS = ${JSON.stringify(filas)};

/** true si el punto cae en uno de los diez municipios del Área Metropolitana. Error en el borde: hasta una celda, unos 165 m. */
export function enElValle(lat, lon) {
  const f = FILAS[Math.floor((lat - ${LAT0}) / PASO)];
  const j = Math.floor((lon + ${-LON0}) / PASO);
  return f ? f.filter((x) => x <= j).length % 2 === 1 : false;
}
`);
  console.log('docs/contorno.js', filas.flat().length, 'cortes');
} else throw new Error('el contorno toca el borde de la malla');
