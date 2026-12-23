// Etapa 1: relieve sin jorobas de edificios, río con su ancho, quebradas soterradas y nada construido dentro del cauce.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { png } from './png.mjs';

const geo = new URL('../docs/geo/', import.meta.url);
const lee = (f) => readFileSync(new URL(f, geo));
const info = JSON.parse(lee('rio.json'));
const { leerRio, secciones, armar } = await import('../docs/escena/rio.js');
const { RELIEVE, aX, aZ } = await import('../docs/escena/geo.js');
const cadenas = leerRio(new Uint8Array(lee('rio.bin')).buffer);
const img = png(lee('relieve.png'));
const dato = (i, j) => { const k = (j * img.ancho + i) * img.canales; return (img.rgba[k] * 256 + img.rgba[k + 1]) / 16; };
const h = (lat, lon) => {
  const x = ((lon + 75.92) / 0.72) * (img.ancho - 1); const y = ((6.62 - lat) / 0.63) * (img.alto - 1);
  const [i, j] = [Math.min(Math.floor(x), img.ancho - 2), Math.min(Math.floor(y), img.alto - 2)];
  return (dato(i, j) * (1 - x + i) + dato(i + 1, j) * (x - i)) * (1 - y + j) + (dato(i, j + 1) * (1 - x + i) + dato(i + 1, j + 1) * (x - i)) * (y - j);
};

test('relieve: no hay pico entre Parque Berrío y San Antonio (antes sobresalía 15,7 m de la recta)', () => {
  const [a, b] = [[6.25046, -75.56824], [6.247, -75.56928]];
  const v = Array.from({ length: 41 }, (_, i) => h(a[0] + ((b[0] - a[0]) * i) / 40, a[1] + ((b[1] - a[1]) * i) / 40));
  const sobra = Math.max(...v.map((x, i) => x - (v[0] + ((v[40] - v[0]) * i) / 40)));
  assert.ok(sobra < 3, `sobresale ${sobra.toFixed(1)} m`);
});

test('relieve: las cimas de los cerros cambian menos de 5 m', () => {
  // Máximo dentro de cada caja antes de limpiar, en metros.
  for (const [nombre, la0, la1, lo0, lo1, antes] of [['El Volador', 6.2601, 6.2727, -75.5869, -75.5765, 1620.5],
    ['La Asomadera', 6.2342, 6.2387, -75.5654, -75.563, 1616.75], ['Nutibara', 6.2325, 6.2385, -75.584, -75.576, 1566.75]]) {
    let m = 0;
    for (let la = la0; la <= la1; la += 0.0002) for (let lo = lo0; lo <= lo1; lo += 0.0002) m = Math.max(m, h(la, lo));
    assert.ok(Math.abs(m - antes) < 5, `${nombre}: ${m} contra ${antes}`);
  }
});

test('relieve: la ladera de Santo Domingo cambia menos de 5 m (estación y 600 m a cada lado)', () => {
  // Alturas antes de limpiar, cada 300 m de occidente a oriente por la estación.
  const m = JSON.parse(lee('metro.json')).estaciones.find((e) => e[0] === 'Santo Domingo');
  [1714.5, 1789.6, 1848.7, 1985.4, 2095.9].forEach((antes, i) => {
    const y = h(m[1], m[2] + ((i - 2) * 300) / 110600);
    assert.ok(Math.abs(y - antes) < 5, `${(i - 2) * 300} m: ${y.toFixed(1)} contra ${antes}`);
  });
});

test('quebradas: a mitad de un túnel largo no hay agua pintada', () => {
  const c = png(lee('calles.png'));
  // La Aguacatala: los dos extremos del tramo con `tunnel` en OpenStreetMap; se mira el centro.
  const lat = (6.193075 + 6.1952534) / 2; const lon = (-75.5759696 - 75.5796926) / 2;
  const i = Math.round(((lon + 75.92) / 0.72) * c.ancho); const j = Math.round(((6.62 - lat) / 0.63) * c.alto);
  assert.equal(c.rgba[(j * c.ancho + i) * c.canales + 1], 0);
});

test('construcciones: 39 quitadas del cauce, 80 que eran estaciones y 99 sobre la vía (antes 89 sobre la vía)', () => {
  assert.equal(JSON.parse(lee('edificios/indice.json')).total, 871758 - 39 - 80 - 99);
});

test('río: 30 m, 35 en el canal, angosto en Caldas y canalizado en la ciudad', () => {
  const cerca = (lat, lon) => cadenas.flat().reduce((m, p) => (Math.hypot(p.x - aX(lon), p.z - aZ(lat)) < Math.hypot(m.x - aX(lon), m.z - aZ(lat)) ? p : m));
  assert.ok(Math.abs(Math.max(...cadenas.flat().filter((p) => p.canal).map((p) => p.s * 2)) - 35) <= 1);
  const junto = cerca(6.2302, -75.5758).s * 2; assert.ok(junto >= 13.5 && junto <= 35, `${junto}`); // junto al metro la orilla se arrima
  assert.ok(cerca(6.092, -75.634).s * 2 <= 16);
  assert.ok(cerca(6.2302, -75.5758).canal && cerca(6.3344, -75.5422).canal);
  assert.ok(info.canalizado_km > 25 && info.canalizado_km < 50, `${info.canalizado_km}`);
});

test('canal: el agua es plana de lado a lado, queda bajo las dos orillas y la geometría no tiene valores rotos', () => {
  const suelo = (x, z) => h(6.25 - z / 111.2, x / 110.6 - 75.55) * 0.00175;
  for (const c of cadenas) {
    const s = secciones(c, suelo);
    for (let i = 1; i < s.length; i += 1) if (s[i].canal && s[i - 1].canal) assert.ok(s[i].agua <= s[i - 1].agua, 'el agua sube aguas abajo');
    for (const q of s) assert.ok(q.agua < Math.min(q.lados[1][1], q.lados[3][1]), 'agua sobre la orilla');
    const m = armar(s, 0, s.length - 1);
    assert.ok(m.datos.every(Number.isFinite) && m.huella > 0 && m.canal > 0);
  }
  assert.ok(RELIEVE.ancho > 0);
});

test('quebradas tapadas: 65 km con `tunnel`, las deducidas aparte y las bocas de a dos', () => {
  assert.ok(Math.abs(info.tunel_km - 65) < 1, `${info.tunel_km}`);
  assert.ok(info.deducidas_km > 0 && info.deducidas_corridas > 0);
  assert.equal(info.bocas.length % 2, 0);
  assert.ok(info.bocas.length >= 500, `${info.bocas.length}`);
});

test('ninguna construcción tiene el centro dentro del cauce', () => {
  const [ancho, alto] = [(0.72 * 110600), (0.63 * 111200)];
  const celdas = new Map();
  for (const c of cadenas) for (let i = 1; i < c.length; i += 1) {
    const [a, b] = [c[i - 1], c[i]].map((p) => ({ x: (p.x - RELIEVE.x0) * 1000, z: (p.z - RELIEVE.z0) * 1000, s: p.s }));
    for (let k = 0; k < 8; k += 1) {
      const p = { x: a.x + ((b.x - a.x) * k) / 8, z: a.z + ((b.z - a.z) * k) / 8, s: a.s + ((b.s - a.s) * k) / 8 };
      const l = `${Math.floor(p.x / 50)} ${Math.floor(p.z / 50)}`;
      if (!celdas.has(l)) celdas.set(l, []);
      celdas.get(l).push(p);
    }
  }
  let dentro = 0;
  for (const f of readdirSync(new URL('edificios/', geo)).filter((x) => /^\d+_\d+\.bin$/.test(x))) {
    const b = lee(`edificios/${f}`);
    for (let i = 0; i + 10 <= b.length; i += 10) {
      const x = (b.readUInt16LE(i) / 65535) * ancho; const z = (b.readUInt16LE(i + 2) / 65535) * alto;
      let esta = false;
      for (let dx = -1; dx <= 1; dx += 1) for (let dz = -1; dz <= 1; dz += 1) {
        // 3 m de margen: las posiciones de los dos archivos están redondeadas.
        for (const p of celdas.get(`${Math.floor(x / 50) + dx} ${Math.floor(z / 50) + dz}`) ?? []) if (Math.hypot(p.x - x, p.z - z) < p.s - 3) esta = true;
      }
      if (esta) dentro += 1;
    }
  }
  assert.equal(dentro, 0);
});
