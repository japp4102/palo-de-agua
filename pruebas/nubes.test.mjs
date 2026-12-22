import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import {
  ALTO, ALTO_PEDIDO, ANCHO, ANCHO_PEDIDO, CAJA, alturaAproxM, colorATemperatura, grisTibio, horasCandidatas,
  leerNubes, nubesDesdeRGBA, temperaturasDesdeRGBA, urlNubes,
} from '../docs/nubes.js';

/** Lector de PNG RGBA de 8 bits, lo justo para las imagenes de ejemplo. */
function png(bytes) {
  const b = Buffer.from(bytes);
  let [i, ancho, alto] = [8, 0, 0];
  const partes = [];
  while (i < b.length) {
    const n = b.readUInt32BE(i);
    const tipo = b.toString('latin1', i + 4, i + 8);
    if (tipo === 'IHDR') [ancho, alto] = [b.readUInt32BE(i + 8), b.readUInt32BE(i + 12)];
    if (tipo === 'IDAT') partes.push(b.subarray(i + 8, i + 8 + n));
    i += 12 + n;
  }
  const r = inflateSync(Buffer.concat(partes));
  const paso = ancho * 4;
  const o = new Uint8Array(paso * alto);
  for (let y = 0; y < alto; y += 1) {
    const filtro = r[y * (paso + 1)];
    for (let k = 0; k < paso; k += 1) {
      const a = k >= 4 ? o[y * paso + k - 4] : 0;
      const u = y ? o[(y - 1) * paso + k] : 0;
      const c = y && k >= 4 ? o[(y - 1) * paso + k - 4] : 0;
      const q = a + u - c;
      const [pa, pb, pc] = [Math.abs(q - a), Math.abs(q - u), Math.abs(q - c)];
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? u : c;
      o[y * paso + k] = r[y * (paso + 1) + 1 + k] + [0, a, u, (a + u) >> 1, paeth][filtro];
    }
  }
  return { ancho, alto, rgba: o };
}
const archivo = (n) => readFileSync(new URL(`./fixtures/${n}`, import.meta.url));
const tormenta = archivo('nubes_tormenta_2026-10-20T2000.png');
const vacia = archivo('nubes_vacia.png');
const lisa = (r, g, b, a = 255) => {
  const x = new Uint8Array(9 * 4);
  for (let i = 0; i < 9; i += 1) x.set([r, g, b, a], i * 4);
  return x;
};

test('colores de la tabla, intermedios y fuera de escala', () => {
  assert.ok(Math.abs(colorATemperatura(255, 0, 0) - -61.6) < 1.5);
  const medio = colorATemperatura(255, 90, 0); // entre dos colores de la tabla
  assert.ok(medio > -59 && medio < -52, `${medio}`);
  assert.equal(colorATemperatura(147, 119, 0), null);
  assert.ok(Math.abs(grisTibio(134) - 5.65) < 0.01);
  assert.ok(grisTibio(133) > 5.6 && grisTibio(133) < 6.2);
});

test('un gris tibio no se toma como nucleo frio; pegado a color muy frio si', () => {
  const tibio = temperaturasDesdeRGBA(lisa(129, 129, 129), 3, 3);
  assert.ok(tibio.every((c) => c > 6 && c < 9));
  const x = lisa(5, 5, 5);
  x.set([230, 0, 0, 255], 0);
  const nucleo = temperaturasDesdeRGBA(x, 3, 3);
  assert.ok(nucleo[4] < -69 && nucleo[4] > -72, `${nucleo[4]}`);
  assert.ok(temperaturasDesdeRGBA(lisa(230, 230, 230), 3, 3).every((c) => c < -79));
});

test('un gris claro suelto junto a cian y gris tibio no es nucleo frio', () => {
  const x = lisa(197, 197, 197);
  x.set([0, 255, 255, 255], 0);
  x.set([205, 205, 205, 255], 4 * 4);
  assert.ok(temperaturasDesdeRGBA(x, 3, 3)[4] > -25);
});

test('un gris medio rodeado de rojo oscuro es parte del nucleo, no un hueco tibio', () => {
  const x = lisa(128, 0, 0);
  x.set([129, 129, 129, 255], 4 * 4);
  assert.ok(temperaturasDesdeRGBA(x, 3, 3)[4] < -70);
});

test('un casi gris mezclado no se lee como nucleo frio', () => {
  const c = colorATemperatura(189, 191, 191);
  assert.ok(c === null || c > -40, `${c}`);
});

test('cobertura y tope: despejado, nube plena, vacio', () => {
  const d = nubesDesdeRGBA(lisa(100, 100, 100), 3, 3);
  assert.ok(d.cobertura.every((v) => v === 0) && d.topeC.every(Number.isNaN));
  const n = nubesDesdeRGBA(lisa(255, 0, 0), 3, 3);
  assert.ok(n.cobertura.every((v) => v === 1) && n.topeC.every((c) => c < -55));
  assert.equal(nubesDesdeRGBA(lisa(0, 0, 0, 0), 3, 3), null);
  assert.equal(nubesDesdeRGBA(lisa(147, 119, 0), 3, 3), null);
  assert.equal(nubesDesdeRGBA(new Uint8Array(3), 3, 3), null);
});

test('imagen real con tormenta (20-oct-2026 20:00 UTC)', () => {
  const p = png(tormenta);
  const n = nubesDesdeRGBA(p.rgba, p.ancho, p.alto, ANCHO, ALTO);
  assert.equal(n.cobertura.length, ANCHO * ALTO);
  assert.ok(n.cobertura.every((v) => v >= 0 && v <= 1));
  const topes = [...n.topeC].filter(Number.isFinite);
  assert.ok(topes.length > 0.8 * ANCHO * ALTO);
  assert.ok(Math.min(...topes) < -65 && Math.min(...topes) > -92);
  assert.ok(n.interpolados < 0.3);
});

test('altura aproximada: mas frio, mas alto', () => {
  assert.equal(alturaAproxM(NaN), null);
  assert.equal(alturaAproxM(30), 0);
  assert.equal(alturaAproxM(-2.9), 5000);
  assert.ok(alturaAproxM(-70) > alturaAproxM(-30));
});

test('horas: exactas de 10 minutos y de maximo 90', () => {
  const ahora = Date.parse('2026-12-22T09:09:47Z');
  const h = horasCandidatas(ahora);
  assert.equal(new Date(h[0]).toISOString(), '2026-12-22T09:00:00.000Z');
  assert.ok(h.every((t) => t % 600000 === 0 && ahora - t <= 90 * 60000));
  assert.match(urlNubes(h[0]), /TIME=2026-12-22T09:00:00Z$/);
  assert.match(urlNubes(h[0]), /BBOX=5\.43\d*,-76\.32\d*,7\.06\d*,-74\.63\d*&WIDTH=96&HEIGHT=93/);
});

const respuesta = (bytes) => new Response(bytes, { headers: { 'content-type': 'image/png' } });
const deco = async (blob) => png(Buffer.from(await blob.arrayBuffer()));

test('leerNubes: salta las horas vacias y dice la hora que pidio', async () => {
  const pedidas = [];
  const fetchFn = async (u) => {
    pedidas.push(u);
    return respuesta(pedidas.length < 3 ? vacia : tormenta);
  };
  const ahora = Date.parse('2026-10-20T20:25:00Z');
  const n = await leerNubes(ahora, { fetchFn, decodificar: deco });
  assert.equal(new Date(n.tMs).toISOString(), '2026-10-20T20:00:00.000Z');
  assert.deepEqual([n.ancho, n.alto, n.caja], [ANCHO, ALTO, { ...CAJA }]);
  assert.deepEqual([ANCHO_PEDIDO, ALTO_PEDIDO], [png(tormenta).ancho, png(tormenta).alto]);
});

test('leerNubes: null si todo esta vacio o no hay red', async () => {
  const ahora = Date.parse('2026-10-20T20:25:00Z');
  assert.equal(await leerNubes(ahora, { fetchFn: async () => respuesta(vacia), decodificar: deco }), null);
  let veces = 0;
  const caido = async () => {
    veces += 1;
    throw new TypeError('sin red');
  };
  assert.equal(await leerNubes(ahora, { fetchFn: caido, decodificar: deco }), null);
  assert.equal(veces, 2);
});
