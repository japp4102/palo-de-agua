// Funciones de nucleo.js que usa la página. Usan datos inventados.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as N from '../docs/nucleo.js';
import { T } from '../docs/textos.js';
import { COMUNAS, PUNTOS_CERCANOS, PUNTOS_MODELO, DEPRIMIDOS, LUGARES } from '../docs/puntos.js';

const AHORA = Date.UTC(2026, 11, 22, 3, 0, 0); // 22:00 del 21 de diciembre en Colombia
const S = AHORA / 1000;
const est = (codigo, lat, lon, p10m, edadMin = 5, mas = {}) => ({ codigo, nombre: `E${codigo}`, lat, lon, mun: 'Medellín', t: S - edadMin * 60, p10m, temp: 20, hum: 80, ...mas });

test('los puntos fijos del modelo: 15, sin repetir, dentro del valle, y los usa el recolector', () => {
  assert.equal(PUNTOS_MODELO.length, 15);
  assert.equal(new Set(PUNTOS_MODELO.map((x) => x.id)).size, 15);
  assert.ok(PUNTOS_MODELO.every((x) => /^om:[a-z-]+$/.test(x.id) && x.lat > 5.99 && x.lat < 6.52 && x.lon > -75.75 && x.lon < -75.2));
  assert.match(readFileSync(new URL('../recolector/recolectar.mjs', import.meta.url), 'utf8'), /import \{[^}]*PUNTOS_MODELO[^}]*\} from '\.\.\/docs\/puntos\.js'/);
  assert.equal(DEPRIMIDOS.length, 4);
});

test('nombreLimpio: tildes y sin la marca del equipo', () => {
  assert.equal(N.nombreLimpio('Jardin Botanico - Vaisala'), 'Jardín Botánico');
  assert.equal(N.nombreLimpio(null), '');
});

test('lecturaEnVivo: una lectura vieja da su hora pero no sus valores', () => {
  const crudo = (edadS) => ({ date: String(S - N.DESFASE_SIATA_S - edadS), t: '21.5', h: '70', p: '850', p10m: '0.4' });
  const viva = N.lecturaEnVivo(crudo(300), { ahoraMs: AHORA });
  assert.equal(viva.p10m, 0.4);
  assert.equal(viva.temp, 21.5);
  const vieja = N.lecturaEnVivo(crudo(31 * 86400), { ahoraMs: AHORA });
  assert.ok(vieja.t < S - 30 * 86400);
  assert.equal(vieja.p10m, null);
  assert.equal(N.lecturaEnVivo({ ...crudo(300), p10m: '-999' }, { ahoraMs: AHORA }).p10m, null);
});

test('respuestaDePunto: gana la que más llueve a 3 km; sin dato no es sin lluvia', () => {
  const llueve = N.respuestaDePunto([est(1, 6.25, -75.57, 0), est(2, 6.26, -75.57, 2)], 6.25, -75.57, AHORA);
  assert.equal(llueve.tipo, 'llueve');
  assert.equal(llueve.estacion.codigo, 2);
  assert.equal(llueve.mmh, 12);
  assert.equal(N.respuestaDePunto([est(1, 6.25, -75.57, 0)], 6.25, -75.57, AHORA).tipo, 'no_mide');
  assert.equal(N.respuestaDePunto([est(1, 6.25, -75.57, null)], 6.25, -75.57, AHORA).tipo, 'sin_medicion');
  assert.equal(N.respuestaDePunto([est(1, 6.25, -75.57, 0, 90)], 6.25, -75.57, AHORA).tipo, 'sin_medicion');
  assert.equal(N.respuestaDePunto([est(1, 6.35, -75.57, 3)], 6.25, -75.57, AHORA).tipo, 'sin_medicion');
  assert.equal(N.respuestaDePunto([], 6.25, -75.57, AHORA).tipo, 'sin_medicion');
});

test('resumenRed: separa las que transmiten de las que tienen dato de lluvia', () => {
  const r = N.resumenRed([est(1, 6.2, -75.5, 0), est(2, 6.2, -75.5, null), est(3, 6.2, -75.5, 1), est(4, 6.2, -75.5, 9, 600), est(5, 6.2, -75.5, null, 0, { t: null })], AHORA);
  assert.deepEqual([r.total, r.transmiten, r.miden, r.lloviendo.length], [5, 3, 2, 1]);
});

const hourly = { time: [], precipitation: [], precipitation_probability: [], temperature_2m: [], apparent_temperature: [] };
for (let h = 0; h < 48; h += 1) {
  hourly.time.push(new Date(Date.UTC(2026, 11, 21, h)).toISOString().slice(0, 16));
  hourly.precipitation.push(h);
  hourly.precipitation_probability.push(50);
  hourly.temperature_2m.push(20);
  hourly.apparent_temperature.push(21);
}
test('proximasHoras: la lluvia de cada hora es la del bloque que termina una hora después', () => {
  const hs = N.proximasHoras(hourly, AHORA + 10 * 60000, 6);
  assert.equal(hs.length, 6);
  assert.equal(N.horaCorta(hs[0].iniMs), '22:00');
  assert.equal(hs[0].mm, 23);
});

test('proximas2h: suma solo lo que viene y dice desde cuándo', () => {
  const m = { time: [], precipitation: [] };
  for (let i = -3; i < 12; i += 1) { m.time.push(new Date(AHORA - N.DESFASE_SIATA_S * 1000 + i * 900000).toISOString().slice(0, 16)); m.precipitation.push(i === 4 ? 1 : i < 0 ? 9 : 0); }
  const r = N.proximas2h(m, AHORA);
  assert.equal(r.mm, 1);
  assert.equal(N.horaCorta(r.desdeMs), '22:45');
  assert.equal(N.proximas2h(null, AHORA), null);
});

test('consejos: máximo tres, solo si un dato los enciende, y con fuente', () => {
  const dep = [{ codigo: 447, nombre: 'Deprimido', lat: 6.25, lon: -75.57, t: S - 60, p10m: 3 }];
  const cerca = [est(1, 6.25, -75.57, 2, 5, { distKm: 0.5 })];
  const todos = N.consejosDeMovilidad({ estaciones: cerca, deprimidos: dep, pronostico2h: { mm: 5, desdeMs: AHORA }, ahoraMs: AHORA });
  assert.equal(todos.length, 3);
  const nada = N.consejosDeMovilidad({ estaciones: [est(1, 6.25, -75.57, 0, 5, { distKm: 0.5 })], deprimidos: [{ ...dep[0], t: S - 86400 }], pronostico2h: { mm: 0, desdeMs: null }, ahoraMs: AHORA });
  assert.equal(nada.length, 0);
  const q = N.consejoQuebradas({ estaciones: cerca, mm6h: 0, ahoraMs: AHORA });
  for (const c of [...todos, q]) {
    assert.match(N.FUENTES_CONSEJO[c.fuente].url, /^https:\/\//);
    for (const x of [c.es, c.en]) assert.doesNotMatch(x, /alerta|segur|sin riesgo|tranquil|\bsafe|\balert|puedes cruzar|[\u2013\u2014]/i);
  }
});

test('buscarLugares: sin tildes, primero el municipio', () => {
  const l = [{ nombre: 'Colegio Itagüí', orden: 2 }, { nombre: 'Itagüí', orden: 0 }];
  assert.equal(N.buscarLugares('itagui', l)[0].orden, 0);
  assert.deepEqual(N.buscarLugares('x', l), []);
});

// ------------------------------------------------------- qué se puede afirmar con los datos que hay

const HORA = 3600000;
const respuesta = (l, lat = 6.25, lon = -75.6) => {
  const cerca = N.cercanas(lat, lon, l, { n: Infinity });
  return { cerca, r: N.respuestaDePunto(l, lat, lon, AHORA), alrededor: N.lluviaFuerteAlrededor(cerca, AHORA) };
};
// a 1,1 km en cero y a 4,4 km con 72 mm/h
const secaYLejos = [est(1, 6.26, -75.6, 0), est(2, 6.29, -75.6, 12)];

test('lluvia fuerte entre 3 y 6 km: hay consejo, con nombre, distancia y hora', () => {
  const { cerca, r, alrededor } = respuesta(secaYLejos);
  assert.equal(r.tipo, 'no_mide');
  assert.equal(alrededor.codigo, 2);
  const [c] = N.consejosDeMovilidad({ estaciones: cerca, pronostico2h: { mm: 0 }, ahoraMs: AHORA });
  assert.equal(c.id, 'zona_inundada');
  assert.match(c.es, /E2, a 4,4 km,.*violenta a las 21:55/);
  assert.match(c.en, /E2, 4\.4 km away, at 21:55/);
  assert.ok(N.consejoQuebradas({ estaciones: cerca, mm6h: 0, ahoraMs: AHORA }));
  // a más de 6 km, o con menos de 10 mm/h, no
  assert.equal(respuesta([est(1, 6.26, -75.6, 0), est(2, 6.31, -75.6, 12)]).alrededor, null);
  assert.equal(respuesta([est(1, 6.26, -75.6, 0), est(2, 6.29, -75.6, 1.5)]).alrededor, null);
});

test('consejos: si falta la medición o el pronóstico se dice cuál, y no que nada enciende un consejo', () => {
  const { r } = respuesta([est(1, 6.26, -75.6, 0)]);
  const nada = respuesta([]).r;
  assert.equal(N.faltaParaConsejos({ respuesta: r, p2h: null }), 'pronostico');
  assert.equal(N.faltaParaConsejos({ respuesta: nada, p2h: { mm: 0 } }), 'medicion');
  assert.equal(N.faltaParaConsejos({ respuesta: nada, p2h: null }), 'todo');
  assert.equal(N.faltaParaConsejos({ respuesta: r, p2h: { mm: 0 } }), null);
});

test('próximas 2 horas: con lluvia medida cerca o fuerte alrededor, el modelo en cero no se cita como pronóstico', () => {
  const seco = { mm: 0 };
  const llueve = respuesta([est(1, 6.26, -75.6, 9)]);
  const lejos = respuesta(secaYLejos);
  const nada = respuesta([est(1, 6.26, -75.6, 0)]);
  assert.equal(N.lecturaDe2h({ respuesta: llueve.r, fuerteAlrededor: llueve.alrededor, p2h: seco }), 'no_ve');
  assert.equal(N.lecturaDe2h({ respuesta: lejos.r, fuerteAlrededor: lejos.alrededor, p2h: seco }), 'no_ve');
  assert.equal(N.lecturaDe2h({ respuesta: nada.r, fuerteAlrededor: nada.alrededor, p2h: seco }), 'nada');
  assert.equal(N.lecturaDe2h({ respuesta: llueve.r, fuerteAlrededor: null, p2h: { mm: 2 } }), 'espera');
  assert.equal(N.lecturaDe2h({ respuesta: llueve.r, fuerteAlrededor: null, p2h: null }), 'sin_pronostico');
});

test('respuestaDePunto: si la más cercana está seca, también lo dice', () => {
  assert.equal(respuesta([est(1, 6.25, -75.6, 0), est(2, 6.26, -75.6, 2)]).r.seca.codigo, 1);
  assert.equal(respuesta([est(1, 6.25, -75.6, 1), est(2, 6.26, -75.6, 2)]).r.seca, null);
});

test('faseDeLectura: con el reloj una hora adelante no queda la respuesta vieja', () => {
  const luego = AHORA + HORA;
  const e = est(1, 6.25, -75.6, 2);
  const hayVigente = N.estadoDelDato(e.t, luego).estado === 'vigente';
  assert.equal(hayVigente, false);
  assert.equal(N.faseDeLectura({ hayVigente, ultimaT: e.t, pendientes: 1 }), 'releyendo');
  assert.equal(N.faseDeLectura({ hayVigente, ultimaT: e.t, fallaron: true }), 'caida');
  assert.equal(N.respuestaDePunto([e], 6.25, -75.6, luego).tipo, 'sin_medicion');
});

test('faseDeLectura: responde sin esperar a todas si ya llueve o si pasó el tope', () => {
  assert.equal(N.faseDeLectura({ hayVigente: false, pendientes: 5 }), 'leyendo');
  assert.equal(N.faseDeLectura({ hayVigente: true, pendientes: 5, esperaMs: 1000 }), 'leyendo');
  assert.equal(N.faseDeLectura({ hayVigente: true, llueve: true, pendientes: 5, esperaMs: 1000 }), 'lista');
  assert.equal(N.faseDeLectura({ hayVigente: true, pendientes: 5, esperaMs: N.ESPERA_MAX_MS }), 'lista');
  // una sin contestar en cero no se vuelve respuesta: sin dato vigente se sigue leyendo
  assert.equal(N.faseDeLectura({ hayVigente: false, pendientes: 5, esperaMs: 60000 }), 'leyendo');
});

test('esperaTrasFalla: 5, 10, 20 y tope de 40 minutos', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 9].map((n) => N.esperaTrasFalla(n) / 60000), [0, 5, 10, 20, 40, 40]);
});

test('esperaDeLectura: corta pronto en una red buena y espera en una mala', () => {
  assert.deepEqual([100, 1000, 9000, null].map(N.esperaDeLectura), [2500, 4500, 8000, 8000]);
});

test('esProvisional: sin lluvia y con cercanas sin contestar, el titular dice que es por ahora', () => {
  assert.equal(N.esProvisional({ tipo: 'no_mide', pendientes: 4 }), true);
  assert.equal(N.esProvisional({ tipo: 'no_mide', pendientes: 0 }), false);
  assert.equal(N.esProvisional({ tipo: 'llueve', pendientes: 4 }), false);
});

test('estadoDelValle: con pocas estaciones no se habla de todo el valle', () => {
  const red = (n, llueve = 0) => N.resumenRed(Array.from({ length: 58 }, (_, i) => est(i, 6.2, -75.6, i < llueve ? 1 : 0, i < n ? 5 : 90)), AHORA);
  assert.equal(N.estadoDelValle(red(1)), 'pocos');
  assert.equal(N.estadoDelValle(red(18)), 'pocos');
  assert.equal(N.estadoDelValle(red(19)), 'seco');
  assert.equal(N.estadoDelValle(red(1, 1)), 'llueve');
  assert.equal(N.estadoDelValle(red(0)), 'sin_datos');
});

test('sitiosDe: dos equipos en el mismo sitio cuentan una vez y queda el que mide', () => {
  const s = N.sitiosDe([est(201, 6.25921, -75.58864, null), est(1019, 6.25925, -75.5886, 0.4), est(5, 6.2, -75.5, 0)], AHORA);
  assert.deepEqual(s.map((e) => e.codigo), [1019, 5]);
});

test('temperaturaCerca: a más de 5 km no se usa', () => {
  const t = (lat) => N.temperaturaCerca(N.cercanas(6.25, -75.6, [est(1, lat, -75.6, 0)], { n: Infinity }), AHORA);
  assert.equal(t(6.28).codigo, 1);
  assert.equal(t(6.3), null);
});

// ------------------------------------------------------- modelo y archivo del recolector

const BASE = Math.floor(AHORA / HORA) * HORA;
const archivo = ({ leido = AHORA - 9 * 60000, generado = AHORA - 60000, horas = 12, desde = 1, cob = 1, mm = 0 } = {}) => ({
  generadoMs: generado,
  fuentes: { modelo: { leidoMs: leido } },
  puntos: [{
    id: 'om:x', nombre: 'X', fuente: 'modelo', celda: [6.2, -75.6],
    acum: Object.fromEntries(['h24', 'd3', 'd15'].map((k) => [k, { mm: 1, cobertura: cob, hastaMs: BASE }])),
    pron: Array.from({ length: horas }, (_, i) => ({ hora: N.msAHoraCol(BASE + (i + desde) * HORA), mm })),
  }],
});

test('edadDelModelo: pasada 1 hora es viejo y pasadas 2 no se muestra', () => {
  assert.deepEqual([10, 61, 121].map((m) => N.edadDelModelo(AHORA - m * 60000, AHORA)), ['vigente', 'viejo', 'vencido']);
  assert.equal(N.edadDelModelo(undefined, AHORA), 'vencido');
});

test('valleDeArchivo: un pronóstico viejo, corto o con huecos no pasa por actual', () => {
  assert.equal(N.valleDeArchivo(archivo({ mm: 5 }), AHORA).puntos[0].mm6, 30);
  // la corrida es de hace un minuto, pero el modelo se leyó hace 10 horas
  assert.equal(N.valleDeArchivo(archivo({ leido: AHORA - 10 * HORA }), AHORA), null);
  assert.equal(N.valleDeArchivo(archivo({ generado: AHORA - 10 * 24 * HORA }), AHORA), null);
  assert.equal(N.valleDeArchivo(archivo({ horas: 2 }), AHORA), null);
  assert.equal(N.valleDeArchivo(archivo({ cob: 0.583 }), AHORA), null);
  assert.equal(N.valleDeArchivo(null, AHORA), null);
});

test('sumaHorasFuturas: las horas que ya pasaron no suman', () => {
  // 3 horas de 5 mm que ya terminaron y 6 en cero por venir
  const l = Array.from({ length: 9 }, (_, i) => ({ hora: N.msAHoraCol(BASE + (i - 2) * HORA), mm: i < 3 ? 5 : 0 }));
  assert.equal(N.sumaHorasFuturas(l, AHORA), 0);
  assert.equal(N.sumaHorasFuturas(l.slice(0, 8), AHORA), null);
});

test('medidosVigentes: lo medido hace 10 días no aparece como últimas 24 horas', () => {
  const datos = (generadoMs, hastaMs) => ({ generadoMs, puntos: [{ id: 'siata:7', fuente: 'medida', acum: { h24: { mm: 0, cobertura: 0.7, hastaMs } } }] });
  assert.equal(N.medidosVigentes(datos(AHORA, AHORA), AHORA)[7].h24.mm, 0);
  assert.deepEqual(N.medidosVigentes(datos(AHORA - 240 * HORA, AHORA - 240 * HORA), AHORA), {});
  assert.deepEqual(N.medidosVigentes(datos(AHORA, AHORA - 240 * HORA), AHORA), {});
});

test('acumulados: cada uno dice hasta qué hora va', () => {
  assert.equal(N.acumulados([[S - 60, 1]], AHORA).h24.hastaMs, AHORA);
});

test('agruparPorCelda: los que comparten celda van juntos y los empates se nombran todos', () => {
  const p = (nombre, celda, mm) => ({ id: nombre, nombre, celda, mm });
  const g = N.agruparPorCelda([p('Itagüí', [6.1, -75.6], 6.62), p('Bello', [6.3, -75.5], 6.58), p('Sabaneta', [6.1, -75.6], 6.62), p('Caldas', [6, -75.6], 1)], (q) => q.mm);
  assert.deepEqual(g.map((q) => q.nombres), [['Itagüí', 'Sabaneta'], ['Bello'], ['Caldas']]);
  assert.equal(N.primeros(g).length, 2);
});

test('calidadIdeam: ni 12 registros son un total ni 207 mm sin respaldo son un dato firme', () => {
  const q = (...filas) => N.calidadIdeam(filas.map(([mm, n]) => ({ mm, n }))).map((f) => f.calidad);
  assert.deepEqual(q([207.1, 144], [0.2, 144], [0, 144], [0, 12]), ['dudoso', 'firme', 'firme', 'parcial']);
  assert.deepEqual(q([120, 144], [35, 144]), ['firme', 'firme']);
  assert.deepEqual(q([120, 144], [35, 40]), ['dudoso', 'parcial']);
});

test('lecturaLaderas: dice en palabras qué valor del estudio pasa el modelo', () => {
  const n = (mm3, mm15) => N.lecturaLaderas({ mm3, mm15 }).nivel;
  assert.deepEqual([n(90, 180), n(10, 100), n(60, 60), n(5, 30)], ['alta', 'atencion', 'curva', 'debajo']);
});

test('señal de lluvia acumulada: solo la región de más de 150 mm habla del 55 % de los eventos', () => {
  const m = (d3, d15) => N.senalAntecedente({ d3: { mm: d3, cobertura: 1 }, d15: { mm: d15, cobertura: 1 } }).mensaje.es;
  assert.match(m(20, 100), /70 a 150 mm.*20 %/);
  assert.match(m(68, 69), /supera la curva/);
  assert.match(m(40, 200), /55 %/);
  assert.match(m(2, 8), /25 %/);
  for (const x of [m(20, 100), m(68, 69)]) assert.doesNotMatch(x, /más movimientos en masa/);
});

// ------------------------------------------------------- búsqueda sin archivos de límites

test('búsqueda: las 16 comunas, los 5 corregimientos y los 10 municipios', () => {
  const cuenta = (tipo) => LUGARES.filter((l) => l.tipo === tipo).map((l) => l.nombre);
  assert.deepEqual(cuenta('comuna'), COMUNAS);
  assert.equal(cuenta('corregimiento').length, 5);
  assert.equal(cuenta('municipio').length, 10);
  for (const l of LUGARES.filter((q) => q.orden <= 1)) {
    const r = N.elegirLugar(l.nombre, LUGARES);
    // Buenos Aires y Guayabal también son barrios de Barbosa: esos dos se preguntan, con la comuna de primera.
    assert.equal(r.estado, ['Buenos Aires', 'Guayabal'].includes(l.nombre) ? 'varios' : 'ok', l.nombre);
    assert.equal(r.lugares[0], l);
  }
  COMUNAS.forEach((c, i) => assert.equal(N.elegirLugar(`comuna ${i + 1}`, LUGARES).lugares[0].nombre, c));
  for (const l of LUGARES) assert.ok(l.lat > 6 && l.lat < 6.5 && l.lon > -75.75 && l.lon < -75.3, l.nombre);
});

test('búsqueda: lo que la gente escribe, y nunca escoge a ciegas', () => {
  const uno = (q, lista = LUGARES) => { const r = N.elegirLugar(q, lista); return r.estado === 'ok' ? r.lugares[0].nombre : r.estado; };
  assert.equal(uno('robledo medellin'), 'Robledo');
  assert.equal(uno('Comuna 7'), 'Robledo');
  assert.equal(uno('poblado'), 'El Poblado');
  assert.equal(uno('barrio la floresta'), 'La Floresta');
  const estaciones = [{ nombre: 'Centro de Salud San Javier La Loma', tipo: 'estacion', orden: 4 }];
  assert.equal(uno('Centro', [...LUGARES, ...estaciones]), 'La Candelaria');
  assert.equal(uno('Centro de', [...LUGARES, ...estaciones]), 'varios');
  assert.equal(uno('la'), 'varios');
  assert.equal(uno('Aures'), 'nada');
});

test('lugarCercano: nombra un punto compartido con los lugares propios, o no lo nombra', () => {
  assert.equal(N.lugarCercano(6.2853, -75.5834, LUGARES).nombre, 'Robledo');
  assert.equal(N.lugarCercano(6.05, -75.45, LUGARES), null);
});

test('lluviaLejos: la mojada más cercana entre 3 y 15 km y, si hay otra de 10 mm/h o más, también esa', () => {
  const lejos = (...l) => N.lluviaLejos(N.cercanas(6.25, -75.6, l, { n: Infinity }), AHORA);
  assert.equal(lejos(est(1, 6.26, -75.6, 0)), null);
  const violenta = lejos(est(1, 6.26, -75.6, 0), est(2, 6.32, -75.6, 12)); // a 7,8 km con 72 mm/h
  assert.equal(violenta.cercana.codigo, 2);
  assert.equal(violenta.fuerte.codigo, 2);
  const dos = lejos(est(1, 6.29, -75.6, 0.4), est(2, 6.34, -75.6, 12));
  assert.deepEqual([dos.cercana.codigo, dos.fuerte.codigo], [1, 2]);
  assert.equal(lejos(est(1, 6.29, -75.6, 0.4)).fuerte, null);
  assert.equal(lejos(est(1, 6.40, -75.6, 12)), null); // a más de 15 km
  assert.equal(lejos(est(1, 6.29, -75.6, 12, 45)), null); // lectura vieja
});

test('nombres repetidos en dos municipios: se pregunta cuál, nunca se elige solo', () => {
  for (const [q, muns] of [['Potrerito', ['Barbosa', 'Girardota']], ['Guayabal', ['Medellín', 'Barbosa']], ['Buenos Aires', ['Medellín', 'Barbosa']], ['Pantanillo', ['Envigado', 'Barbosa']], ['El Raizal', ['Medellín', 'Caldas']]]) {
    const r = N.elegirLugar(q, LUGARES);
    assert.equal(r.estado, 'varios', q);
    for (const m of muns) assert.ok(r.lugares.some((l) => l.mun === m), `${q}: ${m}`);
  }
});

test('valle: cuando llueve en alguna estación, la respuesta dice en cuál', () => {
  const app = readFileSync(new URL('../docs/app.js', import.meta.url), 'utf8');
  assert.match(app, /red\.lloviendo\[0\] && x\.dondeLlueve\(/);
  for (const x of [T.es, T.en]) assert.match(x.dondeLlueve('Barbosa', '1,2', '06:38'), /Barbosa.*1,2 mm\/h.*06:38/);
});

test('valle: con pocas respuestas no se queda contando para siempre', () => {
  const app = readFileSync(new URL('../docs/app.js', import.meta.url), 'utf8');
  assert.ok(N.ESPERA_VALLE_MS <= 8000 && N.ESPERA_VALLE_MS > N.ESPERA_MAX_MS);
  assert.match(app, /ahora - R\.desdeMs < N\.ESPERA_VALLE_MS && N\.estadoDelValle/);
});

test('un municipio de fuera solo entra directo con su nombre completo o un alias', () => {
  const CERCANOS = PUNTOS_CERCANOS.map((q) => ({ nombre: q.nombre, tipo: 'municipio', mun: q.mun, lat: q.lat, lon: q.lon, alias: q.alias ?? [], orden: 0, cercano: true }));
  const va = (q) => { const r = N.elegirLugar(q, [...LUGARES, ...CERCANOS]); return r.estado === 'ok' ? r.lugares[0].nombre : r.estado; };
  for (const q of ['Santa Fe', 'Santa Fe Medellín', 'barrio Santa Fe, Medellín', 'San Pedro', 'San Pedro Medellín', 'Antioquia', 'Rionegro Medellín']) assert.equal(va(q), 'varios', q);
  for (const [q, n] of [['Rionegro', 'Rionegro'], ['la ceja', 'La Ceja'], ['Santa Fe de Antioquia', 'Santa Fe de Antioquia'], ['santafé de antioquia', 'Santa Fe de Antioquia'], ['San Pedro de los Milagros', 'San Pedro de Los Milagros'], ['El Carmen', 'El Carmen de Viboral'], ['Retiro', 'El Retiro'], ['robledo medellin', 'Robledo']]) assert.equal(va(q), n, q);
  for (const [q, a] of [['San Pedro, Medellín', 'medellin'], ['x La Estrella', 'la estrella'], ['San Pedro', null], ['Rionegro', null]]) assert.equal(N.areaEscrita(q), a, q);
  assert.equal(N.cercanoEscrito('Calle 20 #20-15 Rionegro', CERCANOS).nombre, 'Rionegro');
  assert.equal(N.cercanoEscrito('Calle 20 #20-15, Amagá', CERCANOS).nombre, 'Amagá');
  assert.equal(N.cercanoEscrito('Calle 20 #20-15 Medellín', CERCANOS), undefined);
});

test('faseDeLectura: con un dato vigente nunca dice que se lee de nuevo', () => {
  assert.equal(N.faseDeLectura({ hayVigente: true, ultimaT: AHORA - 4 * 60000, pendientes: 5, esperaMs: 100 }), 'leyendo');
  assert.equal(N.faseDeLectura({ hayVigente: false, ultimaT: AHORA - HORA, pendientes: 5, esperaMs: 100 }), 'releyendo');
});

test('el titular dice a cuánto llueve cuando la estación más cercana está en cero', () => {
  const r = N.respuestaDePunto([est(1, 6.255, -75.6, 0), est(2, 6.27, -75.6, 5)], 6.25, -75.6, AHORA);
  assert.equal(r.tipo, 'llueve'); assert.ok(r.seca); assert.ok(r.estacion.distKm > 2);
  assert.equal(T.es.hLlueveA('fuerte', '3', 'Calle 50 #49-20'), 'Lluvia fuerte a 3 km de Calle 50 #49-20');
  assert.equal(T.en.hLlueveA('heavy', '3', 'Calle 50 #49-20'), 'Heavy rain 3 km from Calle 50 #49-20');
});
