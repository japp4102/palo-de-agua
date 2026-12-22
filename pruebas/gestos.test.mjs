// Mover el mapa con la mano: la cuenta de la cámara y la lectura de los dedos, sin navegador.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BORDE, LIMITES, crearCamara } from '../docs/escena/camara.js';
import { CAJA, ORILLA, EXAGERACION, aX, aZ } from '../docs/escena/geo.js';
import { GANANCIA, conectarGestos, dominante } from '../docs/escena/gestos.js';
import { T } from '../docs/textos.js';
import { textosDe } from '../docs/escena/idioma.js';
import { crearTerreno } from '../docs/escena/relieve.js';
import { crearMarcas } from '../docs/escena/marcas.js';
import { png } from './png.mjs';

// Un valle inventado con laderas tan empinadas como las de Medellín (hasta 0,7 de pendiente con la exageración).
const lomas = (lat, lon) => { const x = aX(lon); const z = aZ(lat); return 3.6 - 1.1 * Math.cos(x / 5) + 0.35 * Math.sin(z / 1.7) + 0.15 * Math.sin(x * 2.1); };
const SIN = { arriba: 0, derecha: 0, abajo: 0, izquierda: 0 };
const PANTALLAS = [[390, 700, { ...SIN, arriba: 60, abajo: 70 }], [360, 560, SIN], [1440, 850, { ...SIN, izquierda: 470, abajo: 180 }]];
const POSES = [
  { lat: 6.232, lon: -75.578, dist: 13, incl: 21, giro: 187 }, { lat: 6.21, lon: -75.571, dist: 1.6, incl: 30, giro: 187 },
  { lat: 6.29, lon: -75.54, dist: 1.6, incl: 22, giro: 60 }, { lat: 6.25, lon: -75.6, dist: 0.4, incl: 45, giro: 300 }, { lat: 6.3, lon: -75.5, dist: 30, incl: 60, giro: 10 },
];
function camaraEn(pose, [W, H, margen], altura = lomas) {
  const c = crearCamara(altura);
  Object.assign(c.meta, pose);
  c.saltar();
  c.calcular(W, H, margen);
  return c;
}
const lejosDe = (c, q, x, y) => { const p = c.proyectar(q.x, q.y, q.z); return p[2] > 0 ? Math.hypot(p[0] - x, p[1] - y) : Infinity; };
/** Recorre todas las poses y pantallas con un lugar que se pueda agarrar. */
function* casos() {
  for (const pantalla of PANTALLAS) for (const pose of POSES) for (const [fx, fy] of [[0.5, 0.6], [0.25, 0.75], [0.8, 0.55]]) {
    const c = camaraEn(pose, pantalla);
    const [x, y] = [pantalla[0] * fx, pantalla[1] * fy];
    const q = c.sueloEn(x, y);
    if (q) yield { c, q, x, y, pantalla, rot: `${pantalla[0]}x${pantalla[1]}, ${JSON.stringify(pose)}, en ${x},${y}` };
  }
}

test('desplazar: el lugar agarrado se queda bajo el dedo, también sobre laderas', () => {
  let n = 0;
  for (const { c, q, x, y, rot } of casos()) {
    if (!c.tomar(x, y)) continue;
    n += 1;
    assert.ok(lejosDe(c, q, x, y) < 0.5, `al agarrar, ${rot}: ${lejosDe(c, q, x, y)}`);
    for (let i = 1; i <= 20; i += 1) {
      const [px, py] = [x + i * 5, y + i * 4];
      c.llevar(px, py);
      assert.ok(lejosDe(c, q, px, py) < 0.5, `paso ${i}, ${rot}: ${lejosDe(c, q, px, py)}`);
    }
  }
  assert.ok(n > 35, `solo ${n} casos`);
});

test('acercar: el punto entre los dedos no se mueve, ni al pellizcar ni al rotar ni con la rueda', () => {
  for (const { c, q, x, y, rot } of casos()) {
    if (!c.tomar(x, y)) continue;
    const antes = c.actual.dist;
    for (let i = 0; i < 12; i += 1) c.llevar(x, y, { k: 0.93 });
    assert.ok(c.actual.dist < antes * 0.45 || c.actual.dist === LIMITES.dist[0]);
    assert.ok(lejosDe(c, q, x, y) < 0.5, `pellizco, ${rot}`);
    for (let i = 0; i < 12; i += 1) c.llevar(x + i, y - i, { giro: 4 });
    assert.ok(lejosDe(c, q, x + 11, y - 11) < 0.5, `rotar, ${rot}`);
  }
  for (const { c, q, x, y, rot } of casos()) {
    if (!c.tomar(x, y)) continue;
    c.frenar();
    c.acercarA(x, y, 0.5);
    for (let i = 0; i < 90; i += 1) { c.paso(1 / 60); assert.ok(lejosDe(c, q, x, y) < 1, `rueda, cuadro ${i}, ${rot}: ${lejosDe(c, q, x, y)}`); }
  }
});

test('soltar: el centro vuelve al suelo sin que la imagen salte', () => {
  let peor = 0;
  for (const { c, x, y, pantalla, rot } of casos()) {
    if (!c.tomar(x, y)) continue;
    c.llevar(x + 70, y + 40);
    const puntos = [[0.5, 0.6], [0.3, 0.7], [0.7, 0.8]].map(([a, b]) => [pantalla[0] * a, pantalla[1] * b]).map(([a, b]) => [c.sueloEn(a, b), a, b]).filter(([s]) => s);
    c.soltar();
    const { lat, lon } = c.actual;
    assert.ok(Math.abs(c.vista.foco[1] - lomas(lat, lon) - 0.05 * Math.min(1, c.actual.dist / 7)) < 1e-3, `el centro no quedó en el suelo, ${rot}`);
    for (const [s, a, b] of puntos) { const d = lejosDe(c, s, a, b); peor = Math.max(peor, d); assert.ok(d < 3, `salto de ${d}, ${rot}`); }
  }
  assert.ok(peor < 3);
});

/** El relieve de verdad, leído como lo lee la escena. */
function relieveReal() {
  const { ancho, alto, canales, rgba } = png(readFileSync(new URL('../docs/geo/relieve.png', import.meta.url)));
  const datos = Float32Array.from({ length: ancho * alto }, (_, i) => ((rgba[i * canales] * 256 + rgba[i * canales + 1]) / 16000) * EXAGERACION);
  const terreno = crearTerreno();
  terreno.poner({ ancho, alto, datos });
  return terreno.altura.bind(terreno);
}

test('laderas de verdad, de cerca y con la cámara baja: el mapa no se suelta del dedo ni salta al soltar', () => {
  const alturas = relieveReal();
  const pantalla = [390, 788, { arriba: 70, derecha: 8, abajo: 80, izquierda: 8 }];
  /** Arrastra en 12 avisos, suelta y dice cuánto se apartó del dedo, cuánto saltó y qué pasó con la distancia. */
  const arrastrar = (pose, x, y, dx, dy) => {
    const c = camaraEn(pose, pantalla, alturas);
    const q = c.sueloEn(x, y);
    if (!q || !c.tomar(x, y)) return null;
    let aparta = 0;
    for (let i = 1; i <= 12; i += 1) {
      const [px, py] = [x + (dx * i) / 12, y + (dy * i) / 12];
      c.llevar(px, py);
      // Si el dedo llegó al horizonte ya no hay suelo que llevar: ahí el lugar agarrado se queda atrás.
      if (c.rayoDe(px, py)[1] < -0.03) aparta = Math.max(aparta, lejosDe(c, q, px, py));
    }
    const vistos = [[120, 350], [195, 450], [270, 500], [195, 600]].map(([a, b]) => [c.sueloEn(a, b), a, b]).filter(([s]) => s);
    const antes = c.actual.dist;
    c.soltar();
    const salto = Math.max(0, ...vistos.map(([s, a, b]) => lejosDe(c, s, a, b)));
    return { c, aparta, salto, crece: c.actual.dist / antes };
  };
  // Las dos vistas donde se apartaba hasta 241 puntos, saltaba hasta 219 y la distancia se multiplicaba por diez.
  for (const [pose, y, dx, dy] of [[{ lat: 6.302, lon: -75.655, dist: 0.341, incl: 17.174, giro: 187.892 }, 269, -16, -114], [{ lat: 6.315, lon: -75.504, dist: 0.303, incl: 18.996, giro: 33.379 }, 429, 31, -32]]) for (const x of [130, 200, 260]) {
    const r = arrastrar(pose, x, y, dx, dy);
    const rot = `${pose.lat},${pose.lon} en ${x}: ${r.aparta.toFixed(1)}, ${r.salto.toFixed(1)}, x${r.crece.toFixed(1)}`;
    assert.ok(r.aparta < 2 && r.salto < 0.5 && r.crece < 2.01, rot);
    // Lo que quedó en el aire o arrimado baja al suelo con el siguiente vuelo.
    r.c.volar({ lat: 6.25, lon: -75.57, dist: 1.6 });
    r.c.saltar();
    assert.deepEqual([r.c.actual.sobre, r.c.actual.roce], [0, 0]);
  }
  // Y en vistas al azar.
  let s = 7;
  const azar = (a, b) => { s = (s * 16807) % 2147483647; return a + ((b - a) * s) / 2147483647; };
  let [n, sueltas] = [0, 0];
  for (let i = 0; i < 500; i += 1) {
    const pose = { lat: azar(6.16, 6.36), lon: azar(-75.66, -75.5), dist: 0.2 * 60 ** azar(0, 1), incl: azar(17, 63), giro: azar(0, 360) };
    const r = arrastrar(pose, azar(40, 350), azar(230, 640), azar(-110, 110), azar(-110, 110));
    if (!r) continue;
    n += 1;
    if (r.aparta > 2) sueltas += 1;
    assert.ok(r.salto < 0.5 && r.crece < 2.01, `salto de ${r.salto}, x${r.crece}, ${JSON.stringify(pose)}`);
  }
  assert.ok(n > 450 && sueltas <= n * 0.005, `${sueltas} de ${n} se sueltan del dedo`);
});

test('límites: ni arrastrando, ni con inercia, ni con teclas se sale de la caja del mapa o se atraviesa el suelo', () => {
  for (const pantalla of PANTALLAS) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1]]) {
    const c = camaraEn(POSES[4], pantalla);
    let ms = 0;
    const dentro = () => {
      const { lat, lon, dist } = c.actual;
const m = 1e-4; // diez metros: al soltar en el borde vuelve con suavidad
      assert.ok(lat >= BORDE.lat[0] - m && lat <= BORDE.lat[1] + m && lon >= BORDE.lon[0] - m && lon <= BORDE.lon[1] + m, `${lat},${lon}`);
      assert.ok([lat, lon, dist, ...c.vista.ojo, ...c.vista.M.flat()].every(Number.isFinite));
      assert.ok(c.vista.ojo[1] > lomas(6.25 - c.vista.ojo[2] / 111.2, c.vista.ojo[0] / 110.6 - 75.55), 'la cámara quedó bajo el suelo');
    };
    for (let vez = 0; vez < 12; vez += 1) {
      const [x, y] = [pantalla[0] / 2, pantalla[1] * 0.6];
      c.tomar(x, y);
      for (let i = 1; i < 12; i += 1) { ms += 16; c.llevar(x + dx * i * 14, y + dy * i * 14, { ms }); }
      c.soltar(ms);
      for (let i = 0; i < 60; i += 1) c.paso(1 / 60);
      dentro();
    }
    for (let i = 0; i < 60; i += 1) { c.desplazar(dx, dy); c.paso(0.2); c.calcular(...pantalla); }
    dentro();
  }
});

test('inercia: sigue un poco, se detiene sola antes de un segundo y medio y un dedo la corta', () => {
  const lanzar = () => {
    const c = camaraEn(POSES[1], PANTALLAS[0]);
    c.tomar(195, 400);
    for (let i = 1; i <= 8; i += 1) c.llevar(195, 400 + i * 12, { ms: i * 16 });
    c.soltar(8 * 16 + 5);
    return c;
  };
  const c = lanzar();
  const z0 = c.vista.ojo[2];
  let cuadros = 0;
  while (c.paso(1 / 60)) { cuadros += 1; assert.ok(cuadros < 90, 'no para'); }
  assert.ok(cuadros > 10 && Math.abs(c.vista.ojo[2] - z0) > 0.05);
  const d = lanzar();
  d.paso(1 / 60);
  d.frenar();
  assert.equal(d.paso(1 / 60), false);
  // Si el dedo se detuvo antes de levantarse, el mapa se queda donde lo dejaron.
  const q = camaraEn(POSES[1], PANTALLAS[0]);
  q.tomar(195, 400);
  for (let i = 1; i <= 8; i += 1) q.llevar(195, 400 + i * 12, { ms: i * 16 });
  q.soltar(400);
  assert.equal(q.paso(1 / 60), false);
});

test('cielo: agarrar el cielo o el horizonte mueve el mapa sin dispararlo', () => {
  for (const pantalla of PANTALLAS) {
    const c = camaraEn({ ...POSES[1], incl: 15 }, pantalla);
    const antes = [...c.vista.ojo];
    c.tomar(pantalla[0] / 2, 8);
    c.llevar(pantalla[0] / 2 + 40, 30);
    const km = Math.hypot(c.vista.ojo[0] - antes[0], c.vista.ojo[2] - antes[2]);
    assert.ok(km > 0.02 && km < 2, `${km} km`);
    // Y llevar el suelo hasta el horizonte tampoco.
    c.frenar();
    c.tomar(pantalla[0] / 2, pantalla[1] * 0.8);
    const z = [...c.vista.ojo];
    c.llevar(pantalla[0] / 2, 5);
    assert.ok(Math.hypot(c.vista.ojo[0] - z[0], c.vista.ojo[2] - z[2]) < 12);
  }
});

test('sin movimiento: la rueda llega de una vez y nada queda andando', () => {
  const c = camaraEn(POSES[1], PANTALLAS[2]);
  const q = c.sueloEn(900, 500);
  c.acercarA(900, 500, 0.5);
  c.saltar();
  assert.ok(lejosDe(c, q, 900, 500) < 3);
  assert.equal(c.paso(1 / 60), false);
});

test('dos dedos: gana un solo gesto y el pellizco no inclina ni rota por accidente', () => {
  const [p, q] = [[150, 300], [250, 320]];
  const que = (a, b) => dominante(p, q, [p[0] + a[0], p[1] + a[1]], [q[0] + b[0], q[1] + b[1]]);
  assert.equal(que([1, 1], [-1, 2]), null);
  assert.equal(que([-12, -3], [12, 4]), 'zoom');
  assert.equal(que([10, 8], [-9, 9]), 'zoom', 'cerrar los dedos mientras la mano baja');
  assert.equal(que([-14, 6], [8, 9]), 'zoom');
  assert.equal(que([12, 1], [13, -1]), 'zoom', 'los dos de lado: llevan el mapa');
  assert.equal(que([0, -10], [1, -11]), 'incl');
  assert.equal(que([1, 12], [-1, 10]), 'incl');
  assert.equal(que([4, -14], [-4, 14]), 'giro');
  // Los avisos llegan dedo por dedo: con uno solo movido se espera más.
  assert.equal(que([0, -16], [0, 0]), null);
  assert.equal(que([0, 0], [32, 6]), 'zoom');
  // Rotar pide un giro claro: con los dedos separados el umbral se cumple antes, y se espera.
  assert.equal(dominante([100, 300], [260, 300], [100, 291], [260, 309]), null);
  assert.equal(dominante([100, 300], [260, 300], [100, 285], [260, 315]), 'giro');
  // Uno encima del otro y bajando juntos no es inclinar.
  assert.equal(dominante([200, 200], [205, 330], [200, 214], [205, 344]), 'zoom');
});

/** Lo que decide dominante() cuando cada dedo avisa por su lado, como en un teléfono. ruta(k) da los dos dedos en el cuadro k. */
function porTurnos(ruta) {
  const [p0, q0] = ruta(0);
  let q = q0;
  for (let k = 1; k < 80; k += 1) {
    const [p, r] = ruta(k);
    const que = dominante(p0, q0, p, q) ?? dominante(p0, q0, p, r);
    if (que) return que;
    q = r;
  }
  return null;
}

test('dos dedos, aviso por aviso: inclinar responde a cualquier velocidad, también si un dedo arranca hasta dos cuadros después', () => {
  for (const s of [1, -1]) for (const tarda of [0, 1, 2]) for (const primero of [0, 1]) for (let v = 1; v <= 20; v += 1) {
    if (tarda && v > 8) continue;
    const ruta = (k) => { const y = [k, Math.max(0, k - tarda)].map((n) => s * v * n); return [[140, 400 + y[primero]], [250, 415 + y[1 - primero]]]; };
    assert.equal(porTurnos(ruta), 'incl', `${v} px por cuadro, sentido ${s}, ${tarda} cuadros tarde, primero ${primero}`);
  }
  // Los otros gestos no se vuelven inclinar por esperar.
  for (let g = 0; g < 180; g += 15) for (const R of [40, 60, 80]) {
    const en = (a, r) => [[190 - r * Math.cos(a), 400 - r * Math.sin(a)], [190 + r * Math.cos(a), 400 + r * Math.sin(a)]];
    const a = (g * Math.PI) / 180;
    for (const v of [1.5, 3, 6]) assert.equal(porTurnos((k) => en(a, R + v * k)), 'zoom', `abrir a ${g} grados`);
    for (const v of [0.02, 0.05]) for (const s of [1, -1]) assert.equal(porTurnos((k) => en(a + s * v * k, R)), 'giro', `girar desde ${g} grados, radio ${R}, ${v * s}`);
  }
});

/** Un lienzo de mentira con lo justo para mandar punteros. */
function mesa(gestos, propias = {}) {
  const lienzo = Object.assign(new EventTarget(), { style: {}, getBoundingClientRect: () => ({ left: 0, top: 0 }), setPointerCapture() {}, matches: () => false });
  const hechos = [];
  const a = Object.fromEntries(['tomar', 'llevar', 'orbitar', 'soltar', 'frenar', 'tocar', 'marcar', 'acercarA', 'mover', 'desplazar', 'usarTeclado', 'verNorte', 'verCielo'].map((k) => [k, (...x) => { hechos.push([k, ...x]); propias[k]?.(...x); }]));
  Object.assign(a, { sinMapa: propias.sinMapa ?? (() => false), buscar: propias.buscar ?? (() => null), enElLimite: () => false });
  const mano = conectarGestos(lienzo, a, { gestos });
  let ms = 1000;
  const manda = (tipo, id, x, y, mas = {}) => { ms += 10; const e = new Event(tipo, { cancelable: true }); Object.defineProperty(e, 'timeStamp', { value: ms }); lienzo.dispatchEvent(Object.assign(e, { pointerId: id, pointerType: 'touch', isPrimary: id === 1, button: 0, clientX: x, clientY: y, ...mas })); return e; };
  const que = () => { const r = hechos.map((h) => h[0]).filter((k) => !['usarTeclado', 'frenar'].includes(k)); hechos.length = 0; return r; };
  return { manda, que, hechos, mano, lienzo, pausa: (n) => { ms += n; } };
}
const dormir = (n) => new Promise((r) => { setTimeout(r, n); });

test('dedos: en la página uno en vertical no toca el mapa y uno de lado lo desplaza; a pantalla completa siempre lo desplaza', () => {
  for (const [modo, dx, dy, esperado] of [['pagina', 2, 30, []], ['pagina', 30, 2, ['tomar', 'llevar', 'soltar']], ['completo', 2, 30, ['tomar', 'llevar', 'soltar']]]) {
    const m = mesa(modo);
    assert.equal(m.lienzo.style.touchAction, modo === 'pagina' ? 'pan-y' : 'none');
    m.manda('pointerdown', 1, 100, 100);
    m.manda('pointermove', 1, 100 + dx, 100 + dy);
    m.manda('pointerup', 1, 100 + dx, 100 + dy);
    assert.deepEqual(m.que(), esperado, `${modo} ${dx},${dy}`);
    m.mano.soltar();
  }
});

test('mirando el sol a propósito: subir el dedo devuelve la mirada al mapa, sin mover el lugar', () => {
  let incl = -38;
  const m = mesa('completo', { sinMapa: () => incl < 0, orbitar: (g, i) => { incl += i; } });
  m.manda('pointerdown', 1, 195, 640);
  for (let y = 620; y >= 380; y -= 20) m.manda('pointermove', 1, 195, y);
  m.manda('pointerup', 1, 195, 380);
  assert.deepEqual([...new Set(m.que())], ['orbitar']);
  assert.ok(incl > 14, `quedó en ${incl}`);
  m.manda('pointerdown', 1, 195, 640); m.manda('pointermove', 1, 195, 600); m.manda('pointerup', 1, 195, 600);
  assert.deepEqual(m.que(), ['tomar', 'llevar', 'soltar'], 'con el mapa a la vista, un dedo vuelve a moverlo');
});

test('inclinar en el lienzo: con los avisos dedo por dedo el mapa no se desplaza', () => {
  for (const v of [3, 5, 6, 7, 10]) {
    const m = mesa('completo');
    m.manda('pointerdown', 1, 140, 500); m.manda('pointerdown', 2, 250, 510);
    for (let k = 1; k <= 16; k += 1) { m.manda('pointermove', 1, 140, 500 - v * k); m.manda('pointermove', 2, 250, 510 - v * k); }
    m.manda('pointerup', 1, 140, 500 - v * 16); m.manda('pointerup', 2, 250, 510 - v * 16);
    const hizo = m.que();
    assert.ok(hizo.length > 5 && hizo.every((q) => q === 'orbitar'), `a ${v}: ${[...new Set(hizo)]}`);
    m.mano.soltar();
  }
});

test('buscador: tocar el mapa a pantalla completa le quita el foco; en la página, solo si el gesto es del mapa', () => {
  let foco = true;
  const campo = { matches: (s) => s === 'input', blur: () => { foco = false; } };
  globalThis.document = Object.assign(new EventTarget(), { get activeElement() { return foco ? campo : null; } });
  try {
    const m = mesa('completo');
    m.manda('pointerdown', 1, 100, 100);
    assert.equal(foco, false);
    m.mano.soltar();
    foco = true;
    const p = mesa('pagina');
    p.manda('pointerdown', 1, 100, 100); p.manda('pointermove', 1, 102, 130); p.manda('pointerup', 1, 102, 130);
    assert.equal(foco, true, 'un dedo en vertical solo baja la página');
    p.manda('pointerdown', 1, 100, 100); p.manda('pointermove', 1, 130, 102);
    assert.equal(foco, false);
    p.mano.soltar();
  } finally { delete globalThis.document; }
});

test('toques: uno elige, dos seguidos acercan sin elegir y uno con dos dedos aleja', async () => {
  const m = mesa('completo');
  const toque = (x, y = 100) => { m.manda('pointerdown', 1, x, y); m.manda('pointerup', 1, x, y); };
  const hechos = () => { const r = m.hechos.filter((h) => !['frenar', 'usarTeclado'].includes(h[0])); m.hechos.length = 0; return r; };
  toque(100);
  // La señal sale de una vez; elegir espera al segundo toque.
  assert.deepEqual(hechos(), [['marcar', [100, 100]]]);
  await dormir(340);
  assert.deepEqual(hechos(), [['tocar', 100, 100], ['marcar', null]]);
  toque(100); m.pausa(180); toque(104);
  await dormir(340);
  assert.deepEqual(hechos(), [['marcar', [100, 100]], ['marcar', null], ['acercarA', 104, 100, 0.3]]);
  m.pausa(600);
  // Dos toques lejos uno del otro son dos toques, y un arrastre enseguida no se come el toque.
  toque(100); toque(200);
  await dormir(340);
  assert.deepEqual(hechos().filter((h) => h[0] === 'tocar'), [['tocar', 100, 100], ['tocar', 200, 100]]);
  toque(100); m.manda('pointerdown', 1, 110, 100); m.manda('pointermove', 1, 150, 100); m.manda('pointerup', 1, 150, 100);
  await dormir(340);
  assert.deepEqual(hechos().map((h) => h[0]), ['marcar', 'tocar', 'marcar', 'tomar', 'llevar', 'soltar']);
  // Salir a mitad de la espera no deja ni la señal ni el toque.
  toque(100); m.manda('pointercancel', 1, 100, 100);
  await dormir(340);
  assert.deepEqual(hechos(), [['marcar', [100, 100]], ['marcar', null]]);
  m.manda('pointerdown', 1, 100, 100); m.manda('pointerdown', 2, 200, 100); m.manda('pointerup', 2, 200, 100); m.manda('pointerup', 1, 100, 100);
  await dormir(330);
  assert.deepEqual(m.que(), ['acercarA']);
  m.mano.soltar();
  const p = mesa('pagina');
  p.manda('pointerdown', 1, 50, 50); p.manda('pointerup', 1, 50, 50);
  assert.deepEqual(p.que(), ['tocar']);
  p.mano.soltar();
});

test('toques seguidos al acercar: el tercero no elige un punto por error, y cuatro acercan dos veces', async () => {
  const m = mesa('completo');
  const toque = () => { m.manda('pointerdown', 1, 100, 100); m.manda('pointerup', 1, 101, 100); m.pausa(80); };
  toque(); toque(); toque();
  await dormir(340);
  assert.equal(m.que().filter((k) => k === 'tocar').length, 0);
  m.pausa(600);
  for (let i = 0; i < 4; i += 1) toque();
  await dormir(340);
  const hizo = m.que();
  assert.deepEqual([hizo.filter((k) => k === 'acercarA').length, hizo.includes('tocar')], [2, false]);
  m.pausa(600);
  toque();
  await dormir(340);
  assert.ok(m.que().includes('tocar'), 'pasado un momento, un toque vuelve a elegir');
  m.mano.soltar();
});

test('dedos: una cancelación o un aviso perdido no dejan el mapa atascado', () => {
  const m = mesa('completo');
  m.manda('pointerdown', 1, 100, 100); m.manda('pointerdown', 2, 200, 100); m.manda('pointermove', 1, 60, 100); m.manda('pointermove', 2, 240, 100); m.manda('pointermove', 2, 250, 100);
  m.manda('pointercancel', 1, 60, 100);
  m.que();
  m.manda('pointermove', 2, 300, 100);
  assert.deepEqual(m.que(), []);
  // Nadie avisó que el dedo anterior se levantó (se giró el teléfono): el siguiente empieza de cero.
  m.manda('pointerdown', 1, 100, 100);
  m.manda('pointerdown', 1, 100, 100); m.manda('pointermove', 1, 140, 100); m.manda('pointerup', 1, 140, 100);
  assert.deepEqual(m.que(), ['tomar', 'llevar', 'soltar']);
  // Al levantar uno de dos, el que queda sigue llevando el mapa desde donde está.
  m.manda('pointerdown', 1, 100, 100); m.manda('pointerdown', 2, 200, 100); m.manda('pointermove', 1, 80, 100); m.manda('pointermove', 2, 220, 100); m.manda('pointermove', 2, 240, 100);
  m.manda('pointerup', 1, 80, 100);
  m.hechos.length = 0;
  // Lo que tiembla al levantarse no corta el empuje del pellizco ni cuenta como toque; si se arrastra, sigue sin salto.
  m.manda('pointermove', 2, 243, 100);
  assert.deepEqual(m.hechos, []);
  m.manda('pointermove', 2, 254, 100);
  assert.deepEqual(m.hechos.map((h) => h.slice(0, 3)), [['tomar', 243, 100], ['llevar', 254, 100]]);
  m.mano.soltar();
});

test('ratón y teclado: izquierdo desplaza, derecho o Ctrl giran, el clic derecho no elige y Mayús cambia las flechas', () => {
  const m = mesa('pagina');
  const arrastra = (mas) => { m.manda('pointerdown', 1, 100, 100, { pointerType: 'mouse', ...mas }); m.manda('pointermove', 1, 130, 110, { pointerType: 'mouse' }); m.manda('pointerup', 1, 130, 110, { pointerType: 'mouse' }); return m.que(); };
  assert.deepEqual(arrastra({}), ['tomar', 'llevar', 'soltar']);
  assert.deepEqual(arrastra({ button: 2 }), ['orbitar']);
  assert.deepEqual(arrastra({ ctrlKey: true }), ['orbitar']);
  m.manda('pointerdown', 1, 100, 100, { pointerType: 'mouse', button: 2 }); m.manda('pointerup', 1, 100, 100, { pointerType: 'mouse', button: 2 });
  assert.deepEqual(m.que(), []);
  const rueda = m.manda('wheel', 0, 70, 80, { deltaY: -120, deltaMode: 0 });
  assert.ok(rueda.defaultPrevented);
  assert.deepEqual(m.hechos.at(-1).slice(0, 3), ['acercarA', 70, 80]);
  m.que();
  m.manda('keydown', 0, 0, 0, { key: 'ArrowLeft' }); m.manda('keydown', 0, 0, 0, { key: 'ArrowLeft', shiftKey: true });
  assert.deepEqual(m.que(), ['desplazar', 'mover']);
  m.mano.soltar();
  // Lo que se lee y lo que se oye dicen lo mismo que hacen las teclas y el ratón.
  assert.match(textosDe('es').teclas, /Flechas para mover.*Mayús con flechas para girar/);
  assert.match(textosDe('en').teclas, /Arrows to move.*Shift with arrows to turn/);
  assert.deepEqual(T.es.guiaRaton.map((q) => q[1]), ['Arrastra para mover', 'La rueda acerca']);
  assert.deepEqual(T.en.guiaRaton.map((q) => q[1]), ['Drag to move', 'The wheel zooms']);
});

test('cielo: tocarlo o arrastrarlo nunca mueve la cámara hacia el sol ni cambia la hora', async () => {
  for (const hallado of [{ tipo: 'cielo', cual: 'sol' }, { tipo: 'astro', cual: 'luna' }]) for (const [modo, tipo] of [['completo', 'touch'], ['pagina', 'mouse']]) {
    const m = mesa(modo, { buscar: () => hallado });
    m.manda('pointerdown', 1, 200, 60, { pointerType: tipo }); m.manda('pointermove', 1, 240, 64, { pointerType: tipo }); m.manda('pointermove', 1, 260, 90, { pointerType: tipo }); m.manda('pointerup', 1, 260, 90, { pointerType: tipo });
    assert.deepEqual(m.que(), ['tomar', 'llevar', 'llevar', 'soltar']);
    m.manda('pointerdown', 1, 200, 60, { pointerType: tipo }); m.manda('pointerup', 1, 200, 60, { pointerType: tipo });
    await dormir(tipo === 'touch' ? 340 : 0);
    assert.ok(!m.que().some((q) => /cielo|astro/i.test(q)));
    m.mano.soltar();
  }
  // La escena no guarda ningún camino del toque al sol, y sus marcas no ofrecen el cielo como algo que se toca.
  const [escena, marcas, gestos] = ['escena', 'marcas', 'gestos'].map((f) => readFileSync(new URL(`../docs/escena/${f}.js`, import.meta.url), 'utf8'));
  const tocar = escena.slice(escena.indexOf('    tocar(x, y) {'), escena.indexOf('    elegirCentro()'));
  assert.ok(tocar.length > 50);
  assert.doesNotMatch(tocar, /verCielo|astro|ponerHora/);
  assert.doesNotMatch(escena, /arrastrarAstro|alMoverHora/);
  for (const f of [marcas, gestos]) assert.doesNotMatch(f, /'astro'|'cielo'|arrastrarAstro/);
  assert.equal(typeof crearMarcas, 'function');
});

/** Los dedos de verdad sobre la cámara y el relieve de verdad, a 60 cuadros por segundo. */
function telefono(pose, pantalla, alturas) {
  const c = camaraEn(pose, pantalla, alturas);
  const m = mesa('completo', { ...Object.fromEntries(['tomar', 'llevar', 'orbitar', 'soltar', 'frenar', 'acercarA'].map((k) => [k, (...x) => c[k](...x)])) });
  const cuadros = (n) => { for (let i = 0; i < n; i += 1) c.paso(1 / 60); };
  /** Pellizco centrado en x, y: los dedos van de sep0 a sep1 en n avisos. Devuelve lo más que se corrió el lugar del centro. */
  const pellizco = (x, y, sep0, sep1, { n = 14, uno = false, quieto = 0 } = {}) => {
    const q = c.sueloEn(x, y);
    let [corre, xc] = [0, x];
    const en = (s) => (uno ? [[x - sep0 / 2, y], [x - sep0 / 2 + s, y]] : [[x - s / 2, y + s / 5], [x + s / 2, y - s / 5]]);
    const [a, b] = en(sep0);
    m.manda('pointerdown', 1, ...a); m.manda('pointerdown', 2, ...b);
    for (let i = 1; i <= n; i += 1) {
      const [p, r] = en(sep0 + ((sep1 - sep0) * i) / n);
      m.manda('pointermove', 1, ...p); m.manda('pointermove', 2, ...r);
      cuadros(1);
      xc = (p[0] + r[0]) / 2;
      if (!uno) corre = Math.max(corre, lejosDe(c, q, xc, y));
    }
    const [p, r] = en(sep1);
    if (quieto) m.pausa(quieto);
    m.manda('pointerup', 2, ...r); m.manda('pointermove', 1, p[0] + 2, p[1]); m.manda('pointerup', 1, p[0] + 2, p[1]);
    cuadros(60);
    if (!uno) corre = Math.max(corre, lejosDe(c, q, xc, y));
    return corre;
  };
  const doble = (x, y) => { for (let i = 0; i < 2; i += 1) { m.manda('pointerdown', 1, x, y); m.manda('pointerup', 1, x, y); m.pausa(120); } cuadros(60); m.pausa(400); };
  return { c, m, pellizco, doble, cuadros };
}
const VALLE_CEL = { lat: 6.232, lon: -75.578, dist: 13, incl: 21, giro: 187 };
const CELULARES = [[390, 812, { ...SIN, arriba: 60, abajo: 150 }], [360, 608, { ...SIN, arriba: 60, abajo: 150 }]];

test('pellizco: de 80 a 260 puntos acerca entre 5 y 6,5 veces, cerrar devuelve y empieza sin salto', () => {
  assert.ok(3.25 ** GANANCIA > 5 && 3.25 ** GANANCIA < 6);
  const alturas = relieveReal();
  for (const pantalla of CELULARES) {
    const [x, y] = [pantalla[0] / 2, pantalla[1] * 0.55];
    for (const op of [{}, { uno: true }]) {
      const { c, m, pellizco } = telefono(VALLE_CEL, pantalla, alturas);
      pellizco(x, y, 80, 260, op);
      const veces = 13 / c.actual.dist;
      assert.ok(veces > 4.9 && veces < 7.8, `${pantalla[0]} ${JSON.stringify(op)}: ${veces}`);
      const lejos = c.actual.dist;
      pellizco(x, y, 260, 80, op);
      assert.ok(c.actual.dist / lejos > 4.9, `al cerrar ${c.actual.dist / lejos}`);
      m.mano.soltar();
    }
    // Sin empuje (los dedos se detienen antes de levantarse) la cuenta es la de la ganancia.
    const { c, m, pellizco } = telefono(VALLE_CEL, pantalla, alturas);
    pellizco(x, y, 80, 260, { quieto: 200 });
    assert.ok(Math.abs(13 / c.actual.dist - 3.25 ** GANANCIA) < 0.9, `${13 / c.actual.dist}`);
    m.mano.soltar();
    // Aviso por aviso, ningún paso acerca más de una cuarta parte.
    const t = telefono(VALLE_CEL, pantalla, alturas);
    t.m.manda('pointerdown', 1, x - 40, y); t.m.manda('pointerdown', 2, x + 40, y);
    let antes = t.c.actual.dist;
    for (let i = 1; i <= 30; i += 1) for (const [id, s] of [[1, -1], [2, 1]]) { t.m.manda('pointermove', id, x + s * (40 + 3 * i), y); assert.ok(antes / t.c.actual.dist < 1.25); antes = t.c.actual.dist; }
    t.m.mano.soltar();
  }
});

test('dos dedos que suben de más no dejan solo cielo: la inclinación para en el horizonte y vuelve igual', () => {
  const alturas = relieveReal();
  for (const pantalla of CELULARES) {
    const { c, m, cuadros } = telefono(VALLE_CEL, pantalla, alturas);
    const juntos = (y0, y1) => {
      m.manda('pointerdown', 1, 130, y0); m.manda('pointerdown', 2, 260, y0);
      for (let i = 1; i <= 15; i += 1) { const y = y0 + ((y1 - y0) * i) / 15; m.manda('pointermove', 1, 130, y); m.manda('pointermove', 2, 260, y); cuadros(1); }
      m.manda('pointerup', 1, 130, y1); m.manda('pointerup', 2, 260, y1); cuadros(30);
    };
    juntos(520, 220); juntos(520, 220);
    assert.ok(c.actual.incl >= 13.9 && c.actual.incl < 15, `subiendo quedó en ${c.actual.incl}`);
    juntos(220, 520);
    assert.ok(c.actual.incl > 40, `bajando quedó en ${c.actual.incl}`);
    m.mano.soltar();
  }
});

test('del valle a la cuadra: dos pellizcos o tres dobles toques, y el lugar entre los dedos no se corre más de 12 puntos', () => {
  const alturas = relieveReal();
  for (const pantalla of CELULARES) for (const [fx, fy] of [[0.5, 0.55], [0.35, 0.6], [0.6, 0.5]]) {
    const [x, y] = [pantalla[0] * fx, pantalla[1] * fy];
    const rot = `${pantalla[0]} en ${fx},${fy}`;
    const a = telefono(VALLE_CEL, pantalla, alturas);
    const corre = Math.max(a.pellizco(x, y, 80, 260), a.pellizco(x, y, 80, 260));
    assert.ok(a.c.actual.dist <= 0.5, `dos pellizcos, ${rot}: ${a.c.actual.dist}`);
    assert.ok(corre <= 12, `se corre ${corre}, ${rot}`);
    a.m.mano.soltar();
    const b = telefono(VALLE_CEL, pantalla, alturas);
    const q = b.c.sueloEn(x, y);
    for (let i = 0; i < 3; i += 1) b.doble(x, y);
    assert.ok(b.c.actual.dist <= 0.5, `tres dobles toques, ${rot}: ${b.c.actual.dist}`);
    assert.ok(lejosDe(b.c, q, x, y) <= 12, `doble toque, se corre ${lejosDe(b.c, q, x, y)}, ${rot}`);
    b.m.mano.soltar();
  }
});

test('un dedo: doble toque sin levantar y bajar acerca sobre ese lugar; subir aleja; no elige ningún punto', async () => {
  const alturas = relieveReal();
  const { c, m } = telefono(VALLE_CEL, CELULARES[0], alturas);
  const [x, y] = [195, 440];
  const q = c.sueloEn(x, y);
  const lupa = (dy) => {
    m.manda('pointerdown', 1, x, y); m.manda('pointerup', 1, x, y); m.pausa(100); m.manda('pointerdown', 1, x, y);
    for (let i = 1; i <= 20; i += 1) m.manda('pointermove', 1, x, y + (dy * i) / 20);
    m.manda('pointerup', 1, x, y + dy);
    m.pausa(500);
  };
  lupa(160);
  const cerca = c.actual.dist;
  assert.ok(13 / cerca > 4 && lejosDe(c, q, x, y) <= 12, `${13 / cerca}`);
  lupa(-160);
  assert.ok(c.actual.dist / cerca > 4);
  await dormir(340);
  assert.ok(!m.que().includes('tocar'));
  m.mano.soltar();
});

test('página agrandada por la persona: el mapa le deja los dedos al navegador hasta que vuelve a su tamaño', () => {
  const m = mesa('completo');
  m.mano.modo('libre');
  assert.equal(m.lienzo.style.touchAction, 'auto');
  assert.equal(m.manda('touchmove', 0, 0, 0, { touches: [{}, {}] }).defaultPrevented, false);
  m.manda('pointerdown', 1, 100, 100); m.manda('pointermove', 1, 160, 100);
  assert.deepEqual(m.que(), []);
  m.mano.soltar();
});

test('borde: la mirada se detiene antes de la franja que se funde con el cielo y los municipios quedan en suelo firme', () => {
  const e = (lat, lon) => Math.max(Math.abs((lat - (CAJA.lat0 + CAJA.lat1) / 2) / ((CAJA.lat1 - CAJA.lat0) / 2)), Math.abs((lon - (CAJA.lon0 + CAJA.lon1) / 2) / ((CAJA.lon1 - CAJA.lon0) / 2)));
  for (const lat of BORDE.lat) for (const lon of BORDE.lon) assert.ok(e(lat, lon) <= ORILLA[0] + 1e-9);
  for (const [n, lat, lon] of [['Amagá', 6.038, -75.702], ['Santa Fe', 6.557, -75.828], ['La Ceja', 6.031, -75.431], ['El Santuario', 6.137, -75.265]]) assert.ok(e(lat, lon) < ORILLA[0], n);
});
