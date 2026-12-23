// Etapa 2: metro nivelado. La rasante se comprueba contra el suelo que dibuja la página en sus tres mallas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { png } from './png.mjs';
import { crearMetro } from '../docs/metro.js';
import { RIEL_TRAM, cotaTablero, muestras, rectos } from '../docs/escena/metro.js';
import { crearTerreno } from '../docs/escena/relieve.js';
import { EXAGERACION, aX, aZ } from '../docs/escena/geo.js';
import { BYTES, mediaDe, tramoDe } from '../docs/escena/calle.js';
import { leerRio } from '../docs/escena/rio.js';

const geo = new URL('../docs/geo/', import.meta.url);
const d = JSON.parse(readFileSync(new URL('metro.json', geo)));
const M = crearMetro(d);
const img = png(readFileSync(new URL('relieve.png', geo)));
const terreno = crearTerreno();
terreno.poner({ ancho: img.ancho, alto: img.alto, datos: Float32Array.from({ length: img.ancho * img.alto }, (_, k) => ((img.rgba[k * img.canales] * 256 + img.rgba[k * img.canales + 1]) / 16000) * EXAGERACION) });
/** Suelo en metros, tal como lo dibuja esa malla. */
const suelo = (p, malla) => { terreno.salto = malla; return (terreno.enMalla(aX(p.lon), aZ(p.lat)) * 1000) / EXAGERACION; };
const LINEAS = [['A', 0, 3.5, 65], ['B', 1, 3.5, 65]];
const perfil = (malla, k) => { let z = 0; return d.rasante.dm[malla - 1][k].map((v) => (z += v) / 10); };
const paradas = (k) => d.viajes.filter((v) => v[1] === k).sort((a, b) => b[4].length - a[4].length)[0][4];
const xz = (p) => [(p.lon + 75.92) * 110600, (6.62 - p.lat) * 111200];
const aSegmento = ([x, z], [ax, az], [bx, bz]) => {
  const l2 = (bx - ax) ** 2 + (bz - az) ** 2; const u = l2 ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2)) : 0;
  return Math.hypot(x - ax - (bx - ax) * u, z - az - (bz - az) * u);
};
const aTrazo = (q, t) => { let m = 1e9; for (let i = 0; i + 1 < t.length; i += 1) m = Math.min(m, aSegmento(q, t[i], t[i + 1])); return m; };
const cada = (k, paso) => Array.from({ length: Math.floor(M.trazos[k].at(-1).m / paso) + 1 }, (_, i) => i * paso);

for (const [nombre, l, tope, medio] of LINEAS) {
  test(`${nombre}: entre dos estaciones solo sube o solo baja, con la pendiente bajo el tope y los andenes planos`, () => {
    for (const malla of [1, 2, 3]) for (const k of [2 * l, 2 * l + 1]) {
      const z = perfil(malla, k); const p = paradas(k);
      for (let i = 0; i + 1 < p.length; i += 1) {
        const s = z.slice(Math.ceil(p[i] / 25), Math.floor(p[i + 1] / 25) + 1); const dz = s.slice(1).map((v, j) => v - s[j]);
        assert.ok(!(dz.some((v) => v > 0.05) && dz.some((v) => v < -0.05)), `malla ${malla} trazo ${k}: sube y baja entre ${p[i]} y ${p[i + 1]} m`);
      }
      const pend = Math.max(...z.slice(1, -1).map((v, j) => (Math.abs(v - z[j]) / 25) * 100));
      assert.ok(pend <= tope + 1e-6, `malla ${malla} trazo ${k}: pendiente ${pend.toFixed(1)} %`);
      for (const m of p) {
        const a = Array.from({ length: 11 }, (_, j) => M.altura(k, Math.max(0, m - medio + (j * medio) / 5), malla));
        assert.ok(Math.max(...a) - Math.min(...a) <= 0.35, `malla ${malla} trazo ${k}: andén inclinado en ${m} m (${(Math.max(...a) - Math.min(...a)).toFixed(2)} m)`);
      }
    }
  });
  test(`${nombre}: el tablero nunca queda bajo el suelo en ninguna de las tres mallas`, () => {
    for (const malla of [1, 2, 3]) for (const k of [2 * l, 2 * l + 1]) {
      let peor = 1e9; for (const m of cada(k, 10)) peor = Math.min(peor, M.altura(k, m, malla) - suelo(M.en(k, m), malla));
      assert.ok(peor >= 0, `malla ${malla} trazo ${k}: ${peor.toFixed(2)} m`);
    }
  });
}

test('T: el riel va a ras del suelo (0,3 m o menos) en las tres mallas, sin columnas y con 12 % como tope', () => {
  assert.equal(M.pilas.filter((q) => q.linea === 2).length, 0, 'el tranvía no tiene columnas');
  for (const malla of [1, 2, 3]) for (const k of [4, 5]) {
    let peor = 0;
    // Lo que dibuja la página: un punto cada 5 m sobre el suelo más el riel, y rectas entre ellos.
    const p = muestras(M.trazos[k], 5).map((m) => { const q = M.en(k, m); return { m, x: aX(q.lon), z: aZ(q.lat) }; });
    terreno.salto = malla;
    p.forEach((q) => { q.y = terreno.enMalla(q.x, q.z) + (RIEL_TRAM * EXAGERACION) / 1000; });
    for (let i = 0; i + 1 < p.length; i += 1) for (let u = 0; u < 1; u += 0.25) {
      const m = (c) => p[i][c] + (p[i + 1][c] - p[i][c]) * u;
      peor = Math.max(peor, Math.abs(((m('y') - terreno.enMalla(m('x'), m('z'))) * 1000) / EXAGERACION));
    }
    assert.ok(peor <= 0.3, `malla ${malla} trazo ${k}: el riel se separa ${peor.toFixed(2)} m del suelo`);
    const g = cada(k, 5).map((m) => suelo(M.en(k, m), malla));
    const pend = Math.max(...g.slice(5).map((v, i) => (Math.abs(v - g[i]) / 25) * 100));
    console.log('T malla', malla, 'trazo', k, 'riel a', peor.toFixed(2), 'm del suelo, pendiente', pend.toFixed(1), '%');
    assert.ok(pend <= 12, `${pend.toFixed(1)} %`);
  }
});

test('el tren a ras no queda colgado: más de 4 m sobre el suelo en menos de 1,6 km por vía', () => {
  const puentes = JSON.parse(readFileSync(new URL('fixtures/puentes-metro.json', import.meta.url)));
  for (const malla of [1, 2, 3]) for (const k of [0, 1]) {
    let km = 0;
    for (const m of cada(k, 10)) {
      const q = M.en(k, m); const [x, z] = xz(q);
      if (M.altura(k, m, malla) - suelo(q, malla) > 4 && !puentes.some(([px, pz]) => Math.hypot(x - px, z - pz) < 30)) km += 0.01;
    }
    console.log('A a nivel, malla', malla, 'trazo', k, '>4 m:', km.toFixed(2), 'km');
    assert.ok(km <= 1.6, `${km.toFixed(2)} km`);
  }
});

test('el tren va al lado del río, no encima: fuera de los puentes, su eje casi no cae en el agua', () => {
  const puentes = JSON.parse(readFileSync(new URL('fixtures/puentes-metro.json', import.meta.url)));
  for (const k of [0, 1]) {
    const mojado = cada(k, 10).filter((m) => { const q = M.en(k, m); const [x, z] = xz(q); return enRio(q) && !puentes.some(([px, pz]) => Math.hypot(x - px, z - pz) < 30); }).length * 10;
    console.log('A trazo', k, 'sobre el agua sin puente:', mojado, 'm');
    assert.ok(mojado <= 120, `${mojado} m`);
  }
});

test('cada sentido va por su vía, separadas como en OpenStreetMap', () => {
  for (const [nombre, l, sep] of [['A', 0, 4.7], ['B', 1, 4.6], ['T', 2, 3.5]]) {
    const otra = M.trazos[2 * l + 1].map(xz);
    const v = cada(2 * l, 50).map((m) => aTrazo(xz(M.en(2 * l, m)), otra)).sort((a, b) => a - b);
    const med = v[v.length >> 1];
    console.log(nombre, 'separación mediana', med.toFixed(1), 'm');
    assert.ok(Math.abs(med - sep) < 0.8, `${nombre}: ${med}`);
  }
});

test('el tranvía no corta esquinas: lo dibujado se aparta menos de 0,5 m de su trazo', () => {
  for (const k of [4, 5]) {
    const t = M.trazos[k];
    const puntos = muestras(t, 5).map((m) => { const q = M.en(k, m); return { x: aX(q.lon), z: aZ(q.lat), y: 0 }; });
    const dibujado = rectos(puntos, (0.08 * EXAGERACION) / 1000).map((q) => [(q.x - aX(-75.92)) * 1000, (q.z - aZ(6.62)) * 1000]);
    for (const q of t) assert.ok(aTrazo(xz(q), dibujado) < 0.5, `trazo ${k} en ${q.lat},${q.lon}`);
  }
});

// Cauce y calles tal como los arma la página.
const cauce = leerRio(new Uint8Array(readFileSync(new URL('rio.bin', geo))).buffer);
const enRio = (p) => { const [x, z] = [aX(p.lon), aZ(p.lat)]; return cauce.some((c) => c.some((q, i) => i && Math.abs(q.x - x) < 0.1 && aSegmento([x, z], [c[i - 1].x, c[i - 1].z], [q.x, q.z]) < q.s / 1000)); };
const calles = new Map();
function enCalle([x, z]) { // cuánto se mete en la calzada, en metros (positivo: adentro)
  const [i, j] = [Math.floor((x / (0.72 * 110600)) * 24), Math.floor((z / (0.63 * 111200)) * 24)];
  const clave = `${j}_${i}`;
  if (!calles.has(clave)) {
    const u = new URL(`vias/${clave}.bin`, geo); const r = [];
    if (existsSync(u)) { const b = readFileSync(u); const d = new DataView(b.buffer, b.byteOffset, b.byteLength); for (let n = 0; n + BYTES <= b.length; n += BYTES) { const t = tramoDe(d, n); r.push([(t.ax - aX(-75.92)) * 1000, (t.az - aZ(6.62)) * 1000, (t.bx - aX(-75.92)) * 1000, (t.bz - aZ(6.62)) * 1000, mediaDe(t.clase, t.ancho).calzada]); } }
    calles.set(clave, r);
  }
  let m = -1e9;
  for (const [ax, az, bx, bz, media] of calles.get(clave)) m = Math.max(m, media - aSegmento([x, z], [ax, az], [bx, bz]));
  return m;
}

test('columnas: de alto variable, hasta el suelo y fuera de la calzada dibujada', () => {
  assert.ok(M.pilas.length > 500, `${M.pilas.length}`);
  const alto = M.pilas.map((q) => M.altura(2 * q.linea, q.m) - 1.2 - suelo(q, 1)).filter((h) => h > 0);
  console.log('columnas', M.pilas.length, 'alto', Math.min(...alto).toFixed(1), 'a', Math.max(...alto).toFixed(1), 'm');
  assert.ok(Math.max(...alto) - Math.min(...alto) > 8);
  const enVia = M.pilas.filter((q) => enCalle(xz(q)) > 1.3); // 1,3 m: los cuadros redondean a 1,2
  console.log('columnas sobre calzada dibujada', enVia.length);
  assert.ok(enVia.length <= 0.03 * M.pilas.length, `${enVia.length}`);
});

test('gálibo: 5 m libres sobre las calles entre Prado y San Antonio', () => {
  const p = paradas(0); const nombres = d.viajes.filter((v) => v[1] === 0).sort((a, b) => b[4].length - a[4].length)[0][3].map((e) => d.estaciones[e][0]);
  let peor = 1e9; let n = 0;
  for (let m = p[nombres.indexOf('Prado')]; m <= p[nombres.indexOf('San Antonio')]; m += 5) {
    const q = M.en(0, m);
    if (enCalle(xz(q)) <= 0) continue;
    n += 1; peor = Math.min(peor, M.altura(0, m) - 1.2 - suelo(q, 1));
  }
  console.log('muestras sobre calle', n, 'menor luz', peor.toFixed(1), 'm');
  assert.ok(n > 10 && peor >= 4.9, `${peor.toFixed(1)} m`);
});

test('gálibo: 5 m libres por encima del agua del río (4 m bajo la orilla)', () => {
  let peor = 1e9; let n = 0;
  for (const k of [0, 1, 2, 3]) for (const m of cada(k, 10)) {
    const q = M.en(k, m);
    if (!enRio(q)) continue;
    n += 1; peor = Math.min(peor, M.altura(k, m) - 1.2 - (suelo(q, 1) - 4));
  }
  console.log('muestras sobre el río', n, 'menor luz', peor.toFixed(1), 'm');
  assert.ok(peor >= 4.8, `${peor.toFixed(1)} m`);
});

test('ninguna columna queda en el agua del río', () => assert.equal(M.pilas.filter(enRio).length, 0));

test('con el relieve ligero, que se pinta primero, la vía tampoco queda enterrada', () => {
  const lig = png(readFileSync(new URL('relieve_ligero.png', geo)));
  const t = crearTerreno();
  t.poner({ ancho: lig.ancho, alto: lig.alto, datos: Float32Array.from({ length: lig.ancho * lig.alto }, (_, k) => ((lig.rgba[k * lig.canales] * 256 + lig.rgba[k * lig.canales + 1]) / 16000) * EXAGERACION) });
  for (const malla of [1, 2, 3]) for (const k of [0, 1, 2, 3]) for (const m of cada(k, 50)) { // el tranvía no usa tablero
    t.salto = malla; const q = M.en(k, m); const y0 = t.enMalla(aX(q.lon), aZ(q.lat));
    assert.ok(cotaTablero(M.altura(k, m, malla), y0) > y0);
  }
});

test('ningún puente vial de los cruces revisados atraviesa el viaducto del tren a la altura de la vía', async () => {
  const { leerCuadro } = await import('../docs/escena/vias3d.js');
  const ix = JSON.parse(readFileSync(new URL('vias3d/indice.json', geo)));
  const puntos = Object.keys(ix.cuadros).flatMap((c) => leerCuadro(new Uint8Array(readFileSync(new URL(`vias3d/${c}.bin`, geo))), ix, c)
    .flatMap((t) => t.slice(1).flatMap((b, i) => (t[i].f & 2 ? Array.from({ length: 6 }, (_, k) => ['x', 'z', 'y'].map((n) => t[i][n] + ((b[n] - t[i][n]) * k) / 5)) : []))));
  for (const [lat, lon] of [[6.15988, -75.61231], [6.19536, -75.58132], [6.27603, -75.56995], [6.23138, -75.57546], [6.28498, -75.56737]]) {
    for (const malla of [1, 2, 3]) for (const k of [0, 1]) for (const m of cada(k, 4)) {
      const q = M.en(k, m); const x = aX(q.lon); const z = aZ(q.lat);
      if (Math.hypot(x - aX(lon), z - aZ(lat)) > 0.03) continue;
      const riel = M.altura(k, m, malla);
      for (const [px, pz, py] of puntos) if (Math.hypot(px - x, pz - z) < 0.005) assert.ok(py > riel + 4 || py < riel - 5, `${lat},${lon} malla ${malla}: calzada a ${(py - riel).toFixed(1)} m del riel`);
    }
  }
});

// OpenStreetMap: en toda la red solo aquí la vía pasa por debajo del tren (la B va en layer 3 sobre la Autopista Sur, layer 1).
const POR_DEBAJO = [[6.25110, -75.57944]];
test('todo puente vial que cruza A o B queda 5 m o más por encima del riel (o por debajo, donde OpenStreetMap lo dice), en las tres mallas', async () => {
  const { leerCuadro } = await import('../docs/escena/vias3d.js');
  const ix = JSON.parse(readFileSync(new URL('vias3d/indice.json', geo)));
  const rejilla = new Map(); const celda = (x, z) => [Math.floor(x / 0.25), Math.floor(z / 0.25)];
  for (const c of Object.keys(ix.cuadros)) for (const t of leerCuadro(new Uint8Array(readFileSync(new URL(`vias3d/${c}.bin`, geo))), ix, c)) {
    for (let i = 0; i + 1 < t.length; i += 1) if (t[i].f & 2) {
      const [a, b] = celda((t[i].x + t[i + 1].x) / 2, (t[i].z + t[i + 1].z) / 2);
      for (let u = -1; u <= 1; u += 1) for (let v = -1; v <= 1; v += 1) rejilla.set(`${a + u},${b + v}`, [...(rejilla.get(`${a + u},${b + v}`) ?? []), [t[i], t[i + 1]]]);
    }
  }
  for (const malla of [1, 2, 3]) {
    let cruces = 0; const malos = [];
    for (const k of [0, 1, 2, 3]) {
      let antes = null;
      for (const m of cada(k, 4)) {
        const q = M.en(k, m); const p = { m, x: aX(q.lon), z: aZ(q.lat) };
        for (const [a, b] of antes ? rejilla.get(celda(p.x, p.z).join()) ?? [] : []) {
          const [rx, rz, sx, sz] = [p.x - antes.x, p.z - antes.z, b.x - a.x, b.z - a.z]; const den = rx * sz - rz * sx;
          if (Math.abs(den) < 0.25 * Math.hypot(rx, rz) * Math.hypot(sx, sz)) continue;
          const u = ((a.x - antes.x) * sz - (a.z - antes.z) * sx) / den; const v = ((a.x - antes.x) * rz - (a.z - antes.z) * rx) / den;
          if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
          const x = antes.x + rx * u; const z = antes.z + rz * u;
          terreno.salto = malla;
          const riel = (cotaTablero(M.altura(k, antes.m + (p.m - antes.m) * u, malla), terreno.enMalla(x, z)) * 1000) / EXAGERACION;
          const sobre = a.y + (b.y - a.y) * v - riel;
          const debajo = POR_DEBAJO.some(([lat, lon]) => Math.hypot(x - aX(lon), z - aZ(lat)) < 0.03);
          cruces += 1;
          if ((debajo ? -sobre : sobre) < 5) malos.push(`${z.toFixed(3)},${x.toFixed(3)} trazo ${k}: ${sobre.toFixed(1)} m`);
        }
        antes = p;
      }
    }
    assert.ok(cruces >= 50, `malla ${malla}: ${cruces} cruces`);
    assert.deepEqual(malos, [], `malla ${malla}`);
  }
});
