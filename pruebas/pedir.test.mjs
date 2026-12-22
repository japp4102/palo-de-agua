import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pedir } from '../docs/escena/pedir.js';
import { crearEdificios } from '../docs/escena/edificios.js';
import { crearVias } from '../docs/escena/vias.js';
import { crearSiembra } from '../docs/escena/siembra.js';
import { NIVELES } from '../docs/escena/calidad.js';
import { aX, aZ } from '../docs/escena/geo.js';

const resp = (status, cuerpo = new ArrayBuffer(20)) => ({ ok: status < 400, status, arrayBuffer: async () => cuerpo, json: async () => cuerpo });
const sinEspera = async () => {};
/** Un fetch que responde en orden lo que se le diga; un Error se lanza como falla de red. */
const enOrden = (...pasos) => { const f = async () => { const p = pasos[Math.min(f.veces, pasos.length - 1)]; f.veces += 1; if (p instanceof Error) throw p; return resp(p); }; f.veces = 0; return f; };

test('pedir: si falla la red o el servidor, acierta al segundo intento', async () => {
  for (const falla of [new TypeError('red'), 503, 429]) {
    const traer = enOrden(falla, 200);
    const datos = await pedir('x.bin', {}, undefined, { traer, dormir: sinEspera });
    assert.equal(datos.byteLength, 20);
    assert.equal(traer.veces, 2);
  }
});

test('pedir: si el cuerpo se corta a la mitad, se vuelve a pedir', async () => {
  let veces = 0;
  const traer = async () => ({ ok: true, status: 200, arrayBuffer: async () => { veces += 1; if (veces === 1) throw new TypeError('cortado'); return new ArrayBuffer(1); } });
  assert.equal((await pedir('x', {}, undefined, { traer, dormir: sinEspera })).byteLength, 1);
});

test('pedir: un 404 no se reintenta y dos reintentos es el tope', async () => {
  const no = enOrden(404);
  await assert.rejects(pedir('x', {}, undefined, { traer: no, dormir: sinEspera }), (e) => e.status === 404);
  assert.equal(no.veces, 1);
  const caido = enOrden(503); const esperas = [];
  await assert.rejects(pedir('x', {}, undefined, { traer: caido, dormir: async (ms) => esperas.push(ms), azar: () => 0 }), (e) => e.status === 503);
  assert.equal(caido.veces, 3);
  assert.deepEqual(esperas, [600, 2000]);
});

test('pedir: cancelar corta la espera y no vuelve a pedir', async () => {
  const corte = new AbortController(); const traer = enOrden(503); const t0 = Date.now();
  setTimeout(() => corte.abort(), 30);
  await assert.rejects(pedir('x', { signal: corte.signal }, undefined, { traer }), (e) => e.name === 'AbortError');
  assert.equal(traer.veces, 1);
  assert.ok(Date.now() - t0 < 500);
});

const g = { gl: new Proxy({}, { get: () => 0 }), buffer: () => ({}), malla: () => ({}) };
const respirar = (ms) => new Promise((r) => { setTimeout(r, ms); });

async function recupera(t, pide) {
  const real = globalThis.fetch; let salto = 0; const ahora = performance.now.bind(performance);
  t.mock.method(performance, 'now', () => ahora() + salto);
  t.mock.method(Math, 'random', () => 0); // esperas exactas: 0,6 y 2 s
  let caido = true; let delBin = 0;
  globalThis.fetch = async (u) => {
    if (String(u).endsWith('indice.json')) return resp(200, String(u).includes('edificios') ? { nx: 1, nz: 1, cuadros: { '0_0': { n: 2 } } } : { nx: 1, nz: 1, cuadros: ['0_0'] });
    delBin += 1;
    return resp(caido ? 503 : 200);
  };
  t.after(() => { globalThis.fetch = real; });
  const cuadro = pide();
  await respirar(50); pide(); await respirar(3600);
  assert.equal(cuadro().estado, 'falla');
  assert.equal(delBin, 3);
  pide(); await respirar(20);
  assert.equal(delBin, 3, 'recién fallado descansa');
  caido = false; salto = 6000;
  pide(); await respirar(50);
  assert.equal(cuadro().estado, 'listo');
}

test('un cuadro de edificios que falla del todo se vuelve a pedir pasados unos segundos', async (t) => {
  const casas = crearEdificios(g, 'geo/', new AbortController().signal);
  const e = { dist: 2, conCentro: false, ojo: [0, 5, 0], foco: [0, 2, 0], ve: () => true, nivel: { ...NIVELES.media, radio: 1e4 }, t: () => 0, quieto: true };
  await recupera(t, () => { casas.elegir(e); return () => casas.cuadro(0, 0); });
});

test('un cuadro de calles que falla del todo se vuelve a pedir pasados unos segundos', async (t) => {
  const vias = crearVias(g, 'geo/', new AbortController().signal);
  await recupera(t, () => { vias.en({ x0: -1e3, z0: -1e3, lado: 2e3 }); return () => vias.cuadro(0, 0); });
});

test('la siembra sigue dando árboles al cambiar de calidad y de sitio', () => {
  const s = crearSiembra();
  s.recibir({ verdor: 'region', datos: new Uint8Array(256 * 256).fill(255), ancho: 256, alto: 256 });
  s.recibir({ mapa: { ancho: 2, alto: 2, datos: new Float32Array(4).fill(2.6) } });
  const contar = (lat, lon, nivel) => {
    const ojo = [aX(lon), 2.9, aZ(lat)];
    let r; for (let i = 0; i < 200; i += 1) { r = s.vista({ ojo, F: [0, -0.6, -0.8], M: null, nivel, quieto: true }, 50, 1e5 + i * 100); if (!r.pendientes && !r.espera) break; }
    return r.grupos.reduce((n, x) => n + x.n, 0);
  };
  for (const [nivel, salto] of [['liviana', 3], ['media', 2], ['alta', 1], ['liviana', 3]]) {
    s.recibir({ mapa: null, salto });
    assert.ok(contar(6.2096, -75.5693, NIVELES[nivel].arboles) > 100, nivel);
  }
  assert.ok(contar(6.3373, -75.5579, NIVELES.media.arboles) > 100, 'otro sitio');
});

test('el verde se pide apenas está lista la escena, sin esperar la lluvia ni el relieve completo', () => {
  const s = readFileSync(new URL('../docs/escena/escena.js', import.meta.url), 'utf8');
  const verde = s.indexOf("verde('verde.png'");
  assert.ok(verde > s.indexOf('op.alListo?.()'));
  assert.ok(verde < s.indexOf('await op.antesDelDetalle'));
  assert.ok(verde < s.indexOf('relieve.png`, fin.signal);'));
});
