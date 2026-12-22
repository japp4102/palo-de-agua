// Árboles. Se siembran por parcelas fijas en el mundo: el mismo sitio da siempre los mismos árboles, así no bailan al moverse.
// Dónde hay árboles sale de geo/verde.png y geo/verde_valle.png (ESA WorldCover 2021 y OpenStreetMap). El lugar exacto de cada
// uno, su especie y su tamaño no son un dato. Ninguno nace sobre un techo, una calzada, la vía del metro, una cancha o el agua.
// Aquí no hay dibujo: esto corre en un hilo aparte (obrero-arboles.js) y arboles.js lo lleva a la tarjeta.
import { RELIEVE, aX, aZ, limitar, suave } from './geo.js';
import { crearTerreno } from './relieve.js';

export const CAJA_VALLE = Object.freeze({ x0: aX(-75.68), z0: aZ(6.37), ancho: aX(-75.49) - aX(-75.68), alto: aZ(6.07) - aZ(6.37) });
export const ESPECIES = Object.freeze(['ancha', 'redonda', 'alta', 'palma', 'florida']);
export const CUADROS = 48; // los de edificios; los de vías son la mitad
export const FLOTANTES = 8; // x y z alto, giro ancho tinte semilla
const LADO_X = RELIEVE.ancho / CUADROS;
const LADO_Z = RELIEVE.alto / CUADROS;
const CELDAS = 512; // por cuadro de ocupación: unos 3 m cada una
const [NX, NZ] = [20, 18]; // sitios por parcela
export const TAMANOS = 4; // tamaños de parcela: cada uno mide el doble del anterior y se ve el doble de lejos
const ALZA = 0.0013; // metros a la escena, con la misma exageración de los edificios
const MARGEN = 0.1; // lo que se guarda a los lados de la vista, como parte de la distancia: la lista llega unos cuadros después que la cámara
export const [TECHO, ORILLA, CALZADA] = [1, 2, 4]; // marcas de cada celda ocupada
/** Media calzada en km por clase (3 es el riel). Las mismas medidas con que se pinta la calle. */
const MEDIA = [0.0032, 0.005, 0.0075, 0.009];

const azar = (a, b, c) => { let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 2147483647 - 1274126177); h = Math.imul(h ^ (h >>> 13), 1274126177); h = Math.imul(h ^ (h >>> 16), 2246822519); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };

/** Lee los grados de verde: cada imagen trae 0 nada, 85 pasto, 170 árboles sueltos y 255 bosque. */
export function crearVerdor() {
  const mapas = {};
  const caja = { region: RELIEVE, valle: CAJA_VALLE };
  /** datos: un byte por punto, de norte a sur. */
  const poner = (cual, datos, ancho, alto) => {
    // Cuánto verde tiene el barrio: parte del terreno con árboles en cuadros de unos 150 m.
    const k = cual === 'valle' ? 8 : 2; const [bw, bh] = [Math.ceil(ancho / k), Math.ceil(alto / k)];
    const barrio = new Float32Array(bw * bh);
    for (let y = 0; y < alto; y += 1) for (let x = 0; x < ancho; x += 1) if (datos[y * ancho + x] > 127) barrio[((y / k) | 0) * bw + ((x / k) | 0)] += 1 / (k * k);
    mapas[cual] = { ...caja[cual], datos, w: ancho, h: alto, barrio, bw, bh };
  };
  const de = (x, z) => { const v = mapas.valle; return v && x > v.x0 && x < v.x0 + v.ancho && z > v.z0 && z < v.z0 + v.alto ? v : mapas.region; };
  const suaveEn = (m, d, w, h, x, z) => {
    const a = limitar(((x - m.x0) / m.ancho) * w - 0.5, 0, w - 1.001); const b = limitar(((z - m.z0) / m.alto) * h - 0.5, 0, h - 1.001);
    const i = a | 0; const j = b | 0; const f = a - i; const g = b - j; const k = j * w + i;
    return (d[k] * (1 - f) + d[k + 1] * f) * (1 - g) + (d[k + w] * (1 - f) + d[k + w + 1] * f) * g;
  };
  return {
    poner,
    get version() { return (mapas.region ? 1 : 0) + (mapas.valle ? 2 : 0); },
    /** De 0 a 1. */
    en(x, z) { const m = de(x, z); return m ? suaveEn(m, m.datos, m.w, m.h, x, z) / 255 : 0; },
    barrio(x, z) { const m = de(x, z); return m ? suaveEn(m, m.barrio, m.bw, m.bh, x, z) : 0; },
  };
}

const BLOQUE = 6; // cada bloque de la rejilla mide 2^6 celdas: lo mismo que la parcela más pequeña
const POR_LADO = CELDAS >> BLOQUE;
/**
 * Marca en una rejilla lo que ocupan los edificios, las calles, el riel y las canchas de un cuadro de 1,6 km.
 * `cajas` y `tramos` empiezan en el registro `desde`, leen hasta `cuantos` y devuelven en cuál van (0 si ya acabaron).
 */
export function crearOcupado(cx, cz) {
  const m = new Uint8Array(CELDAS * CELDAS);
  const tocado = new Uint8Array(POR_LADO * POR_LADO); // bloques en los que algo cambió
  const [x0, z0] = [RELIEVE.x0 + cx * LADO_X, RELIEVE.z0 + cz * LADO_Z];
  const [px, pz] = [LADO_X / CELDAS, LADO_Z / CELDAS];
  const rango = (a, b, o, p) => [Math.max(0, Math.floor((a - o) / p)), Math.min(CELDAS - 1, Math.floor((b - o) / p))];
  const poner = (i, j, que) => {
    const k = j * CELDAS + i; if (m[k] & que) return;
    m[k] |= que;
    // La holgura de un árbol mira unos metros alrededor: junto al borde cuenta también para el bloque vecino.
    for (const b of [Math.max(0, j - 3) >> BLOQUE, Math.min(CELDAS - 1, j + 3) >> BLOQUE]) for (const a of [Math.max(0, i - 3) >> BLOQUE, Math.min(CELDAS - 1, i + 3) >> BLOQUE]) tocado[b * POR_LADO + a] = 1;
  };
  return {
    m, tocado,
    /** Registros de 10 bytes: centro x z, medidas en decímetros, giro. El margen cubre media celda y algo más. */
    cajas(bytes, desde = 0, cuantos = Infinity) {
      const margen = 0.0024; const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const fin = Math.min(Math.floor(d.byteLength / 10), desde + cuantos);
      for (let o = desde * 10; o < fin * 10; o += 10) {
        const x = RELIEVE.x0 + (d.getUint16(o, true) / 65535) * RELIEVE.ancho; const z = RELIEVE.z0 + (d.getUint16(o + 2, true) / 65535) * RELIEVE.alto;
        const a = d.getUint16(o + 4, true) * 5e-5 + margen; const b = d.getUint16(o + 6, true) * 5e-5 + margen; const r = a + b;
        if (x + r < x0 || z + r < z0 || x - r > x0 + LADO_X || z - r > z0 + LADO_Z) continue;
        const g = (d.getUint8(o + 8) / 255) * Math.PI; const c = Math.cos(g); const s = Math.sin(g);
        const ex = Math.abs(c) * a + Math.abs(s) * b; const ez = Math.abs(s) * a + Math.abs(c) * b;
        const [i0, i1] = rango(x - ex, x + ex, x0, px); const [j0, j1] = rango(z - ez, z + ez, z0, pz);
        for (let j = j0; j <= j1; j += 1) for (let i = i0; i <= i1; i += 1) {
          const qx = x0 + (i + 0.5) * px - x; const qz = z0 + (j + 0.5) * pz - z;
          if (Math.abs(qx * c + qz * s) <= a && Math.abs(qz * c - qx * s) <= b) poner(i, j, TECHO);
        }
      }
      return fin * 10 + 10 > d.byteLength ? 0 : fin;
    },
    /** Registros de 10 bytes: x0 z0 x1 z1 y clase. Marca la calzada con su andén y, aparte, la orilla donde cabe un árbol de calle. */
    tramos(bytes, desde = 0, cuantos = Infinity) {
      const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const hasta = Math.min(Math.floor(d.byteLength / 10), desde + cuantos);
      for (let o = desde * 10; o < hasta * 10; o += 10) {
        const ax = RELIEVE.x0 + (d.getUint16(o, true) / 65535) * RELIEVE.ancho; const az = RELIEVE.z0 + (d.getUint16(o + 2, true) / 65535) * RELIEVE.alto;
        const bx = RELIEVE.x0 + (d.getUint16(o + 4, true) / 65535) * RELIEVE.ancho; const bz = RELIEVE.z0 + (d.getUint16(o + 6, true) / 65535) * RELIEVE.alto;
        const clase = d.getUint8(o + 8); const r = (MEDIA[clase] ?? MEDIA[0]) + 0.0028; const fuera = r + 0.007;
        const [minX, maxX, minZ, maxZ] = [Math.min(ax, bx) - fuera, Math.max(ax, bx) + fuera, Math.min(az, bz) - fuera, Math.max(az, bz) + fuera];
        if (maxX < x0 || maxZ < z0 || minX > x0 + LADO_X || minZ > z0 + LADO_Z) continue;
        const dx = bx - ax; const dz = bz - az; const l2 = dx * dx + dz * dz || 1e-12;
        const [i0, i1] = rango(minX, maxX, x0, px); const [j0, j1] = rango(minZ, maxZ, z0, pz);
        for (let j = j0; j <= j1; j += 1) for (let i = i0; i <= i1; i += 1) {
          const qx = x0 + (i + 0.5) * px - ax; const qz = z0 + (j + 0.5) * pz - az;
          const u = limitar((qx * dx + qz * dz) / l2, 0, 1); const e = (qx - dx * u) ** 2 + (qz - dz * u) ** 2;
          if (e < r * r) poner(i, j, CALZADA); else if (e < fuera * fuera && clase < 3) poner(i, j, ORILLA);
        }
      }
      return hasta * 10 + 10 > d.byteLength ? 0 : hasta;
    },
    en(x, z) {
      const i = Math.floor((x - x0) / px); const j = Math.floor((z - z0) / pz);
      return i < 0 || j < 0 || i >= CELDAS || j >= CELDAS ? 0 : m[j * CELDAS + i];
    },
  };
}

/** Dice si en un punto hay agua, con el mismo umbral con que se empieza a pintar. */
export const aguaDe = (d, ancho, alto) => (x, z) => {
  const a = limitar(((x - RELIEVE.x0) / RELIEVE.ancho) * ancho - 0.5, 0, ancho - 1.001); const b = limitar(((z - RELIEVE.z0) / RELIEVE.alto) * alto - 0.5, 0, alto - 1.001);
  const i = a | 0; const j = b | 0; const f = a - i; const g = b - j; const k = j * ancho + i;
  return (d[k] * (1 - f) + d[k + 1] * f) * (1 - g) + (d[k + ancho] * (1 - f) + d[k + ancho + 1] * f) * g > 66;
};

/** Rectángulo de una parcela. k es su tamaño: 0 mide unos 200 m y cada una de las siguientes, el doble. */
export const parcela = (k, i, j) => { const t = 2 ** (k - 3); return { x0: RELIEVE.x0 + i * LADO_X * t, z0: RELIEVE.z0 + j * LADO_Z * t, ancho: LADO_X * t, alto: LADO_Z * t }; };

// Alto en metros y ancho de la copa como parte del alto.
const PORTE = { ancha: [10, 15, 1.45, 1.8], redonda: [6.5, 12, 0.78, 1.02], alta: [12, 20, 0.3, 0.42], palma: [8, 15, 0.42, 0.56], florida: [7, 11, 0.85, 1.05] };

/**
 * Siembra una parcela. mundo: { verdor, ocupado(x, z), agua(x, z), altura(x, z) }.
 * Devuelve { n, ciudad, datos, especie, suelto }: FLOTANTES números por árbol. La parte entera del tinte es la paleta:
 * 0 ciudad, 1 monte, 2 guayacán amarillo, 3 guayacán rosado, 4 yarumo blanco. suelto: 1 si está solo en el pasto.
 */
export function sembrar(mundo, k, i, j) {
  const q = parcela(k, i, j); const { verdor } = mundo;
  const arboles = [];
  const [dx, dz] = [q.ancho / NX, q.alto / NZ];
  for (let b = 0; b < NZ; b += 1) for (let a = 0; a < NX; a += 1) {
    const [ga, gb] = [i * NX + a, j * NZ + b];
    // En la ciudad el espacio libre es poco: se prueban varios sitios dentro de la misma celda.
    for (let intento = 0; intento < 4; intento += 1) {
      const s = k * 64 + intento * 8;
      const x = q.x0 + (a + 0.04 + 0.92 * azar(ga, gb, s + 1)) * dx; const z = q.z0 + (b + 0.04 + 0.92 * azar(ga, gb, s + 2)) * dz;
      if (x < RELIEVE.x0 + 0.1 || z < RELIEVE.z0 + 0.1 || x > RELIEVE.x0 + RELIEVE.ancho - 0.1 || z > RELIEVE.z0 + RELIEVE.alto - 0.1) break;
      const v = verdor.en(x, z); const barrio = verdor.barrio(x, z);
      const suerte = azar(ga, gb, k * 64 + 3);
      const oc = mundo.ocupado(x, z);
      if (oc & (TECHO | CALZADA)) continue;
      // Bosque lleno, árboles sueltos, y en el potrero unos pocos agrupados. Donde el satélite solo ve construcción, unos
      // cuantos a la orilla de la calle, más mientras más verde tenga el barrio.
      const potrero = 0.03 + 0.22 * suave(0.6, 0.8, azar(Math.floor(x * 9), Math.floor(z * 9), 5));
      let quiere = v > 0.42 ? 0.72 + 0.28 * suave(0.55, 0.9, v) : v > 0.17 ? Math.max(potrero, (v - 0.33) * 5) : 0;
      if (oc & ORILLA) quiere = Math.max(quiere, limitar(0.1 + barrio * 2.2, 0, 0.62));
      if (suerte >= quiere) continue;
      if (mundo.agua(x, z)) continue;
      // Holgura hasta el techo más cercano: con poco espacio, árbol pequeño, palma o ciprés.
      let holgura = 9; let pegado = false; // pegado: una calzada a menos de 6 m, donde una copa ancha la taparía
      for (let c = 0; c < 6 && !pegado; c += 1) pegado = (mundo.ocupado(x + Math.cos(c * 1.047) * 6e-3, z + Math.sin(c * 1.047) * 6e-3) & CALZADA) > 0;
      for (const r of [3.4, 6.5]) { for (let c = 0; c < 6 && holgura === 9; c += 1) if (mundo.ocupado(x + Math.cos(c * 1.047) * r * 1e-3, z + Math.sin(c * 1.047) * r * 1e-3) & TECHO) holgura = r; if (holgura < 9) break; }
      const monte = v > 0.8 && barrio > 0.6; const alto = mundo.altura(x, z);
      const e1 = azar(ga, gb, k * 64 + 4); const e2 = azar(ga, gb, k * 64 + 5); const e3 = azar(ga, gb, k * 64 + 6); const e4 = azar(ga, gb, k * 64 + 7);
      let cual;
      if (monte) cual = e1 < 0.08 ? 0 : e1 < (alto > 3.9 ? 0.6 : 0.8) ? 1 : e1 < 0.95 ? 2 : e1 < 0.965 ? 3 : 1;
      else cual = e1 < 0.2 ? 0 : e1 < 0.58 ? 1 : e1 < 0.7 ? 2 : e1 < 0.86 ? 3 : 4;
      if ((holgura < 9 || pegado) && cual === 0) cual = 1;
      const [h0, h1, a0, a1] = PORTE[ESPECIES[cual]];
      const suelto = v < 0.6 && !(oc & ORILLA);
      let h = h0 + (h1 - h0) * e2; const ancho = (a0 + (a1 - a0) * e3) * (suelto && !cual ? 0.8 : 1); // solo en el potrero, la copa es más recogida
      if (monte && cual !== 2) h *= 1.22;
      if (holgura < 9 && cual !== 3) h = Math.min(h, ((holgura + 1.2) * 2) / ancho);
      if (pegado && cual !== 3) h = Math.min(h, 7.5 / ancho);
      let paleta = monte ? 1 : 0;
      if (cual === 4) { const flor = 1 - 0.85 * suave(0.3, 0.6, barrio); paleta = e4 < 0.24 * flor ? 2 : e4 > 1 - 0.18 * flor ? 3 : 0; }
      else if (monte && cual === 1 && e4 < 0.045) paleta = 4;
      else if (monte && cual === 1 && e4 > 0.994) paleta = 2;
      arboles.push({ cual, monte, suelto, d: [x, alto, z, h * ALZA, e4 * 6.2832, ancho, paleta + 0.02 + e3 * 0.95, e2] });
      break;
    }
  }
  // Primero los de la ciudad: son pocos y se dibujan hasta más lejos.
  arboles.sort((a, b) => a.monte - b.monte);
  return { n: arboles.length, ciudad: arboles.filter((a) => !a.monte).length, datos: new Float32Array(arboles.flatMap((a) => a.d)), especie: Uint8Array.from(arboles, (a) => a.cual), suelto: Uint8Array.from(arboles, (a) => a.suelto) };
}

/** Cuánto se ve un árbol a la distancia d si su clase llega hasta `fin`: crece desde el suelo, sin aparecer de golpe. */
export const CIUDAD = 2.2; // los de la ciudad se ven hasta esta cantidad de veces más lejos que los del monte
export const crece = (d, fin) => 1 - suave(fin * 0.62, fin, d);
/** De lejos quedan pocos y cada uno representa a sus vecinos: la copa se ensancha poco a poco. El que está solo en el pasto, casi nada. */
export const ensancha = (d, suelto = 0) => 1 + (suelto ? 0.3 : 1.2) * suave(0.35, 5, d);

const TAJADA = 300; // registros que se marcan entre una mirada al reloj y la siguiente
const REJAS = 36; // rejillas de ocupación en memoria, de 256 KB cada una
export const GRUPOS = 3 * ESPECIES.length; // detalle por especie

/**
 * Lleva la cuenta de lo sembrado y elige lo que se ve. Se alimenta con mensajes (recibir) para poder correr en otro hilo.
 */
export function crearSiembra() {
  const verdor = crearVerdor(); const terreno = crearTerreno();
  const parcelas = new Map(); const rejas = new Map();
  const casas = new Map(); const vias = new Map(); let canchas = null; let riel = null;
  let agua = () => false;
  let novedad = 0; // sube cuando llega un cuadro de edificios o de calles, el riel o las canchas
  let base = 0; // sube cuando cambia el verde, el agua o el relieve: hay que volver a sembrar
  let piden = new Set(); let porPedir = new Set();
  let vez = 0; let ultima = null;
  const grupos = Array.from({ length: GRUPOS }, () => ({ n: 0, datos: new Float32Array(64 * FLOTANTES) }));
  const pies = { n: 0, datos: new Float32Array(64 * 4) };
  const lugar = (x, n) => { if ((x.n + 1) * n > x.datos.length) { const mas = new Float32Array(x.datos.length * 2); mas.set(x.datos); x.datos = mas; } x.n += 1; return (x.n - 1) * n; };

  const mundo = {
    verdor, agua: (x, z) => agua(x, z), altura: (x, z) => terreno.enMalla(x, z),
    ocupado(x, z) {
      const [cx, cz] = [Math.floor((x - RELIEVE.x0) / LADO_X), Math.floor((z - RELIEVE.z0) / LADO_Z)];
      if (ultima?.cx !== cx || ultima.cz !== cz) ultima = rejas.get(cz * CUADROS + cx) ?? { cx, cz, o: null };
      return ultima.o ? ultima.o.en(x, z) : 0;
    },
  };

  /** Todo lo que puede ocupar un cuadro: sus edificios y los de los vecinos, las calles, las canchas y el riel. */
  function fuentesDe(cx, cz) {
    const f = [];
    for (let j = -1; j <= 1; j += 1) for (let i = -1; i <= 1; i += 1) { const d = casas.get((cz + j) * CUADROS + cx + i); if (d) f.push([`c${j}${i}`, 'cajas', d]); }
    for (const j of [cz >> 1, (cz >> 1) + ((cz & 1) ? 1 : -1)]) for (const i of [cx >> 1, (cx >> 1) + ((cx & 1) ? 1 : -1)]) { const d = vias.get(j * CUADROS + i); if (d) f.push([`v${j}_${i}`, 'tramos', d]); }
    if (canchas) f.push(['canchas', 'cajas', canchas]);
    if (riel) f.push([`riel${riel.length}`, 'tramos', riel]);
    return f;
  }
  function reja(cx, cz) {
    const id = cz * CUADROS + cx; let r = rejas.get(id);
    if (!r) { r = { cx, cz, o: null, hechas: new Set(), antes: null, faltan: [], va: 0, vista: -1, uso: 0, bloques: new Uint16Array(POR_LADO * POR_LADO) }; rejas.set(id, r); ultima = null; }
    if (r.vista !== novedad) { r.vista = novedad; r.va = 0; r.faltan = fuentesDe(cx, cz).filter((f) => !r.hechas.has(f[0])); }
    r.uso = vez;
    return r;
  }
  /**
   * Marca lo que falte de un cuadro, por tajadas. Lo que llega nuevo se suma a lo ya marcado, y solo se vuelve a sembrar
   * donde algo cambió. Devuelve falso si se acabó el tiempo antes de terminar.
   */
  function alDia(r, tarde) {
    if (r.o && !r.faltan.length) return true;
    if (!r.o) {
      r.o = crearOcupado(r.cx, r.cz); r.va = 0; r.faltan = fuentesDe(r.cx, r.cz);
      const vivas = [...rejas.values()].filter((x) => x.o);
      if (vivas.length > REJAS) for (const x of vivas.sort((a, b) => a.uso - b.uso).slice(0, vivas.length - REJAS)) if (x !== r) { x.o = null; x.antes ??= x.hechas; x.hechas = new Set(); }
    }
    while (r.faltan.length) {
      const [nombre, como, bytes] = r.faltan[0];
      r.va = r.o[como](bytes, r.va, TAJADA);
      if (!r.va) { r.hechas.add(nombre); r.faltan.shift(); }
      if (tarde() && r.faltan.length) return false;
    }
    const { tocado } = r.o;
    // Si solo se rehizo una rejilla que se había soltado, sus parcelas siguen siendo buenas.
    if (!r.antes || [...r.hechas].some((n) => !r.antes.has(n))) tocado.forEach((t, k) => { r.bloques[k] += t; });
    tocado.fill(0); r.antes = null;
    return true;
  }
  /** Cambia cuando cambia lo ocupado debajo de la parcela. */
  const claveDe = (r, k, i, j) => { const n = 2 ** k; const p = 8 >> k; const [a, b] = [(i % p) * n, (j % p) * n]; let s = 0; for (let y = b; y < b + n; y += 1) for (let x = a; x < a + n; x += 1) s += r.bloques[y * POR_LADO + x]; return s; };

  return {
    verdor, parcelas,
    recibir(m) {
      if (m.verdor) { verdor.poner(m.verdor, m.datos, m.ancho, m.alto); base += 1; }
      if (m.agua) { agua = aguaDe(m.agua, m.ancho, m.alto); base += 1; }
      if (m.mapa) { terreno.poner(m.mapa); base += 1; }
      if (m.salto && m.salto !== terreno.salto) { terreno.salto = m.salto; base += 1; }
      if (m.canchas) { canchas = m.canchas; novedad += 1; }
      if (m.riel) { riel = m.riel; novedad += 1; }
      if (m.casas) { for (const [id, d] of m.casas) casas.set(id, d); novedad += 1; }
      if (m.vias) { for (const [id, d] of m.vias) vias.set(id, d); novedad += 1; }
      if (m.piden) { piden = new Set(m.piden); porPedir = new Set(m.porPedir); }
    },
    /**
     * Elige los árboles que se ven y los reparte por especie y detalle. v: { ojo, F, M, nivel, quieto, mueve }; ahora en ms.
     * Siembra hasta gastar `tope` ms. Devuelve { grupos, pies, pendientes, espera, naciendo, lleno }.
     */
    vista({ ojo, F, M, nivel, quieto, mueve }, tope, ahora = performance.now()) {
      const t0 = performance.now(); const tarde = () => performance.now() - t0 > tope;
      const { alcance, detalle, medio, sombra } = nivel;
      const nada = !terreno.mapa || !verdor.version;
      vez += 1; ultima = null;
      const planos = M ? [[0, 1], [0, -1], [1, 1], [1, -1]].map(([f, s]) => { const p = M[3].map((w, k) => w + s * M[f][k]); const l = Math.hypot(p[0], p[1], p[2]); return p.map((w) => w / l); }) : [];
      const ve = (x, y, z, r) => { for (const p of planos) if (p[0] * x + p[1] * y + p[2] * z + p[3] < -r) return false; return true; };
      const ven = []; const faltan = []; let [cerca, puestas] = [0, 0];
      const sobre = Math.max(0, ojo[1] - terreno.enMalla(ojo[0], ojo[2]) - 0.9);
      for (let k = 0; k < TAMANOS && !nada; k += 1) {
        const fin = alcance * 2 ** k * CIUDAD; if (sobre > fin) continue;
        const t = 2 ** (k - 3); const [lx, lz] = [LADO_X * t, LADO_Z * t]; const max = CUADROS / t;
        const [i0, i1] = [Math.floor((ojo[0] - fin - RELIEVE.x0) / lx), Math.floor((ojo[0] + fin - RELIEVE.x0) / lx)]; const [j0, j1] = [Math.floor((ojo[2] - fin - RELIEVE.z0) / lz), Math.floor((ojo[2] + fin - RELIEVE.z0) / lz)];
        for (let j = Math.max(0, j0); j <= Math.min(max - 1, j1); j += 1) for (let i = Math.max(0, i0); i <= Math.min(max - 1, i1); i += 1) {
          const x = RELIEVE.x0 + (i + 0.5) * lx; const z = RELIEVE.z0 + (j + 0.5) * lz;
          const d = Math.hypot(Math.max(0, Math.abs(x - ojo[0]) - lx / 2), Math.max(0, Math.abs(z - ojo[2]) - lz / 2));
          if (d > fin) continue;
          const visible = ve(x, terreno.enMalla(x, z), z, Math.hypot(lx, lz) / 2 + 0.35 + 0.25 * t + d * 0.1);
          // Las cercanas se siembran aunque queden a los lados o atrás: así ya están al girar.
          if (!visible && k > 1) continue;
          const id = (k * 512 + i) * 512 + j; const p = parcelas.get(id);
          const r = reja(Math.floor(i * t), Math.floor(j * t));
          if (r.faltan.length || !p?.datos || p.base !== base || p.clave !== claveDe(r, k, i, j)) faltan.push([(visible ? 0 : 1e3) + d * (p?.datos ? 2 : 1), k, i, j, r, id]);
          if (visible && !k && d < alcance * 0.8) { cerca += 1; if (p?.datos) puestas += 1; }
          if (p) { p.uso = vez; p.d = d; if (visible && p.n) ven.push(p); }
        }
      }
      let [pendientes, espera] = [false, false];
      // En la calidad liviana no se siembra mientras la cámara se mueve.
      if (faltan.length && !(mueve && nivel.quieta)) {
        faltan.sort((a, b) => a[0] - b[0]);
        for (const [orden, k, i, j, r, id] of faltan) {
          if (tarde()) { pendientes = true; break; }
          const viejo = parcelas.get(id); const cuadro = r.cz * CUADROS + r.cx; const calles = (r.cz >> 1) * CUADROS + (r.cx >> 1) + 1e4;
          // Sin sus edificios todavía, mejor esperar un momento que poner un árbol donde va un techo.
          if (!viejo?.datos) {
            const lleva = viejo ? ahora - viejo.primero : 0; const llega = piden.has(cuadro) || piden.has(calles);
            if (orden >= 1e3 && (llega || porPedir.has(cuadro))) continue;
            if ((lleva < 6000 && llega) || (lleva < 1500 && porPedir.has(cuadro))) { if (!viejo) parcelas.set(id, { k, n: 0, desde: 0, primero: ahora, uso: vez }); espera = true; continue; }
          }
          if (!alDia(r, tarde)) { pendientes = true; break; }
          const clave = claveDe(r, k, i, j);
          if (viejo?.datos && viejo.base === base && viejo.clave === clave) continue;
          if (!r.o) continue;
          const s = sembrar(mundo, k, i, j);
          parcelas.set(id, { k, clave, base, uso: vez, desde: viejo?.n ? viejo.desde : ahora, ...s });
        }
        if (parcelas.size > 900) for (const [id, p] of parcelas) if (p.uso < vez - 60) parcelas.delete(id);
      }
      const naciendo = !quieto && ven.some((p) => ahora - p.desde < 900);
      for (const x of grupos) x.n = 0;
      pies.n = 0;
      ven.sort((a, b) => a.d - b.d); // de cerca a lejos: lo de adelante tapa y ahorra pintura
      for (const p of ven) {
        const { datos } = p;
        const nace = quieto ? 1 : suave(0, 800, ahora - p.desde);
        const lejos = alcance * 2 ** p.k; const hasta = p.d > lejos ? p.ciudad : p.n;
        for (let q = 0; q < hasta; q += 1) {
          const o = q * FLOTANTES; const [x, y, z, h] = [datos[o], datos[o + 1], datos[o + 2], datos[o + 3]];
          const dx = x - ojo[0]; const dy = y - ojo[1]; const dz = z - ojo[2];
          const a = q < p.ciudad ? lejos * CIUDAD : lejos * 0.85;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > a * a || dx * F[0] + dy * F[1] + dz * F[2] < -0.02) continue;
          const d = Math.sqrt(d2);
          if (!ve(x, y + h * 0.5, z, h * 1.6 + 0.012 + d * MARGEN)) continue;
          const f = crece(d, a) * nace * suave(0.012, 0.03, d); if (f < 0.04) continue;
          const solo = p.suelto[q]; const gordo = ensancha(d, solo); const sube = 1 + (gordo - 1) * (solo ? 1 : 0.6);
          // El detalle depende de cuánto ocupa en la pantalla.
          const cual = d < detalle * (0.7 + h * 25) ? 0 : d < medio ? 1 : 2; const especie = p.especie[q];
          const g = grupos[cual * ESPECIES.length + especie]; const w = lugar(g, FLOTANTES);
          const alto = h * f * sube; const copa = (datos[o + 5] * gordo) / sube;
          g.datos[w] = x; g.datos[w + 1] = y; g.datos[w + 2] = z; g.datos[w + 3] = alto;
          g.datos[w + 4] = datos[o + 4]; g.datos[w + 5] = copa; g.datos[w + 6] = datos[o + 6]; g.datos[w + 7] = datos[o + 7];
          // Al que no proyecta su sombra se le pone una mancha al pie. En el bosque cerrado no hace falta.
          if (cual >= sombra && q < p.ciudad) { const s = lugar(pies, 4); pies.datos[s] = x; pies.datos[s + 1] = y; pies.datos[s + 2] = z; pies.datos[s + 3] = alto * Math.max(0.3, copa * 0.58); }
        }
      }
      return { grupos, pies, pendientes, espera, naciendo, lleno: nada ? 0 : cerca ? puestas / cerca : 1 };
    },
  };
}
