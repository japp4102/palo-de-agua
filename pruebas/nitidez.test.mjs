// Nitidez del mapa: escala por nivel y densidad, el gobernador y la hoja de íconos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MINIMO, NIVELES, TOPE_QUIETO, crearGobernador, escala, escalaQuieta } from '../docs/escena/calidad.js';
import { hoja } from './iconos.mjs';

const CEL = [390, 844, 3];
/** Corre seg segundos; fps puede depender del estado del gobernador (equipo simulado en lazo cerrado). */
function correr(g, fps, seg, cargando = false) {
  for (let t = 0; t < seg;) { const dt = 1 / (typeof fps === 'function' ? fps(g) : fps); g.medir(dt, true, cargando); t += dt; }
}
function crear(nivel) {
  const cambios = [];
  const g = crearGobernador(nivel, () => cambios.push(`${g.nivel} ${g.detalle === MINIMO ? 'min' : ''} ${g.ajuste}`));
  return { g, cambios };
}
/** Puntos por punto CSS en el celular. */
const densidad = (g) => g.escala(...CEL);

test('escala: en un celular de densidad 3 todos los niveles dan 2 puntos por punto y nunca menos de 1,25', () => {
  for (const n of Object.keys(NIVELES)) {
    assert.ok(escala(n, ...CEL) >= 2, n);
    assert.ok(escala(n, 390, 1074, 3) >= 2, `${n} en la portada, más alta que la pantalla`);
    assert.ok(escala(n, ...CEL, 0.1) >= 1.25, n);
  }
  assert.equal(escala('liviana', 390, 844, 1), 1);
  assert.ok(escala('liviana', 1440, 900, 1, 0.5) < 0.8, 'un computador lento sí puede bajar de 1');
});

test('escala quieta: hasta 3 sin pasar del tope de memoria', () => {
  assert.equal(escalaQuieta('liviana', ...CEL), 3);
  const suave = escalaQuieta('liviana', ...CEL, 1, 4);
  assert.ok(suave > 2.5 && suave ** 2 * 390 * 844 <= TOPE_QUIETO.suave * 1.001);
  assert.equal(escalaQuieta('alta', 1440, 900, 1), 1);
});

test('gobernador: la carga lenta no se juzga, y un arranque lento se recupera', () => {
  const carga = crear('liviana');
  correr(carga.g, 12, 30, true);
  correr(carga.g, 12, 1.9); // el colchón después de cargar
  assert.deepEqual(carga.cambios, []);
  const { g } = crear('liviana');
  correr(g, 20, 30);
  assert.ok(densidad(g) >= 1.25 && densidad(g) < 2);
  correr(g, 60, 60);
  assert.equal(densidad(g), 2);
  assert.notEqual(g.detalle, MINIMO);
});

test('gobernador: 30 cuadros parejos (bajo consumo) no bajan nada', () => {
  for (const n of Object.keys(NIVELES)) {
    const { g, cambios } = crear(n);
    correr(g, 30, 120);
    assert.deepEqual(cambios, []);
  }
});

test('gobernador: un equipo de verdad lento baja primero el detalle y después la resolución', () => {
  const { g, cambios } = crear('media');
  correr(g, 12, 60);
  assert.deepEqual(cambios, ['liviana  1', 'liviana min 1', 'liviana min 0.875', 'liviana min 0.75', 'liviana min 0.625', 'liviana min 0.5']);
  assert.equal(densidad(g), 1.25);
});

test('gobernador: no oscila; se asienta en el mayor paso que aguanta', () => {
  for (const [tope, limite] of [[60, 1.6], [30, 1.6], [60, 2], [30, 1.3]]) {
    const { g, cambios } = crear('liviana');
    // Los cuadros por segundo caen con los puntos dibujados: por encima del límite no llega a 27.
    const equipo = () => (densidad(g) <= limite ? tope : 22);
    correr(g, equipo, 600);
    const antes = cambios.length;
    correr(g, equipo, 600);
    assert.ok(cambios.length - antes <= 4 && cambios.length <= 18, `${tope}/${limite}: ${cambios.length} cambios`);
    assert.ok(densidad(g) <= limite && densidad(g) > limite - 0.25 - 1e-9, `${tope}/${limite}: quedó en ${densidad(g)}`);
  }
});

test('gobernador: si al subir cae de 60 a 30, lo deshace y se queda en lo que va a 60', () => {
  const { g, cambios } = crear('liviana');
  correr(g, 12, 40); // primero se hunde hasta el piso
  const equipo = () => (densidad(g) <= 1.6 ? 60 : 30);
  correr(g, equipo, 600);
  assert.equal(densidad(g), 1.5);
  const antes = cambios.length;
  correr(g, equipo, 600);
  assert.ok(cambios.length - antes <= 4, `${cambios.length - antes} cambios`);
  assert.equal(densidad(g), 1.5);
});

test('cuadro quieto: si no lo sostiene descansa y reintenta; si va a tiempo, sigue', () => {
  const { g } = crear('liviana');
  for (let i = 0; i < 300; i += 1) g.medirQuieto(1 / 30, 1 / 30);
  assert.equal(g.sinNitidez, false);
  for (let i = 0; i < 40; i += 1) g.medirQuieto(0.09, 1 / 30);
  assert.equal(g.sinNitidez, true);
  for (let i = 0; i < 700; i += 1) g.descansar(0.1);
  assert.equal(g.sinNitidez, false, 'no queda cerrado para siempre');
});

test('cuadro quieto: los cuadros del reposo no se juzgan con la medida de la interacción', () => {
  for (const fps of [60, 30]) for (let k = 0; k <= 14; k += 1) {
    const { g } = crear('media');
    for (let i = 0; i < k; i += 1) g.medirQuieto(0.1, 0.095);
    for (let i = 0; i < 200; i += 1) g.medirQuieto(1 / fps, 1 / 30);
    assert.equal(g.sinNitidez, false, `k=${k} a ${fps}`);
  }
});

test('gobernador: después de una bajada recupera resolución y detalle entre 32 y 50 cuadros', () => {
  for (const fps of [32, 40, 45, 50]) {
    const { g } = crear('liviana');
    correr(g, 14, 20);
    correr(g, fps, 600);
    assert.equal(densidad(g), 2, `${fps}`);
    assert.notEqual(g.detalle, MINIMO);
  }
});

test('computador y dibujo por software: no más puntos que antes', () => {
  assert.equal(Math.round(1425 * escala('liviana', 1425, 848, 1)), 879);
  assert.equal(Math.round(1425 * escalaQuieta('liviana', 1425, 848, 1, 1, 4)), 879);
  assert.equal(Math.round(1425 * escala('liviana', 1425, 848, 1, 0.5)), 440);
  assert.equal(crearGobernador('liviana', () => {}, 'SwiftShader').escala(1425, 848, 1, true) * 1425, escala('liviana', 1425, 848, 1, 0.5) * 1425);
});

test('íconos: la hoja generada tiene los de la carpeta', () => {
  const css = readFileSync(new URL('../docs/iconos.css', import.meta.url), 'utf8').replace(/\r/g, '');
  assert.equal(css, hoja(), 'falta correr node pruebas/iconos.mjs');
  assert.match(readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8'), /href="estilo\.css">\s*<link rel="stylesheet" href="iconos\.css">/);
});
