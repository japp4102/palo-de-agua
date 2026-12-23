// Etapa 4: estaciones. Posición y largo contra el modelo medido, altura de andén y que nada estorbe a los vehículos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { png } from './png.mjs';
import { carril, crearMetro } from '../docs/metro.js';
import { cotaTablero, muestras } from '../docs/escena/metro.js';
import { ANDEN, PISO, bajarCable, cajasDeEstaciones, cercano, puntosDeRiel, sobre } from '../docs/escena/andenes.js';
import { crearTerreno } from '../docs/escena/relieve.js';
import { EXAGERACION, aX, aZ } from '../docs/escena/geo.js';

const geo = new URL('../docs/geo/', import.meta.url);
const lee = (n) => JSON.parse(readFileSync(new URL(n, geo)));
const M = crearMetro(lee('metro.json'));
const A = lee('andenes.json');
const img = png(readFileSync(new URL('relieve.png', geo)));
const terreno = crearTerreno();
terreno.poner({ ancho: img.ancho, alto: img.alto, datos: Float32Array.from({ length: img.ancho * img.alto }, (_, k) => ((img.rgba[k * img.canales] * 256 + img.rgba[k * img.canales + 1]) / 16000) * EXAGERACION) });
const suelo = (x, z) => terreno.enMalla(x, z);

// Los caminos y las cajas como los arma la página (docs/escena/metro.js), para cada malla del relieve.
function armar(malla) {
  terreno.salto = malla;
  const caminos = M.trazos.map((t, i) => {
    const linea = M.lineas[Math.floor(i / 2)];
    if (linea.modo === 'cable') {
      const p = t.map((q) => ({ m: q.m, x: aX(q.lon), z: aZ(q.lat), y: suelo(aX(q.lon), aZ(q.lat)) + 0.019 * EXAGERACION, torre: true }));
      for (let k = 0; k + 1 < p.length; k += 1) for (let u = 0.1; u < 1; u += 0.1) {
        const falta = suelo(p[k].x + (p[k + 1].x - p[k].x) * u, p[k].z + (p[k + 1].z - p[k].z) * u) + 0.011 * EXAGERACION - (p[k].y + (p[k + 1].y - p[k].y) * u);
        if (falta > 0) { p[k].y += falta; p[k + 1].y += falta; }
      }
      return { linea, p };
    }
    return { linea, p: muestras(t, linea.modo === 'bus' ? 15 : linea.modo === 'tren' ? 25 : 10).map((m) => {
      const q = M.en(i, m); const x = aX(q.lon); const z = aZ(q.lat);
      return { m, x, z, calle: t[q.i].calle, y: linea.modo === 'bus' ? suelo(x, z) : cotaTablero(M.altura(i, m, malla), suelo(x, z)) };
    }) };
  });
  const rieles = puntosDeRiel(caminos);
  for (const c of caminos) if (c.linea.modo === 'cable') c.p = bajarCable(c.p, A.cable.filter((e) => e[0] === c.linea.id), suelo, rieles);
  const busEn = caminos.flatMap((c) => (c.linea.modo !== 'bus' ? [] : muestras(c.p, 2).map((m) => {
    const q = sobre(c.p, m); let k = 0; while (k + 2 < c.p.length && c.p[k + 1].m <= m) k += 1;
    const d = carril(c.p[k].calle, 1) / 1000;
    return { x: q.x - q.ez * d, z: q.z + q.ex * d };
  })));
  return { malla, caminos, rieles, busEn, cajas: cajasDeEstaciones(A, { caminos, lineas: M.lineas, suelo, busEn }) };
}
const MALLAS3 = [1, 2, 3].map(armar);
const { caminos, busEn, cajas } = MALLAS3[0];
terreno.salto = 1;
const de = (est, clase, de0 = cajas) => de0.filter((c) => c.est === est && (!clase || c.clase === clase));
const via = (id) => 2 * M.lineas.findIndex((l) => l.id === id);
/** Distancia en planta de (x, z) a una caja. */
const aCaja = (c, x, z) => {
  const co = Math.cos(c.giro); const s = Math.sin(c.giro); const rx = x - c.x; const rz = z - c.z;
  return Math.hypot(Math.max(0, Math.abs(rx * co + rz * s) - c.l), Math.max(0, Math.abs(-rx * s + rz * co) - c.a));
};

test('están las 57 de tren, tranvía y cable, las 9 paradas del tranvía y las de Metroplús', () => {
  assert.equal(A.tren.length + A.cable.length, 57);
  const hay = (e) => de(`${e[0]} ${e.at(-1)}`).length > 0;
  assert.deepEqual([...A.tren, ...A.cable].filter((e) => !hay(e)).map((e) => e.at(-1)), []);
  assert.equal(A.tren.filter((e) => e[1] === 'T5').length, 9);
  const bus = A.bus.filter((e) => de(`Metroplús ${e.at(-1)}`).length);
  console.log('Metroplús con cubierta', bus.length, 'de', A.bus.length);
  assert.ok(bus.length >= 40);
});

test('cada andén empieza y termina donde dice el modelo, a lo largo de la vía', () => {
  let peor = 0;
  for (const [id, tipo, lat, lon, largo, , nombre] of A.tren) {
    const p = caminos[via(id)].p; const c = cercano(p, aX(lon), aZ(lat)).m;
    const m = cajas.filter((q) => q.est === `${id} ${nombre}` && (q.clase === 'anden' || q.clase === 'isla')).flatMap((b) => [-1, 1].map((s) => cercano(p, b.x + Math.cos(b.giro) * b.l * s, b.z + Math.sin(b.giro) * b.l * s).m));
    const err = Math.max(Math.abs(Math.min(...m) - (c - largo / 2)), Math.abs(Math.max(...m) - (c + largo / 2)));
    // El trazo puede terminar antes que el andén (estación de cabecera): ahí no hay vía que seguir.
    const fuera = c - largo / 2 < 0 || c + largo / 2 > p.at(-1).m;
    if (!fuera) { peor = Math.max(peor, err); assert.ok(err < 8, `${tipo} ${nombre}: ${err.toFixed(1)} m`); }
  }
  console.log('peor error en un extremo', peor.toFixed(1), 'm');
});

test('el andén queda a la altura del piso del vehículo y, salvo en el tranvía, casi horizontal', () => {
  for (const [id, tipo, lat, lon, , , nombre] of A.tren) {
    const piso = tipo === 'T5' ? PISO.tranvia : PISO.tren;
    const altos = [];
    for (const b of cajas.filter((q) => q.est === `${id} ${nombre}` && (q.clase === 'anden' || q.clase === 'isla'))) {
      const dif = [0, 1].map((t) => { const p = caminos[via(id) + t].p; const q = sobre(p, cercano(p, b.x, b.z).m); return { d: Math.hypot(q.x - b.x, q.z - b.z), y: b.y + b.h - q.y - piso }; }).sort((u, v) => u.d - v.d)[0];
      assert.ok(Math.abs(dif.y) < 0.0004, `${nombre}: andén a ${(dif.y * 1000).toFixed(2)} m del piso`);
      altos.push(b.y + b.h);
    }
    assert.ok(tipo === 'T5' || Math.max(...altos) - Math.min(...altos) <= 0.0008, `${nombre}: desnivel ${((Math.max(...altos) - Math.min(...altos)) * 1000).toFixed(2)}`);
    assert.ok(lat && lon);
  }
});

test('nada de una estación se mete en el paso de los trenes ni del tranvía', () => {
  for (const { malla, caminos, busEn, cajas, rieles } of MALLAS3) {
  terreno.salto = malla;
  const choques = new Map();
  for (let i = 0; i < 6; i += 1) {
    const { p, linea } = caminos[i]; const M2 = ANDEN[linea.modo]; const alto = linea.modo === 'tren' ? 0.0049 : 0.0041;
    for (let m = 0; m <= p.at(-1).m; m += 3) {
      const q = sobre(p, m);
      for (const c of cajas) {
        if (Math.abs(c.x - q.x) > c.l + 0.003 || Math.abs(c.z - q.z) > c.l + 0.003) continue;
        if (c.y + c.h <= q.y + PISO[linea.modo] + 0.0001 || c.y - c.h >= q.y + alto) continue;
        if (aCaja(c, q.x, q.z) < M2.coche - 0.0002) choques.set(`${c.est} ${c.clase} contra ${linea.id}`, +(aCaja(c, q.x, q.z) * 1000).toFixed(2));
      }
    }
  }
  console.log('choques', choques.size, [...choques].slice(0, 20));
  assert.equal(choques.size, 0);
  }
  terreno.salto = 1;
});

test('en San Antonio la B pasa por encima de la A sin tocar sus cubiertas', () => {
  for (const { malla, caminos, busEn, cajas, rieles } of MALLAS3) {
  terreno.salto = malla;
  const cub = de('A San Antonio', 'cubierta', cajas);
  const p = caminos[via('B')].p;
  let luz = Infinity;
  for (let m = 0; m <= p.at(-1).m; m += 3) {
    const q = sobre(p, m);
    for (const c of cub) if (aCaja(c, q.x, q.z) < 0.0024) luz = Math.min(luz, q.y - 0.0012 * EXAGERACION - (c.y + c.h));
  }
  console.log('luz entre la cubierta de A y el tablero de B', (luz * 1000).toFixed(1), 'm');
  assert.ok(luz > 0 && luz < Infinity);
  }
  terreno.salto = 1;
});

test('el cable llega a la estación con la cabina a la altura del piso', () => {
  for (const { malla, caminos, busEn, cajas, rieles } of MALLAS3) {
  terreno.salto = malla;
  for (const [id, lat, lon, , , , nombre] of A.cable) {
    const [losa] = de(`${id} ${nombre}`, 'losa', cajas); const p = caminos[via(id)].p;
    const q = sobre(p, cercano(p, aX(lon), aZ(lat)).m);
    assert.ok(Math.abs(q.y - 0.0072 - (losa.y + losa.h)) < 0.0004, nombre);
    assert.ok(losa.y - losa.h >= suelo(losa.x, losa.z) - 0.0008, `${nombre}: piso enterrado`);
  }
  }
  terreno.salto = 1;
});

test('las cubiertas de Metroplús quedan fuera del recorrido del bus', () => {
  for (const { malla, caminos, busEn, cajas, rieles } of MALLAS3) {
  terreno.salto = malla;
  for (const c of cajas.filter((b) => b.est.startsWith('Metroplús'))) for (const q of busEn) assert.ok(aCaja(c, q.x, q.z) >= 0.0012, c.est);
  }
  terreno.salto = 1;
});

test('las construcciones que eran estaciones ya no se dibujan', () => {
  const quitar = JSON.parse(readFileSync(new URL('./fixtures/estaciones-quitar.json', import.meta.url)));
  const carpeta = new URL('edificios/', geo);
  const hay = [];
  for (const f of readdirSync(carpeta).filter((n) => n.endsWith('.bin'))) {
    const b = readFileSync(new URL(f, carpeta));
    for (let i = 0; i < b.length; i += 10) hay.push([(b.readUInt16LE(i) / 65535) * 0.72 * 110600 - 40922, (b.readUInt16LE(i + 2) / 65535) * 0.63 * 111200 - 41144, b.readUInt16LE(i + 4) / 10, b.readUInt16LE(i + 6) / 10]);
  }
  const quedan = quitar.filter(([cx, cz, largo, ancho]) => hay.some(([x, z, l, a]) => Math.hypot(x - cx, z - cz) < 2 && Math.abs(l - largo) < 0.3 && Math.abs(a - ancho) < 0.3));
  console.log('construcciones del modelo', quitar.length, 'todavía dibujadas', quedan.length);
  assert.equal(quedan.length, 0);
});

test('peso de las estaciones', () => {
  const n = cajas.filter((c) => !c.fina).length;
  console.log('cajas', n, 'gruesas,', cajas.length - n, 'finas;', cajas.length * 12, 'triángulos; andenes.json', gzipSync(readFileSync(new URL('andenes.json', geo))).length, 'B comprimido');
  assert.ok(cajas.length * 12 < 120000);
});

test('el cable no toca el suelo y ninguna torre crece sin medida', () => {
  for (const { malla, caminos, busEn, cajas, rieles } of MALLAS3) {
  terreno.salto = malla;
  let bajo = Infinity; let torre = 0; const pisos = [];
  for (const { linea, p } of caminos) {
    if (linea.modo !== 'cable') continue;
    for (let k = 0; k + 1 < p.length; k += 1) {
      if (p[k].estacion && p[k + 1].estacion) continue;
      for (let u = 0; u <= 1; u += 0.1) bajo = Math.min(bajo, p[k].y + (p[k + 1].y - p[k].y) * u - 0.0072 - suelo(p[k].x + (p[k + 1].x - p[k].x) * u, p[k].z + (p[k + 1].z - p[k].z) * u));
    }
    for (const q of p) if (q.torre) torre = Math.max(torre, q.y - suelo(q.x, q.z));
  }
  for (const e of A.cable) { const [l] = de(`${e[0]} ${e.at(-1)}`, 'losa', cajas); pisos.push((l.y + l.h - suelo(l.x, l.z)) * 1000); }
  pisos.sort((a, b) => a - b);
  console.log('cabina sobre el suelo, mínimo', (bajo * 1000).toFixed(1), 'm; torre más alta', (torre * 1000).toFixed(1), 'm; piso de estación sobre el suelo: mediana', pisos[10].toFixed(1), 'máximo', pisos.at(-1).toFixed(1));
  assert.ok(bajo > -0.0004);
  assert.ok(torre < 0.08);
  }
  terreno.salto = 1;
});

test('donde la isla central cabe no hay además andenes laterales', () => {
  for (const { malla, cajas } of MALLAS3) {
    const con = A.tren.filter((e) => e[1] === 'T2').filter((e) => de(`${e[0]} ${e.at(-1)}`, 'isla', cajas).length);
    console.log('malla', malla, 'T2 con isla', con.length, 'de 7');
    for (const e of con) assert.equal(de(`${e[0]} ${e.at(-1)}`, 'anden', cajas).length, 0, e.at(-1));
  }
});

test('ningún andén queda en el aire: toca el suelo o tiene un apoyo cerca', () => {
  for (const { malla, cajas } of MALLAS3) {
    terreno.salto = malla;
    const sueltos = cajas.filter((c) => (c.clase === 'anden' || c.clase === 'isla') && c.y - c.h > suelo(c.x, c.z) + 0.0003
      && !cajas.some((p) => p.clase === 'apoyo' && p.est === c.est && Math.hypot(p.x - c.x, p.z - c.z) < 0.02 && p.y + p.h > c.y - c.h - 0.001 && p.y - p.h <= suelo(p.x, p.z) + 0.0003));
    console.log('malla', malla, 'andenes sin apoyo', sueltos.length, [...new Set(sueltos.map((c) => c.est))]);
    assert.equal(sueltos.length, 0);
  }
  terreno.salto = 1;
});

test('dónde para cada vehículo respecto al andén (se informa)', () => {
  const MEDIO = { tren: 34.2, tranvia: 19.7, cable: 1.25 };
  const fuera = new Map();
  for (const e of [...A.tren.map((q) => ({ id: q[0], lat: q[2], lon: q[3], largo: q[4], nombre: q.at(-1) })), ...A.cable.map((q) => ({ id: q[0], lat: q[1], lon: q[2], largo: q[3], nombre: q.at(-1) }))]) {
    const l = M.lineas.findIndex((q) => q.id === e.id); const medio = MEDIO[M.lineas[l].modo];
    for (const k of [2 * l, 2 * l + 1]) {
      const c = cercano(caminos[k].p, aX(e.lon), aZ(e.lat)).m;
      for (const v of lee('metro.json').viajes.filter((q) => q[1] === k)) v[3].forEach((est, i) => {
        if (M.estaciones[est].nombre !== e.nombre) return;
        const sale = Math.abs(v[4][i] - c) + medio - e.largo / 2;
        if (sale > 1) fuera.set(`${e.id} ${e.nombre}`, Math.max(Math.round(sale), fuera.get(`${e.id} ${e.nombre}`) ?? 0));
      });
    }
  }
  console.log('paradas donde el vehículo sobresale del andén (m)', fuera.size, [...fuera]);
  assert.ok(fuera.size < 25);
});

test('las paradas del tranvía son plataformas bajas, sin apoyos; en San Antonio se baja del metro por una escalera', () => {
  for (const { malla, cajas } of MALLAS3) {
    terreno.salto = malla;
    const t = cajas.filter((c) => c.est.startsWith('T '));
    assert.deepEqual([...new Set(t.map((c) => c.clase))].sort(), ['anden', 'escalera']);
    for (const c of t.filter((c) => c.clase === 'anden')) assert.ok(((c.y + c.h - suelo(c.x, c.z)) * 1000) / EXAGERACION < 1.3, `${c.est}: plataforma alta`); // sobre la calle, con su pendiente de lado
    const escalera = t.filter((c) => c.clase === 'escalera');
    assert.ok(escalera.length >= 8 && escalera.every((c) => c.est === 'T San Antonio'));
    const altos = escalera.map((c) => c.y + c.h); const metro = Math.max(...de('A San Antonio', 'anden', cajas).map((c) => c.y + c.h));
    assert.ok(Math.abs(Math.max(...altos) - metro) < 0.0005 && Math.min(...altos) < metro - 0.004, 'la escalera baja del andén del metro a la calle');
  }
  terreno.salto = 1;
});
