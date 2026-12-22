// Simulacion de 20 dias con datos inventados: una corrida cada 15 minutos.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { ejecutar, resumenDiario, DEFECTOS } from '../recolector/recolectar.mjs';
import * as N from '../docs/nucleo.js';

const { diaCol } = N;
import { T0, DIAS, N_EST, DIAS_TORMENTA, crearMundo, cfgPrueba, nuevaSalida, leerJ } from './mundo.mjs';

/** Oraculo independiente: por segundo. Cada segundo cuenta una sola vez, para la lectura mas antigua que lo cubre. */
function oraculo(servidas, ahoraMs, ventanaS) {
  const fin = ahoraMs / 1000;
  const ini = fin - ventanaS;
  let mm = 0;
  let cob = 0;
  let libre = -Infinity; // primer segundo que todavia no tiene lectura
  for (const [t, p] of [...servidas.entries()].sort((a, b) => a[0] - b[0])) {
    if (p === null || t > fin) continue;
    for (let c = Math.max(t - 600, libre); c < t; c += 1) {
      const parte = Math.max(0, Math.min(c + 1, fin) - Math.max(c, ini)); // el segundo del borde cuenta partido
      mm += (p * parte) / 600;
      cob += parte;
    }
    libre = Math.max(libre, t);
  }
  return { mm: Math.round(mm * 100) / 100, cobS: Math.round(cob) };
}

let M; // mundo
let SAL; // carpeta de salida de los 20 dias
let REC; // reciente.json al final
let CORRIDAS = 0;
let OMITIDAS = 0;
let ULTIMO_AHORA;
let TIEMPO_MS;

before(async () => {
  M = crearMundo();
  SAL = nuevaSalida();
  const t0 = Date.now();
  const total = DIAS * 96;
  for (let i = 0; i < total; i += 1) {
    // el cron de GitHub se atrasa: hasta 5 min de atraso, y 4 % de las corridas no ocurre
    if (M.azar() < 0.04) {
      OMITIDAS += 1;
      continue;
    }
    M.ahoraMs = T0 + i * 900000 + Math.floor(M.azar() * 300000);
    const r = await ejecutar({ salida: SAL, fetchFn: M.fetchFn, ahoraMs: M.ahoraMs, cfg: cfgPrueba });
    assert.equal(r.ok, true);
    CORRIDAS += 1;
    ULTIMO_AHORA = M.ahoraMs;
  }
  TIEMPO_MS = Date.now() - t0;
  REC = leerJ(join(SAL, 'reciente.json'));
});

after(() => {
  rmSync(SAL, { recursive: true, force: true });
});

const punto = (id) => REC.puntos.find((p) => p.id === id);

// ---------------------------------------------------------------- escenarios
test('20 dias: se hicieron corridas y faltaron algunas, como en el cron real', () => {
  assert.ok(CORRIDAS > 1800 && CORRIDAS < 1920, `corridas ${CORRIDAS}`);
  assert.ok(OMITIDAS > 20);
});

test('acumulados: 1 h, 6 h, 24 h, 3, 7 y 15 dias coinciden con un calculo independiente en rejilla', () => {
  for (const cod of [101, 107, 108]) {
    const p = punto(`siata:${cod}`);
    for (const [k, s] of Object.entries({ h1: 3600, h6: 21600, h24: 86400, d3: 259200, d7: 604800, d15: 1296000 })) {
      const o = oraculo(M.servidas.get(cod), ULTIMO_AHORA, s);
      assert.equal(p.acum[k].mm, o.mm, `${cod} ${k}: mm`);
      assert.equal(p.acum[k].cobS, o.cobS, `${cod} ${k}: segundos cubiertos`);
    }
  }
});

test('acumulados: lo medido es un minimo y la cobertura nunca pasa de 2/3 con una lectura cada 15 min', () => {
  const p = punto('siata:101');
  assert.ok(p.acum.d15.cobertura <= 0.7, `${p.acum.d15.cobertura}`);
  assert.ok(p.acum.d15.cobertura > 0.45, `${p.acum.d15.cobertura}`);
  // con las tormentas inventadas el total verdadero es mayor que lo medido: el recolector nunca lo infla
  const verdadero = DIAS_TORMENTA.filter((d) => d >= 4).length * 12 * 2; // 12 ventanas de 10 min por tormenta, 2 mm/10 min en la estacion 101
  assert.ok(p.acum.d15.mm <= verdadero + 1e-9, `${p.acum.d15.mm} <= ${verdadero}`);
  assert.ok(p.acum.d15.mm > 0);
});

test('huecos: tres dias sin respuesta bajan la cobertura y no se rellenan', () => {
  const sana = punto('siata:101').acum.d15;
  const hueca = punto('siata:102').acum.d15;
  assert.ok(hueca.cobertura < sana.cobertura - 0.1, `${hueca.cobertura} vs ${sana.cobertura}`);
  // lo medido es exactamente lo que se sirvio, sin interpolar
  assert.equal(hueca.mm, oraculo(M.servidas.get(102), ULTIMO_AHORA, 1296000).mm);
  const dia10 = leerJ(join(SAL, 'siata', 'muestras', '2026-12-10.json'));
  assert.equal(dia10.e['102'], undefined, 'el 10 de diciembre no tiene lecturas de la 102 y no se rellena');
  assert.ok(dia10.e['101'].length > 50);
});

test('estaciones que reaparecen: el archivo congelado no suma y despues vuelve a contar', () => {
  const servidas = [...M.servidas.get(103).keys()].sort((a, b) => a - b);
  const huecoIni = T0 / 1000 + 5 * 86400;
  const huecoFin = T0 / 1000 + 12 * 86400;
  assert.ok(servidas.some((t) => t < huecoIni), 'tiene lecturas antes de congelarse');
  assert.ok(servidas.some((t) => t > huecoFin), 'tiene lecturas despues de reaparecer');
  assert.ok(!servidas.some((t) => t > huecoIni + 3 * 3600 && t < huecoFin - 3600), 'ninguna lectura congelada fue aceptada');
  const p = punto('siata:103');
  const o103 = oraculo(M.servidas.get(103), ULTIMO_AHORA, 1296000);
  assert.equal(p.acum.d15.mm, o103.mm);
  assert.equal(p.acum.d15.cobS, o103.cobS, 'si se hubiera colado una lectura congelada, sobrarian segundos cubiertos');
  assert.ok(p.acum.d15.cobertura < punto('siata:101').acum.d15.cobertura - 0.1);
  assert.equal(p.ultima.estado, 'vigente');
});

test('valores imposibles: 999 mm y 85 C no entran como medicion', () => {
  assert.ok(M.imposibles > 100);
  const lecturas = Object.values(leerJ(join(SAL, 'siata', 'muestras', `${diaCol(ULTIMO_AHORA)}.json`)).e['104']);
  assert.ok(lecturas.every((m) => m[1] === null || m[1] < 50), 'ninguna lluvia imposible');
  assert.ok(lecturas.every((m) => m[2] === null || m[2] < 45), 'ninguna temperatura imposible');
  assert.ok(lecturas.some((m) => m[1] === null), 'la lectura se guarda sin lluvia para no perder la hora');
  assert.equal(punto('siata:104').acum.d15.mm, oraculo(M.servidas.get(104), ULTIMO_AHORA, 1296000).mm);
});

test('horas mal puestas: la hora futura se rechaza y la hora ya corregida por la fuente se acepta', () => {
  const guardadas = (cod) => {
    const dir = join(SAL, 'siata', 'muestras');
    return readdirSync(dir).flatMap((f) => (leerJ(join(dir, f)).e[cod] ?? []).map((m) => m[0]));
  };
  assert.ok(M.horaMala.size > 100, 'el mundo si sirvio horas futuras');
  for (const cod of [103, 105]) {
    const g = guardadas(cod);
    assert.ok(g.length > 100);
    assert.deepEqual(g.filter((t) => !M.servidas.get(cod).has(t)), [], `la ${cod} guardo lecturas que no debia`);
  }
  assert.deepEqual(guardadas(105).filter((t) => M.horaMala.has(t)), [], 'nada del periodo con hora futura');
  const p105 = punto('siata:105');
  assert.equal(p105.acum.d15.mm, oraculo(M.servidas.get(105), ULTIMO_AHORA, 1296000).mm);
  const p106 = punto('siata:106');
  assert.equal(p106.ultima.estado, 'vigente');
  assert.equal(p106.acum.d15.mm, oraculo(M.servidas.get(106), ULTIMO_AHORA, 1296000).mm);
  // y ninguna lectura quedo en el futuro
  const hoy = leerJ(join(SAL, 'siata', 'muestras', `${diaCol(ULTIMO_AHORA)}.json`));
  for (const ls of Object.values(hoy.e)) assert.ok(ls.every((m) => m[0] <= ULTIMO_AHORA / 1000 + 600));
});

test('compactacion: los dias crudos de mas de 16 dias pasan a resumen diario correcto', () => {
  const dir = join(SAL, 'siata', 'muestras');
  const dias = readdirSync(dir).map((f) => f.replace('.json', '')).sort();
  assert.ok(dias.length <= 17 && dias.length >= 16, `${dias.length} dias crudos`);
  const diario = leerJ(join(SAL, 'siata', 'diario', '2026.json'));
  const d = diario.e['107']['2026-12-02']; // dia de tormenta (indice 1)
  const dia2Ini = T0 / 1000 + 1 * 86400;
  const o = oraculo(new Map([...M.servidas.get(107)].filter(([t]) => t > dia2Ini && t <= dia2Ini + 86400)), (dia2Ini + 86400) * 1000, 86400);
  assert.equal(d[0], o.mm);
  assert.ok(d[0] > 0);
  assert.equal(diario.columnas.length, 5);
});

test('modelo: Open-Meteo queda como estimado, con 15 dias de horas y sin disparar senales', () => {
  const om = REC.puntos.filter((p) => p.fuente === 'modelo');
  assert.equal(om.length, 15);
  for (const p of om) {
    assert.equal(p.estimada, true);
    assert.equal(p.acum.d15.cobertura, 1);
    assert.equal(p.senal.nivel, 'falta_historia');
    // las 6 horas que siguen estan todas, en orden y con dato
    assert.ok(p.pron.length >= 6);
    assert.notEqual(N.sumaHorasFuturas(p.pron, REC.generadoMs, 6), null);
    assert.equal(p.celda.length, 2);
  }
  // 15 dias terminados el dia 20 incluyen las tormentas de los dias 9, 14 y 18: 3 x 6,4 mm
  assert.ok(om[0].acum.d15.mm >= 19.2 - 1e-6, `${om[0].acum.d15.mm}`);
});

test('senales: con estas lluvias no se llega a las regiones del estudio y el recolector lo dice sin exagerar', () => {
  const s = punto('siata:101').senal;
  assert.ok(['sin_senal', 'falta_historia', 'atencion'].includes(s.nivel));
  assert.ok(s.reglas.antecedente === 'falta_historia' || s.reglas.antecedente === 'sin_senal');
  assert.equal(typeof s.incompleta, 'boolean');
  assert.ok(!JSON.stringify(REC).match(/\b(alerta|alertas|seguro|sin riesgo|tranquilo)\b/i));
});

test('ideam: queda el sensor con 144 registros por dia y no se suman dos sensores', () => {
  const i = leerJ(join(SAL, 'ideam', '2026-12.json'));
  const dia = Object.values(i.dias).at(-1);
  assert.deepEqual(dia['0027015330'], [0, 144, '0240']);
  assert.equal(i.licencia.includes('CC BY-SA'), true);
});

test('estado: guarda la ultima corrida, sin errores internos', () => {
  const e = leerJ(join(SAL, 'estado.json'));
  assert.equal(e.siata.guardar, true);
  assert.equal(e.modelo.ok, true);
  assert.ok(!JSON.stringify(e).includes('error_interno'));
});

// ---------------------------------------------------------------- tamano y tope
test('tamano: se mide lo simulado, se escala a 46 estaciones y a un anio, y el tope se cumple', (t) => {
  const peso = (ruta) => (existsSync(ruta) ? Buffer.byteLength(readFileSync(ruta)) : 0);
  const dirMu = join(SAL, 'siata', 'muestras');
  const crudoBytes = readdirSync(dirMu).reduce((s, f) => s + peso(join(dirMu, f)), 0);
  const crudoPorEstDia = crudoBytes / (readdirSync(dirMu).length * N_EST);
  const diarioBytes = peso(join(SAL, 'siata', 'diario', '2026.json'));
  const diasDiario = DIAS - readdirSync(dirMu).length + 1;
  const diarioPorEstDia = diarioBytes / (Math.max(1, diasDiario) * N_EST);
  const E = 46; // estaciones que transmiten hoy (barrido del 21-dic-2026)
  const estimado = {
    muestras_crudas_16_dias: Math.round(crudoPorEstDia * E * 16),
    resumen_diario_un_anio: Math.round(diarioPorEstDia * E * 365),
    modelo_horas: peso(join(SAL, 'om', 'horas.json')),
    ideam_un_anio: peso(join(SAL, 'ideam', '2026-12.json')) * 12,
    catalogo: Math.round((peso(join(SAL, 'siata', 'catalogo.json')) / N_EST) * 62),
    reciente: Math.round(peso(join(SAL, 'reciente.json')) * ((E + 15) / (N_EST + 15))),
  };
  const arbol = Object.values(estimado).reduce((a, b) => a + b, 0);
  // historia de git: cada corrida sube el dia de hoy, reciente.json y estado.json; con compresion
  const hoy = readFileSync(join(dirMu, `${diaCol(ULTIMO_AHORA)}.json`));
  const porCorrida = Math.round((gzipSync(readFileSync(join(SAL, 'reciente.json'))).length + gzipSync(hoy).length * (E / N_EST)) * 1);
  // publicar.sh deja la rama "datos" con un solo commit; la segunda cifra es lo que pesaria sin eso
  const sinAplastar = Math.round(porCorrida * 96 * 365);
  const resumen = { corridas_simuladas: CORRIDAS, segundos: Math.round(TIEMPO_MS / 1000), arbol_un_anio_bytes: arbol, ...estimado, rama_datos_un_commit_bytes_sin_comprimir: arbol, si_no_se_aplastara_un_anio_bytes: sinAplastar };
  t.diagnostic(JSON.stringify(resumen));
  console.log(`# TAMANO ${JSON.stringify(resumen)}`);
  assert.ok(arbol < 40 * 1024 * 1024, `arbol de un anio ${arbol}`);
  assert.ok(arbol * 5 < DEFECTOS.topeBytes, 'el tope deja al menos cinco veces de holgura');
});

test('resumenDiario: mm, minutos cubiertos, temperaturas y cantidad', () => {
  const ini = Date.parse('2026-12-05T05:00:00Z') / 1000;
  const r = resumenDiario([[ini + 3600, 1, 20, 70], [ini + 7200, 0.5, 25, 70], [ini + 9000, null, 22, 70]], '2026-12-05');
  assert.deepEqual(r, [1.5, 20, 20, 25, 3]);
});
