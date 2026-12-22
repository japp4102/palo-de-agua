// Saca de los edificios de OSM las direcciones que sirven para medir la precision y las reparte en dos mitades.
// Las etiquetas addr:* NO se usan para armar el indice. Uso: node geo/muestra.mjs [carpeta_fuentes]
// Reparto fijo: se ordena por sha1 del id de OSM y se alterna ajuste / medida. (c) OpenStreetMap contributors (ODbL).
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { crearBuscador, MUNICIPIOS } from '../docs/direcciones.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fuentes = path.resolve(process.argv[2] ?? path.join(repo, '..'), '_fuentes-osm');
const PLACA = /^\s*(?:#|no\.?|n°)?\s*\d{1,3}\s*[a-z]{0,3}\s*(?:bis)?\s*(?:sur|este)?\s*[-–]\s*\d{1,3}/i;
const VIA = /^\s*(calle|carrera|cra|cr\b|cl\b|cll|diagonal|transversal|circular|av|autopista)/i;

const vistos = new Set();
const buenas = [];
const descartes = { sin_placa: 0, sin_calle: 0, calle_no_es_via: 0 };
let con = 0;
for (const f of readdirSync(fuentes).filter((f) => /^edificios-.*\.json$/.test(f)).sort()) {
  for (const e of JSON.parse(readFileSync(path.join(fuentes, f), 'utf8')).elements) {
    const t = e.tags ?? {};
    if (vistos.has(e.id) || !t['addr:housenumber'] || !e.bounds) continue;
    vistos.add(e.id);
    con++;
    const calle = t['addr:street']?.trim();
    const numero = t['addr:housenumber'].split(';')[0].trim();
    if (!calle) descartes.sin_calle++;
    else if (!VIA.test(calle)) descartes.calle_no_es_via++;
    else if (!PLACA.test(numero)) descartes.sin_placa++;
    else {
      buenas.push({
        id: e.id, texto: `${calle} #${numero.replace(/^\s*(#|no\.?|n°)\s*/i, '')}`,
        lat: Number(((e.bounds.minlat + e.bounds.maxlat) / 2).toFixed(6)),
        lon: Number(((e.bounds.minlon + e.bounds.maxlon) / 2).toFixed(6)),
      });
    }
  }
}
const h = (x) => createHash('sha1').update(String(x.id)).digest('hex');
buenas.sort((a, b) => h(a).localeCompare(h(b)));
// El buscador solo cubre el Area Metropolitana: las direcciones de afuera no cuentan. Se quitan despues de repartir,
// para que las dos mitades sigan siendo las mismas.
const leer = (n) => JSON.parse(readFileSync(path.join(repo, 'docs', 'geo', n), 'utf8'));
const { zonaDe } = crearBuscador(leer('calles.idx.json'), leer('limites.json'));
const deAqui = (x) => MUNICIPIOS.includes(zonaDe(x.lat, x.lon).municipio);
const salida = {
  fuente: '© OpenStreetMap contributors (ODbL)', con_numero: con, descartes,
  ajuste: buenas.filter((x, i) => i % 2 === 0 && deAqui(x)), medida: buenas.filter((x, i) => i % 2 === 1 && deAqui(x)),
};
writeFileSync(path.join(repo, 'geo', 'muestra.json'), JSON.stringify(salida));
console.log(`con addr:housenumber ${con}; usables ${buenas.length} (ajuste ${salida.ajuste.length}, medida ${salida.medida.length}); descartes`, descartes);
