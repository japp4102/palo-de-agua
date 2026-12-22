import test from 'node:test';
import assert from 'node:assert/strict';
import { astros, instanteCercano, posiciones } from '../docs/escena/astros.js';
import { LADO, RADIO_MEDIDO_KM, campoReal, codificar, decodificar, leerCampo, leerCaja, mide, muestreador, nubesVigentes } from '../docs/escena/campo.js';
import { MINUTOS, MINUTOS_POR_SEGUNDO, PAUSA_MINIMA_S, brillo, campoSimulado, crearTormenta } from '../docs/escena/simulada.js';
import { acomodar, cruza } from '../docs/escena/etiquetas.js';
import { crearGobernador, escala, nivelInicial, NIVELES } from '../docs/escena/calidad.js';
import { LIMITES, crearCamara } from '../docs/escena/camara.js';
import { RADIO_ZONA_RAYO_KM } from '../docs/escena/marcas.js';
import { readFileSync } from 'node:fs';
import { aLat, aLon, aX, aZ } from '../docs/escena/geo.js';

const co = (dia, hora) => Date.parse(`${dia}T${hora}:00-05:00`);
const minutos = (a, b) => Math.abs(a - b) / 6e4;

test('astros: 22-dic-2026 igual al prototipo comprobado', () => {
  const a = astros(co('2026-12-22', '16:20'));
  assert.ok(minutos(a.sol.sale, co('2026-12-22', '06:09')) <= 1.5);
  assert.ok(minutos(a.sol.sePone, co('2026-12-22', '17:54')) <= 1.5);
  assert.ok(minutos(a.luna.sale, co('2026-12-22', '16:39')) <= 1.5);
  assert.equal(Math.round(a.luna.iluminada * 100), 98);
  assert.ok(a.luna.creciente && a.luna.fase > 0.4 && a.luna.fase < 0.5);
});

test('astros: la parte clara de la luna concuerda con la geometría que dibuja el cielo', () => {
  for (const dia of ['2026-12-12', '2026-12-17', '2026-12-24', '2027-01-01']) {
    const p = posiciones(co(dia, '20:00'));
    const punto = p.sol.dir.reduce((s, v, i) => s + v * p.luna.dir[i], 0);
    assert.ok(Math.abs((1 - punto) / 2 - p.luna.iluminada) < 0.01, dia);
    assert.ok(Math.abs(Math.hypot(...p.luna.dir) - 1) < 1e-9);
  }
  assert.ok(posiciones(co('2026-12-17', '20:00')).luna.creciente);
  assert.ok(!posiciones(co('2027-01-01', '04:00')).luna.creciente);
});

test('astros: arrastrar hasta donde está el sol devuelve esa hora', () => {
  const ms = co('2026-12-22', '09:30');
  const d = posiciones(ms).sol.dir;
  const t = instanteCercano('sol', co('2026-12-22', '15:00'), (v) => Math.acos(Math.min(1, v[0] * d[0] + v[1] * d[1] + v[2] * d[2])) * 57.3);
  assert.ok(minutos(t, ms) < 5);
});

test('campo: sin datos no hay lluvia ni nubes', () => {
  assert.ok(campoReal({}).filter((_, i) => i % 4 !== 3).every((v) => v === 0));
  const seco = campoReal({ estaciones: [{ lat: 6.25, lon: -75.57, mmh: 0, estado: 'vigente' }], modelo: { puntos: [{ lat: 6.2, lon: -75.6, mmh: 0 }] } });
  assert.ok(seco.filter((_, i) => i % 4 < 3).every((v) => v === 0));
});

test('campo: la lluvia medida se queda cerca de la estación y una lectura vieja no pinta', () => {
  const e = { lat: 6.25, lon: -75.57, mmh: 20, estado: 'vigente' };
  const c = campoReal({ estaciones: [e] });
  assert.ok(Math.abs(leerCampo(c, 6.25, -75.57).medida - 20) < 1);
  for (let k = 0; k < LADO * LADO; k += 1) {
    if (!c[k * 4]) continue;
    const x = -46.7 + ((k % LADO) + 0.5) * (110 / LADO);
    const z = -55.5 + (Math.floor(k / LADO) + 0.5) * (110 / LADO);
    assert.ok(Math.hypot(x - aX(e.lon), z - aZ(e.lat)) <= RADIO_MEDIDO_KM);
  }
  for (const estado of ['vieja', 'sin_transmitir']) assert.ok(campoReal({ estaciones: [{ ...e, estado }] }).every((v, i) => i % 4 === 3 || v === 0));
  assert.ok(!mide({ mmh: null, estado: 'vigente' }));
});

test('campo: donde mide un pluviómetro el modelo no se pinta, y van en canales distintos', () => {
  const c = campoReal({ estaciones: [{ lat: 6.25, lon: -75.57, mmh: 0, estado: 'vigente' }], modelo: { puntos: [{ lat: 6.25, lon: -75.57, mmh: 10 }] } });
  assert.equal(leerCampo(c, 6.25, -75.57).modelo, 0);
  const lejos = leerCampo(c, 6.25, -75.54);
  assert.ok(lejos.modelo > 5 && lejos.medida === 0);
});

test('campo: las nubes salen de la rejilla, con el norte arriba, y una rejilla rota no pinta', () => {
  const cobertura = new Float32Array(16);
  cobertura.fill(1, 0, 8); // mitad norte cubierta
  const nubes = { caja: { oeste: -75.8, este: -75.2, sur: 6, norte: 6.5 }, ancho: 4, alto: 4, cobertura, topeC: null };
  const c = campoReal({ nubes });
  assert.ok(leerCampo(c, 6.42, -75.5).nubes > 0.95);
  assert.ok(leerCampo(c, 6.08, -75.5).nubes < 0.05);
  assert.equal(leerCampo(c, 6.42, -75.9).nubes, 0);
  assert.equal(leerCampo(campoReal({ nubes: { ...nubes, ancho: 5 } }), 6.42, -75.5).nubes, 0);
  assert.deepEqual(leerCaja([-76, 5, -75, 7]), leerCaja({ lon0: -76, lon1: -75, lat0: 5, lat1: 7 }));
});

test('campo: una imagen de satélite sin hora o de más de 90 minutos no sirve', () => {
  const ms = co('2026-12-22', '16:00');
  assert.ok(nubesVigentes({ tMs: ms - 20 * 6e4 }, ms));
  assert.ok(!nubesVigentes({ tMs: ms - 91 * 6e4 }, ms));
  assert.ok(!nubesVigentes({}, ms) && !nubesVigentes(null, ms));
});

test('campo: codificación de mm/h', () => {
  for (const v of [0.5, 2, 10, 50, 100]) assert.ok(Math.abs(decodificar(codificar(v)) - v) / v < 0.05);
  assert.equal(codificar(0.05), 0);
});

test('simulada: menos de tres destellos por segundo, un pulso por rayo', () => {
  assert.ok(PAUSA_MINIMA_S > 1);
  let s = 5;
  const t = crearTormenta(() => (s = (s * 16807) % 2147483647) / 2147483647);
  const caidas = new Set();
  for (let k = 0; k < 6000; k += 1) { t.paso(k / 60, 0); t.rayos.forEach((r) => caidas.add(r.t)); }
  const lista = [...caidas].sort((a, b) => a - b);
  assert.ok(lista.length > 20);
  lista.slice(1).forEach((v, i) => assert.ok(v - lista[i] >= PAUSA_MINIMA_S - 0.02));
  let subidas = 0;
  for (let k = 1; k < 200; k += 1) if (brillo(k / 200) > brillo((k - 1) / 200) + 1e-9 && !(brillo((k - 1) / 200) > brillo(Math.max(0, k - 2) / 200))) subidas += 1;
  assert.equal(subidas, 1);
  assert.ok(leerCampo(campoSimulado(12), 6.21, -75.49).medida > 20);
});

test('etiquetas: ninguna se cruza con otra ni con lo ocupado', () => {
  const candidatas = Array.from({ length: 60 }, (_, i) => ({ id: i, x: (i * 37) % 340, y: (i * 53) % 700, ancho: 70, alto: 20 }));
  const ocupadas = [{ x: 0, y: 400, ancho: 390, alto: 300 }];
  const libre = { x: 6, y: 6, ancho: 378, alto: 700 };
  const p = acomodar(candidatas, { libre, ocupadas });
  assert.ok(p.length > 5);
  p.forEach((a, i) => { assert.ok(!cruza(a, ocupadas[0])); p.slice(i + 1).forEach((b) => assert.ok(!cruza(a, b))); });
});

test('etiquetas: un dato busca otro lugar antes de desaparecer y va antes que los nombres', () => {
  const libre = { x: 0, y: 0, ancho: 300, alto: 300 };
  const nombre = { id: 'n', x: 100, y: 100, ancho: 60, alto: 20 };
  const dato = { id: 'd', x: 100, y: 100, ancho: 60, alto: 20, dato: true, otras: [[200, 100]] };
  assert.deepEqual(acomodar([nombre, dato], { libre, previas: new Map([['n', 0]]) }).map((p) => p.id), ['d']);
  const [p] = acomodar([dato], { libre, ocupadas: [{ x: 90, y: 90, ancho: 80, alto: 40 }] });
  assert.deepEqual([p.x, p.lugar], [200, 1]);
  assert.equal(acomodar([dato], { libre, previas: new Map([['d', 1]]) })[0].x, 200);
});

test('calidad: baja si va lento, no vuelve al nivel que falló, y respeta el tope de puntos', () => {
  const cambios = [];
  const g = crearGobernador('alta', (n) => cambios.push(n));
  const correr = (fps, seg) => { for (let i = 0; i < fps * seg; i += 1) g.medir(1 / fps, true); };
  correr(18, 4);
  assert.equal(g.nivel, 'media');
  correr(60, 40);
  assert.equal(g.nivel, 'media');
  correr(15, 30);
  assert.equal(g.nivel, 'liviana');
  assert.ok(g.ajuste >= 0.4 && g.ajuste < 1);
  for (const n of Object.keys(NIVELES)) assert.ok((escala(n, 3840, 2160, 3) ** 2) * 3840 * 2160 <= NIVELES[n].pixeles * 1.001);
  assert.equal(nivelInicial({ dibujante: 'Google SwiftShader' }), 'liviana');
});

test('cámara: proyecta y devuelve el mismo punto, y respeta límites', () => {
  const c = crearCamara(() => 2.7);
  c.calcular(1000, 700, { arriba: 40, derecha: 0, abajo: 0, izquierda: 300 });
  const [x, y] = c.proyectar(aX(-75.58), 2.7, aZ(6.24));
  const d = c.rayoDe(x, y);
  const t = (2.7 - c.vista.ojo[1]) / d[1];
  assert.ok(Math.abs(aLon(c.vista.ojo[0] + d[0] * t) + 75.58) < 1e-4);
  assert.ok(Math.abs(aLat(c.vista.ojo[2] + d[2] * t) - 6.24) < 1e-4);
  c.mover({ zoom: 1e-9, incl: 900 });
  assert.equal(c.meta.dist, LIMITES.dist[0]);
  assert.equal(c.meta.incl, LIMITES.incl[1]);
  // Mirar un astro lo deja dentro del cuadro en todo el día y a cualquier altura.
  for (const altura of [2, 20, 45, 70, 89]) {
    const r = Math.PI / 180;
    const dir = [Math.sin(1) * Math.cos(altura * r), Math.sin(altura * r), -Math.cos(1) * Math.cos(altura * r)];
    for (const [w, h] of [[1200, 700], [390, 844]]) {
      c.volar({ ...c.haciaElCielo({ altura, azimut: 57.2958, dir }, w, h), dist: 20 });
      c.saltar();
      c.calcular(w, h, { arriba: 0, derecha: 0, abajo: 0, izquierda: 0 });
      const p = c.proyectarDir(dir);
      assert.ok(p[2] > 0 && p[0] > 0 && p[0] < w && p[1] > 0 && p[1] < h, `altura ${altura} en ${w}x${h}: ${p}`);
    }
    // En el celular la página deja libre una franja: el astro tiene que quedar dentro de ella, no detrás del buscador.
    const franja = { arriba: 86, derecha: 12, abajo: 620, izquierda: 12 };
    c.volar({ ...c.haciaElCielo({ altura, azimut: 57.2958, dir }, 390, 960, franja) });
    c.saltar();
    c.calcular(390, 960, franja);
    const q = c.proyectarDir(dir);
    assert.ok(q[2] > 0 && q[0] > 60 && q[0] < 330 && q[1] > 100 && q[1] < 325, `franja, altura ${altura}: ${q}`);
  }
});

test('cámara: el punto y la estación donde llueve caben en lo que la página deja libre', () => {
  const c = crearCamara(() => 2.7);
  const punto = { lat: 6.2465, lon: -75.5905 };
  for (const [lat, lon] of [[6.279, -75.536], [6.2, -75.62], [6.34, -75.55], [6.17, -75.5]]) {
    for (const [w, h, m] of [[1440, 848, { arriba: 16, derecha: 16, abajo: 270, izquierda: 472 }], [390, 960, { arriba: 86, derecha: 12, abajo: 620, izquierda: 12 }]]) {
      c.volar(c.entre(punto, { lat, lon }));
      c.saltar();
      c.calcular(w, h, m);
      for (const q of [punto, { lat, lon }]) {
        const p = c.proyectar(aX(q.lon), 2.7, aZ(q.lat));
        assert.ok(p[2] > 0 && p[0] > m.izquierda && p[0] < w - m.derecha && p[1] > m.arriba && p[1] < h - m.abajo, `${lat},${lon} en ${w}: ${p}`);
      }
    }
  }
});

test('rayos: se dibuja una zona de varios kilómetros, sin línea a un punto del suelo', () => {
  assert.ok(RADIO_ZONA_RAYO_KM >= 4);
  const fuente = readFileSync(new URL('../docs/escena/marcas.js', import.meta.url), 'utf8');
  assert.match(fuente, /zona\(r, /);
});

test('simulada: el primer rayo sale antes de 4 segundos y la tormenta cruza el valle en menos de un minuto', () => {
  const t = crearTormenta();
  let primero = null;
  for (let k = 0; k < 240 && primero === null; k += 1) { t.paso(k / 60, (k / 60) * MINUTOS_POR_SEGUNDO); if (t.rayos.length) primero = k / 60; }
  assert.ok(primero !== null && primero < 4);
  const s = MINUTOS / MINUTOS_POR_SEGUNDO;
  assert.ok(s >= 40 && s <= 60);
  // Al comienzo llueve en Santa Elena y al final ya llegó al occidente de Medellín: se mueve de verdad.
  const agua = (min, lat, lon) => leerCampo(campoSimulado(min), lat, lon).medida;
  assert.ok(agua(5, 6.21, -75.49) > 20);
  assert.ok(agua(60, 6.235, -75.6) > 4 * Math.max(1, agua(2, 6.235, -75.6)), `${agua(2, 6.235, -75.6)} y ${agua(60, 6.235, -75.6)}`);
});

test('nubes: el borde de una celda del satélite no deja un corte recto', () => {
  const nubes = { caja: [-76.4, 5.5, -74.9, 6.9], ancho: 8, alto: 8, cobertura: Array.from({ length: 64 }, (_, i) => (i % 8 < 4 ? 1 : 0)), topeC: Array(64).fill(-20) };
  const leer = muestreador(nubes);
  let salto = 0;
  let anterior = leer(6.2, -76.2)[0];
  for (let lon = -76.2; lon < -75.1; lon += 0.01) { const [c] = leer(6.2, lon); salto = Math.max(salto, Math.abs(c - anterior)); anterior = c; }
  assert.ok(salto < 0.08, String(salto));
  assert.equal(leer(6.2, -76.3)[0], 1);
  assert.equal(leer(6.2, -75)[0], 0);
});
