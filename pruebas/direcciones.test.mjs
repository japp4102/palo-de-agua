import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { crearBuscador, cargarDirecciones, normalizar, leerVia, claveVia, metros, MUNICIPIOS, VECINOS, fueraDelArea, sobrante } from '../docs/direcciones.js';
import { evaluar } from '../geo/evaluar.mjs';

const url = (p) => new URL(`../${p}`, import.meta.url);
const json = (p) => JSON.parse(readFileSync(url(p), 'utf8'));
const b = crearBuscador(json('docs/geo/calles.idx.json'), json('docs/geo/limites.json'));
const uno = (q) => b.buscar(q)[0];
const clave = (q) => claveVia(leerVia(normalizar(q)).via);

test('nomenclatura: abreviaturas, letras, bis, Sur, Este y tildes', () => {
  for (const [q, k] of [
    ['cra 70', 'k70'], ['CL. 10', 'c10'], ['cl10', 'c10'], ['Kr 43A', 'k43a'], ['Calle 9 A', 'c9a'], ['Calle 100 BC Sur', 'c100bc_s'],
    ['Cra 10 Este', 'k10_e'], ['Calle 31A Bis', 'c31abis'], ['Carrera 34BIS', 'k34bis'], ['Circular 4', 'q4'], ['Tv 39', 't39'],
    ['Diag. 75B', 'd75b'], ['Avenida Calle 44', 'c44'], ['Av 80', 'a80'],
  ]) assert.equal(clave(q), k, q);
});

test('las distintas formas de escribir una direccion dan el mismo punto', () => {
  const a = uno('Carrera 70 #44-50');
  assert.equal(a.tipo, 'direccion');
  assert.match(a.detalle, /Laureles.*Medellín/);
  for (const q of ['cra 70 # 44 50', 'CR 70 No. 44-50', 'Carrera 70 44-50', 'kr70 #44-50 apto 301']) assert.deepEqual(uno(q), a, q);
});

test('la placa queda sobre la via, a unos metros del cruce y hacia la calle siguiente', () => {
  const cruce = uno('Carrera 70 con Calle 44');
  const cerca = uno('Carrera 70 #44-10');
  const lejos = uno('Carrera 70 #44-50');
  const siguiente = uno('Carrera 70 con Calle 44A') ?? uno('Carrera 70 con Calle 45');
  assert.equal(cruce.tipo, 'cruce');
  const d1 = metros(cruce.lat, cruce.lon, cerca.lat, cerca.lon);
  const d5 = metros(cruce.lat, cruce.lon, lejos.lat, lejos.lon);
  assert.ok(d1 > 5 && d1 < 15, `10 m: ${d1}`);
  assert.ok(d5 > 35 && d5 < 60, `50 m: ${d5}`);
  assert.ok(metros(lejos.lat, lejos.lon, siguiente.lat, siguiente.lon) < metros(cruce.lat, cruce.lon, siguiente.lat, siguiente.lon));
});

test('cruces, avenidas con nombre, Diagonal y Sur', () => {
  const c = uno('Cl. 10 con 43A');
  assert.equal(c.tipo, 'cruce');
  assert.match(c.detalle, /El Poblado/);
  const av = uno('Av. El Poblado con 10');
  assert.ok(metros(c.lat, c.lon, av.lat, av.lon) < 100);
  assert.ok(uno('Avenida San Juan con la 80'));
  assert.equal(uno('Diagonal 75B 2A-120').tipo, 'direccion');
  assert.match(uno('Carrera 43A #1 Sur-50').nombre, /Sur/);
});

test('numeracion repetida: varias opciones con su municipio, Medellin primero', () => {
  const r = b.buscar('Carrera 46 53-20');
  assert.ok(r.length > 1 && r.length <= 6);
  assert.match(r[0].detalle, /Medellín/);
  assert.ok(r.some((x) => /Bello/.test(x.detalle)));
  assert.ok(r.some((x) => /Itagüí/.test(x.detalle)));
  const bello = b.buscar('Carrera 46 #53-20, Bello');
  assert.equal(bello.length, 1);
  assert.equal(b.zonaDe(bello[0].lat, bello[0].lon).municipio, 'Bello');
});

test('barrios, comunas y municipios, con y sin tildes', () => {
  assert.equal(uno('Itagui').tipo, 'municipio');
  assert.equal(uno('itagüí').nombre, 'Itagüí');
  assert.equal(uno('Belen').tipo, 'comuna');
  assert.equal(uno('barrio Laureles').tipo, 'barrio');
  assert.ok(b.buscar('a').length === 0);
});

test('si no existe, lista vacia: nunca un punto inventado', () => {
  for (const q of ['', '   ', '50', 'asdfgh', 'Calle 999 #1-1', 'Carrera 7 #999-10', 'Calle 10 con Calle 999', 'Carrera 70 #', 'zz 12', 'x'.repeat(5000)]) {
    assert.deepEqual(b.buscar(q), [], q.slice(0, 40));
  }
  assert.doesNotThrow(() => { b.buscar(null); b.buscar(undefined); });
});

test('forma del resultado', () => {
  for (const q of ['Carrera 70 #44-50', 'Calle 33 Sur', 'Belen', 'Cl 10 con 43A']) {
    for (const r of b.buscar(q)) {
      assert.deepEqual(Object.keys(r).sort(), ['detalle', 'lat', 'lon', 'nombre', 'precisionM', 'tipo']);
      assert.match(r.tipo, /^(cruce|direccion|barrio|comuna|municipio|lugar)$/);
      assert.ok(r.precisionM > 0 && r.lat > 5.9 && r.lat < 6.63 && r.lon > -75.93 && r.lon < -75.2);
    }
  }
});

test('zonaDe: municipio, comuna o corregimiento, y nulos fuera del mapa', () => {
  assert.deepEqual(b.zonaDe(6.2442, -75.5812), { municipio: 'Medellín', comuna: 'Laureles-Estadio', barrio: null });
  assert.equal(b.zonaDe(6.2087, -75.568).comuna, 'El Poblado');
  assert.equal(b.zonaDe(6.1719, -75.584).municipio, 'Envigado');
  assert.equal(b.zonaDe(6.3389, -75.558).municipio, 'Bello');
  assert.equal(b.zonaDe(6.2, -75.67).comuna, 'San Antonio de Prado');
  assert.deepEqual(b.zonaDe(5, -75), { municipio: null, comuna: null, barrio: null });
});

test('precision en la mitad de la muestra que no se uso para ajustar (no empeorar)', () => {
  const e = evaluar(b.buscar, json('geo/muestra.json').medida);
  assert.ok(e.casos >= 60);
  // Medido el 22-dic-2026: 76,7 % y 84,5 % a menos de 150 m. La meta de 90 % NO se cumple.
  assert.ok(e.primera_opcion.pct150 >= 73, `primera opcion ${e.primera_opcion.pct150}`);
  assert.ok(e.mejor_de_6.pct150 >= 82, `mejor de 6 ${e.mejor_de_6.pct150}`);
  assert.ok(e.primera_opcion.mediana <= 40);
  assert.ok(e.no_encontrados <= 20);
});

test('peso: buscar baja menos de 700 KB', () => {
  const gz = ['calles.idx.json', 'limites.json'].reduce((s, n) => s + gzipSync(readFileSync(url(`docs/geo/${n}`))).length, 0);
  assert.ok(gz < 700_000, `${gz}`);
});

test('datos de la escena: relieve, cuadros de edificios y alturas reales', () => {
  const png = readFileSync(url('docs/geo/relieve.png'));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [920, 808]);
  const ligero = readFileSync(url('docs/geo/relieve_ligero.png'));
  assert.ok(ligero.readUInt32BE(16) >= 200 && ligero.length < 160000, 'el relieve de la primera imagen tiene que ser liviano');
  const i = json('docs/geo/edificios/indice.json');
  const bins = readdirSync(url('docs/geo/edificios')).filter((f) => /^\d+_\d+\.bin$/.test(f));
  assert.deepEqual(bins.sort(), Object.keys(i.cuadros).map((k) => `${k}.bin`).sort());
  let total = 0;
  let reales = 0;
  for (const [k, c] of Object.entries(i.cuadros)) {
    assert.equal(statSync(url(`docs/geo/edificios/${k}.bin`)).size, c.n * i.bytes, k);
    assert.ok(c.reales >= 0 && c.reales <= c.n);
    total += c.n;
    reales += c.reales;
  }
  assert.equal(total, i.total);
  assert.equal(reales, i.con_dato);
  // centro.bin son los de mayor volumen de esos mismos cuadros: ni uno inventado, y sirve de lejos
  const centro = readFileSync(url('docs/geo/edificios/centro.bin'));
  const volumen = (b, k) => b.readUInt16LE(k + 4) * b.readUInt16LE(k + 6) * b[k + 9];
  assert.equal(centro.length % i.bytes, 0);
  const suyos = new Set(Object.keys(i.cuadros).flatMap((k) => { const b = readFileSync(url(`docs/geo/edificios/${k}.bin`)); return Array.from({ length: b.length / i.bytes }, (_, n) => b.toString('latin1', n * i.bytes, (n + 1) * i.bytes)); }));
  for (let k = 0; k < centro.length; k += i.bytes) {
    assert.ok(suyos.has(centro.toString('latin1', k, k + i.bytes)));
    if (k) assert.ok(volumen(centro, k) <= volumen(centro, k - i.bytes));
  }
  // el centro de cada caja cae en su cuadro
  const [z, x] = Object.keys(i.cuadros)[0].split('_').map(Number);
  const d = readFileSync(url(`docs/geo/edificios/${z}_${x}.bin`));
  assert.equal(Math.min(Math.floor((d.readUInt16LE(0) * i.nx) / 65535), i.nx - 1), x);
  assert.equal(Math.min(Math.floor((d.readUInt16LE(2) * i.nz) / 65535), i.nz - 1), z);
});

test('cada municipio, comuna y corregimiento sale primero al escribir solo su nombre', () => {
  const nombres = [
    'Medellín', 'Bello', 'Itagüí', 'Envigado', 'Sabaneta', 'La Estrella', 'Caldas', 'Copacabana', 'Girardota', 'Barbosa',
    'Popular', 'Santa Cruz', 'Manrique', 'Aranjuez', 'Castilla', 'Doce de Octubre', 'Robledo', 'Villa Hermosa', 'Buenos Aires',
    'La Candelaria', 'Laureles', 'La América', 'San Javier', 'El Poblado', 'Guayabal', 'Belén',
    'Altavista', 'San Cristóbal', 'San Antonio de Prado', 'Santa Elena', 'San Sebastián de Palmitas',
  ];
  const mal = [];
  for (const n of nombres) {
    for (const q of [n, normalizar(n)]) {
      const r = uno(q);
      // Laureles es ademas un barrio; el resto debe ser municipio o comuna
      if (!r || !(n === 'Laureles' ? /barrio|comuna/ : /municipio|comuna/).test(r.tipo)) mal.push(`${q}: ${r?.tipo} ${r?.nombre}`);
    }
  }
  assert.deepEqual(mal, []);
});

test('cargarDirecciones baja los dos archivos una sola vez y reintenta si falla', async () => {
  const real = globalThis.fetch;
  const pedidos = [];
  let falla = true;
  globalThis.fetch = async (u) => {
    pedidos.push(u);
    if (falla) return { ok: false, status: 503 };
    return { ok: true, json: async () => json(`docs/${u}`) };
  };
  try {
    await assert.rejects(cargarDirecciones('geo/'), /503/);
    falla = false;
    const x = await cargarDirecciones();
    assert.equal(await cargarDirecciones('geo/'), x);
    assert.equal(x.buscar('Carrera 70 #44-50')[0].tipo, 'direccion');
    assert.equal(x.zonaDe(6.2442, -75.5812).municipio, 'Medellín');
    assert.deepEqual(pedidos.slice(2), ['geo/calles.idx.json', 'geo/limites.json']);
  } finally {
    globalThis.fetch = real;
  }
});

test('sin municipio escrito, solo sugiere direcciones del Area Metropolitana', () => {
  const mun = (r) => b.zonaDe(r.lat, r.lon).municipio;
  assert.equal(MUNICIPIOS.length, 10);
  for (const q of ['Carrera 70 #44-50', 'Carrera 50 con calle 50', 'Calle 50 #49-20', 'San Pedro', 'Carrera 57 #50-72', 'Carrera 52 #54-100']) {
    for (const r of b.buscar(q)) assert.ok(MUNICIPIOS.includes(mun(r)), `${q}: ${r.nombre} (${r.detalle})`);
  }
  const permitidos = new Set([...MUNICIPIOS, ...VECINOS.keys()]);
  assert.deepEqual(json('docs/geo/calles.idx.json').sitios.filter((s) => !permitidos.has(b.zonaDe(s[2] / 1e5, s[3] / 1e5).municipio)).map((s) => s[0]), []);
});

test('municipios cercanos: salen al escribir su nombre, y solo ese', () => {
  const mun = (r) => b.zonaDe(r.lat, r.lon).municipio;
  for (const m of VECINOS.keys()) {
    const r = b.buscar(m)[0];
    assert.ok(r, m);
    assert.equal(mun(r), m);
    assert.equal(r.tipo, 'municipio', m);
  }
  for (const [q, m] of [['Calle 50 #49-20 Rionegro', 'Rionegro'], ['Calle 31 #30-16, Marinilla', 'Marinilla'], ['Calle 50 #50-10 Amagá', 'Amagá'], ['Calle 50 #55-66, rionegro', 'Rionegro']]) {
    const r = b.buscar(q);
    assert.ok(r.length, q);
    assert.ok(r.every((x) => mun(x) === m), q);
  }
  for (const q of ['Guatapé', 'Calle 10 #5-20 Bogotá', 'Calle 10 #9-30, Cocorná']) {
    assert.deepEqual(b.buscar(q), [], q);
    assert.ok(fueraDelArea(q), q);
  }
  for (const q of ['Carrera 70 #44-50', 'Barbosa', 'Caldas', 'Santa Elena', 'Rionegro', 'Amagá']) assert.ok(!fueraDelArea(q), q);
});

test('las cifras de error publicadas en la página salen de la muestra', async () => {
  const { METODO } = await import('../docs/textos.js');
  const casos = json('geo/muestra.json').medida;
  const lejos = (r) => Math.round((100 * r.primera_opcion.mas1km) / casos.length);
  const e = evaluar(b.buscar, casos);
  const c = evaluar(b.buscar, casos.map((x) => ({ ...x, texto: `${x.texto}, ${b.zonaDe(x.lat, x.lon).municipio}` })));
  const texto = JSON.stringify(METODO.es);
  assert.ok(texto.includes(`a más de un kilómetro en ${lejos(e)} de cada 100`));
  assert.ok(texto.includes(`bajaron a ${lejos(c)} de cada 100`));
  assert.ok(JSON.stringify(METODO.en).includes(`more than one kilometre away in ${lejos(e)} out of 100`));
  // Con una sola opción el error de más de 1 km es raro; con varias no: por eso ahí no se dan metros.
  const hallados = e.filas.filter((f) => f.primero !== null);
  const falla = (l) => l.filter((f) => f.primero > 1000).length / l.length;
  assert.ok(falla(hallados.filter((f) => f.r.length === 1)) < 0.03);
  assert.ok(falla(hallados.filter((f) => f.r.length > 1)) > 0.4);
});

test('una placa mucho más larga que la cuadra no es una dirección', () => {
  assert.equal(b.buscar('Carrera 70 #44-950').length, 0);
  assert.equal(b.buscar('Carrera 70 #44-50').length, 1);
});

test('lo escrito de más se reconoce, para decir que no se usó', () => {
  const aqui = ['laureles', 'medellin', 'sabaneta'];
  assert.equal(sobrante('Calle 47 #70-20 Tunja', aqui), 'tunja');
  assert.equal(sobrante('Carrera 43A # 1-50 San Fernando Plaza', aqui), 'san fernando plaza');
  for (const q of ['Carrera 70 #44-50', 'cra 70 # 44 50 apto 301', 'Carrera 70 #44-50 barrio Laureles', 'Carrera 70 #44-50, Laureles', 'cl 50 sur # 43-20 sabaneta', 'Calle 10 con 43', 'belen']) assert.equal(sobrante(q, aqui), '', q);
  assert.equal(fueraDelArea('Calle 47 #70-20 Bogotá'), true);
});
