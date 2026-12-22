import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as N from '../docs/nucleo.js';

const aqui = dirname(fileURLToPath(import.meta.url));
const leer = (r) => JSON.parse(readFileSync(join(aqui, r), 'utf8'));

// 2026-12-21 19:30 hora de Colombia = 2026-12-22 00:30 UTC
const AHORA = Date.parse('2026-12-22T00:30:00Z');
const S = AHORA / 1000;

// ---------------------------------------------------------------- lectura defensiva
test('numero: -999 y valores menores a -990 son sin dato', () => {
  assert.equal(N.numero('-999'), null);
  assert.equal(N.numero(-999), null);
  assert.equal(N.numero('0.0'), 0);
  assert.equal(N.numero('  23 '), 23);
  assert.equal(N.numero('abc'), null);
  assert.equal(N.numero(null), null);
});

test('parsearJSON: HTML con codigo 200, vacio y JSON roto no lanzan', () => {
  assert.deepEqual(N.parsearJSON('<!DOCTYPE html><html>En mantenimiento</html>', 'text/html'), { ok: false, motivo: 'html' });
  assert.deepEqual(N.parsearJSON('<html>', 'application/json'), { ok: false, motivo: 'html' });
  assert.deepEqual(N.parsearJSON('', ''), { ok: false, motivo: 'vacio' });
  assert.deepEqual(N.parsearJSON('{"a":', ''), { ok: false, motivo: 'json_invalido' });
  assert.deepEqual(N.parsearJSON('7', ''), { ok: false, motivo: 'no_objeto' });
  assert.deepEqual(N.parsearJSON('{"a":1}', 'application/json'), { ok: true, datos: { a: 1 } });
});

// ---------------------------------------------------------------- hora
test('instanteSiata: suma 18000 s al date de SIATA', () => {
  // 19:26:03 hora de Colombia contada como UTC
  const date = Date.parse('2026-12-21T19:26:03Z') / 1000;
  const r = N.instanteSiata(` ${date}.0`, AHORA);
  assert.equal(r.ok, true);
  assert.equal(r.t, Date.parse('2026-12-22T00:26:03Z') / 1000);
  assert.equal(r.corregidaPorFuente, false);
});

test('instanteSiata: hora mal puesta en el futuro se rechaza; si la fuente ya la corrigio, se acepta', () => {
  const futura = Date.parse('2026-12-22T09:00:00Z') / 1000;
  assert.deepEqual(N.instanteSiata(String(futura), AHORA), { ok: false, motivo: 'fecha_futura' });
  // la fuente arregla su hora: date ya es UTC real (hace 4 min), sumarle 5 h la dejaria en el futuro
  const yaReal = S - 240;
  const r = N.instanteSiata(String(yaReal), AHORA);
  assert.equal(r.ok, true);
  assert.equal(r.t, yaReal);
  assert.equal(r.corregidaPorFuente, true);
  assert.equal(N.instanteSiata('hola', AHORA).motivo, 'fecha_invalida');
  assert.equal(N.instanteSiata('-5', AHORA).motivo, 'fecha_invalida');
});

test('instanteSiata: Last-Modified anterior a la fecha de la lectura la delata', () => {
  const lm = AHORA - 3600 * 1000; // el archivo se escribio hace 1 h
  const date = (S - 120 - 18000).toString(); // pero dice ser de hace 2 min
  const r = N.leerMuestraSiata({ date, p10m: '0' }, { ahoraMs: AHORA, lastModifiedMs: lm });
  assert.equal(r.ok, false); // o queda en el futuro del archivo o resulta de hace 5 h: de las dos formas se descarta
});

test('leerMuestraSiata: valores imposibles se anulan y se cuentan, no entran como lluvia', () => {
  const date = String(S - 240 - 18000);
  const buena = N.leerMuestraSiata({ date, t: '24', h: '70', p: '852', p10m: '0.5' }, { ahoraMs: AHORA });
  assert.equal(buena.ok, true);
  assert.equal(buena.muestra.p10m, 0.5);
  const mala = N.leerMuestraSiata({ date, t: '85', h: '140', p: '0', p10m: '5000' }, { ahoraMs: AHORA });
  assert.equal(mala.ok, true);
  assert.equal(mala.muestra.p10m, null);
  assert.equal(mala.muestra.temp, null);
  assert.equal(mala.muestra.hum, null);
  assert.deepEqual(mala.rechazos.sort(), ['hum_fuera_de_rango', 'lluvia_imposible', 'presion_invalida', 'temp_fuera_de_rango']);
  assert.ok(N.leerMuestraSiata({ date, p10m: '-3' }, { ahoraMs: AHORA }).rechazos.includes('lluvia_negativa'));
  assert.equal(N.leerMuestraSiata({ date, p10m: '-999' }, { ahoraMs: AHORA }).muestra.p10m, null);
});

test('leerMuestraSiata: una lectura de hace mas de 2 h no se guarda', () => {
  const r = N.leerMuestraSiata({ date: String(S - 3 * 3600 - 18000), p10m: '0' }, { ahoraMs: AHORA });
  assert.equal(r.ok, false);
  assert.deepEqual(r.rechazos, ['fecha_vieja']);
});

// ---------------------------------------------------------------- acumulados
test('acumularRango: dos lecturas a 4 min no se cuentan doble', () => {
  const t0 = S - 3000;
  const r = N.acumularRango([[t0, 1.0], [t0 + 240, 1.0]], S - 3600, S);
  // la segunda solo aporta los 240 s nuevos: 1.0 * 240/600 = 0.4
  assert.equal(r.mm, 1.4);
  assert.equal(r.cobS, 600 + 240);
  assert.equal(r.n, 2);
});

test('acumularRango: un hueco no se interpola', () => {
  const r = N.acumularRango([[S - 3000, 2.0], [S - 600, 2.0]], S - 3600, S);
  assert.equal(r.mm, 4);
  assert.equal(r.cobS, 1200);
  assert.equal(r.cobertura, Math.round((1200 / 3600) * 1000) / 1000);
});

test('acumularRango: el borde de la ventana cuenta solo la parte de dentro', () => {
  const r = N.acumularRango([[S - 3500, 6.0]], S - 3600, S); // ventana de la lectura: S-4100 a S-3500; entran 100 s
  assert.equal(r.cobS, 100);
  assert.equal(r.mm, 1);
});

test('acumularRango: ignora lecturas sin lluvia valida y del futuro', () => {
  const r = N.acumularRango([[S - 100, null], [S + 500, 9], [S - 700, 1.2]], S - 3600, S);
  assert.equal(r.mm, 1.2);
  assert.equal(r.n, 1);
});

test('acumularRango: la lluvia medida es un minimo, no se extrapola a la ventana completa', () => {
  const lecturas = [];
  for (let i = 0; i < 96; i += 1) lecturas.push([S - i * 900, 1.0]); // una lectura cada 15 min durante 24 h
  const a = N.acumulados(lecturas, AHORA);
  assert.equal(a.h24.mm, 96);
  assert.ok(a.h24.cobertura > 0.66 && a.h24.cobertura < 0.67, `cobertura ${a.h24.cobertura}`);
});

// ---------------------------------------------------------------- modelo (Open-Meteo)
test('acumuladoModelo: 3 dias con la ventana (fin-72 h, fin] sobre la hora local de Colombia', () => {
  const fx = leer('fixtures/om_horas_ejemplo.json');
  const horas = Object.fromEntries(fx.hourly.time.map((t, i) => [t.slice(0, 13), fx.hourly.precipitation[i]]));
  // oraculo: indices del arreglo; la ultima hora completa a las 19:30 es la que termina en "2026-12-21T19:00"
  const i = fx.hourly.time.indexOf('2026-12-21T19:00');
  assert.ok(i > 72);
  let esperado = 0;
  for (let k = i - 71; k <= i; k += 1) esperado += fx.hourly.precipitation[k];
  esperado = Math.round(esperado * 100) / 100;
  const r = N.acumuladoModelo(horas, AHORA, 72);
  assert.equal(r.mm, esperado);
  assert.equal(r.cobertura, 1);
  assert.equal(r.estimada, true);
  assert.equal(N.msAHoraCol(r.hastaMs), '2026-12-21T19');
  // una hora de mas o de menos da otra cifra: la ventana tiene 72 horas exactas
  let esperado73 = 0;
  for (let k = i - 72; k <= i; k += 1) esperado73 += fx.hourly.precipitation[k];
  assert.equal(N.acumuladoModelo(horas, AHORA, 73).mm, Math.round(esperado73 * 100) / 100);
});

test('acumuladoModelo: huecos bajan la cobertura', () => {
  const horas = { '2026-12-21T19': 1, '2026-12-21T18': null, '2026-12-21T17': 2 };
  const r = N.acumuladoModelo(horas, AHORA, 4);
  assert.equal(r.mm, 3);
  assert.equal(r.cobertura, 0.5);
});

test('horaColAMs y msAHoraCol son inversas', () => {
  assert.equal(N.horaColAMs('2026-12-21T19:00'), Date.parse('2026-12-22T00:00:00Z'));
  assert.equal(N.msAHoraCol(Date.parse('2026-12-22T00:00:00Z')), '2026-12-21T19');
  assert.equal(N.diaCol(Date.parse('2026-12-22T03:00:00Z')), '2026-12-21');
  assert.equal(N.horaCorta(AHORA), '19:30');
});

// ---------------------------------------------------------------- intensidad y senales
test('intensidad: cortes de la OMM (2,5; 10; 50) y de la clasificacion tipo IDEAM', () => {
  const clase = (x) => N.intensidad(x).omm.id;
  assert.equal(clase(0), 'sin_lluvia');
  assert.equal(clase(0.2), 'debil');
  assert.equal(clase(2.4), 'debil');
  assert.equal(clase(2.5), 'moderada');
  assert.equal(clase(9.9), 'moderada');
  assert.equal(clase(10), 'fuerte');
  assert.equal(clase(49.9), 'fuerte');
  assert.equal(clase(50), 'violenta');
  const ide = (x) => N.intensidad(x).ideam.id;
  assert.deepEqual([5, 10, 15, 30, 50, 61].map(ide), ['ligera', 'ligera', 'ligera_moderada', 'moderada_fuerte', 'fuerte', 'torrencial']);
  assert.equal(N.intensidad(-1), null);
  assert.equal(N.ritmoDeP10m(1.5), 9);
});

test('umbralDe3dias sigue la curva publicada', () => {
  assert.equal(N.umbralDe3dias(0), 73);
  assert.equal(N.umbralDe3dias(50), 49);
  assert.equal(N.umbralDe3dias(100), 25);
  assert.equal(N.umbralDe3dias(150), 0);
  assert.equal(N.umbralDe3dias(500), 0);
  assert.ok(Math.abs(N.umbralDe3dias(25) - 61) < 1e-9);
});

const acum = (mm3, mm15, c3 = 0.6, c15 = 0.6) => ({ d3: { mm: mm3, cobertura: c3 }, d15: { mm: mm15, cobertura: c15 } });

test('senalAntecedente: si no alcanza la historia, lo dice y no calcula', () => {
  const r = N.senalAntecedente(acum(100, 200, 0.2, 0.05));
  assert.equal(r.nivel, 'falta_historia');
  assert.match(r.mensaje.es, /Falta historia/);
  assert.match(r.mensaje.es, /20 % medido/);
  assert.equal(N.senalAntecedente(null).nivel, 'falta_historia');
  assert.equal(N.senalAntecedente({ d3: { mm: 1, cobertura: 0.9 }, d15: null }).nivel, 'falta_historia');
});

test('senalAntecedente: niveles segun la curva y la region de 15 dias', () => {
  assert.equal(N.senalAntecedente(acum(10, 30)).nivel, 'sin_senal');
  assert.equal(N.senalAntecedente(acum(10, 69, 1, 1)).nivel, 'sin_senal');
  assert.equal(N.senalAntecedente(acum(10, 70)).nivel, 'atencion'); // region C
  assert.equal(N.senalAntecedente(acum(60, 60)).nivel, 'atencion'); // 3 dias sobre la curva: 73 - 0,4867*60 = 43,8
  assert.equal(N.senalAntecedente(acum(30, 60, 1, 1)).nivel, 'sin_senal');
  assert.equal(N.senalAntecedente(acum(20, 149.9)).nivel, 'atencion');
  assert.equal(N.senalAntecedente(acum(20, 150)).nivel, 'alta'); // region D
  // 15 dias menor que 3 dias (cobertura distinta): se toma el mayor
  assert.equal(N.senalAntecedente(acum(80, 40)).nivel, 'atencion');
});

test('senalIntensidad: solo con lectura vigente; vieja no cuenta', () => {
  const lec = (min, p10m) => ({ t: S - min * 60, p10m });
  assert.equal(N.senalIntensidad(lec(5, 2.0), AHORA).nivel, 'atencion'); // 12 mm/h: fuerte
  assert.equal(N.senalIntensidad(lec(5, 9.0), AHORA).nivel, 'alta'); // 54 mm/h: violenta
  assert.equal(N.senalIntensidad(lec(5, 0.3), AHORA).nivel, 'sin_senal'); // 1,8 mm/h
  const vieja = N.senalIntensidad(lec(45, 9.0), AHORA);
  assert.equal(vieja.nivel, 'falta_historia');
  assert.match(vieja.mensaje.es, /45 min/);
  assert.equal(N.senalIntensidad(null, AHORA).nivel, 'falta_historia');
  assert.equal(N.senalIntensidad(lec(5, null), AHORA).nivel, 'falta_historia');
});

test('evaluarPunto: el modelo se muestra pero nunca dispara senal', () => {
  const modelo = { d3: { mm: 120, cobertura: 1 }, d15: { mm: 300, cobertura: 1 } };
  const r = N.evaluarPunto({ ultima: null, acum: null, modelo, ahoraMs: AHORA });
  assert.equal(r.nivel, 'falta_historia');
  assert.equal(r.incompleta, true);
  assert.equal(r.modelo.modeloSobreUmbral, true);
  assert.match(r.modelo.mensaje.es, /no cuenta como señal/);
});

test('evaluarPunto: el nivel general es el mayor entre las reglas calculadas', () => {
  const r = N.evaluarPunto({ ultima: { t: S - 60, p10m: 2 }, acum: acum(5, 20), modelo: null, ahoraMs: AHORA });
  assert.equal(r.nivel, 'atencion');
  assert.equal(r.incompleta, false);
  const q = N.evaluarPunto({ ultima: { t: S - 60, p10m: 0 }, acum: acum(5, 20), modelo: null, ahoraMs: AHORA });
  assert.equal(q.nivel, 'sin_senal');
});

test('estadoDelDato: vigente, vieja y sin transmitir', () => {
  assert.equal(N.estadoDelDato(S - 10 * 60, AHORA).estado, 'vigente');
  assert.equal(N.estadoDelDato(S - 31 * 60, AHORA).estado, 'vieja');
  assert.equal(N.estadoDelDato(S - 25 * 3600, AHORA).estado, 'sin_transmitir');
  assert.equal(N.estadoDelDato(null, AHORA).estado, 'sin_transmitir');
});

// ---------------------------------------------------------------- palabras que no se pueden decir
function textos(x, salida = []) {
  if (typeof x === 'string') salida.push(x);
  else if (Array.isArray(x)) x.forEach((y) => textos(y, salida));
  // Las citas bibliograficas llevan el titulo original de los articulos ("alerta temprana"): no son texto nuestro.
  else if (x && typeof x === 'object') Object.entries(x).forEach(([k, y]) => k !== 'cita' && textos(y, salida));
  return salida;
}

test('ningun texto que sale del nucleo usa alerta, seguro, sin riesgo ni tranquilo', () => {
  const prohibido = /\b(alertas?|seguro|segura|seguros|sin riesgo|tranquilo|tranquila|safe|safety|alerts?|no risk|calm)\b/i;
  const muestras = [];
  for (const mm3 of [0, 20, 60, 100]) for (const mm15 of [0, 50, 100, 200]) for (const c of [0.1, 0.9]) muestras.push(N.senalAntecedente(acum(mm3, mm15, c, c)));
  for (const p of [null, 0, 0.1, 0.5, 2, 9]) for (const min of [2, 90]) muestras.push(N.senalIntensidad({ t: S - min * 60, p10m: p }, AHORA));
  muestras.push(N.contrasteModelo({ mm: 80, cobertura: 1 }, { mm: 200, cobertura: 1 }, null));
  muestras.push(N.hechosDeMovilidad({
    estaciones: [{ codigo: 1, nombre: 'Estación A', distKm: 1.2, ultima: { t: S - 300, p10m: 3 } }],
    deprimidos: [{ codigo: 394, nombre: 'Deprimido Los Músicos', ultima: null }, { codigo: 447, nombre: 'Deprimido San Juan con Ferrocarril', ultima: { t: S - 120, p10m: 5 } }],
    pronostico2h: { mm: 4 }, ahoraMs: AHORA,
  }));
  muestras.push(N.AVISO, N.CANALES, N.UMBRALES, N.evaluarPunto({ ultima: { t: S - 60, p10m: 2 }, acum: acum(60, 160), modelo: null, ahoraMs: AHORA }));
  const todos = textos(muestras);
  assert.ok(todos.length > 100);
  for (const t of todos) assert.doesNotMatch(t, prohibido, `texto prohibido: ${t}`);
});

test('la senal nunca llega al rojo: los niveles posibles son cuatro', () => {
  assert.deepEqual([...N.NIVELES], ['falta_historia', 'sin_senal', 'atencion', 'alta']);
});

test('los umbrales llevan cita, limites y estado de verificacion', () => {
  for (const u of Object.values(N.UMBRALES)) {
    assert.ok(u.cita.length > 40);
    assert.ok(u.url.startsWith('https://'));
    assert.ok(u.limites.length >= 1);
    assert.equal(typeof u.verificada, 'boolean');
  }
  assert.equal(N.UMBRALES.antecedente.verificada, false);
  assert.ok(N.UMBRALES.antecedente.limites.some((l) => /110 mm/.test(l) && /120 mm/.test(l)));
});

test('distanciaKm y cercanas', () => {
  assert.ok(Math.abs(N.distanciaKm(6.25, -75.57, 6.25, -75.56) - 1.1) < 0.05);
  const l = [{ id: 'a', lat: 6.25, lon: -75.56 }, { id: 'b', lat: 6.3, lon: -75.6 }, { id: 'c', lat: 6.251, lon: -75.571 }];
  assert.deepEqual(N.cercanas(6.25, -75.57, l, { n: 2 }).map((e) => e.id), ['c', 'a']);
  assert.deepEqual(N.cercanas(6.25, -75.57, l, { radioKm: 0.5 }).map((e) => e.id), ['c']);
});

// ---------------------------------------------------------------- movilidad y descarga
test('hechosDeMovilidad: maximo tres hechos, deprimido sin dato lo dice y no da consejos', () => {
  const r = N.hechosDeMovilidad({
    estaciones: [{ codigo: 68, nombre: 'Jardín Botánico', distKm: 2.34, ultima: { t: S - 240, p10m: 3 } }],
    deprimidos: [
      { codigo: 394, nombre: 'Deprimido Los Músicos', ultima: null },
      { codigo: 447, nombre: 'Deprimido San Juan con Ferrocarril', ultima: { t: S - 10 * 60 * 60, p10m: 1 } },
      { codigo: 446, nombre: 'Deprimido Bulerías', ultima: { t: S - 120, p10m: 4 } },
    ],
    pronostico2h: { mm: 3.2 }, ahoraMs: AHORA,
  });
  assert.equal(r.hechos.length, 3);
  assert.match(r.hechos[0].es, /Jardín Botánico, a 2,3 km/);
  assert.match(r.hechos[1].es, /no está transmitiendo/);
  assert.match(r.sinReglas.es, /No hay una fuente oficial abierta/);
  assert.ok(N.esDeprimido('Deprimido San Juan Con Av Ferrocarril - Pluviografica'));
  assert.ok(!N.esDeprimido('Jardin Botanico'));
});

test('aCSV escapa comas, comillas y saltos', () => {
  const csv = N.aCSV([{ a: 'x,y', b: 'dice "hola"', c: null }], [['a', 'A'], ['b', 'B'], ['c', 'C']]);
  assert.equal(csv, 'A,B,C\n"x,y","dice ""hola""",\n');
});

test('senalAntecedente: con huecos no dice "sin señal" si lo que falta podria cruzar el umbral', () => {
  const a = (mm3, mm15, c3, c15) => ({ d3: { mm: mm3, cobertura: c3 }, d15: { mm: mm15, cobertura: c15 } });
  assert.equal(N.senalAntecedente(a(10, 69, 0.66, 0.66)).nivel, 'falta_historia');
  assert.equal(N.senalAntecedente(a(10, 40, 0.66, 0.66)).nivel, 'sin_senal');
  // con menos de la cobertura minima siempre falta historia
  assert.equal(N.senalAntecedente(a(5, 160, 0.6, 0.3)).nivel, 'falta_historia');
  assert.equal(N.senalAntecedente({ d3: { mm: 90, cobertura: 0.2 }, d15: null }).nivel, 'falta_historia');
});
