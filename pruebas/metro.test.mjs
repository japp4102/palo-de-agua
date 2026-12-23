import test from 'node:test'; import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs';
import { BUS, carril, cierraArvi, crearMetro, festivos, horarioEspecial, mediaCalzada } from '../docs/metro.js';
import { textosDe } from '../docs/escena/idioma.js'; import * as N from '../docs/nucleo.js';
import { BYTES, mediaDe, tramoDe } from '../docs/escena/calle.js'; import { aX, aZ } from '../docs/escena/geo.js';
const M = crearMetro(JSON.parse(readFileSync(new URL('../docs/geo/metro.json', import.meta.url))));
const t = (s) => Date.parse(`${s}-05:00`); const L = (id) => M.lineas.findIndex((l) => l.id === id);
const cuenta = (ms, id) => M.vehiculos(ms).filter((v) => v.l === L(id)).length;
test('festivos', () => { const f = festivos(2027); assert.ok(['2027-01-01', '2027-01-11', '2027-03-25', '2027-03-26', '2027-07-12', '2027-12-25'].every((x) => f.has(x))); assert.ok(!f.has('2027-07-13')); assert.ok(festivos(2026).has('2026-12-08')); });
test('de madrugada no hay nada en ruta', () => assert.equal(M.vehiculos(t('2026-12-22T03:00:00')).length, 0));
test('un martes a las 7 hay trenes en las dos direcciones y cabinas en los cables', () => {
  const v = M.vehiculos(t('2026-12-22T07:00:00')); console.log(Object.fromEntries(M.lineas.map((l, i) => [l.id, v.filter((x) => x.l === i).length])));
  assert.ok(cuenta(t('2026-12-22T07:00:00'), 'A') > 18); assert.ok(cuenta(t('2026-12-22T07:00:00'), 'K') > 25);
  assert.equal(cuenta(t('2026-12-23T07:00:00'), 'L'), 0, 'el cable a Arví abre a las 9');
});
test('domingo y festivo usan otro horario', () => { assert.ok(cuenta(t('2026-12-20T07:00:00'), 'A') < cuenta(t('2026-12-22T07:00:00'), 'A')); assert.equal(cuenta(t('2026-12-25T07:00:00'), 'A'), cuenta(t('2026-12-20T07:00:00'), 'A')); });
test('ningún vehículo salta: en 1 s no recorre más de 30 m', () => {
  for (const h of ['06:59:00', '12:30:00', '18:10:00', '22:59:30']) for (let s = 0; s < 40; s += 1) {
    const a = new Map(M.vehiculos(t(`2026-12-22T${h}`) + s * 1000).map((v) => [v.clave, v]));
    for (const v of M.vehiculos(t(`2026-12-22T${h}`) + s * 1000 + 1000)) { const q = a.get(v.clave); if (q) { const d = v.m - q.m; assert.ok(d >= -0.01 && d < 31, `${M.lineas[v.l].id} ${d.toFixed(1)}`); } }
  }
});
test('las horas del sitio del Metro coinciden (último tren entre semana, margen 3,5 min: el horario es de 2025 y el sitio de 2026)', () => {
  const casos = [['La Estrella', 'A', 'Niquía', '22:44'], ['Envigado', 'A', 'Niquía', '22:49'], ['Industriales', 'A', 'Niquía', '22:59'], ['Hospital', 'A', 'Niquía', '23:08'], ['Bello', 'A', 'Niquía', '23:20'], ['Acevedo', 'A', 'La Estrella', '22:48'], ['San Antonio', 'A', 'La Estrella', '23:00'], ['Itagüí', 'A', 'La Estrella', '23:16'], ['San Javier', 'B', 'San Antonio', '22:48'], ['Cisneros', 'B', 'San Antonio', '22:57'], ['Santa Lucía', 'B', 'San Javier', '23:12']];
  for (const [e, l, hacia, hora] of casos) {
    let ult = null; let x = t('2026-12-22T21:30:00');
    for (let i = 0; i < 90; i += 1) { const p = M.proximos(e, x, [L(l)]).find((q) => q.hacia === hacia); if (!p || p.ms > t('2026-12-23T03:00:00')) break; ult = p.ms; x = p.ms + 2000; }
    const dif = (ult - t(`2026-12-22T${hora}:00`)) / 60000; console.log(e, l, hacia, hora, dif.toFixed(1)); assert.ok(Math.abs(dif) <= 3.5, `${e} ${l}: ${dif}`);
  }
});
test('el tranvía tarda 14 min entre Alejandro Echavarría y San José, como dice el sitio', () => {
  const x = t('2026-12-22T10:00:00'); const a = M.proximos('Alejandro Echavarría', x, [L('T')]).find((q) => q.hacia === 'San Antonio').ms;
  let b = a + 5 * 60e3; const pasa = []; for (let i = 0; i < 4; i += 1) { const p = M.proximos('San José', b, [L('T')]).find((q) => q.hacia === 'San Antonio'); pasa.push((p.ms - a) / 60e3); b = p.ms + 2000; }
  assert.ok(pasa.some((m) => Math.abs(m - 14) < 1), pasa.join(' '));
});
test('después del cierre dice la primera salida del otro día', () => { const p = M.proximos('Envigado', t('2026-12-23T00:30:00'), [L('A')]); assert.equal(p.length, 2); assert.ok(p[0].seg > 3 * 3600 && p[0].seg < 5 * 3600); });
test('posición sobre el trazo', () => { const k = M.trazos.findIndex(() => true); const p = M.en(k, 0); assert.equal(p.i, 0); const f = M.en(k, 1e9); assert.equal(f.u, 1); });
test('los trenes del mismo sentido nunca quedan a menos de 150 m', () => {
  let peor = 1e9; let donde = '';
  for (const dia of ['22', '19', '20']) for (let x = t(`2026-12-${dia}T04:30:00`); x < t(`2026-12-${dia}T23:10:00`); x += 40e3) {
    const g = new Map();
    for (const v of M.vehiculos(x)) if (['A', 'B', 'T'].includes(M.lineas[v.l].id)) g.set(v.trazo, [...(g.get(v.trazo) ?? []), v.m]);
    for (const [k, m] of g) { m.sort((a, b) => a - b); for (let i = 1; i < m.length; i += 1) if (m[i] - m[i - 1] < peor) { peor = m[i] - m[i - 1]; donde = `${dia} ${new Date(x).toISOString()} trazo ${k} m ${Math.round(m[i])}`; } }
  }
  console.log('separación mínima', Math.round(peor), donde); assert.ok(peor >= 150, `${peor} ${donde}`);
});
test('dos estaciones que se llaman igual y quedan lejos no se juntan', () => {
  const prado = M.sitios.filter((s) => s.nombre === 'Prado');
  assert.equal(prado.length, 2); assert.equal(new Set(prado.map((s) => s.rotulo)).size, 2);
  const deA = prado.find((s) => s.lineas.has(L('A'))); const bus = prado.find((s) => s !== deA); const x = t('2026-12-22T07:50:00');
  assert.ok(M.proximos(deA, x).every((q) => M.lineas[q.l].modo !== 'bus')); assert.ok(M.proximos(bus, x).length && M.proximos(bus, x).every((q) => q.l !== L('A')));
  assert.equal(M.sitios.filter((s) => s.nombre === 'San Antonio').length, 1, 'San Antonio sí junta sus andenes');
  assert.ok(M.estaciones.every((e) => e.sitio.nombre === e.nombre));
});
test('un recorrido parcial no tapa el siguiente tren que llega al final', () => {
  const p = M.proximos('Envigado', t('2026-12-22T07:50:00'), [L('A')]);
  assert.deepEqual(p.map((q) => q.hacia).sort(), ['La Estrella', 'Madera', 'Niquía']);
  assert.equal(p.find((q) => q.hacia === 'Madera').parcial, true); assert.equal(p.find((q) => q.hacia === 'Niquía').parcial, false);
});
test('se sabe si la hora es la del archivo (cabecera) o calculada', () => {
  const x = t('2026-12-22T07:50:00');
  assert.ok(M.proximos('Niquía', x, [L('A')]).every((q) => q.cabecera)); assert.ok(M.proximos('Poblado', x, [L('A')]).every((q) => !q.cabecera));
});
test('el Cable Arví no da salidas ni cabinas un martes entre semana, y sí los demás días', () => {
  assert.equal(cuenta(t('2026-12-22T11:00:00'), 'L'), 0); assert.ok(cuenta(t('2026-12-23T11:00:00'), 'L') > 0);
  const m = M.proximos('Arví', t('2026-12-22T08:00:00')); assert.ok(m.every((q) => q.ms > t('2026-12-23T08:00:00') - 1000), 'la próxima es del miércoles');
  assert.ok(M.proximos('Arví', t('2026-12-23T08:00:00'))[0].ms < t('2026-12-23T09:30:00'));
});
test('días con horario especial', () => { assert.ok(horarioEspecial(t('2026-12-24T10:00:00'))); assert.ok(horarioEspecial(t('2027-01-01T00:10:00'))); assert.ok(!horarioEspecial(t('2026-12-22T23:59:00'))); });
test('el rótulo del mapa dice que es horario programado, con la hora y en los dos idiomas', () => {
  const sale = [{ hacia: 'La Estrella', ms: t('2026-12-22T07:56:00') }, { hacia: 'Niquía', ms: t('2026-12-22T19:58:00') }];
  assert.equal(textosDe('es').metro('San Antonio', sale), 'San Antonio  ·  programado: La Estrella 07:56  ·  Niquía 19:58');
  assert.equal(textosDe('en').metro('San Antonio', sale), 'San Antonio  ·  scheduled: La Estrella 07:56  ·  Niquía 19:58');
  assert.equal(textosDe('es').metro('Poblado', []), 'Poblado');
});
test('buscar una estación del Metro por su nombre', () => {
  const b = (q) => { const r = N.buscarEstacionMetro(q, M.sitios); return r.pidio ? r.sitios.map((s) => s.nombre) : null; };
  for (const q of ['estación poblado', 'Estacion El Poblado', 'metro Poblado', 'estación del metro poblado', 'parada poblado']) assert.deepEqual(b(q), ['Poblado'], q);
  assert.equal(b('estación prado').length, 2); assert.equal(b('poblado'), null); assert.equal(b('metro'), null); assert.equal(b('San Pedro Medellín'), null); assert.equal(b('poblado medellin'), null); assert.deepEqual(b('poblado metro medellin'), ['Poblado']); assert.deepEqual(b('estación Molino'), []);
});
test('cierraArvi: martes entre semana sí; martes festivo y los demás días, no', () => {
  assert.ok(cierraArvi(t('2026-12-22T00:05:00'))); assert.ok(cierraArvi(t('2026-12-22T23:55:00'))); assert.ok(!cierraArvi(t('2026-12-23T00:05:00'))); assert.ok(!cierraArvi(t('2026-12-08T10:00:00')), '8 de diciembre es festivo');
});

// Los buses contra las calles que de verdad se dibujan: docs/geo/vias (x0 z0 x1 z1 sobre toda la caja, y la clase).
const ANCHO = 0.72 * 110600; const ALTO = 0.63 * 111200; // caja de CAJA en metros
const buses = M.trazos.map((p, k) => ({ p, linea: M.lineas[Math.floor(k / 2)] })).filter((q) => q.linea.modo === 'bus');
const aMetros = (q) => [(q.lon + 75.92) * 110600, (6.62 - q.lat) * 111200];
const cuadros = new Map();
function cuadro(x, z) {
  const clave = `${z}_${x}`;
  if (!cuadros.has(clave)) {
    const r = [];
    try {
      const b = readFileSync(new URL(`../docs/geo/vias/${clave}.bin`, import.meta.url));
      const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
      for (let i = 0; i + BYTES <= b.length; i += BYTES) { const t = tramoDe(d, i); r.push([(t.ax - aX(-75.92)) * 1000, (t.az - aZ(6.62)) * 1000, (t.bx - aX(-75.92)) * 1000, (t.bz - aZ(6.62)) * 1000, mediaDe(t.clase, t.ancho).calzada]); }
    } catch { /* cuadro sin calles */ }
    cuadros.set(clave, r);
  }
  return cuadros.get(clave);
}
/** Cuánto se sale el punto de la calzada más favorable, en metros (0 o menos: está adentro). */
function fuera([x, z]) {
  let m = 1e9;
  for (const [ax, az, bx, bz, media] of cuadro(Math.floor((x / ANCHO) * 24), Math.floor((z / ALTO) * 24))) {
    const dx = bx - ax; const dz = bz - az; const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    m = Math.min(m, Math.hypot(x - ax - dx * u, z - az - dz * u) - media);
  }
  return m;
}
test('los buses van dentro de la calzada dibujada, salvo en los tramos marcados sin calle', () => {
  assert.equal(buses.length, 6);
  for (const { p, linea } of buses) {
    let sin = 0; let peor = -1e9; let roza = 0;
    for (let i = 0; i + 1 < p.length; i += 1) {
      const a = aMetros(p[i]); const b = aMetros(p[i + 1]); const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (!p[i].calle) { sin += l; continue; }
      for (let k = 0, n = Math.max(1, Math.ceil(l / 5)); k <= n; k += 1) { const d = fuera([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); peor = Math.max(peor, d); if (d > 1.3) roza += l / n; }
    }
    console.log(linea.id, 'sin calle', Math.round(sin), 'm; peor', peor.toFixed(1), 'a más de 1,3 m del borde', Math.round(roza), 'm');
    assert.ok(peor <= 3 && roza <= 70, `${linea.id}: ${peor} m fuera, ${roza} m`); // el trazo del bus va a veces por el separador: con el ancho real de cada calzada se sale en unos metros
    assert.ok(sin <= (linea.id === 'O' ? 900 : 400), `${linea.id}: ${sin} m sin calle`); // tope: que la lista no tape un mal ajuste
  }
});
test('el trazo de los buses es continuo y las paradas avanzan sobre él', () => {
  for (const { p } of buses) for (let i = 1; i < p.length; i += 1) assert.ok(p[i].m > p[i - 1].m && p[i].m - p[i - 1].m <= 62, `salto en ${i}`);
  const d = JSON.parse(readFileSync(new URL('../docs/geo/metro.json', import.meta.url)));
  for (const v of d.viajes) if (M.lineas[v[0]].modo === 'bus') assert.ok(v[4].every((m, i) => !i || m > v[4][i - 1]) && v[4].at(-1) <= M.trazos[v[1]].at(-1).m + 20);
});
test('el trazo de los buses no se devuelve, salvo en la entrada a Industriales', () => {
  const excepciones = [];
  const d = JSON.parse(readFileSync(new URL('../docs/geo/metro.json', import.meta.url)));
  buses.forEach(({ p }) => {
    const k = M.trazos.indexOf(p);
    const paradas = d.viajes.filter((v) => v[1] === k).flatMap((v) => v[3]).map((e) => aMetros(M.estaciones[e]));
    for (let i = 1; i + 1 < p.length; i += 1) {
      const [a, b, c] = [p[i - 1], p[i], p[i + 1]].map(aMetros);
      const v = [b[0] - a[0], b[1] - a[1]]; const w = [c[0] - b[0], c[1] - b[1]];
      if (Math.min(Math.hypot(...v), Math.hypot(...w)) >= 60 || v[0] * w[0] + v[1] * w[1] >= -0.7 * Math.hypot(...v) * Math.hypot(...w)) continue;
      assert.ok(paradas.some((q) => Math.hypot(q[0] - b[0], q[1] - b[1]) <= 80), `trazo ${k}: se devuelve en ${p[i].lat}, ${p[i].lon}`);
      excepciones.push(`${k} ${p[i].lat},${p[i].lon}`);
    }
  });
  // Una sola: la línea 1 entra y sale de Industriales por el mismo punto.
  assert.ok(excepciones.length <= 1, excepciones.join(' | '));
});
test('el bus corrido a su carril no se sale de la calzada', () => {
  for (let c = 0; c <= 6; c += 1) for (let e = 1; e <= BUS.escala; e += 0.1) assert.ok(carril(c, e) + BUS.medio * e <= mediaCalzada(c) + 1e-9, `${c} ${e}`);
  assert.equal(carril(1, 1), 0); assert.ok(carril(4, 1) > 1.5);
});
