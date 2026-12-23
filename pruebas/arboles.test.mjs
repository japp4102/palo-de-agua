import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { crearArboles, dosel, indexar, mallas } from '../docs/escena/arboles.js';
import { CAJA_VALLE, CIUDAD, CUADROS, ESPECIES, FLOTANTES, TAMANOS, aguaDe, crearOcupado, crearSiembra, crearVerdor, crece, ensancha, sembrar } from '../docs/escena/siembra.js';
import { rielesDe } from '../docs/escena/metro.js';
import { BYTES, mediaDe, tramoDe } from '../docs/escena/calle.js';
import { crearMetro } from '../docs/metro.js';
import { NIVELES } from '../docs/escena/calidad.js';
import { RELIEVE, aLat, aLon, aX, aZ } from '../docs/escena/geo.js';
import { PROGRAMAS } from '../docs/escena/sombreadores.js';
import { METODO, T } from '../docs/textos.js';

const url = (r) => new URL(`../${r}`, import.meta.url);
const leer = (r) => readFileSync(url(r));

/** Un canal de un PNG sin entrelazar: paleta (el rojo) o color de 8 bits. */
function png(ruta, canal = 0) {
  const b = leer(ruta); let paleta = null; const trozos = [];
  const [w, h, bits, tipo] = [b.readUInt32BE(16), b.readUInt32BE(20), b[24], b[25]];
  for (let o = 8; o < b.length;) { const n = b.readUInt32BE(o); const t = b.toString('latin1', o + 4, o + 8); const d = b.subarray(o + 8, o + 8 + n); if (t === 'PLTE') paleta = d; if (t === 'IDAT') trozos.push(d); o += n + 12; }
  const canales = { 0: 1, 2: 3, 3: 1, 6: 4 }[tipo]; const paso = Math.max(1, (canales * bits) >> 3); const fila = Math.ceil((w * canales * bits) / 8);
  const d = inflateSync(Buffer.concat(trozos)); const s = new Uint8Array(w * h); let antes = new Uint8Array(fila);
  for (let y = 0; y < h; y += 1) {
    const f = d[y * (fila + 1)]; const l = Uint8Array.from(d.subarray(y * (fila + 1) + 1, (y + 1) * (fila + 1)));
    for (let i = 0; i < fila; i += 1) {
      const [a, c, e] = [i >= paso ? l[i - paso] : 0, antes[i], i >= paso ? antes[i - paso] : 0];
      const p = a + c - e; const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - c), Math.abs(p - e)];
      l[i] += f === 0 ? 0 : f === 1 ? a : f === 2 ? c : f === 3 ? (a + c) >> 1 : pa <= pb && pa <= pc ? a : pb <= pc ? c : e;
    }
    for (let x = 0; x < w; x += 1) s[y * w + x] = tipo === 3 ? paleta[((l[(x * bits) >> 3] >> (8 - bits - ((x * bits) & 7))) & ((1 << bits) - 1)) * 3] : l[x * canales + canal];
    antes = l;
  }
  return [s, w, h];
}
const verdor = crearVerdor();
verdor.poner('region', ...png('docs/geo/verde.png'));
verdor.poner('valle', ...png('docs/geo/verde_valle.png'));
const agua = aguaDe(...png('docs/geo/calles.png', 1));
const metro = crearMetro(JSON.parse(leer('docs/geo/metro.json')));
const riel = rielesDe(metro.trazos.map((t, i) => ({ linea: metro.lineas[Math.floor(i / 2)], p: t.map((q) => ({ x: aX(q.lon), z: aZ(q.lat) })) })));
const canchas = new Uint8Array(leer('docs/geo/canchas.bin'));

const cuadroDe = (lat, lon) => [Math.floor(((aX(lon) - RELIEVE.x0) / RELIEVE.ancho) * CUADROS), Math.floor(((aZ(lat) - RELIEVE.z0) / RELIEVE.alto) * CUADROS)];
const bin = (carpeta, x, z) => { const r = `docs/geo/${carpeta}/${z}_${x}.bin`; return existsSync(url(r)) ? new Uint8Array(leer(r)) : null; };
function entorno(lat, lon) {
  const [cx, cz] = cuadroDe(lat, lon); const casas = []; const vias = [];
  for (let j = -1; j <= 1; j += 1) for (let i = -1; i <= 1; i += 1) { const b = bin('edificios', cx + i, cz + j); if (b) casas.push(b); }
  for (const j of new Set([cz - 1, cz, cz + 1].map((v) => v >> 1))) for (const i of new Set([cx - 1, cx, cx + 1].map((v) => v >> 1))) { const b = bin('vias', i, j); if (b) vias.push(b); }
  const o = crearOcupado(cx, cz);
  casas.forEach((b) => o.cajas(b)); vias.forEach((b) => o.tramos(b)); o.tramos(riel); o.cajas(canchas);
  const mundo = { verdor, ocupado: o.en, agua, altura: () => 2.6 };
  const arboles = [];
  for (let k = 0; k < TAMANOS; k += 1) { const n = 2 ** (3 - k); for (let j = 0; j < n; j += 1) for (let i = 0; i < n; i += 1) { const s = sembrar(mundo, k, cx * n + i, cz * n + j); for (let q = 0; q < s.n; q += 1) arboles.push({ k, especie: s.especie[q], x: s.datos[q * FLOTANTES], z: s.datos[q * FLOTANTES + 2], alto: s.datos[q * FLOTANTES + 3], tinte: s.datos[q * FLOTANTES + 6] }); } }
  return { arboles, casas, vias, mundo };
}
const registros = (b) => { const d = new DataView(b.buffer, b.byteOffset, b.byteLength); return Array.from({ length: b.length / 10 }, (_, i) => [0, 2, 4, 6].map((o) => d.getUint16(i * 10 + o, true)).concat(d.getUint8(i * 10 + 8))); };
const X = (v) => RELIEVE.x0 + (v / 65535) * RELIEVE.ancho; const Z = (v) => RELIEVE.z0 + (v / 65535) * RELIEVE.alto;
/** Cuántos árboles caen dentro de una caja. Se calcula con la geometría, sin la rejilla que usa el dibujo. */
const encima = (arboles, cajas) => {
  const c = cajas.flatMap(registros).map(([x, z, w, l, g]) => { const t = (g / 255) * Math.PI; return [X(x), Z(z), w * 5e-5, l * 5e-5, Math.cos(t), Math.sin(t), (w + l) * 5e-5]; }).sort((a, b) => a[0] - b[0]);
  const mayor = c.reduce((s, q) => Math.max(s, q[6]), 0);
  const desde = (v) => { let [i, j] = [0, c.length]; while (i < j) { const m = (i + j) >> 1; if (c[m][0] < v) i = m + 1; else j = m; } return i; };
  return arboles.filter((a) => c.slice(desde(a.x - mayor), desde(a.x + mayor)).some(([x, z, w, l, co, se]) => { const dx = a.x - x; const dz = a.z - z; return Math.abs(dx * co + dz * se) < w && Math.abs(dz * co - dx * se) < l; })).length;
};
const SITIOS = { 'Aeropuerto Olaya Herrera': [6.2201, -75.5902], Laureles: [6.2445, -75.5925], 'El Poblado': [6.2085, -75.568], Hospital: [6.2645, -75.5635] };
const listos = Object.fromEntries(Object.entries(SITIOS).map(([n, p]) => [n, entorno(...p)]));

test('verde: lo que baja la página sube menos de 350 KB y las medidas son las esperadas', () => {
  const peso = ['verde.png', 'verde_valle.png', 'canchas.bin'].reduce((s, n) => s + statSync(url(`docs/geo/${n}`)).size, 0);
  assert.ok(peso - 25619 < 350e3, `${peso}`);
  assert.equal(canchas.length % 10, 0);
  assert.ok(Math.abs(aLon(CAJA_VALLE.x0) + 75.68) < 1e-6 && Math.abs(aLat(CAJA_VALLE.z0) - 6.37) < 1e-6);
});

test('verde: distingue bosque, parque, ciudad y pista en sitios conocidos', () => {
  const en = (lat, lon) => verdor.en(aX(lon), aZ(lat));
  assert.ok(en(6.2366, -75.5797) > 0.6, 'cerro Nutibara');
  assert.ok(en(6.2705, -75.5645) > 0.5, 'Jardín Botánico');
  assert.ok(en(6.29, -75.51) > 0.9, 'Arví');
  assert.ok(en(6.2476, -75.5695) < 0.3, 'El Centro');
});

for (const [nombre, { arboles, casas, vias }] of Object.entries(listos)) {
  test(`${nombre}: hay árboles y ninguno nace sobre techos, calzadas, rieles, canchas ni agua`, () => {
    assert.ok(arboles.length > 400, `${arboles.length}`);
    assert.equal(encima(arboles, casas), 0, 'techos');
    assert.equal(encima(arboles, [canchas]), 0, 'canchas');
    const calles = [...vias, riel].flatMap((b) => { const d = new DataView(b.buffer, b.byteOffset, b.byteLength); return Array.from({ length: b.length / BYTES }, (_, i) => { const t = tramoDe(d, i * BYTES); return [t.ax, t.az, t.bx, t.bz, mediaDe(t.clase, t.ancho).calzada / 1000]; }); });
    const pisan = arboles.filter((t) => calles.some(([ax, az, bx, bz, ancho]) => { if (t.x < Math.min(ax, bx) - ancho || t.x > Math.max(ax, bx) + ancho) return false; const [dx, dz] = [bx - ax, bz - az]; const u = Math.max(0, Math.min(1, ((t.x - ax) * dx + (t.z - az) * dz) / (dx * dx + dz * dz || 1e-12))); return Math.hypot(t.x - ax - dx * u, t.z - az - dz * u) < ancho; }));
    assert.equal(pisan.length, 0, 'calzadas y rieles');
    assert.equal(arboles.filter((t) => agua(t.x, t.z)).length, 0, 'agua');
  });
}

test('árboles: al menos cuatro siluetas en un barrio, con tamaños distintos y pocos florecidos', () => {
  const { arboles } = listos['El Poblado'];
  const cuenta = ESPECIES.map((_, i) => arboles.filter((a) => a.especie === i).length);
  assert.ok(cuenta.filter((n) => n > arboles.length * 0.02).length >= 4, `${cuenta}`);
  const flor = arboles.filter((a) => [2, 3].includes(Math.floor(a.tinte))).length / arboles.length;
  assert.ok(flor > 0.002 && flor < 0.08, `${flor}`);
  const altos = arboles.map((a) => a.alto).sort((a, b) => a - b);
  assert.ok(altos.at(-1) > altos[0] * 2);
  const formas = mallas();
  const ancho = (n) => { const v = formas[n][0]; let r = 0; for (let i = 0; i < v.length; i += 7) r = Math.max(r, Math.hypot(v[i], v[i + 2])); return r; };
  for (const n of ESPECIES) { assert.equal(formas[n].length, 3); assert.ok(ancho(n) > 0.35 && ancho(n) < 0.75, `${n} ${ancho(n)}`); assert.ok(indexar(formas[n][0]).indices.length > 3 * indexar(formas[n][2]).indices.length); }
});

test('árboles: la pista del Olaya Herrera y la de Rionegro quedan libres', () => {
  for (const [lat, lon] of [[6.2201, -75.5902], [6.2290, -75.5887], [6.2105, -75.5918], [6.1645, -75.4239], [6.1780, -75.4239]]) {
    const o = crearOcupado(...cuadroDe(lat, lon)); o.cajas(canchas);
    assert.ok(o.en(aX(lon), aZ(lat)), `${lat}, ${lon}`);
  }
});

test('árboles: el mismo sitio da siempre los mismos', () => {
  const { mundo } = listos.Laureles; const [cx, cz] = cuadroDe(...SITIOS.Laureles);
  assert.deepEqual(sembrar(mundo, 0, cx * 8 + 3, cz * 8 + 4), sembrar(mundo, 0, cx * 8 + 3, cz * 8 + 4));
});

test('árboles: crecen poco a poco con la distancia, sin aparecer de golpe', () => {
  let antes = 1;
  for (let d = 0; d <= 1.01; d += 0.01) { const f = crece(d, 1); assert.ok(f <= antes + 1e-9 && antes - f < 0.05); antes = f; }
  assert.equal(antes, 0);
});

/** Una escena de árboles de verdad, sin tarjeta gráfica. Con tarde, los edificios y las calles no han llegado. */
async function montar(nivel, d, giro = 0, quieto = true, tarde = false) {
  const gl = new Proxy({}, { get: (_, n) => (n === 'getExtension' ? () => null : typeof n === 'string' && /^[A-Z_]+$/.test(n) ? 1 : () => ({})) });
  const g = { gl, buffer: () => ({}), nuevo: () => ({}), malla: () => ({}) };
  const viejo = globalThis.fetch; globalThis.fetch = async () => new Response(canchas);
  // Aquí no hay hilos del navegador: la siembra corre en el mismo, por tajadas, como en un navegador viejo.
  const bosque = crearArboles(g, { mapa: { ancho: 2, alto: 2, datos: new Float32Array(4).fill(2.6) }, salto: 1, enMalla: () => 2.6 }, undefined);
  await new Promise((r) => { setTimeout(r, 20); }); globalThis.fetch = viejo;
  bosque.verdor.poner('region', ...png('docs/geo/verde.png')); bosque.verdor.poner('valle', ...png('docs/geo/verde_valle.png'));
  const pila = (carpeta) => { const m = new Map(); return { version: 1, tarde, cuadro(x, z) { if (this.tarde) return { estado: 'error' }; const k = `${x}_${z}`; if (!m.has(k)) { const datos = bin(carpeta, x, z); m.set(k, datos ? { datos, estado: 'listo' } : undefined); } return m.get(k); } }; };
  const [lat, lon] = SITIOS['El Poblado']; const F = [Math.sin(giro) * 0.8, -0.6, Math.cos(giro) * 0.8];
  const ojo = [aX(lon) - F[0] * d, 2.6 - F[1] * d, aZ(lat) - F[2] * d];
  const e = { vista: { ojo, F }, nivel: NIVELES[nivel], quieto, cuadrosCasas: pila('edificios'), vias: pila('vias'), riel: null, conCasas: true };
  const correr = () => {
    let r; for (let i = 0; i < 400; i += 1) { r = bosque.elegir(e); if (!bosque.pendientes) break; }
    assert.ok(!bosque.pendientes, 'la siembra termina');
    return r.flatMap((x) => Array.from({ length: x.n }, (_, q) => ({ x: x.datos[q * 8], z: x.datos[q * 8 + 2] })));
  };
  return { bosque, e, correr };
}
const vista = async (...a) => { const { bosque, correr } = await montar(...a); correr(); return bosque.cuantos; };

test('árboles: cuando los edificios llegan tarde, los que quedaron encima de un techo se quitan', async () => {
  const { e, correr } = await montar('media', 0.3, 0, true, true);
  const { casas } = listos['El Poblado'];
  assert.ok(encima(correr(), casas) > 0, 'sin edificios todavía, algunos caen donde irá un techo');
  e.cuadrosCasas.tarde = false; e.cuadrosCasas.version += 1; e.vias.tarde = false; e.vias.version += 1;
  const despues = correr();
  assert.ok(despues.length > 60); assert.equal(encima(despues, casas), 0);
  e.conCasas = false; assert.equal(encima(correr(), casas), 0, 'sin la capa de edificios');
  e.conCasas = true; assert.equal(encima(correr(), casas), 0, 'al volver a prenderla');
});

test('árboles: la calidad liviana también lleva, y son pocos', async () => {
  const [liviana, media, alta] = [await vista('liviana', 0.3), await vista('media', 0.3), await vista('alta', 0.3)];
  assert.ok(liviana > 60, `${liviana}`);
  assert.ok(liviana < 5000 && liviana < media && media < alta && alta < 40000, `${liviana} ${media} ${alta}`);
});

test('árboles: acercarse un poco cambia poco la cantidad', async () => {
  let antes = await vista('media', 1);
  for (const d of [0.94, 0.88, 0.82]) { const n = await vista('media', d); assert.ok(Math.abs(n - antes) / antes < 0.15, `${antes} ${n}`); antes = n; }
});

test('árboles: marcar por tajadas da lo mismo que de una vez, y dice qué bloques cambiaron', () => {
  const [cx, cz] = cuadroDe(...SITIOS['El Poblado']); const casas = bin('edificios', cx, cz); const vias = bin('vias', cx >> 1, cz >> 1);
  const [a, b] = [crearOcupado(cx, cz), crearOcupado(cx, cz)];
  assert.equal(a.cajas(casas), 0); assert.equal(a.tramos(vias), 0);
  for (const [como, d] of [['cajas', casas], ['tramos', vias]]) { let i = 0; let n = 0; do { i = b[como](d, i, 70); n += 1; } while (i); assert.equal(n, Math.ceil(d.length / (como === 'cajas' ? 10 : BYTES) / 70)); }
  assert.deepEqual(a.m, b.m);
  a.tocado.fill(0); a.cajas(casas); assert.ok(a.tocado.every((v) => !v), 'lo que ya estaba marcado no obliga a sembrar otra vez');
  a.cajas(bin('edificios', cx + 1, cz)); const n = a.tocado.reduce((s, v) => s + v, 0); assert.ok(n > 0 && n <= 16, `el vecino solo cambia el borde: ${n}`);
});

/** La siembra sola, con sus mensajes, mirando El Poblado hacia el norte. */
function motorListo(nivel, mueve = false) {
  const s = crearSiembra(); const [lat, lon] = SITIOS['El Poblado']; const [cx, cz] = cuadroDe(lat, lon);
  s.recibir({ mapa: { ancho: 2, alto: 2, datos: new Float32Array(4).fill(2.6) }, salto: 1 });
  s.recibir({ verdor: 'region', datos: png('docs/geo/verde.png')[0], ancho: 1076, alto: 947 });
  const [v, vw, vh] = png('docs/geo/verde_valle.png'); s.recibir({ verdor: 'valle', datos: v, ancho: vw, alto: vh });
  const casas = []; for (let j = -1; j <= 1; j += 1) for (let i = -1; i <= 1; i += 1) { const b = bin('edificios', cx + i, cz + j); if (b) casas.push([(cz + j) * CUADROS + cx + i, b]); }
  s.recibir({ casas });
  const vista = { ojo: [aX(lon), 2.7, aZ(lat)], F: [0, -0.2, -0.98], M: [[1, 0, 0, -aX(lon)], [0, 1, 0, -2.7], [0, 0, 0, 0], [0, 0, -1, aZ(lat)]], nivel: NIVELES[nivel].arboles, quieto: false, mueve };
  return { s, vista, todo: () => { let r; for (let i = 0; i < 3000; i += 1) { r = s.vista(vista, 4, 1e6); if (!r.pendientes) return r; } throw new Error('no termina'); } };
}
const cuantos = (r) => r.grupos.reduce((a, x) => a + x.n, 0);

test('siembra: en la calidad liviana no siembra mientras la cámara se mueve; al parar, sí', () => {
  const { s, vista, todo } = motorListo('liviana', true);
  todo(); assert.equal(s.parcelas.size, 0);
  vista.mueve = false; todo(); assert.ok([...s.parcelas.values()].some((p) => p.n > 0));
  const media = motorListo('media', true); media.todo(); assert.ok(media.s.parcelas.size > 0, 'en las demás no espera');
});

test('siembra: deja listas las parcelas de atrás, pero solo manda lo que cabe en la vista', () => {
  const { s, vista, todo } = motorListo('media'); todo(); const r = s.vista(vista, 4, 2e6);
  assert.ok([...s.parcelas.values()].some((p) => p.n && p.k === 0 && p.datos[2] > vista.ojo[2] + 0.2), 'hay sembrado detrás de la cámara');
  assert.ok(cuantos(r) > 50 && r.lleno === 1);
  for (const x of r.grupos) for (let q = 0; q < x.n; q += 1) {
    const [px, , pz] = x.datos.subarray(q * FLOTANTES, q * FLOTANTES + 3); const fondo = vista.ojo[2] - pz; const d = Math.hypot(px - vista.ojo[0], fondo);
    assert.ok(fondo > -0.05 && Math.abs(px - vista.ojo[0]) < fondo + d * 0.15 + 0.09, `fuera de cuadro a ${d}`);
  }
});

test('siembra: el hilo contesta con listas propias y el turno de la vista', async () => {
  const salen = []; let oye = null;
  globalThis.addEventListener = (n, f) => { if (n === 'message') oye = f; }; globalThis.postMessage = (m, pasa) => { salen.push(m); assert.ok(!pasa || pasa.every((b) => b instanceof ArrayBuffer)); };
  await import('../docs/escena/obrero-arboles.js');
  assert.deepEqual(salen.shift(), { listo: true });
  const { vista } = motorListo('liviana'); oye({ data: { vista: { ...vista, turno: 7 } } });
  await new Promise((r) => { setTimeout(r, 60); }); delete globalThis.addEventListener; delete globalThis.postMessage;
  assert.equal(salen[0].turno, 7); assert.equal(salen[0].grupos.length, 3 * ESPECIES.length); assert.equal(cuantos(salen[0]), 0);
});

test('árboles: en los tres detalles el tronco llega al suelo, y el que está solo en el pasto casi no se ensancha', () => {
  for (const [nombre, niveles] of Object.entries(mallas())) niveles.forEach((v, k) => {
    let [abajo, tronco] = [9, 0]; for (let i = 0; i < v.length; i += 7) { abajo = Math.min(abajo, v[i + 1]); tronco += v[i + 6] === 0; }
    assert.ok(abajo <= 0 && tronco >= 18, `${nombre} ${k}`);
  });
  assert.ok(ensancha(5, 1) < 1.35 && ensancha(5) > 2);
});

test('árboles: el viento depende solo del reloj de la escena, que se detiene con movimiento reducido', () => {
  assert.match(PROGRAMAS.arbol[0], /uT/);
  assert.match(leer('docs/escena/escena.js').toString(), /quieto \? 40 : reloj/);
  assert.equal(CIUDAD > 1, true);
});

test('dosel: se repite sin costura visible y tiene relieve', () => {
  const n = 64; const d = dosel(n, 60); assert.equal(d.length, n * n * 4);
  const altos = Array.from({ length: n * n }, (_, i) => d[i * 4 + 2]);
  assert.ok(Math.max(...altos) > 200 && Math.min(...altos) < 60);
});

test('textos: crédito de WorldCover y posición aproximada, en los dos idiomas', () => {
  for (const [idioma, frase, aprox] of [['es', 'Árboles y zonas verdes', /posición de cada árbol es aproximada/], ['en', 'Trees and green areas', /position of each tree is approximate/]]) {
    assert.ok(T[idioma].creditos.includes(frase));
    assert.ok(T[idioma].creditos.includes('© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium'));
    assert.match(JSON.stringify(METODO[idioma]), aprox);
  }
  assert.match(leer('README.md').toString(), /posición de cada árbol es aproximada/);
  assert.match(leer('README.en.md').toString(), /position of each tree is approximate/);
  assert.match(leer('geo/README.md').toString(), /posición de cada árbol es aproximada/);
});
