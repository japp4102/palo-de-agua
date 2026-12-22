// La portada: qué datos entran al mapa 3D, qué horas se ofrecen, qué se dice de los rayos y que la página quede bien armada.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import * as M from '../docs/datos-mapa.js';
import { juntarLista } from '../docs/datos-mapa.js';
import { T } from '../docs/textos.js';
import { enElValle } from '../docs/contorno.js';
import { LUGARES, PUNTOS_MODELO } from '../docs/puntos.js';

const leer = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const AHORA = Date.UTC(2026, 11, 22, 20, 20); // 15:20 en Colombia
const HORA = 3600000;
const col = (ms) => new Date(ms - 5 * HORA).toISOString().slice(0, 16);
const DOS = [{ lat: 6.2, lon: -75.5, nombre: 'A' }, { lat: 6.3, lon: -75.6, nombre: 'B' }];
const serie = (f) => {
  const ini = Math.floor(AHORA / HORA) * HORA;
  const time = []; const precipitation = [];
  for (let k = -9; k <= 15; k += 1) { time.push(col(ini + k * HORA)); precipitation.push(f(k)); }
  return { hourly: { time, precipitation } };
};

test('estaciones: solo lo vigente lleva lluvia; lo viejo y lo que no mide van sin valor', () => {
  const est = (codigo, edadMin, p10m) => ({ codigo, lat: 6.2, lon: -75.5, t: AHORA / 1000 - edadMin * 60, p10m });
  const [viva, vieja, muda] = M.estacionesDelMapa([est(1, 5, 2), est(2, 90, 5), est(3, 5, null)], AHORA);
  assert.equal(viva.mmh, 12);
  assert.equal(viva.estado, 'vigente');
  assert.equal(vieja.mmh, null);
  assert.notEqual(vieja.estado, 'vigente');
  assert.equal(muda.mmh, null);
  assert.equal(muda.estado, 'sin_datos');
});

test('horas: el valor de una etiqueta es la lluvia de la hora que termina ahí', () => {
  const horas = M.horasConDatos([serie((k) => (k === 3 ? 7 : 0)), serie(() => 0)], DOS, AHORA);
  const con = horas.filter((h) => h.puntos[0].mmh > 0);
  assert.equal(con.length, 1);
  assert.equal(con[0].iniMs, Math.floor(AHORA / HORA) * HORA + 2 * HORA);
  assert.equal(horas.length, M.HORAS_ATRAS + M.HORAS_ADELANTE + 1);
});

test('horas: una hora sin dato en algún punto no se ofrece, y sin respuesta no hay horas', () => {
  const horas = M.horasConDatos([serie((k) => (k === 5 ? null : 1)), serie(() => 0)], DOS, AHORA);
  assert.equal(horas.length, M.HORAS_ATRAS + M.HORAS_ADELANTE);
  assert.ok(!horas.some((h) => h.iniMs === Math.floor(AHORA / HORA) * HORA + 4 * HORA));
  for (const malo of [null, {}, [], [serie(() => 0)], [null, null], [{ hourly: {} }, {}]]) assert.deepEqual(M.horasConDatos(malo, DOS, AHORA), []);
});

test('paradas: ahora siempre está, la hora en curso no se repite y cada hora sabe si es pasado o futuro', () => {
  const ps = M.paradas(M.horasConDatos([serie(() => 0), serie(() => 0)], DOS, AHORA), AHORA);
  assert.equal(ps.filter((x) => x.tipo === 'ahora').length, 1);
  assert.equal(ps[M.HORAS_ATRAS].tipo, 'ahora');
  assert.ok(ps.every((x) => x.tipo === 'ahora' || (x.tipo === 'pasado' ? x.ms < AHORA : x.ms > AHORA)));
  assert.deepEqual(M.paradas([], AHORA).map((x) => x.tipo), ['ahora']);
});

test('rayos: que no hubo solo se dice con lectura reciente y completa', () => {
  const base = { generado: new Date(AHORA - 5 * 60000).toISOString(), hasta: new Date(AHORA - 6 * 60000).toISOString(), rayos: [], cobertura_completa: true };
  assert.equal(M.resumenRayos(base, AHORA).caso, 'ninguno');
  assert.equal(M.resumenRayos({ ...base, cobertura_completa: false }, AHORA).caso, 'incompleta');
  assert.equal(M.resumenRayos({ ...base, generado: new Date(AHORA - 2 * HORA).toISOString() }, AHORA).caso, 'sin_lectura');
  for (const malo of [null, {}, { generado: base.generado }, { ...base, generado: 'x' }]) assert.equal(M.resumenRayos(malo, AHORA).caso, 'sin_lectura');
  const hay = M.resumenRayos({ ...base, rayos: [[-75.5, 6.2, AHORA / 1000 - 600, 0.5], [-75.5, 6.2, AHORA / 1000 - 7200, 0.5]] }, AHORA);
  assert.deepEqual([hay.caso, hay.n, hay.ultimoMs], ['hay', 1, AHORA - 600000]);
});

test('mapa plano: sin WebGL2, con ahorro de datos o con red lenta; lo que elige la persona manda', () => {
  const e = (x) => M.elegirMapa({ webgl2: true, ahorro: false, red: '4g', elegido: null, ...x });
  assert.deepEqual(e({}), { modo: '3d', motivo: null });
  assert.equal(e({ webgl2: false, elegido: '3d' }).motivo, 'sin_webgl2');
  assert.equal(e({ ahorro: true }).motivo, 'ahorro');
  assert.equal(e({ red: 'slow-2g' }).modo, '2d');
  assert.equal(e({ ahorro: true, elegido: '3d' }).modo, '3d');
  assert.equal(e({ elegido: '2d' }).modo, '2d');
});

test('las notas del buscador pasan al inglés y los nombres no cambian', () => {
  assert.match(M.notaEn('en', 'Belén. Aproximado: el cruce no está en el mapa'), /^Belén\. Approximate/);
  assert.equal(M.notaEn('es', 'Belén'), 'Belén');
});

const html = leer('docs/index.html');
const codigo = ['app.js', 'portada.js', 'hoja.js', 'simbolos.js'].map((f) => leer(`docs/${f}`)).join('\n');

test('página: cada id que busca el código existe, y ninguno se repite', () => {
  const ids = [...html.matchAll(/\sid="([\w-]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  const creados = new Set([...codigo.matchAll(/\bid: '([\w-]+)'/g)].map((m) => m[1]));
  for (const m of codigo.matchAll(/\$\('([\w-]+)'\)/g)) assert.ok(ids.includes(m[1]) || creados.has(m[1]), `falta #${m[1]}`);
});

test('página: cada texto que se usa existe en los dos idiomas', () => {
  const claves = new Set([...html.matchAll(/data-t="(\w+)"/g)].map((m) => m[1]));
  for (const m of codigo.matchAll(/(?<![\w.])(?:x|t\(\))\.(\w+)/g)) claves.add(m[1]);
  const faltan = [...claves].filter((k) => !(k in T.es) || !(k in T.en));
  // En app.js, x también nombra otras cosas dentro de funciones cortas: esas propiedades no son textos.
  const DATOS = new Set(['id', 'lat', 'lon', 'mm', 'nombre', 'length', 'tipo', 'textContent', 'mmh', 'estado', 'toFixed', 'sort', 'map', 'codigo', 'celda', 'nombres', 'acum', 'h1', 'mun', 't', 'ms', 'dia', 'replace', 'filter']);
  assert.deepEqual(faltan.filter((k) => !DATOS.has(k)), []);
});

test('controles: el panel trae su propio botón de cerrar y el de la guía, siempre a la vista y en los dos idiomas', () => {
  const cabeza = /class="controles-cabeza">([\s\S]*?)<\/div>/.exec(html)[1];
  assert.match(cabeza, /id="t-controles"[\s\S]*id="abrir-guia"[\s\S]*id="cerrar-controles"/);
  assert.match(leer('docs/portada.js'), /function cerrarControles\(\) \{\s*abrirControles\(false\);\s*\$\('m-capas'\)\.focus/);
  assert.match(leer('docs/estilo.css'), /\.controles-cabeza \{ display: flex;[^}]*position: sticky; top: 0;[^}]*background: var\(--color-surface-primary\)/);
  assert.deepEqual([T.es.cerrarControles, T.en.cerrarControles], ['Cerrar', 'Close']);
});

test('política de contenido: solo las direcciones que la página usa, y todas las que usa', () => {
  const csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  const permitidas = [...csp.matchAll(/https:\/\/[\w.-]+/g)].map((m) => m[0]).sort();
  assert.deepEqual(permitidas, ['https://api.open-meteo.com', 'https://gibs.earthdata.nasa.gov', 'https://raw.githubusercontent.com', 'https://siata.gov.co']);
  const fuentes = ['app.js', 'portada.js', 'nubes.js', 'direcciones.js', 'nucleo.js'].map((f) => leer(`docs/${f}`)).join('\n');
  for (const p of permitidas) assert.ok(fuentes.includes(p), `nadie usa ${p}`);
  assert.doesNotMatch(csp, /unsafe-eval|script-src[^;]*unsafe-inline/);
});

test('nombre y archivos: sin el nombre anterior, sin capas de la Alcaldía y sin la página de prueba', () => {
  for (const f of ['docs/index.html', 'docs/app.js', 'docs/portada.js', 'README.md', 'README.en.md', 'package.json', 'recolector/recolectar.mjs']) assert.doesNotMatch(leer(f), /lluvia-medellin|\.geojson/, f);
  assert.match(leer('package.json'), /"name": "palo-de-agua"/);
  assert.match(html, /<title>Palo de Agua/);
  assert.match(html, /https:\/\/japp4102\.github\.io\/palo-de-agua\//);
  assert.ok(codigo.includes('https://raw.githubusercontent.com/japp4102/palo-de-agua/datos/reciente.json'));
  assert.ok(codigo.includes('https://raw.githubusercontent.com/japp4102/palo-de-agua/datos/rayos.json') || /palo-de-agua\/datos\//.test(codigo));
  assert.ok(!existsSync(new URL('../docs/escena/prueba.html', import.meta.url)));
  assert.ok(!existsSync(new URL('../docs/datos', import.meta.url)));
  assert.ok(readdirSync(new URL('../docs/geo/edificios/', import.meta.url)).filter((x) => x.endsWith('.bin')).length > 100);
});

test('siempre a la vista: el aviso oficial, la línea 123 y los créditos', () => {
  assert.match(html, /<header[\s\S]*href="tel:123"[\s\S]*<\/header>/);
  for (const i of ['es', 'en']) for (const c of ['NASA GIBS', 'NOAA GOES-19', 'ETOPO1', 'U.S. Geological Survey']) assert.ok(T[i].creditosMapa.includes(c), `${i}: ${c}`);
  assert.match(codigo, /openstreetmap\.org\/copyright/);
});

test('mapa en el celular: la lista deja libre el crédito, el Metro dice que es horario y el panel respeta la muesca', () => {
  const css = leer('docs/estilo.css');
  const listas = css.match(/html\[data-mapa='3d'\]\[data-app\] \.sugerencias \{[^}]*\}/g);
  assert.equal(listas.length, 1);
  assert.match(listas[0], /top: calc\([^;]*var\(--credito/);
  assert.match(leer('docs/portada.js'), /setProperty\('--credito'/);
  const paneles = css.match(/\.controles \{ position: fixed;[^}]*\}/g);
  assert.equal(paneles.length, 1);
  for (const lado of ['left', 'right', 'bottom']) assert.ok(paneles[0].includes(`env(safe-area-inset-${lado})`), lado);
  assert.match(html, /id="credito-mapa"[\s\S]*?id="credito-metro"[^>]*data-t="metroCorto"[\s\S]*?<\/p>/);
  assert.match(T.es.metroCorto, /horario programado/);
  assert.match(T.en.metroCorto, /scheduled/);
});

test('mapa en el celular: tocar el crédito no abre otra página, y el enlace sigue en los créditos de la hoja', () => {
  assert.match(leer('docs/estilo.css'), /@media \(pointer: coarse\) \{ html\[data-app\] \.credito-mapa \{ pointer-events: none; \} \}/);
  assert.match(leer('docs/app.js'), /enlace\('https:\/\/www\.openstreetmap\.org\/copyright'/);
});

test('buscador en el celular: con el teclado abierto la lista termina encima de él, y "¿Es aquí?" cambia de idioma', () => {
  assert.match(leer('docs/estilo.css'), /\.sugerencias \{[^}]*max-height: max\([^;]*var\(--a-la-vista, 100dvh\)/);
  assert.match(leer('docs/portada.js'), /setProperty\('--a-la-vista'/);
  assert.match(leer('docs/app.js'), /pintarFijos\(\); if \(\$\('no-es-aqui'\)\) preguntarSiEs\(\);/);
});

test('guía: nunca esconde las opciones ni los errores del buscador, y se quita al buscar', () => {
  const portada = leer('docs/portada.js');
  const css = leer('docs/estilo.css');
  assert.match(portada, /!guiaVista\(\) && !\$\('buscar'\)\.contains\(document\.activeElement\)/);
  for (const e of ['focusin', 'submit']) assert.match(portada, new RegExp(`\\$\\('buscar'\\)\\.addEventListener\\('${e}'[^\\n]*abrirGuia\\(false\\)`));
  for (const regla of css.match(/^.*\.guia:not\(\[hidden\]\)\) \.buscar-estado.*$/gm)) assert.match(regla, /\.buscar-estado:has\(\.confirmar\)/);
});

test('la respuesta no promete minutos ni dirección', () => {
  // "Ningún dato pide cuidado" sale de un solo sitio, decidirQueHacer, que tiene su propia prueba.
  assert.match(leer('docs/app.js'), /decidirQueHacer\(/);
  assert.doesNotMatch(T.es.cercaNoSabe('débil', 5), /minutos|viene|llega en/);
  assert.match(T.es.cercaNoSabe('débil', 5), /No sabemos si/);
  assert.match(T.es.simuladaTexto, /inventada/);
});

// ------------------------------------------------------- rayos cerca de un punto y qué hacer

const CASA = { lat: 6.251, lon: -75.588 };
const lecturaRayos = (l, mas = {}) => ({ generado: new Date(AHORA - 4 * 60000).toISOString(), hasta: new Date(AHORA - 5 * 60000).toISOString(), cobertura_completa: true, rayos: l.map(([lon, lat, min]) => [lon, lat, AHORA / 1000 - min * 60, 0.5]), ...mas });

test('rayosCerca: cuenta los de la última hora a 15 km o menos; lo que no se leyó no es "ninguno"', () => {
  const encima = lecturaRayos([[-75.59, 6.252, 5], [-75.585, 6.252, 8], [-75.58, 6.252, 12]]);
  assert.deepEqual(M.rayosCerca(encima, CASA, AHORA), { caso: 'hay', n: 3, ultimoMs: AHORA - 5 * 60000 });
  assert.equal(M.rayosCerca(lecturaRayos([[-75.25, 6.45, 5]]), CASA, AHORA).caso, 'ninguno'); // a 43 km
  assert.equal(M.rayosCerca(lecturaRayos([[-75.25, 6.45, 5]], { cobertura_completa: false }), CASA, AHORA).caso, 'no_se_sabe');
  assert.equal(M.rayosCerca(lecturaRayos([[-75.59, 6.252, 61]]), CASA, AHORA).caso, 'ninguno');
  assert.equal(M.rayosCerca(lecturaRayos([]), CASA, AHORA).caso, 'ninguno');
  assert.equal(M.rayosCerca(lecturaRayos([], { cobertura_completa: false }), CASA, AHORA).caso, 'no_se_sabe');
  for (const malo of [undefined, null, {}]) assert.equal(M.rayosCerca(malo, CASA, AHORA).caso, 'no_se_sabe');
});

test('rayosVigentes: el mapa dibuja los mismos rayos que cuenta el texto, y ninguno si la lectura es vieja', () => {
  const viejo = lecturaRayos([[-75.59, 6.252, 52], [-75.585, 6.252, 55]], { generado: new Date(AHORA - 50 * 60000).toISOString() });
  assert.equal(M.resumenRayos(viejo, AHORA).caso, 'sin_lectura');
  assert.deepEqual(M.rayosVigentes(viejo, AHORA), []);
  const mezcla = lecturaRayos([[-75.59, 6.252, 5], [-75.59, 6.252, 59], [-75.59, 6.252, 61], [-75.59, 6.252, -3]]);
  assert.equal(M.rayosVigentes(mezcla, AHORA).length, 2);
  assert.equal(M.rayosVigentes(mezcla, AHORA).length, M.resumenRayos(mezcla, AHORA).n);
  assert.match(leer('docs/portada.js'), /rayos: rayosVigentes\(C\.rayos\.datos, ahora\)/);
});

test('lluviaDespues: lo que el modelo pone entre la segunda y la sexta hora no se pierde', () => {
  const ini = Math.floor(AHORA / HORA) * HORA; // 15:00; ahora son las 15:20
  const horas = (l) => l.map((mm, i) => ({ iniMs: ini + i * HORA, mm }));
  assert.equal(M.lluviaDespues(horas([0, 0, 0, 0, 0, 0]), AHORA), null);
  assert.equal(M.lluviaDespues(horas([9, 9, 0, 0, 0, 0]), AHORA), null); // lo de las 2 primeras horas va en la vista corta
  assert.deepEqual(M.lluviaDespues(horas([0, 0, 0, 15, 15, 15]), AHORA), { mm: 45, desdeMs: ini + 3 * HORA, hastaMs: ini + 6 * HORA, seguida: false });
  // de las 17:00 a las 18:00 solo cuentan los 40 minutos que quedan después de las 17:20
  assert.deepEqual(M.lluviaDespues(horas([0, 0, 6, 0, 0, 0]), AHORA), { mm: 4, desdeMs: ini + 2 * HORA, hastaMs: ini + 3 * HORA, seguida: true });
});

test('decidirQueHacer: "nada" solo sale si se sabe que no hay nada', () => {
  const nada = { rayos: 'ninguno', consejo: false, senal: false, lejos: false, despues: false, falta: null, cargando: false, horas: 6 };
  const q = (x) => M.decidirQueHacer({ ...nada, ...x });
  assert.deepEqual(q({}), ['nada']);
  assert.deepEqual(q({ rayos: 'hay' }), ['rayos']);
  assert.deepEqual(q({ rayos: 'no_se_sabe' }), ['nada_sin_rayos']);
  assert.deepEqual(q({ lejos: true }), ['lejos']);
  assert.deepEqual(q({ despues: true }), ['despues']);
  assert.deepEqual(q({ rayos: 'hay', consejo: true, lejos: true }), ['rayos', 'consejo']);
  assert.deepEqual(q({ cargando: true, horas: 0 }), ['cargando']);
  assert.deepEqual(q({ horas: 3 }), ['falta']);
  assert.deepEqual(q({ falta: 'medicion', lejos: true }), ['lejos', 'falta']);
  // Todas las combinaciones: con algo encendido, faltando o sin leer, "nada" no aparece.
  for (const rayos of ['hay', 'ninguno', 'no_se_sabe']) for (const consejo of [true, false]) for (const senal of [true, false]) for (const lejos of [true, false])
    for (const despues of [true, false]) for (const falta of [null, 'todo', 'medicion', 'pronostico']) for (const cargando of [true, false]) for (const horas of [0, 5, 6]) {
      const r = M.decidirQueHacer({ rayos, consejo, senal, lejos, despues, falta, cargando, horas });
      assert.ok(r.length > 0);
      const todoBien = rayos === 'ninguno' && !consejo && !senal && !lejos && !despues && !falta && !cargando && horas === 6;
      assert.equal(r.includes('nada'), todoBien);
      assert.equal(r.includes('rayos'), rayos === 'hay');
    }
});

test('fuera del área: el lado de Guarne, Rionegro y Heliconia no se responden; los diez municipios y Palmitas sí', () => {
  for (const [lat, lon] of [[6.28, -75.44], [6.2803, -75.4428], [6.155, -75.374], [6.206, -75.734], [6.47, -75.55], [0, 0], [NaN, NaN]]) assert.equal(enElValle(lat, lon), false, `${lat},${lon}`);
  for (const p of [...PUNTOS_MODELO, ...LUGARES]) assert.equal(enElValle(p.lat, p.lon), true, p.nombre);
});

test('la lista en vivo reemplaza a la copia sin perder lo leído', () => {
  const copia = [{ codigo: 1, nombre: 'Vieja', lat: 6.2, lon: -75.5, t: 99, p10m: 2, ms: 5 }, { codigo: 2, nombre: 'Se fue', t: 1 }];
  const viva = [{ codigo: 3, nombre: 'Nueva', t: null }, { codigo: 1, nombre: 'Renombrada', mun: 'Bello', lat: 6.3, lon: -75.6, t: null, p10m: null }];
  const r = juntarLista(copia, viva);
  assert.deepEqual(r.map((e) => e.codigo), [3, 1]);
  assert.equal(r[1], copia[0], 'es el mismo objeto: una lectura en camino no se pierde');
  assert.deepEqual([r[1].nombre, r[1].lat, r[1].t, r[1].p10m, r[1].ms], ['Renombrada', 6.3, 99, 2, 5]);
  assert.deepEqual(juntarLista([], viva), viva);
});

test('la copia de la lista trae nombre y ubicación, ninguna lectura, y la página la pide sin esperar al SIATA', () => {
  const c = JSON.parse(leer('docs/estaciones.json'));
  assert.ok(c.estaciones.length >= 50 && /^\d{4}-\d{2}-\d{2}$/.test(c.leida));
  for (const e of c.estaciones) assert.deepEqual(Object.keys(e).sort(), ['ciudad', 'codigo', 'comuna', 'latitud', 'longitud', 'nombre']);
  assert.match(leer('docs/app.js'), /pedir\(URLS\.copiaCatalogo/);
});
