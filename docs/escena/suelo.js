// El suelo afinado alrededor de las vías en 3D. Las celdas de la malla del relieve que toca una vía (86, 172 o 258 m) se
// cambian por una rejilla fina cuya altura respeta la rasante: bajo la calzada va medio metro por debajo, y a los lados sube
// o baja con el talud. Donde la vía ya no manda, la altura es la de la malla: por eso el borde cose solo, sin faldones.
//
// Trabaja por parcelas de 24 x 24 puntos del relieve (unos 2 km). Todo sale de la posición y de las vías cercanas, así que dos
// parcelas vecinas calculan lo mismo en su borde. La celda entera que toca una afinada se triangula en abanico: usa los puntos
// finos de esa arista, y entre lo grueso y lo fino no queda ninguna unión en T.
import { ENSANCHE } from './calle.js';
import { EXAGERACION, RELIEVE } from './geo.js';

export { ENSANCHE };
const M = EXAGERACION / 1000;
const [PUENTE, TUNEL, PILA] = [2, 4, 8];
export const LADO = 24; // puntos del relieve por parcela: divisible por los tres saltos
export const FINOS = [0, 12, 10, 8]; // partes de cada punto del relieve por salto: 7, 9 y 11 m
export const BAJO = 0.5; // m entre la calzada y el suelo que la sostiene
const BAJO_PUNTA = 0.18; // m en la punta que sigue como calle pintada: el paso no se nota
const LLEGA = 0.025; // km en que el suelo sube de BAJO a BAJO_PUNTA
export const BAJO_PUENTE = 2; // m del suelo al tablero: su espesor y algo de aire
const ALCANCE = 65; // m desde el borde de la vía hasta donde puede mover el suelo
const ANILLO = [45, 120]; // m del eje entre los que el relieve fino pasa a la malla gruesa (salto 2 y 3)
// Un puente bajo solo va sobre una hondonada de verdad: el suelo baja y vuelve a subir a lo largo de la vía. En ladera, donde la
// rasante simplemente va más alta que el suelo, la vía queda apoyada en un relleno.
const HONDONADA = 7; // m de rasante sobre el suelo que tiene que haber en lo más hondo
const HOYA = 6; // m que ese suelo queda por debajo de la recta entre el suelo de antes y el de después
const ALCANCE_HOYA = 0.08; // km a cada lado donde se miran esos dos puntos
const ESTRIBO = 4; // m: el puente empieza y termina donde el relleno ya es bajo, o donde la hondonada se acaba
const PUENTE_MIN = 0.024; // km
const RAMPA = 0.15; // pendiente con que el suelo sube a buscar la punta suelta de una vía (ahí sigue la calle pintada)
const SUELTA = 0.025; // km de esa punta que van en relleno y no en puente
const LADERA = 12; // m de desnivel en 100 m a la redonda: menos es terreno plano, y ahí va relleno

/** Reparte puntos intermedios cada `paso` km y les pone rumbo, distancia recorrida y bandera del tramo. */
export function repartir(tira, paso) {
  const p = []; let s = 0;
  for (let i = 0; i + 1 < tira.length; i += 1) {
    const a = tira[i]; const b = tira[i + 1]; const l = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(l / paso));
    for (let k = i ? 1 : 0; k <= n; k += 1) {
      const t = k / n; const m = (c) => a[c] + (b[c] - a[c]) * t;
      // Las banderas valen para el tramo que sale del punto.
      p.push({ x: m('x'), z: m('z'), y: m('y'), w: m('w'), izq: m('izq'), der: m('der'), f: k === n ? b.f : a.f & ~(k ? PILA : 0), s: s + l * t });
    }
    s += l;
  }
  p.forEach((q, i) => {
    const a = p[Math.max(0, i - 1)]; const b = p[Math.min(p.length - 1, i + 1)]; const h = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    q.nx = -(b.z - a.z) / h; q.nz = (b.x - a.x) / h; // la derecha según el sentido de los puntos
  });
  return p;
}

const uno = new Float32Array(1); const bits = new Uint32Array(uno.buffer);
/** El valor que guarda la tarjeta en una textura R16F: la malla se dibuja con él, así que las cuentas también. */
export function aMedia(v) {
  uno[0] = v; const e = (bits[0] >>> 23) & 255;
  if (e < 113) return Math.round(v * 16777216) / 16777216;
  const paso = 2 ** (e - 137); const n = v / paso; const r = Math.round(n);
  return (Math.abs(n - Math.trunc(n)) === 0.5 && r % 2 ? r - 1 : r) * paso;
}

/** Altura del triángulo de la malla de salto `s` en el punto (fx, fz) del relieve. Es la cuenta de terreno.enMalla. */
export function enTriangulo({ ancho, alto, datos }, s, fx, fz) {
  const i = Math.min(Math.floor(fx / s) * s, ancho - 2); const j = Math.min(Math.floor(fz / s) * s, alto - 2);
  const i1 = Math.min(i + s, ancho - 1); const j1 = Math.min(j + s, alto - 1);
  const u = (fx - i) / (i1 - i); const v = (fz - j) / (j1 - j);
  const a = datos[j * ancho + i]; const b = datos[j * ancho + i1]; const c = datos[j1 * ancho + i]; const d = datos[j1 * ancho + i1];
  return u + v <= 1 ? a + u * (b - a) + v * (c - a) : d + (1 - u) * (c - d) + (1 - v) * (b - d);
}
const aPunto = (mapa, x, z) => [
  Math.max(0, Math.min(1, (x - RELIEVE.x0) / RELIEVE.ancho)) * (mapa.ancho - 1),
  Math.max(0, Math.min(1, (z - RELIEVE.z0) / RELIEVE.alto)) * (mapa.alto - 1)];
export const naturalEn = (mapa, x, z) => { const [a, b] = aPunto(mapa, x, z); return enTriangulo(mapa, 1, a, b); };

/**
 * Parte cada tira en tramos { s0, s1, modo } (modo: 0 vía, PUENTE o TUNEL). Además de los puentes del dato, va en puente bajo
 * una hondonada de montaña (ver HONDONADA y HOYA); en ladera la vía va apoyada. Se decide contra el relieve fino, para que
 * las tres calidades tengan los mismos puentes. sueltas: 1 si nada sigue en su comienzo, 2 si nada sigue en su final; ahí el
 * puente se cambia por relleno, para que la vía llegue al suelo y no quede en el aire.
 */
export function tramosDe(tira, mapa, sueltas = 0) {
  if (tira.tramos?.mapa !== mapa) tira.tramos = { mapa };
  if (tira.tramos[sueltas]) return tira.tramos[sueltas];
  const p = []; let s = 0;
  for (let i = 0; i + 1 < tira.length; i += 1) {
    const a = tira[i]; const b = tira[i + 1]; const l = Math.hypot(b.x - a.x, b.z - a.z); const n = Math.max(1, Math.ceil(l / 0.01));
    for (let k = 0; k < n; k += 1) {
      const t = k / n; const [x, z, y] = [a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, a.y + (b.y - a.y) * t];
      p.push({ s: s + l * t, x, z, h: y - naturalEn(mapa, x, z) / M, modo: a.f & TUNEL ? TUNEL : a.f & PUENTE });
    }
    s += l;
  }
  const quebrado = ({ x, z }) => {
    let [lo, hi] = [Infinity, -Infinity];
    for (let k = 0; k < 8; k += 1) { const y = naturalEn(mapa, x + Math.cos(k * Math.PI / 4) * 0.1, z + Math.sin(k * Math.PI / 4) * 0.1) / M; lo = Math.min(lo, y); hi = Math.max(hi, y); }
    return hi - lo > LADERA;
  };
  const cota = (d, i, lado) => { let k = i; while (p[k + lado] && Math.abs(p[k].s - p[i].s) < d) k += lado; return p[k]; };
  for (const [i, q] of p.entries()) {
    q.g = naturalEn(mapa, q.x, q.z) / M; if (q.modo || q.h <= ESTRIBO) continue;
    const [a, b] = [cota(ALCANCE_HOYA, i, -1), cota(ALCANCE_HOYA, i, 1)]; const t = (q.s - a.s) / Math.max(1e-6, b.s - a.s);
    const [ga, gb] = [a, b].map((c) => naturalEn(mapa, c.x, c.z) / M); q.hoya = Math.min(ALCANCE_HOYA, q.s - a.s, b.s - q.s) < ALCANCE_HOYA / 3 ? 0 : ga + (gb - ga) * t - q.g;
  }
  for (let i = 0; i < p.length; i += 1) {
    const sirve = (q) => q && !q.modo && q.h > ESTRIBO && q.hoya > HOYA / 2;
    if (!sirve(p[i])) continue;
    let j = i; let pide = false;
    while (sirve(p[j])) { pide ||= p[j].h >= HONDONADA && p[j].hoya >= HOYA && quebrado(p[j]); j += 1; }
    if (pide) {
      // Hasta los estribos: mientras el suelo siga subiendo a buscar la vía. Donde deja de subir ya es ladera, y va relleno.
      let [a, b] = [i, j - 1]; const sigue = (k, de) => p[k] && !p[k].modo && p[k].h > ESTRIBO && p[k].h < p[de].h;
      while (sigue(a - 1, a)) a -= 1;
      while (sigue(b + 1, b)) b += 1;
      if ((p[b + 1]?.s ?? s) - p[a].s >= PUENTE_MIN) for (let k = a; k <= b; k += 1) p[k].modo = PUENTE;
      j = Math.max(j, b + 1);
    }
    i = j;
  }
  const punta = Math.min(SUELTA, s / 4);
  for (const q of p) if (q.modo === PUENTE && ((sueltas & 1 && q.s < punta) || (sueltas & 2 && q.s >= s - punta))) q.modo = 0;
  const lista = [];
  for (const q of p) { if (lista.at(-1)?.modo === q.modo) continue; if (lista.length) lista.at(-1).s1 = q.s; lista.push({ s0: q.s, s1: s, modo: q.modo }); }
  tira.tramos[sueltas] = lista;
  return lista;
}

/** Metros del suelo a la calzada en la distancia `s` (km) de una tira de largo `L`: casi nada en una punta suelta. */
export const bajoEn = (s, L, sueltas) => {
  const d = Math.min(sueltas & 1 ? s : Infinity, sueltas & 2 ? L - s : Infinity); const t = Math.max(0, Math.min(1, d / LLEGA));
  return t >= 1 ? BAJO : BAJO_PUNTA + (BAJO - BAJO_PUNTA) * t * t * (3 - 2 * t);
};

/** Los segmentos de una tira en metros desde la esquina de la caja, partidos donde cambia el modo. */
function piezasDe(tira, mapa, berma, sueltas) {
  if (tira.piezas?.mapa !== mapa) tira.piezas = { mapa };
  if (tira.piezas[sueltas]) return tira.piezas[sueltas];
  const tramos = tramosDe(tira, mapa, sueltas); const lista = []; let s = 0; let k = 0; const L = tramos.at(-1)?.s1 ?? 0;
  for (let i = 0; i + 1 < tira.length; i += 1) {
    const a = tira[i]; const b = tira[i + 1]; const l = Math.hypot(b.x - a.x, b.z - a.z); if (l < 1e-6) continue;
    const clase = Math.min(5, a.f >> 5); const alza = (6 - clase) * 0.04; const bm = Math.max(0.7, berma[clase] ?? 0);
    let t0 = 0;
    while (t0 < 1 - 1e-9) {
      while (k + 1 < tramos.length && tramos[k].s1 <= s + l * t0 + 1e-7) k += 1;
      const t1 = Math.min(1, (tramos[k].s1 - s) / l); const fin = k + 1 === tramos.length || t1 > 1 - 1e-7 ? 1 : t1;
      const en = (t) => ({ x: (a.x + (b.x - a.x) * t - RELIEVE.x0) * 1000, z: (a.z + (b.z - a.z) * t - RELIEVE.z0) * 1000, y: a.y + (b.y - a.y) * t + alza, w: ((a.w + (b.w - a.w) * t) / 2) * (1 + ENSANCHE) + bm, izq: a.izq + (b.izq - a.izq) * t, der: a.der + (b.der - a.der) * t });
      const [A, B] = [en(t0), en(fin)]; const largo = Math.hypot(B.x - A.x, B.z - A.z);
      if (largo > 1e-3) lista.push({ tira, A, B, largo, ux: (B.x - A.x) / largo, uz: (B.z - A.z) / largo, modo: tramos[k].modo, s0: s + l * t0, L, sueltas, antes: lista.at(-1) ?? null, sigue: null });
      if (lista.length > 1) lista.at(-2).sigue = lista.at(-1);
      t0 = fin;
    }
    s += l;
  }
  if (sueltas & 1 && lista.length) lista[0].sueltaA = true;
  if (sueltas & 2 && lista.length) lista.at(-1).sueltaB = true;
  tira.piezas[sueltas] = lista;
  return lista;
}

/** Las puntas de `tiras` dentro de la caja (km de la escena) que no tocan ninguna otra vía: Map de tira a 1, 2 o 3. */
function* puntasSueltas(tiras, [x0, z0, x1, z1]) {
  const cajas = tiras.map((t) => { const c = [Infinity, Infinity, -Infinity, -Infinity]; for (const q of t) { c[0] = Math.min(c[0], q.x); c[1] = Math.min(c[1], q.z); c[2] = Math.max(c[2], q.x); c[3] = Math.max(c[3], q.z); } return c; });
  const toca = (e, tira) => tiras.some((t, k) => {
    const c = cajas[k]; if (t === tira || e.x < c[0] - 0.003 || e.x > c[2] + 0.003 || e.z < c[1] - 0.003 || e.z > c[3] + 0.003) return false;
    for (let i = 0; i + 1 < t.length; i += 1) {
      const [a, b] = [t[i], t[i + 1]]; const [dx, dz] = [b.x - a.x, b.z - a.z]; const u = Math.max(0, Math.min(1, ((e.x - a.x) * dx + (e.z - a.z) * dz) / Math.max(1e-12, dx * dx + dz * dz)));
      if (Math.hypot(a.x + dx * u - e.x, a.z + dz * u - e.z) < 0.003 && Math.abs(a.y + (b.y - a.y) * u - e.y) < 3) return true;
    }
    return false;
  });
  const sueltas = new Map(); let k = 0;
  for (const t of tiras) { sueltas.set(t, [t[0], t.at(-1)].reduce((s, e, i) => s + (e.x > x0 && e.x < x1 && e.z > z0 && e.z < z1 && !toca(e, t) ? i + 1 : 0), 0)); if (++k % 24 === 0) yield; }
  return sueltas;
}

/**
 * La parcela (ci, cj) con las vías `tiras`. Devuelve null si ninguna vía la toca, o:
 * { vertices (7 por punto: a.x a.y | altura de la malla, cuánto se movió, su pendiente en x y z | m que mandó la vía), indices,
 *   celdas (las de la malla gruesa que reemplaza: [columna, fila]), en(x, z) altura del suelo ya afinado }
 */
export function* afinarPorPartes(mapa, salto, ci, cj, tiras, berma) {
  const { ancho, alto } = mapa; const s = salto; const k = FINOS[s];
  const [cx, cz] = [(RELIEVE.ancho * 1000) / (ancho - 1) / k, (RELIEVE.alto * 1000) / (alto - 1) / k];
  const [px0, pz0] = [ci * LADO, cj * LADO]; const [px1, pz1] = [Math.min(px0 + LADO, ancho - 1), Math.min(pz0 + LADO, alto - 1)];
  if (px1 <= px0 || pz1 <= pz0) return null;
  // Una celda gruesa de más a cada lado: dice si la vecina está afinada y da la pendiente del borde.
  const [ax, az] = [Math.max(0, px0 - s), Math.max(0, pz0 - s)]; const [bx, bz] = [Math.min(ancho - 1, px1 + s), Math.min(alto - 1, pz1 + s)];
  const nx = (bx - ax) * k + 1; const nz = (bz - az) * k + 1; const [I0, J0] = [ax * k, az * k];
  const n = nx * nz;
  const techo = new Float32Array(n).fill(Infinity); const piso = new Float32Array(n).fill(-Infinity); const eje = new Float32Array(n).fill(Infinity);
  const repisa = Math.hypot(cx, cz); const lomo = Math.max(cx, cz);
  const anillo = s > 1 ? ANILLO[1] : 0;
  const caja = [ax * k * cx, az * k * cz, bx * k * cx, bz * k * cz];
  const sube = (d) => (d <= 0 ? 0 : d + (d * d) / 20); const baja = (d) => (d <= 0 ? 0 : d / 1.5 + (d * d) / 20);

  const toca = []; const puntas = new Map();
  const llave = (q) => `${Math.round(q.x)},${Math.round(q.z)}`;
  const sueltas = yield* puntasSueltas(tiras, [RELIEVE.x0 + caja[0] / 1000 - 0.15, RELIEVE.z0 + caja[1] / 1000 - 0.15, RELIEVE.x0 + caja[2] / 1000 + 0.15, RELIEVE.z0 + caja[3] / 1000 + 0.15]);
  let turno = 0;
  for (const tira of tiras) {
    if (++turno % 8 === 0) yield;
    const piezas = piezasDe(tira, mapa, berma, sueltas.get(tira)); if (!piezas.length) continue;
    for (const [q, p] of [[piezas[0].A, piezas[0]], [piezas.at(-1).B, piezas.at(-1)]]) for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) {
      const l = llave({ x: q.x + i, z: q.z + j }); if (!puntas.has(l)) puntas.set(l, []); puntas.get(l).push(p);
    }
    for (const p of piezas) {
      if (p.modo === TUNEL) continue;
      const r = Math.max(ALCANCE + repisa + Math.max(p.A.w, p.B.w), anillo);
      if (Math.max(p.A.x, p.B.x) + r < caja[0] || Math.min(p.A.x, p.B.x) - r > caja[2] || Math.max(p.A.z, p.B.z) + r < caja[1] || Math.min(p.A.z, p.B.z) - r > caja[3]) continue;
      toca.push([p, r]);
    }
  }
  if (!toca.length) return null;
  const haySigue = (p, q, otro) => otro ?? (puntas.get(llave(q)) ?? []).find((o) => o !== p) ?? null;

  const puntas2 = [];
  for (const [p, r] of toca) {
    if (++turno % 12 === 0) yield;
    const { A, B, ux, uz, largo } = p; const puente = p.modo === PUENTE; const cerca = !puente && p.sueltas && ((p.sueltas & 1 && p.s0 < LLEGA) || (p.sueltas & 2 && p.L - p.s0 - largo / 1000 < LLEGA));
    const bajoDe = (a) => (puente ? BAJO_PUENTE : cerca ? bajoEn(p.s0 + a / 1000, p.L, p.sueltas) : BAJO); const [bajoA, bajoB] = [bajoDe(0), bajoDe(largo)];
    const [vA, vB] = [haySigue(p, A, p.antes), haySigue(p, B, p.sigue)];
    const i0 = Math.max(0, Math.ceil((Math.min(A.x, B.x) - r) / cx) - I0); const i1 = Math.min(nx - 1, Math.floor((Math.max(A.x, B.x) + r) / cx) - I0);
    const j0 = Math.max(0, Math.ceil((Math.min(A.z, B.z) - r) / cz) - J0); const j1 = Math.min(nz - 1, Math.floor((Math.max(A.z, B.z) + r) / cz) - J0);
    for (let j = j0; j <= j1; j += 1) for (let i = i0; i <= i1; i += 1) {
      const dx = (i + I0) * cx - A.x; const dz = (j + J0) * cz - A.z; const a = dx * ux + dz * uz; const lat = -dx * uz + dz * ux; const o = j * nx + i;
      if (a >= 0 && a <= largo) {
        const t = a / largo; const d = Math.abs(lat); if (d > r) continue;
        if (d < eje[o]) eje[o] = d;
        const w = A.w + (B.w - A.w) * t; const pend = lat < 0 ? A.izq + (B.izq - A.izq) * t : A.der + (B.der - A.der) * t;
        const y = A.y + (B.y - A.y) * t + pend * Math.min(d, w + repisa); const f = d - w;
        if (f > ALCANCE + repisa) continue;
        const bajo = cerca ? bajoDe(a) : bajoA;
        techo[o] = Math.min(techo[o], y - bajo + sube(f - repisa));
        if (!puente) piso[o] = Math.max(piso[o], y - bajo - baja(f - lomo));
        continue;
      }
      // Más allá de una punta: el lado de afuera de un quiebre, el final de la vía, un estribo o la boca de un túnel.
      const [Q, otro, propio] = a < 0 ? [A, vA, p.antes] : [B, vB, p.sigue]; const largoFuera = a < 0 ? -a : a - largo;
      const d = Math.hypot(largoFuera, lat); if (d > r) continue;
      if (propio && propio.modo !== TUNEL) {
        const e = a < 0 ? propio.B : propio.A; const b = ((i + I0) * cx - e.x) * propio.ux + ((j + J0) * cz - e.z) * propio.uz;
        if ((a < 0 ? b < 0 : b > 0) && propio.modo === p.modo) continue; // le toca a la pieza vecina
      }
      puntas2.push(o, d, Q.y - (a < 0 ? bajoA : bajoB), Q.w, otro?.modo === TUNEL ? largoFuera : -1, Math.abs(lat), puente ? 1 : 0, (a < 0 ? p.sueltaA : p.sueltaB) ? largoFuera : -1);
    }
  }
  // Las puntas, después: solo mandan donde no hay otra vía más cerca de lado (la que sigue en otra tira).
  yield;
  for (let q = 0; q < puntas2.length; q += 8) {
    const [o, d, y, w, boca, lat, puente, rampa] = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => puntas2[q + c]);
    if (boca >= 0) { // tierra adentro el corte se cierra enseguida: detrás del portal sigue la ladera
      const f = Math.max(boca - repisa, 0) * 3 + sube(lat - w - repisa);
      if (d < eje[o]) techo[o] = Math.min(techo[o], y + f);
    } else {
      if (d < eje[o] - 0.01) techo[o] = Math.min(techo[o], y + sube(d - w - repisa));
      if (!puente) piso[o] = Math.max(piso[o], y - (rampa < 0 ? baja(d - w) : RAMPA * rampa + baja(lat - w)));
    }
    if (d < eje[o]) eje[o] = d;
  }

  const malla = new Float64Array(n); const mueve = new Float32Array(n); const manda = new Float32Array(n);
  const natural = new Float64Array(n); const suelo = new Float64Array(n); const peso = new Float32Array(n); // antes del repaso
  const [ux1, uz1] = [Math.floor((ancho - 1) / s) * s, Math.floor((alto - 1) / s) * s]; // hasta donde hay celdas completas
  yield;
  for (let j = 0; j < nz; j += 1) { if (j % 16 === 15) yield; for (let i = 0; i < nx; i += 1) {
    const o = j * nx + i; const fx = ax + i / k; const fz = az + j / k; const g = enTriangulo(mapa, s, fx, fz); malla[o] = g; suelo[o] = g;
    const orilla = Math.max(0, Math.min(1, ux1 - fx, uz1 - fz)); if (eje[o] === Infinity || !orilla) continue;
    let base = g;
    if (s > 1) { const t = Math.max(0, Math.min(1, (ANILLO[1] - eje[o]) / (ANILLO[1] - ANILLO[0]))); if (t > 0) base = g + (enTriangulo(mapa, 1, fx, fz) - g) * t * t * (3 - 2 * t); }
    const h = Math.min(Math.max(base, piso[o] * M), techo[o] * M);
    natural[o] = base; suelo[o] = h; peso[o] = orilla;
  } }
  // Repaso: se mira la calzada cada 4 m. Donde un triángulo fino todavía asoma (dos vías pegadas, una boca), sus tres puntos
  // bajan lo que sobra. Cada punto baja lo más que le pidan, sin importar el orden: las parcelas vecinas dan lo mismo.
  const baja2 = new Float32Array(n);
  for (const tira of new Set(toca.map(([p]) => p.tira))) { if (++turno % 3 === 0) yield; const finas = repartir(tira, 0.004); const suelta = sueltas.get(tira); for (const q of finas) {
    if (q.f & TUNEL) continue;
    const [X, Z] = [(q.x - RELIEVE.x0) * 1000, (q.z - RELIEVE.z0) * 1000]; if (X < caja[0] - 20 || X > caja[2] + 20 || Z < caja[1] - 20 || Z > caja[3] + 20) continue;
    const clase = Math.min(5, q.f >> 5); const w = (q.w / 2) * (1 + ENSANCHE) + Math.max(0.7, berma[clase] ?? 0);
    const aire = suelta ? 0.6 * bajoEn(q.s, finas.at(-1).s, suelta) : 0.3;
    for (let l = -1; l <= 1; l += 0.25) {
      const [a, b] = [(X + q.nx * l * w) / cx - I0, (Z + q.nz * l * w) / cz - J0]; const i = Math.floor(a); const j = Math.floor(b); if (i < 0 || j < 0 || i >= nx - 1 || j >= nz - 1) continue;
      const [u, t] = [a - i, b - j]; const o = j * nx + i; const [B, C] = [o + 1, o + nx]; const A = u + t <= 1 ? o : C + 1;
      const h = A === o ? suelo[o] + u * (suelo[B] - suelo[o]) + t * (suelo[C] - suelo[o]) : suelo[A] + (1 - u) * (suelo[C] - suelo[A]) + (1 - t) * (suelo[B] - suelo[A]);
      const sobra = h / M - (q.y + (6 - clase) * 0.04 + (l < 0 ? q.izq : q.der) * Math.abs(l) * w) + aire;
      if (sobra > 0) for (const c of [A, B, C]) if (sobra > baja2[c]) baja2[c] = sobra;
    }
  } }
  for (let o = 0; o < n; o += 1) {
    if (!peso[o]) continue; const h = suelo[o] - baja2[o] * M;
    manda[o] = ((h - natural[o]) / M) * peso[o]; mueve[o] = Math.abs(h - malla[o]) < 1e-7 ? 0 : (h - malla[o]) * peso[o];
  }

  const ejeCeldas = (a, b, tope) => { const v = []; for (let i = Math.floor(a / s) * s; i < b; i += s) v.push([i, Math.min(i + s, tope)]); return v; };
  const xs = ejeCeldas(ax, bx, ancho - 1); const zs = ejeCeldas(az, bz, alto - 1);
  const fina = new Set(); const id = (i, j) => j * 4096 + i;
  for (const [z0, z1] of zs) { yield; for (const [x0, x1] of xs) {
    let si = false;
    for (let j = (z0 - az) * k; j <= (z1 - az) * k && !si; j += 1) for (let i = (x0 - ax) * k, o = j * nx + i; i <= (x1 - ax) * k; i += 1, o += 1) if (mueve[o] !== 0) { si = true; break; }
    if (si) fina.add(id(x0, z0));
  } }
  yield;
  const lugar = new Int32Array(n).fill(-1); const vertices = []; const indices = []; const celdas = [];
  const v = (i, j) => {
    const o = j * nx + i; if (lugar[o] >= 0) return lugar[o];
    const [i2, j2] = [Math.min(nx - 1, i + 1), Math.min(nz - 1, j + 1)]; const [i3, j3] = [Math.max(0, i - 1), Math.max(0, j - 1)];
    const fx = ax + i / k; const fz = az + j / k;
    // Los puntos que también son de la malla gruesa y no se movieron leen su altura de la textura (-1): salen idénticos.
    const propio = mueve[o] === 0 && (fx % s === 0 || fx === ancho - 1) && (fz % s === 0 || fz === alto - 1);
    vertices.push(fx / (ancho - 1), fz / (alto - 1), propio ? -1 : malla[o], mueve[o], ((mueve[j * nx + i2] - mueve[j * nx + i3]) / ((i2 - i3) * cx)) * 1000, ((mueve[j2 * nx + i] - mueve[j3 * nx + i]) / ((j2 - j3) * cz)) * 1000, manda[o]);
    lugar[o] = vertices.length / 7 - 1; return lugar[o];
  };
  const linea = ([i0, j0], [i1, j1], partida) => { const m = partida ? Math.max(Math.abs(i1 - i0), Math.abs(j1 - j0)) : 1; return Array.from({ length: m + 1 }, (_, q) => v(i0 + ((i1 - i0) * q) / m, j0 + ((j1 - j0) * q) / m)); };
  for (const [z0, z1] of zs) { yield; for (const [x0, x1] of xs) {
    if (x0 < px0 || x0 >= px1 || z0 < pz0 || z0 >= pz1) continue;
    if (++turno % 4 === 0) yield;
    const [i0, i1, j0, j1] = [(x0 - ax) * k, (x1 - ax) * k, (z0 - az) * k, (z1 - az) * k];
    if (fina.has(id(x0, z0))) {
      for (let j = j0; j < j1; j += 1) for (let i = i0; i < i1; i += 1) { const [a, b, c, d] = [v(i, j), v(i + 1, j), v(i, j + 1), v(i + 1, j + 1)]; indices.push(a, c, b, b, c, d); }
      celdas.push([x0 / s, z0 / s]);
      continue;
    }
    const [arriba, abajo, izq, der] = [fina.has(id(x0, z0 - s)), fina.has(id(x0, z0 + s)), fina.has(id(x0 - s, z0)), fina.has(id(x0 + s, z0))];
    if (!(arriba || abajo || izq || der)) continue;
    const [A, B, C, D] = [[i0, j0], [i1, j0], [i0, j1], [i1, j1]];
    for (const [Q, P] of [[linea(A, B, arriba), linea(A, C, izq)], [linea(D, C, abajo), linea(D, B, der)]]) {
      const punta = P.at(-1);
      for (let q = 1; q + 1 < Q.length; q += 1) indices.push(punta, Q[q + 1], Q[q]);
      for (let q = 0; q + 1 < P.length; q += 1) indices.push(Q[1], P[q], P[q + 1]);
    }
    celdas.push([x0 / s, z0 / s]);
  } }
  /** Cuánto se movió el suelo en (x, z), sobre los mismos triángulos finos. */
  const movido = (x, z) => {
    const [fx, fz] = aPunto(mapa, x, z); const [a, b] = [(fx - ax) * k, (fz - az) * k];
    const i = Math.max(0, Math.min(nx - 2, Math.floor(a))); const j = Math.max(0, Math.min(nz - 2, Math.floor(b))); const [u, w] = [Math.min(1, Math.max(0, a - i)), Math.min(1, Math.max(0, b - j))]; const o = j * nx + i;
    const [A, B, C, D] = [mueve[o], mueve[o + 1], mueve[o + nx], mueve[o + nx + 1]];
    return u + w <= 1 ? A + u * (B - A) + w * (C - A) : D + (1 - u) * (C - D) + (1 - w) * (B - D);
  };
  return { ci, cj, tramos: (t) => tramosDe(t, mapa, sueltas.get(t)), sueltas: (t) => sueltas.get(t) ?? 0, vertices: new Float32Array(vertices), indices: new Uint32Array(indices), celdas, movido, en: (x, z) => { const [a, b] = aPunto(mapa, x, z); return enTriangulo(mapa, s, a, b) + movido(x, z); } };
}

/** Corre de una vez un trabajo por partes y devuelve su resultado. */
export function deUna(partes) { let r; do r = partes.next(); while (!r.done); return r.value; }
/** La parcela entera de una vez; la escena la arma por partes para no trancar la imagen. */
export const afinar = (...a) => deUna(afinarPorPartes(...a));
