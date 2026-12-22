// Corridas sueltas con fallas inventadas: fuente caida, HTML, dos a la vez, archivo roto y tope.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, rmSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { avisos, ejecutar, tamanoDir, fusionarDia, fusionarModelo, fusionarLecturas, aplicarTope } from '../recolector/recolectar.mjs';
import { diaCol, valleDeArchivo } from '../docs/nucleo.js';
import { T0, N_EST, crearMundo, cfgPrueba, nuevaSalida, leerJ } from './mundo.mjs';

// ---------------------------------------------------------------- una corrida con fallas
async function copiaYCorre(mundoCambios, extra = {}, mundoAntes = () => {}) {
  const dir = nuevaSalida();
  const m = crearMundo(11);
  m.ahoraMs = T0 + 3 * 86400000 + 15 * 3600000; // 15:00 en Colombia
  mundoAntes(m);
  // primero una corrida sana para tener datos previos
  await ejecutar({ salida: dir, fetchFn: m.fetchFn, ahoraMs: m.ahoraMs, cfg: cfgPrueba });
  const antes = leerJ(join(dir, 'siata', 'muestras', `${diaCol(m.ahoraMs)}.json`));
  m.ahoraMs += 3600000 + 900000; // una hora despues: toca modelo otra vez
  mundoCambios(m);
  const r = await ejecutar({ salida: dir, fetchFn: m.fetchFn, ahoraMs: m.ahoraMs, cfg: cfgPrueba, ...extra });
  return { dir, m, r, antes };
}

test('fuente caida: SIATA responde 503 y las otras fuentes siguen; no se borra nada', async () => {
  const { dir, r, antes } = await copiaYCorre((m) => m.caida.add('siata'));
  assert.equal(r.ok, true);
  assert.equal(r.estado.siata.ok, false);
  assert.match(r.estado.siata.motivo, /catalogo_http_503/);
  assert.equal(r.estado.modelo.ok, true);
  assert.deepEqual(leerJ(join(dir, 'siata', 'muestras', `${diaCol(T0 + 3 * 86400000 + 15 * 3600000)}.json`)), antes);
  assert.ok(existsSync(join(dir, 'reciente.json')));
  rmSync(dir, { recursive: true, force: true });
});

test('modelo caido por horas: reciente.json dice cuando se leyo y la pagina no lo usa como actual', async () => {
  const { dir, m, r } = await copiaYCorre((x) => { x.ahoraMs += 9 * 3600000; x.caida.add('om'); });
  assert.equal(r.estado.modelo.ok, false);
  const rec = leerJ(join(dir, 'reciente.json'));
  assert.equal(rec.generadoMs, m.ahoraMs);
  assert.ok(m.ahoraMs - rec.fuentes.modelo.leidoMs > 10 * 3600000 - 1, `${rec.fuentes.modelo.leidoMs}`);
  assert.equal(valleDeArchivo(rec, m.ahoraMs), null);
  rmSync(dir, { recursive: true, force: true });
});

test('modelo al dia: la pagina puede usar el archivo, con la celda de cada punto', async () => {
  const { dir, m } = await copiaYCorre(() => {});
  const v = valleDeArchivo(leerJ(join(dir, 'reciente.json')), m.ahoraMs + 5 * 60000);
  assert.equal(v.puntos.length, 15);
  assert.ok(new Set(v.puntos.map((p) => p.celda.join())).size < 15);
  assert.ok(m.peticiones.filter((u) => u.includes('open-meteo')).every((u) => u.includes('cell_selection=nearest')));
  rmSync(dir, { recursive: true, force: true });
});

test('fuente caida: Open-Meteo con la red cortada conserva las horas anteriores', async () => {
  const { dir, r } = await copiaYCorre((m) => {
    m.caida.add('om');
    m.caida.add('om:red');
  });
  assert.equal(r.estado.modelo.ok, false);
  assert.equal(r.estado.modelo.motivo, 'red');
  assert.equal(r.estado.siata.ok, true);
  const om = leerJ(join(dir, 'om', 'horas.json'));
  assert.equal(Object.keys(om.pts).length, 15);
  assert.ok(Object.keys(om.h['om:bello']).length > 300);
  assert.ok(leerJ(join(dir, 'estado.json')).modelo.ultimoOkMs > 0);
  rmSync(dir, { recursive: true, force: true });
});

test('fuente caida: IDEAM tarda o falla y no afecta a las demas', async () => {
  const { dir, r } = await copiaYCorre((m) => m.caida.add('ideam'), {}, (m) => m.caida.add('ideam'));
  assert.equal(r.estado.ideam.ok, false);
  assert.equal(r.estado.siata.ok, true);
  assert.equal(r.estado.modelo.ok, true);
  rmSync(dir, { recursive: true, force: true });
});

test('respuesta HTML con codigo 200: se reconoce, se cuenta y no se guarda como dato', async () => {
  const a = await copiaYCorre((m) => m.html.add('catalogo'));
  assert.equal(a.r.estado.siata.ok, false);
  assert.equal(a.r.estado.siata.motivo, 'catalogo_html');
  rmSync(a.dir, { recursive: true, force: true });
  const b = await copiaYCorre((m) => m.html.add('om'));
  assert.equal(b.r.estado.modelo.motivo, 'html');
  assert.equal(b.r.estado.modelo.ok, false);
  rmSync(b.dir, { recursive: true, force: true });
  const c = await copiaYCorre((m) => m.html.add('siata'));
  // las estaciones devuelven HTML, el catalogo no: ninguna lectura nueva y se avisa
  assert.equal(c.r.estado.siata.ok, false);
  assert.equal(c.r.estado.siata.rechazos.estacion_html, N_EST);
  assert.deepEqual(leerJ(join(c.dir, 'siata', 'muestras', `${diaCol(T0 + 3 * 86400000 + 15 * 3600000)}.json`)), c.antes);
  rmSync(c.dir, { recursive: true, force: true });
});

test('SIATA apagado por defecto: sin el interruptor no se pide ni se guarda nada de SIATA', async () => {
  const dir = nuevaSalida();
  const m = crearMundo(3);
  m.ahoraMs = T0 + 86400000;
  const r = await ejecutar({ salida: dir, fetchFn: m.fetchFn, ahoraMs: m.ahoraMs, cfg: { esperaMs: 0 } });
  assert.equal(r.ok, true);
  assert.equal(r.estado.siata.omitida, true);
  assert.ok(!m.peticiones.some((u) => u.includes('siata.gov.co')));
  assert.ok(!existsSync(join(dir, 'siata')));
  assert.ok(existsSync(join(dir, 'om', 'horas.json')));
  const rec = leerJ(join(dir, 'reciente.json'));
  assert.equal(rec.fuentes.siata.guardar, false);
  assert.ok(rec.puntos.every((p) => p.fuente === 'modelo'));
  rmSync(dir, { recursive: true, force: true });
});

test('SIATA apagado: la peticion a Open-Meteo y a IDEAM lleva un User-Agent generico y sin datos personales', async () => {
  const visto = [];
  const dir = nuevaSalida();
  const m = crearMundo(5);
  m.ahoraMs = T0 + 86400000 + 15 * 3600000;
  const base = m.fetchFn;
  await ejecutar({ salida: dir, ahoraMs: m.ahoraMs, cfg: { esperaMs: 0 }, fetchFn: (u, o) => { visto.push(o?.headers?.['User-Agent']); return base(u, o); } });
  assert.ok(visto.length >= 2);
  for (const ua of visto) assert.match(ua, /^palo-de-agua-recolector\/1\.0 \(datos abiertos/);
  rmSync(dir, { recursive: true, force: true });
});

// ---------------------------------------------------------------- dos corridas a la vez
test('dos corridas a la vez: la segunda espera su turno y no pisa los archivos', async () => {
  const dir = nuevaSalida();
  const m = crearMundo(13);
  m.ahoraMs = T0 + 4 * 86400000 + 14 * 3600000;
  const [a, b] = await Promise.all([
    ejecutar({ salida: dir, fetchFn: m.fetchFn, ahoraMs: m.ahoraMs, cfg: cfgPrueba }),
    ejecutar({ salida: dir, fetchFn: m.fetchFn, ahoraMs: m.ahoraMs, cfg: cfgPrueba }),
  ]);
  const resultados = [a, b].map((r) => (r.ok ? 'ok' : r.motivo)).sort();
  assert.deepEqual(resultados, ['ok', 'otra_corrida_activa']);
  const arch = leerJ(join(dir, 'siata', 'muestras', `${diaCol(m.ahoraMs)}.json`));
  assert.equal(Object.keys(arch.e).length, N_EST);
  // y liberado el candado, otra corrida puede seguir
  const c = await ejecutar({ salida: dir, fetchFn: m.fetchFn, ahoraMs: m.ahoraMs + 900000, cfg: cfgPrueba });
  assert.equal(c.ok, true);
  rmSync(dir, { recursive: true, force: true });
});

test('dos corridas a la vez: fusionar en cualquier orden da exactamente lo mismo', () => {
  const A = { dia: '2026-12-05', e: { 101: [[100, 0.2, 22, 70], [400, null, 22, 70]], 102: [[100, 1, 20, 80]] } };
  const B = { dia: '2026-12-05', e: { 101: [[400, 0.7, 23, 71], [700, 0, 22, 70]], 103: [[250, 0, 25, 60]] } };
  const ab = JSON.stringify(fusionarDia(A, B));
  const ba = JSON.stringify(fusionarDia(B, A));
  assert.equal(ab, ba);
  assert.equal(JSON.stringify(fusionarDia(fusionarDia(A, B), B)), ab); // idempotente
  assert.deepEqual(fusionarDia(A, B).e[101].map((m) => m[0]), [100, 400, 700]);
  assert.equal(fusionarDia(A, B).e[101][1][1], 0.7); // gana la lectura con lluvia valida sobre la que quedo en null
  assert.equal(JSON.stringify(fusionarLecturas([[1, 0, 1, 1]], [[1, 0, 2, 2]])), JSON.stringify(fusionarLecturas([[1, 0, 2, 2]], [[1, 0, 1, 1]])));
  const X = { generadoMs: 100, pts: { a: { nombre: 'a' } }, h: { a: { '2026-12-05T01': 1, '2026-12-05T02': 2 } } };
  const Y = { generadoMs: 200, pts: { a: { nombre: 'a' }, b: { nombre: 'b' } }, h: { a: { '2026-12-05T02': 2.5, '2026-12-05T03': 3 }, b: { '2026-12-05T01': 9 } } };
  assert.equal(JSON.stringify(fusionarModelo(X, Y)), JSON.stringify(fusionarModelo(Y, X)));
  assert.equal(fusionarModelo(X, Y).h.a['2026-12-05T02'], 2.5); // gana el dato mas nuevo
  assert.equal(fusionarModelo(X, Y).h.a['2026-12-05T01'], 1); // y no se pierde la hora que solo tenia el viejo
});

test('repetir una corrida con la misma hora deja los mismos archivos', async () => {
  const dir = nuevaSalida();
  const m = crearMundo(17);
  m.ahoraMs = T0 + 6 * 86400000 + 16 * 3600000;
  await ejecutar({ salida: dir, fetchFn: m.fetchFn, ahoraMs: m.ahoraMs, cfg: cfgPrueba });
  const f = join(dir, 'siata', 'muestras', `${diaCol(m.ahoraMs)}.json`);
  const una = readFileSync(f, 'utf8');
  const rec1 = readFileSync(join(dir, 'reciente.json'), 'utf8');
  const r2 = await ejecutar({ salida: dir, fetchFn: m.fetchFn, ahoraMs: m.ahoraMs, cfg: cfgPrueba });
  assert.equal(readFileSync(f, 'utf8'), una);
  assert.equal(readFileSync(join(dir, 'reciente.json'), 'utf8'), rec1);
  assert.equal(r2.estado.siata.rechazos.repetida, N_EST - 1); // la 103 esta congelada y se rechaza por vieja
  rmSync(dir, { recursive: true, force: true });
});

test('un archivo dañado en disco no detiene la corrida', async () => {
  const dir = nuevaSalida();
  const m = crearMundo(19);
  m.ahoraMs = T0 + 6 * 86400000 + 16 * 3600000;
  await ejecutar({ salida: dir, fetchFn: m.fetchFn, ahoraMs: m.ahoraMs, cfg: cfgPrueba });
  writeFileSync(join(dir, 'om', 'horas.json'), '{"roto":');
  writeFileSync(join(dir, 'estado.json'), '');
  m.ahoraMs += 3 * 3600000;
  const r = await ejecutar({ salida: dir, fetchFn: m.fetchFn, ahoraMs: m.ahoraMs, cfg: cfgPrueba });
  assert.equal(r.ok, true);
  assert.equal(leerJ(join(dir, 'om', 'horas.json')).pts['om:bello'].nombre, 'Bello');
  rmSync(dir, { recursive: true, force: true });
});

test('tope: al pasarse del limite borra primero lo mas viejo y nunca reciente ni estado', async () => {
  const dir = nuevaSalida();
  const m = crearMundo(23);
  for (let i = 0; i < 40; i += 1) {
    m.ahoraMs = T0 + 2 * 86400000 + i * 3600000 * 6;
    await ejecutar({ salida: dir, fetchFn: m.fetchFn, ahoraMs: m.ahoraMs, cfg: cfgPrueba });
  }
  // Lo borrable es lo que esta en diario, muestras e ideam; el resto es el piso que nunca se toca.
  const pesos = (sub) => (existsSync(join(dir, sub)) ? tamanoDir(join(dir, sub)) : 0);
  const borrable = () => pesos('siata/diario') + pesos('siata/muestras') + pesos('ideam');
  const piso = tamanoDir(dir) - borrable();
  assert.ok(borrable() > 0);

  // un tope por debajo del piso: no borra nada y lo dice
  const antes = borrable();
  const imposible = aplicarTope(dir, piso - 1);
  assert.equal(imposible.excedido, true);
  assert.equal(imposible.borrados.length, 0);
  assert.equal(borrable(), antes);

  // dentro de una corrida: tope = piso + 60 % de lo borrable
  m.ahoraMs += 3600000 * 6;
  const tope = piso + Math.round(borrable() * 0.6);
  const r = await ejecutar({ salida: dir, fetchFn: m.fetchFn, ahoraMs: m.ahoraMs, cfg: { ...cfgPrueba, topeBytes: tope } });
  assert.ok(r.estado.tope.borrados > 0);
  assert.equal(r.estado.tope.excedido, false);
  assert.ok(r.estado.tope.bytes <= tope, `${r.estado.tope.bytes} <= ${tope}`);
  assert.ok(existsSync(join(dir, 'reciente.json')) && existsSync(join(dir, 'estado.json')) && existsSync(join(dir, 'om', 'horas.json')));

  // orden: primero el diario (mes por mes), luego ideam, luego el dia crudo mas viejo
  mkdirSync(join(dir, 'siata', 'diario'), { recursive: true });
  writeFileSync(join(dir, 'siata', 'diario', '2026.json'), JSON.stringify({ version: 1, e: { 101: { '2026-10-01': [1, 1, 1, 1, 1], '2026-11-01': [2, 2, 2, 2, 2] } } }));
  const unPoco = aplicarTope(dir, tamanoDir(dir) - 1);
  assert.equal(unPoco.excedido, false);
  assert.deepEqual(Object.keys(leerJ(join(dir, 'siata', 'diario', '2026.json')).e[101]), ['2026-11-01'], 'sale solo el mes mas viejo');
  const dirMu = join(dir, 'siata', 'muestras');
  const dias = readdirSync(dirMu).sort();
  const sinDiarioNiIdeam = tamanoDir(dir) - pesos('siata/diario') - pesos('ideam');
  const justo = aplicarTope(dir, sinDiarioNiIdeam - 1);
  assert.equal(justo.excedido, false);
  assert.deepEqual(readdirSync(dirMu).sort(), dias.slice(1), 'sale solo el dia crudo mas viejo');
  rmSync(dir, { recursive: true, force: true });
});


test('SIATA apagado despues de haber estado encendido: no se publica ninguna lectura vieja', async () => {
  const dir = nuevaSalida();
  const m = crearMundo(29);
  m.ahoraMs = T0 + 3 * 86400000 + 15 * 3600000;
  await ejecutar({ salida: dir, fetchFn: m.fetchFn, ahoraMs: m.ahoraMs, cfg: cfgPrueba });
  await ejecutar({ salida: dir, fetchFn: m.fetchFn, ahoraMs: m.ahoraMs + 900000, cfg: { esperaMs: 0 } });
  assert.ok(leerJ(join(dir, 'reciente.json')).puntos.every((p) => p.fuente === 'modelo'));
  rmSync(dir, { recursive: true, force: true });
});

test('avisos: con modelo y rayos caídos la corrida queda en rojo; con uno solo, en aviso', () => {
  const ok = { ok: true };
  const mal = { ok: false, motivo: 'red' };
  const apagada = { ok: false, omitida: true };
  assert.deepEqual(avisos({ siata: apagada, modelo: ok, ideam: ok, rayos: ok }), { caidas: [], codigo: 0 });
  assert.deepEqual(avisos({ siata: apagada, modelo: mal, ideam: ok, rayos: ok }), { caidas: [{ nombre: 'modelo', motivo: 'red' }], codigo: 0 });
  assert.equal(avisos({ siata: apagada, modelo: ok, ideam: mal, rayos: mal }).codigo, 0);
  assert.equal(avisos({ siata: apagada, modelo: mal, ideam: ok, rayos: mal }).codigo, 3);
  assert.equal(avisos({ siata: apagada, modelo: mal, ideam: ok }).codigo, 3, 'con los rayos apagados el modelo es lo único que queda');
});
