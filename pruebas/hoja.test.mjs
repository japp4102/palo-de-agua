// La hoja del celular, los símbolos y la guía. Correr: node --test pruebas/hoja.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { PARADAS, alturasDe, crearHoja, elegirParada, goma, resorte } from '../docs/hoja.js';
import { guiaVista, lugarDelNombre, recordarGuia } from '../docs/simbolos.js';
import { T } from '../docs/textos.js';
import { DESDE_ARRIBA } from '../docs/escena/escena.js';

const leer = (f) => readFileSync(new URL(`../docs/${f}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const html = leer('index.html');
const css = leer('estilo.css');
const portada = leer('portada.js');
const CHICO = alturasDe({ alto: 596, titulo: 59, contenido: 520 }); // 360 x 640
const ALTO = alturasDe({ alto: 800, titulo: 59, contenido: 470 }); // 390 x 844

test('hoja: tres posiciones en orden, y en la media queda mapa para ver el punto', () => {
  for (const [q, alto] of [[CHICO, 596], [ALTO, 800], [alturasDe({ alto: 346, titulo: 59, contenido: 700 }), 346]]) {
    assert.ok(q.asomada < q.media && q.media < q.completa, JSON.stringify(q));
    assert.equal(q.completa, alto);
    assert.ok(q.asomada <= alto * 0.4);
  }
  assert.ok(596 - CHICO.media >= 290);
  assert.equal(ALTO.media, 470); // si cabe, llega justo hasta donde termina la respuesta
});

test('hoja: al soltar va a la posición más cercana, y un gesto rápido siempre cambia de posición', () => {
  for (const p of PARADAS) assert.equal(elegirParada(ALTO[p], 0, ALTO), p);
  assert.equal(elegirParada(ALTO.asomada + 20, 0.9, ALTO), 'media');
  assert.equal(elegirParada(ALTO.media - 15, -0.9, ALTO), 'asomada');
  assert.equal(elegirParada(ALTO.media + 15, 0.9, ALTO), 'completa');
  assert.equal(elegirParada(ALTO.completa, 2, ALTO), 'completa');
  assert.equal(elegirParada(ALTO.asomada, -2, ALTO), 'asomada');
});

test('hoja: el resorte llega sin pasarse ni saltar, y el borde cede cada vez menos', () => {
  let [x, v] = [ALTO.asomada, 0];
  for (let i = 0; i < 60; i++) {
    const [nx, nv] = resorte(x, v, ALTO.media, 1 / 60);
    assert.ok(nx >= x - 1e-6 && nx <= ALTO.media + 0.01 && nx - x < 90);
    [x, v] = [nx, nv];
  }
  assert.ok(Math.abs(x - ALTO.media) < 0.5);
  assert.equal(goma(ALTO.completa + 50, ALTO), ALTO.completa);
  const cede = (d) => ALTO.asomada - goma(ALTO.asomada - d, ALTO);
  assert.ok(cede(20) < 20 && cede(40) - cede(20) < cede(20));
});

// Un documento mínimo: lo justo para mandarle dedos y clics a la hoja.
function montar() {
  const nodo = (extra = {}) => { const o = {}; return { style: {}, dataset: {}, scrollTop: 0, hidden: false, addEventListener: (t, f) => (o[t] ??= []).push(f), mandar: (t, e) => (o[t] ?? []).forEach((f) => f(e)), contains: (q) => q === extra.yo, setPointerCapture() {}, ...extra }; };
  const [hoja, cuerpo] = [nodo(), nodo()];
  const manija = nodo({ contains: (q) => q === 'manija' });
  globalThis.cancelAnimationFrame ??= () => {};
  const h = crearHoja({ hoja, manija, cuerpo, medir: () => ({ alto: 800, titulo: 59, contenido: 470 }), quieto: () => true });
  h.activar(true);
  const texto = { closest: () => null };
  /** Un dedo que se desliza dy puntos (positivo hacia abajo). Devuelve cuántas veces la hoja se quedó con el gesto. */
  const deslizar = (dy, target = texto, pasos = 10, ms = 30) => {
    let suyos = 0;
    const e = (y, t) => ({ touches: [{ clientX: 100, clientY: y }], target, timeStamp: t, cancelable: true, preventDefault: () => { suyos++; } });
    hoja.mandar('touchstart', e(500, 0));
    for (let i = 1; i <= pasos; i++) hoja.mandar('touchmove', e(500 + (dy * i) / pasos, i * ms));
    hoja.mandar('touchend', { touches: [], timeStamp: pasos * ms + 200 });
    return suyos;
  };
  return { h, hoja, manija, cuerpo, deslizar, texto };
}

test('hoja: se arrastra con el dedo, y en la completa el texto se desplaza normal', () => {
  const { h, hoja, cuerpo, deslizar } = montar();
  assert.equal(h.parada, 'asomada');
  assert.ok(deslizar(-380) > 5);
  assert.equal(h.parada, 'media');
  deslizar(-300);
  assert.equal(h.parada, 'completa');
  assert.equal(hoja.dataset.parada, 'completa');
  assert.equal(deslizar(-300), 0, 'subir por el texto es del texto');
  cuerpo.scrollTop = 200;
  assert.equal(deslizar(300), 0, 'bajar por el texto a medio leer también');
  assert.equal(h.parada, 'completa');
  cuerpo.scrollTop = 0;
  assert.ok(deslizar(330) > 5, 'arriba del todo, jalar baja la hoja');
  assert.equal(h.parada, 'media');
});

test('hoja: un toque en la manija la sube y la baja, y uno en el titular asomado la abre', () => {
  const { h, manija, cuerpo, texto } = montar();
  for (const p of ['media', 'completa', 'asomada']) { manija.mandar('click', {}); assert.equal(h.parada, p); }
  cuerpo.mandar('click', { target: texto });
  assert.equal(h.parada, 'media');
  cuerpo.mandar('click', { target: texto });
  assert.equal(h.parada, 'media');
});

test('hoja: si un lector de pantalla baja por el texto, sube entera sin perder el lugar', () => {
  const { h, cuerpo } = montar();
  cuerpo.scrollTop = 120;
  cuerpo.mandar('scroll', {});
  assert.deepEqual([h.parada, cuerpo.scrollTop], ['completa', 120]);
});

test('hoja: el botón de atrás la baja antes de salir y no atrapa a nadie', () => {
  assert.equal((portada.match(/history\.pushState\(/g) ?? []).length, 1, 'una sola entrada en el historial, por alta que esté la hoja');
  assert.match(portada, /if \(elevada\(\) && !hay\) \{[\s\S]{0,120}pushState\(\{ hoja: true \}/);
  assert.match(portada, /addEventListener\('popstate', alMoverHistorial\)/);
});

test('mapa primero: no queda el paso de explorar, y sin mapa o sin escena la página se lee completa', () => {
  assert.doesNotMatch(html + css + portada, /salir-explorar|data-explorar|solo-explorar|id="explorar"/);
  const consulta = /const APP = '([^']+)'/.exec(portada)[1];
  assert.ok(leer('tema.js').includes(`matchMedia('${consulta}')`), 'el aspecto se decide igual antes y después de cargar');
  assert.match(leer('tema.js'), /error[\s\S]*mapa = '2d'/);
  // La respuesta y el detalle están en la página de lectura; la hoja solo los toma prestados cuando hay mapa.
  assert.match(html, /id="hoja-cuerpo"[^>]*><\/div>/);
  assert.match(html, /id="panel-respuesta"/);
  assert.match(html, /<[^>]+id="hoja"[^>]*hidden/);
});

test('símbolos: máximo cuatro redondos en el celular, sin letras, y ninguno sin nombre', () => {
  const mandos = /<div[^>]*id="mandos"[^>]*>([\s\S]*?)\n\s*<\/div>/.exec(html)[1];
  const botones = [...mandos.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)];
  const delCelular = botones.filter((b) => !b[0].includes('solo-raton'));
  assert.ok(delCelular.length + 1 <= 4, 'con el de ubicación, que se muda aquí');
  for (const b of botones) { assert.equal(b[1].replace(/<[^>]+>/g, '').trim(), ''); assert.match(b[0], /redondo/); }
  assert.match(css, /html\[data-app\] :is\([^{]*\.solo-raton[^{]*\{ display: none; \}/);
  // Todo botón que solo tiene ícono lleva nombre: fijo en la página o puesto por el código
  for (const [todo, dentro] of html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)) {
    if (dentro.replace(/<[^>]+>/g, '').trim() || /data-t=|id="otra-hora"/.test(todo)) continue;
    const id = /id="([^"]+)"/.exec(todo)[1];
    assert.ok(/data-nombre=|aria-label=/.test(todo) || new RegExp(`'${id}'`).test(portada + leer('app.js')), id);
  }
  for (const [, clave] of html.matchAll(/data-nombre="([^"]+)"/g)) for (const x of ['es', 'en']) assert.equal(typeof T[x][clave], 'string', `${x}.${clave}`);
});

test('símbolos: el nombre cabe en la pantalla, encima del botón o a su lado', () => {
  const [v, n] = [{ ancho: 390, alto: 844 }, { ancho: 130, alto: 28 }];
  const orilla = lugarDelNombre({ left: 330, top: 700, width: 48, height: 48 }, n, v);
  assert.ok(orilla.x >= 8 && orilla.x + n.ancho <= 382 && orilla.y + n.alto <= 700);
  assert.ok(lugarDelNombre({ left: 10, top: 4, width: 48, height: 48 }, n, v).y >= 52);
  const lado = lugarDelNombre({ left: 1290, top: 540, width: 48, height: 48 }, n, { ancho: 1366, alto: 768 }, true);
  assert.ok(lado.x + n.ancho <= 1290 && Math.abs(lado.y + 14 - 564) < 1);
});

test('símbolos: cada ícono de la guía existe, se pinta y va con tres o cuatro palabras en los dos idiomas', () => {
  for (const x of ['es', 'en']) for (const [icono, texto] of [...T[x].guiaSimbolos, ...T[x].guiaDedos, ...T[x].guiaRaton]) {
    assert.ok(existsSync(new URL(`../docs/iconos/${icono}.svg`, import.meta.url)), icono);
    assert.ok(css.includes(`[data-icono='${icono}']`), icono);
    assert.ok(texto.split(' ').length <= 4, texto);
  }
  assert.deepEqual(T.es.guiaSimbolos.map((q) => q[0]), T.en.guiaSimbolos.map((q) => q[0]));
  for (const x of ['es', 'en']) for (const p of PARADAS) assert.ok(T[x].manija[p]);
});

test('guía: sale la primera vez, se recuerda en el dispositivo y sin memoria no falla', () => {
  const antes = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const con = (valor) => Object.defineProperty(globalThis, 'localStorage', { value: valor, configurable: true, writable: true });
  const m = new Map();
  con({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) });
  assert.equal(guiaVista(), false);
  recordarGuia();
  assert.equal(guiaVista(), true);
  con({ getItem() { throw new Error('bloqueado'); }, setItem() { throw new Error('bloqueado'); } });
  assert.doesNotThrow(recordarGuia);
  assert.equal(guiaVista(), false);
  if (antes) Object.defineProperty(globalThis, 'localStorage', antes); else delete globalThis.localStorage;
  assert.match(html, /id="abrir-guia"/);
  assert.match(portada, /if \(!guiaVista\(\) && !\$\('buscar'\)\.contains\(document\.activeElement\)\) abrirGuia\(true\)/);
});

test('vista 2D y 3D: la página y la escena entienden lo mismo por "desde arriba"', () => {
  assert.equal(Number(/const (?:DESDE_)?ARRIBA = (\d+)/.exec(portada)[1]), DESDE_ARRIBA);
});
