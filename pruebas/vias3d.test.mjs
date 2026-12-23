// Vías en 3D: revisa los archivos de docs/geo/vias3d contra el formato de geo/README.md y contra el relieve que dibuja la escena.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { png } from './png.mjs';

const url = (r) => new URL(`../${r}`, import.meta.url);
const CARPETA = 'docs/geo/vias3d/';
const indice = JSON.parse(readFileSync(url(`${CARPETA}indice.json`), 'utf8'));
const [L0, L1, B0, B1] = [-75.92, -75.20, 5.99, 6.62];
const [ANCHO, ALTO] = [(L1 - L0) * 110600, (B1 - B0) * 111200];
const [CX, CZ, M] = [ANCHO / indice.nx, ALTO / indice.nz, indice.margen];
const TOPE = [0.08, 0.10, 0.10, 0.12, 0.16, 0.22]; // por código de clase: troncal, enlace, primaria, secundaria, terciaria, menor

// Suelo como lo dibuja la escena (triángulos de relieve.png).
const R = png(readFileSync(url('docs/geo/relieve.png')));
const H = (i, j) => (R.rgba[(j * R.ancho + i) * R.canales] * 256 + R.rgba[(j * R.ancho + i) * R.canales + 1]) / 16;
function suelo(x, z) {
  const fx = Math.max(0, Math.min(1, x / ANCHO)) * (R.ancho - 1); const fz = Math.max(0, Math.min(1, z / ALTO)) * (R.alto - 1);
  const i = Math.min(Math.floor(fx), R.ancho - 2); const j = Math.min(Math.floor(fz), R.alto - 2); const u = fx - i; const v = fz - j;
  return u + v <= 1 ? H(i, j) + u * (H(i + 1, j) - H(i, j)) + v * (H(i, j + 1) - H(i, j))
    : H(i + 1, j + 1) + (1 - u) * (H(i, j + 1) - H(i + 1, j + 1)) + (1 - v) * (H(i + 1, j) - H(i + 1, j + 1));
}

const tiras = [];
for (const clave of Object.keys(indice.cuadros)) {
  const [fila, col] = clave.split('_').map(Number);
  const b = readFileSync(url(`${CARPETA}${clave}.bin`));
  assert.equal(b.length, indice.cuadros[clave], `tamaño de ${clave}`);
  assert.equal(b.length % indice.bytes, 0);
  for (let o = 0; o < b.length; o += indice.bytes) {
    const f = b[o + 9];
    if (f & 1) tiras.push([]);
    tiras.at(-1).push({
      x: (b.readUInt16LE(o) / 65535) * (CX + 2 * M) - M + col * CX, z: (b.readUInt16LE(o + 2) / 65535) * (CZ + 2 * M) - M + fila * CZ,
      y: b.readUInt16LE(o + 4) / 16, ancho: b[o + 6] / 4, izq: b.readInt8(o + 7) / 1000, der: b.readInt8(o + 8) / 1000,
      puente: !!(f & 2), tunel: !!(f & 4), pila: !!(f & 8), clase: f >> 5, di: b[o + 10] / 4, hi: b.readInt8(o + 11) / 2, dd: b[o + 12] / 4, hd: b.readInt8(o + 13) / 2,
    });
  }
}
const segmentos = tiras.flatMap((t) => t.slice(1).map((b, i) => ({ a: t[i], b, largo: Math.hypot(b.x - t[i].x, b.z - t[i].z), tira: t })));
const percentil = (v, p) => v.sort((a, b) => a - b)[Math.floor((v.length - 1) * p)];

test('índice y cuadros concuerdan, y el peso cabe', () => {
  const archivos = readdirSync(url(CARPETA)).filter((n) => n.endsWith('.bin'));
  assert.equal(archivos.length, Object.keys(indice.cuadros).length);
  const total = readdirSync(url(CARPETA)).reduce((s, n) => s + statSync(url(CARPETA + n)).size, 0);
  assert.ok(total <= 1.8e6, `total ${total}`);
  assert.ok(segmentos.length > 40000);
  // vista típica de montaña: los 3 x 3 cuadros (unos 10 x 9 km) alrededor del punto que se mira
  for (const [nombre, lat, lon] of [['Las Palmas', 6.19, -75.53], ['Guarne', 6.28, -75.45], ['Santa Elena', 6.21, -75.50], ['San Jerónimo', 6.44, -75.72], ['Amagá', 6.04, -75.70]]) {
    const f = Math.floor(((B1 - lat) * 111200) / CZ); const c = Math.floor(((lon - L0) * 110600) / CX);
    let peso = 0;
    for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) peso += indice.cuadros[`${f + i}_${c + j}`] ?? 0;
    assert.ok(peso <= 250e3, `${nombre}: ${peso}`);
  }
});

test('pendiente longitudinal dentro del tope de cada clase', () => {
  const total = [0, 0, 0, 0, 0, 0]; const sobre = [0, 0, 0, 0, 0, 0];
  for (const s of segmentos) {
    if (s.largo < 20) continue; // en tramos cortos pesa el redondeo de la cota (1/16 m)
    const k = s.a.clase; const tope = TOPE[k];
    total[k] += s.largo;
    // Se puede pasar el tope en tramos cortos (hasta vez y media, hasta secundaria) antes que rellenar o cortar de más.
    const pend = Math.abs(s.b.y - s.a.y) / s.largo;
    if (pend > tope + 0.012) sobre[k] += s.largo;
    if (pend > tope * 1.5 + 0.03) assert.fail(`clase ${k}: ${(100 * pend).toFixed(1)} %`);
  }
  for (let k = 0; k < 6; k += 1) if (total[k]) assert.ok(sobre[k] / total[k] < 0.03, `clase ${k}: ${(100 * sobre[k]) / total[k]} % sobre el tope`);
});

test('curvas verticales: el cambio de pendiente cada 20 m es suave, también en bocas y estribos', () => {
  const todo = []; const boca = []; const estribo = [];
  for (const t of tiras) {
    const s = [0];
    for (let i = 1; i < t.length; i += 1) s.push(s[i - 1] + Math.hypot(t[i].x - t[i - 1].x, t[i].z - t[i - 1].z));
    let i = 1;
    const cota = (d) => {
      i = 1; while (i < s.length - 1 && s[i] < d) i += 1;
      return t[i - 1].y + ((t[i].y - t[i - 1].y) * (d - s[i - 1])) / Math.max(1e-9, s[i] - s[i - 1]);
    };
    const donde = (bit) => s.filter((_, k) => k > 0 && t[k][bit] !== t[k - 1][bit]);
    const [bocas, estribos] = [donde('tunel'), donde('puente')];
    for (let d = 20; d <= s.at(-1) - 20; d += 20) {
      const puntos = Math.abs(cota(d + 20) - 2 * cota(d) + cota(d - 20)) * 5; // puntos de pendiente
      todo.push(puntos);
      if (bocas.some((q) => Math.abs(q - d) <= 20)) boca.push(puntos);
      if (estribos.some((q) => Math.abs(q - d) <= 20)) estribo.push(puntos);
    }
  }
  assert.ok(percentil(todo, 0.99) < 6.5, `p99 ${percentil(todo, 0.99)}`);
  assert.ok(percentil(estribo, 0.99) < 6.5, `estribos p99 ${percentil(estribo, 0.99)}`);
  assert.ok(percentil(boca, 0.95) < 4.5, `bocas p95 ${percentil(boca, 0.95)}`);
  assert.ok(todo.at(-1) < 10.5, `máximo ${todo.at(-1)}`);
});

test('peralte: tope de 8 % (6 % en terciarias y menores), y en curva cerrada el borde bajo queda del lado del centro', () => {
  let bien = 0; let mal = 0;
  for (const t of tiras) {
    for (const p of t) { const tope = p.clase >= 4 ? 0.0601 : 0.0801; assert.ok(Math.abs(p.izq) <= tope && Math.abs(p.der) <= tope, `${p.clase}: ${p.izq} ${p.der}`); }
    for (let i = 1; i < t.length - 1; i += 1) {
      const [a, b, c] = [t[i - 1], t[i], t[i + 1]];
      const [ab, bc] = [Math.hypot(b.x - a.x, b.z - a.z), Math.hypot(c.x - b.x, c.z - b.z)];
      if (ab < 6 || bc < 6 || ab > 40 || bc > 40) continue;
      // centro del círculo por los tres puntos
      const d = 2 * ((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
      if (Math.abs(d) < 1) continue;
      const [q, r] = [(b.x - a.x) ** 2 + (b.z - a.z) ** 2, (c.x - a.x) ** 2 + (c.z - a.z) ** 2];
      const o = { x: a.x + ((c.z - a.z) * q - (b.z - a.z) * r) / d, z: a.z + ((b.x - a.x) * r - (c.x - a.x) * q) / d };
      const radio = Math.hypot(o.x - b.x, o.z - b.z);
      if (radio > 120 || Math.max(Math.abs(b.izq), Math.abs(b.der)) < 0.05) continue;
      // derecha de la marcha, mirando desde arriba con z hacia el sur: (-dz, dx)
      const [dx, dz] = [c.x - a.x, c.z - a.z];
      const centroADerecha = (o.x - b.x) * -dz + (o.z - b.z) * dx > 0;
      const derechaBaja = b.der < b.izq;
      if (centroADerecha === derechaBaja) bien += 1; else mal += 1;
    }
  }
  assert.ok(bien > 1000, `solo ${bien} curvas`);
  assert.ok(mal / (bien + mal) < 0.02, `${mal} de ${bien + mal} al revés`);
});

test('en recta hay bombeo y no peralte', () => {
  let rectas = 0; let conBombeo = 0;
  for (const t of tiras) for (let i = 0; i < t.length - 1; i += 1) {
    if (Math.hypot(t[i + 1].x - t[i].x, t[i + 1].z - t[i].z) < 70) continue;
    for (const p of [t[i], t[i + 1]]) { rectas += 1; if (Math.max(Math.abs(p.izq), Math.abs(p.der)) <= 0.021) conBombeo += 1; }
  }
  assert.ok(conBombeo / rectas > 0.75, `${conBombeo} de ${rectas}`);
});

test('continuidad: donde dos tiras se tocan tienen la misma cota', () => {
  const celdas = new Map();
  tiras.forEach((t, n) => t.forEach((p) => { const k = `${Math.floor(p.x)},${Math.floor(p.z)}`; if (!celdas.has(k)) celdas.set(k, []); celdas.get(k).push({ p, n }); }));
  let juntas = 0; let rotas = 0;
  tiras.forEach((t, n) => {
    for (const e of [t[0], t.at(-1)]) {
      const cerca = [];
      for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) for (const q of celdas.get(`${Math.floor(e.x) + i},${Math.floor(e.z) + j}`) ?? []) {
        if (q.n !== n && Math.hypot(q.p.x - e.x, q.p.z - e.z) < 0.25) cerca.push(Math.abs(q.p.y - e.y));
      }
      if (cerca.length) { juntas += 1; if (Math.min(...cerca) > 0.3) rotas += 1; }
    }
  });
  assert.ok(juntas > 2000, `${juntas} juntas`);
  assert.ok(rotas / juntas < 0.005, `${rotas} de ${juntas}`);
  for (const s of segmentos) assert.ok(s.largo <= 215, `tramo de ${s.largo} m`);
});

test('la superficie sigue el terreno y los taludes lo encuentran', () => {
  const dif = []; let lejos = 0; let bordes = 0;
  for (const t of tiras) for (const p of t) {
    if (p.puente || p.tunel || p.x < 0 || p.x > ANCHO || p.z < 0 || p.z > ALTO) continue;
    dif.push(Math.abs(p.y - suelo(p.x, p.z)));
  }
  assert.ok(percentil(dif, 0.5) < 3, `p50 ${percentil(dif, 0.5)}`);
  assert.ok(percentil(dif, 0.95) < 10, `p95 ${percentil(dif, 0.95)}`);
  for (const t of tiras) for (let i = 1; i < t.length - 1; i += 1) {
    const [a, p, c] = [t[i - 1], t[i], t[i + 1]];
    if (p.puente || p.tunel) continue;
    const d = Math.hypot(c.x - a.x, c.z - a.z) || 1; const nx = -(c.z - a.z) / d; const nz = (c.x - a.x) / d;
    const berma = indice.berma[p.clase];
    for (const [lado, pend, dist, dh] of [[-1, p.izq, p.di, p.hi], [1, p.der, p.dd, p.hd]]) {
      if (dist >= indice.talud.tope || Math.abs(dh) > 60) continue;
      const medio = p.ancho / 2 + berma; const borde = p.y + pend * medio;
      const pie = suelo(p.x + nx * lado * (medio + dist), p.z + nz * lado * (medio + dist));
      bordes += 1; if (Math.abs(pie - (borde + dh)) > 2.5) lejos += 1;
    }
  }
  assert.ok(lejos / bordes < 0.05, `${lejos} de ${bordes}`);
});

test('puentes: el tablero va sobre el terreno y con gálibo sobre lo que cruza', () => {
  let n = 0; let hundidos = 0; let pilas = 0;
  for (const t of tiras) for (let i = 1; i < t.length - 1; i += 1) {
    const p = t[i];
    if (!(p.puente && t[i - 1].puente)) continue;
    n += 1; if (p.y < suelo(p.x, p.z) - 0.5) hundidos += 1;
    if (p.pila) pilas += 1;
  }
  assert.ok(n > 1000 && pilas > 200);
  assert.ok(hundidos / n < 0.03, `${hundidos} de ${n}`);
  const malla = new Map();
  segmentos.forEach((s) => { const k = `${Math.floor(s.a.x / 250)},${Math.floor(s.a.z / 250)}`; malla.set(k, [...(malla.get(k) ?? []), s]); });
  let cruces = 0; let bajos = 0;
  for (const s of segmentos.filter((q) => q.a.puente)) {
    const [i, j] = [Math.floor(s.a.x / 250), Math.floor(s.a.z / 250)];
    for (let di = -1; di <= 1; di += 1) for (let dj = -1; dj <= 1; dj += 1) for (const o of malla.get(`${i + di},${j + dj}`) ?? []) {
      if (o.a.puente || o.a.tunel) continue;
      const [rx, rz, ux, uz] = [s.b.x - s.a.x, s.b.z - s.a.z, o.b.x - o.a.x, o.b.z - o.a.z];
      const den = rx * uz - rz * ux; if (Math.abs(den) < 1e-6) continue;
      const [wx, wz] = [o.a.x - s.a.x, o.a.z - s.a.z];
      const x = (wx * uz - wz * ux) / den; const y = (wx * rz - wz * rx) / den;
      if (x <= 0.02 || x >= 0.98 || y <= 0.02 || y >= 0.98) continue;
      cruces += 1;
      if (s.a.y + (s.b.y - s.a.y) * x - (o.a.y + (o.b.y - o.a.y) * y) < 4.5) bajos += 1;
    }
  }
  assert.ok(cruces > 100, `${cruces} cruces`);
  assert.ok(bajos / cruces < 0.05, `${bajos} de ${cruces} con menos de 4,5 m`);
});

test('túneles: por debajo del terreno, rectos entre bocas y con el largo conocido', () => {
  let n = 0; let fuera = 0;
  for (const s of segmentos.filter((q) => q.a.tunel)) {
    for (let t = 0; t <= 1; t += 0.1) {
      const x = s.a.x + (s.b.x - s.a.x) * t; const z = s.a.z + (s.b.z - s.a.z) * t;
      n += 1; if (s.a.y + (s.b.y - s.a.y) * t > suelo(x, z) + 2) fuera += 1;
    }
  }
  assert.ok(n > 500);
  assert.ok(fuera / n < 0.15, `${fuera} de ${n} muestras asoman`);
  const largo = (nombre) => indice.obras.find((o) => o[0] === 'tunel' && o[1] === nombre)?.[2];
  // Largos publicados (_fuentes-osm/puentes/MEDIDAS.md): Santa Elena 8,2 km, Occidente 4,6 km, Amagá 3,6 km
  for (const [nombre, km] of [['Túnel Santa Elena', 8.2], ['Túnel de Occidente', 4.6], ['Túnel Amagá', 3.6]]) {
    assert.ok(Math.abs(largo(nombre) / 1000 - km) < 0.15, `${nombre}: ${largo(nombre)}`);
  }
  // Santa Elena: ningún punto interior asoma y la rasante es una recta
  const [, , , cubre, lat, lon] = indice.obras.find((o) => o[1] === 'Túnel Santa Elena');
  assert.ok(cubre > 200, `cobertura ${cubre}`);
  const [x, z] = [(lon - L0) * 110600, (B1 - lat) * 111200];
  const centro = segmentos.filter((s) => s.a.tunel && Math.hypot(s.a.x - x, s.a.z - z) < 400);
  assert.ok(centro.length > 0);
  for (const s of centro) assert.ok(suelo(s.a.x, s.a.z) - s.a.y > 100);
  assert.ok(indice.bocas.length > 50);
  for (const [bx, bz, by, rumbo] of indice.bocas) {
    assert.ok(rumbo >= 0 && rumbo < 360);
    assert.ok(Math.abs(by - suelo(bx, bz)) < 80);
  }
});

test('el puente Gilberto Echeverri queda continuo entre sus accesos', () => {
  const obra = indice.obras.find((o) => o[0] === 'puente' && /Echeverr/.test(o[1]));
  assert.ok(obra && obra[2] > 350 && obra[2] < 700 && obra[3] > 3, JSON.stringify(obra));
});

// --- la geometría que arma la escena (docs/escena/vias3d.js) ---
const { abocinar, armar, leerCuadro, repartir, suavizar } = await import('../docs/escena/vias3d.js');
const punto = (x, f = 1) => ({ x, z: 0, y: 2000, w: 7, izq: 0.02, der: -0.02, f });
const recta = (f = 0) => [punto(0, 1 | f), punto(0.05, f), punto(0.1, f)];
const Y = 2000 * 1.75 / 1000;
const vertices = (m) => Array.from({ length: m.datos.length / 15 }, (_, i) => m.datos.subarray(i * 15, i * 15 + 15));

test('la escena arma la vía sin valores rotos: calzada en su cota y borde que baja hasta el suelo', () => {
  for (const alto of [-0.8, -6]) { // m del suelo afinado bajo la calzada: lo normal y dos vías pegadas a distinta altura
    const g = Y + (alto * 1.75) / 1000; const m = armar([recta()], [], { paso: 0.012, berma: [1.8], suelo: () => g });
    const v = vertices(m).slice(0, m.visibles);
    assert.ok(m.visibles > 0 && m.datos.every(Number.isFinite));
    assert.ok(v.filter((q) => q[7] === 0).every((q) => Math.abs(q[1] - Y) < 0.001), 'la calzada queda en su cota, no en la del suelo');
    assert.ok(Math.min(...v.map((q) => q[1])) < g, 'el borde llega al suelo: no se ve por debajo');
  }
});

test('la escena no dibuja nada a lo largo de un túnel', () => {
  const m = armar([recta(4)], [], { paso: 0.012, berma: [1.8], suelo: () => Y + 0.1 });
  assert.equal(m.visibles, 0);
  assert.equal(m.borra, 0);
  assert.equal(m.limpia, 0);
});

test('un puente lleva tablero y barandas, sin talud', () => {
  const m = armar([recta(2 | 8)], [], { paso: 0.012, berma: [1.8], suelo: () => Y - 0.03 });
  const tipos = new Set(vertices(m).slice(0, m.visibles).map((v) => v[7]));
  assert.ok(tipos.has(0) && tipos.has(4) && tipos.has(5));
  assert.ok(!tipos.has(2) && !tipos.has(3));
  assert.ok(m.limpia > 0 && m.sombra > 0);
  assert.equal(m.hueco, undefined, 'el suelo ya no se abre: se afina (suelo.test.mjs)');
});

test('ladera muy empinada: la vía no dibuja nada fuera de su banca; el corte lo pone el suelo', () => {
  const m = armar([recta()], [], { paso: 0.012, berma: [1.8], suelo: (x, z) => Y + Math.max(0, z) * 4 * 1.75 });
  // media calzada 3,5 + berma 1,8 + borde 0,4 = 5,7 m
  assert.ok(Math.max(...vertices(m).slice(0, m.visibles).map((q) => Math.abs(q[2]))) < 0.0058);
});

test('todos los cuadros publicados se pueden armar', () => {
  let tiras = 0;
  for (const clave of Object.keys(indice.cuadros)) {
    const t = leerCuadro(new Uint8Array(readFileSync(`${CARPETA}${clave}.bin`)), indice, clave);
    tiras += t.length;
    const m = armar(t, [], { paso: 0.022, berma: indice.berma, suelo: () => 3 });
    assert.ok(m.datos.every(Number.isFinite), clave);
  }
  assert.ok(tiras > 1000);
  assert.equal(repartir(recta(), 0.012).at(-1).x, 0.1);
});

test('el peralte: un borde de la calzada queda más alto que el otro, lo que dice el dato', () => {
  const m = armar([recta()], [], { paso: 0.012, berma: [1.8], suelo: () => Y });
  // Borde de la berma (u distinto de cero): 3,5 m de media calzada y 1,8 m de berma, con 2 % y -2 %.
  const bordes = vertices(m).slice(0, m.visibles).filter((v) => v[7] === 0 && v[4] !== 0);
  const alto = (lado) => bordes.find((v) => Math.sign(v[4]) === lado)[1];
  const esperado = 2 * 0.02 * 5.3 * 1.75 / 1000;
  assert.ok(Math.abs(alto(-1) - alto(1) - esperado) < 2e-6, `${alto(-1) - alto(1)} contra ${esperado}`);
});

test('la escena encuentra lejos.png', () => {
  assert.ok(statSync(url(`${CARPETA}lejos.png`)).size > 10000);
});

// --- criterio civil ---
const EJES = JSON.parse(readFileSync(url('pruebas/fixtures/ejes-troncales.json'), 'utf8')).ejes;
/** Cambios de sube a baja (o al revés) de más de 3 m. */
function ondas(y) {
  let sentido = 0; let n = 0; let min = y[0]; let max = y[0];
  for (const v of y) {
    if (sentido >= 0 && v > max) max = v;
    if (sentido <= 0 && v < min) min = v;
    if (sentido >= 0 && max - v > 3) { n += sentido === 1; sentido = -1; min = v; } else if (sentido <= 0 && v - min > 3) { n += sentido === -1; sentido = 1; max = v; }
  }
  return n;
}
function cercaDe(lineas) {
  const celdas = new Set();
  for (const l of lineas) for (let i = 1; i < l.length; i += 1) {
    const n = Math.ceil(Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]) / 5) || 1;
    for (let k = 0; k <= n; k += 1) celdas.add(`${Math.round((l[i - 1][0] + ((l[i][0] - l[i - 1][0]) * k) / n) / 8)},${Math.round((l[i - 1][1] + ((l[i][1] - l[i - 1][1]) * k) / n) / 8)}`);
  }
  return (p) => [-1, 0, 1].some((i) => [-1, 0, 1].some((j) => celdas.has(`${Math.round(p.x / 8) + i},${Math.round(p.z / 8) + j}`)));
}

test('ondas: cambios de sube a baja de más de 3 m por km dentro de la meta', () => {
  const metas = { 'Autopista Sur': 0.3, 'Avenida Regional': 0.3, 'Autopista Medellín - Bogotá': 0.6, 'Autopista Bello - El Hatillo': 0.6 };
  const clave = (p) => `${Math.round(p.x / 3)},${Math.round(p.z / 3)}`;
  for (const [nombre, meta] of Object.entries(metas)) {
    const toca = cercaDe(EJES[nombre]);
    const usa = tiras.filter((t) => t[0].clase === 0 && t.filter(toca).length / t.length > 0.9);
    const inicios = new Map(); usa.forEach((t) => inicios.set(clave(t[0]), [...(inicios.get(clave(t[0])) ?? []), t]));
    const fines = new Set(usa.map((t) => clave(t.at(-1)))); const vistas = new Set();
    let largo = 0; let n = 0;
    for (const primera of [...usa].sort((a, b) => fines.has(clave(a[0])) - fines.has(clave(b[0])))) {
      if (vistas.has(primera)) continue;
      vistas.add(primera); const c = [...primera];
      for (let s; (s = (inicios.get(clave(c.at(-1))) ?? []).find((t) => !vistas.has(t)));) { vistas.add(s); c.push(...s.slice(1)); }
      const d = [0]; for (let i = 1; i < c.length; i += 1) d.push(d[i - 1] + Math.hypot(c[i].x - c[i - 1].x, c[i].z - c[i - 1].z));
      if (d.at(-1) < 60) continue;
      const y = []; let i = 1;
      for (let m = 0; m < d.at(-1); m += 20) { while (i < d.length - 1 && d[i] < m) i += 1; y.push(c[i - 1].y + ((c[i].y - c[i - 1].y) * (m - d[i - 1])) / Math.max(1e-9, d[i] - d[i - 1])); }
      largo += d.at(-1); n += ondas(y);
    }
    assert.ok(largo > 20000, `${nombre}: ${largo} m`);
    assert.ok(n / (largo / 1000) <= meta, `${nombre}: ${(n / (largo / 1000)).toFixed(2)} por km`);
  }
});

test('sin terraplenes gigantes: por encima de 15 m la vía va en viaducto', () => {
  let n = 0; let altos = 0;
  for (const t of tiras) for (const p of t) if (!p.puente && !p.tunel) { n += 1; if (p.y - suelo(p.x, p.z) > 17) altos += 1; }
  assert.ok(altos / n < 0.004, `${altos} de ${n}`);
});

test('portales solo con ladera encima y túneles gemelos con un frontal', () => {
  let gemelas = 0;
  for (const [x, z, y, rumbo, , , sep] of indice.bocas) {
    const r = (rumbo * Math.PI) / 180;
    assert.ok(suelo(x + Math.sin(r) * 12, z - Math.cos(r) * 12) - y > 3, `${x} ${z}`);
    if (sep > 0) { gemelas += 1; assert.ok(sep < 40); }
  }
  assert.ok(gemelas >= 3, `${gemelas}`);
});

test('pilas fuera del agua, y el túnel largo no se pinta como calle sobre el cerro', () => {
  const C = png(readFileSync(url('docs/geo/calles.png')));
  const pix = (x, z, c) => C.rgba[(Math.min(C.alto - 1, Math.floor((z / ALTO) * C.alto)) * C.ancho + Math.min(C.ancho - 1, Math.floor((x / ANCHO) * C.ancho))) * C.canales + c];
  const pilas = tiras.flat().filter((p) => p.pila);
  const mojadas = pilas.filter((p) => pix(p.x, p.z, 1) > 200).length;
  assert.ok(pilas.length > 200 && mojadas / pilas.length < 0.02, `${mojadas} de ${pilas.length}`);
  const [, , , , lat, lon] = indice.obras.find((o) => o[1] === 'Túnel Santa Elena');
  assert.ok(pix((lon - L0) * 110600, (B1 - lat) * 111200, 0) < 105);
});

test('baranda y tablero van en metros reales, sin estirar', () => {
  const m = armar([recta(2)], [], { paso: 0.012, berma: [1.8], suelo: () => Y - 0.03 });
  const altos = vertices(m).slice(0, m.visibles).filter((v) => v[7] === 4 || v[7] === 5).map((v) => v[1]);
  assert.ok(Math.abs(Math.max(...altos) - Math.min(...altos) - 0.0028) < 2e-4, `${Math.max(...altos) - Math.min(...altos)}`);
});

test('sin escalones entre extremos de vía que casi se tocan', () => {
  const E = tiras.flatMap((t) => [t[0], t.at(-1)]).filter((p) => !p.puente && !p.tunel).sort((a, b) => a.x - b.x);
  const malos = [];
  for (let i = 0; i < E.length; i += 1) for (let j = i + 1; j < E.length && E[j].x - E[i].x < 3; j += 1) {
    if (Math.hypot(E[j].x - E[i].x, E[j].z - E[i].z) < 3 && Math.abs(E[j].y - E[i].y) > 3) malos.push([E[i].x, E[i].z, E[j].y - E[i].y]);
  }
  assert.equal(malos.length, 0, JSON.stringify(malos.slice(0, 4)));
});

// --- la vía siempre en su rasante, y puentes bajos en las hondonadas ---
const { afinar, tramosDe } = await import('../docs/escena/suelo.js');
const { crearTerreno, mallaRelieve } = await import('../docs/escena/relieve.js');
const metros = (m) => (m * 1.75) / 1000; // altura en unidades de la escena
const via = (desde, hasta, f = 2 << 5) => { const n = Math.round((hasta - desde) / 0.05); return Array.from({ length: n + 1 }, (_, i) => punto(desde + ((hasta - desde) * i) / n, f | (i ? 0 : 1))); };
/** Un relieve de mentira del tamaño del real: alto(x) en metros sobre la calzada. */
const relieve = (alto) => { const [ancho, filas] = [R.ancho, R.alto]; const datos = new Float32Array(ancho * filas); for (let i = 0; i < ancho; i += 1) { const y = Y + metros(alto(-0.37 * 110.6 + (i / (ancho - 1)) * 0.72 * 110.6)); for (let j = 0; j < filas; j += 1) datos[j * ancho + i] = y; } return { ancho, alto: filas, datos }; };
const valle = (hondo, medio = 0.12) => (x) => -hondo * Math.max(0, 1 - Math.abs(x - 0.5) / medio);
const puentes = (tira, mapa) => tramosDe(tira, mapa).filter((q) => q.modo === 2);

test('trinchera: con 4, 20 o 40 m de suelo encima la calzada sigue en su cota y no se corta', () => {
  for (const alto of [4, 20, 40]) {
    const m = armar([via(0, 1)], [], { paso: 0.012, berma: [1.8, 1.8, 1.8], suelo: (x) => Y + metros(x > 0.3 && x < 0.6 ? alto : 0) });
    const calzada = vertices(m).slice(0, m.corte).filter((q) => q[7] === 0);
    assert.ok(calzada.every((q) => Math.abs(q[1] - Y) < metros(0.5)), `${alto} m`);
    for (let x = 0; x < 1; x += 0.02) assert.ok(calzada.some((q) => Math.abs(q[0] - x) < 0.013), `sin calzada en ${x}`);
  }
});

// El relieve trae un punto cada 87 m: un valle de 240 m se lee hasta 40 m más ancho por lado.
test('hondonada de montaña: puente bajo con columnas, sin escalón al entrar ni al salir', () => {
  const tira = via(0, 1); const mapa = relieve(valle(18)); const [p, ...mas] = puentes(tira, mapa);
  assert.ok(p && !mas.length && p.s0 > 0.33 && p.s0 < 0.45 && p.s1 > 0.55 && p.s1 < 0.67, JSON.stringify(p));
  const m = armar([tira], [], { paso: 0.03, berma: [1.8, 1.8, 1.8], suelo: (x) => Y + metros(valle(18)(x)), tramos: (t) => tramosDe(t, mapa) });
  const v = vertices(m).slice(0, m.visibles); const x = v.filter((q) => q[7] === 5).map((q) => q[0]);
  assert.ok(Math.abs(Math.min(...x) - p.s0) < 0.001 && Math.abs(Math.max(...x) - p.s1) < 0.001, 'la baranda empieza y termina con el puente');
  assert.ok(v.filter((q) => q[7] === 4).some((q) => q[1] < Y - metros(12)), 'columnas hasta el suelo');
  assert.ok(v.filter((q) => q[7] === 0).every((q) => Math.abs(q[1] - Y) < metros(0.5)), 'el tablero sigue la rasante');
});

test('sin puente: hondonada de menos de 7 m, ladera, terreno plano y túnel', () => {
  assert.equal(puentes(via(0, 1), relieve(valle(6))).length, 0);
  assert.equal(puentes(via(-0.5, 1.5), relieve((x) => (x < 0 || x > 1 ? 0 : -8 - Math.sin(x * 40)))).length, 0, 'en ladera, con la vía 8 m por encima del suelo, va apoyada');
  assert.equal(puentes(via(0, 1), relieve(() => -6)).length, 0, 'en lo plano va relleno');
  const tunel = via(0, 1, (2 << 5) | 4); assert.deepEqual(tramosDe(tunel, relieve(valle(18))).map((q) => q.modo), [4]);
});

test('trinchera: el corte de la boca se cierra detrás del portal y el suelo del cerro queda en su sitio', () => {
  const tira = via(0, 1); for (const p of tira) if (p.x >= 0.599) p.f |= 4; // de ahí en adelante, túnel
  const cerro = (x) => (x > 0.5 ? 30 : 0); const mapa = relieve(cerro); const [ci, cj] = [Math.floor((0.37 * 110.6 + 0.6) / ((0.72 * 110.6) / (R.ancho - 1)) / 24), Math.floor((0.37 * 111.2) / ((0.63 * 111.2) / (R.alto - 1)) / 24)];
  const p = afinar(mapa, 1, ci, cj, [tira], [1.8, 1.8, 1.8]);
  assert.ok(p.en(0.59, 0) < Y, 'el acceso queda abierto');
  assert.ok(Math.abs(p.en(0.66, 0) - (Y + metros(30))) < metros(0.05), 'detrás del portal sigue el cerro');
});

test('la malla gruesa saca justo las celdas que se reemplazan, y las devuelve', () => {
  const gl = { ELEMENT_ARRAY_BUFFER: 1, bindVertexArray() {}, bindBuffer() {} }; let indices; const g = { gl, malla: () => ({}), buffer: (d, tipo) => { if (tipo) indices = d.slice(); return {}; }, soltar() {} };
  gl.bufferSubData = (_, donde, d) => indices.set(d, donde / 4);
  const mapa = relieve(() => 0); const t = crearTerreno(); t.poner(mapa);
  for (const salto of [1, 2, 3]) {
    const m = mallaRelieve(g, mapa, salto); const antes = indices.slice(); const ancho = Math.ceil((mapa.ancho - 1) / salto) + 1; const celdas = [[0, 0], [100, 37], [101, 37], [ancho - 2, 200]];
    m.reemplazar([{ celdas }]);
    const vivos = new Set(); for (let k = 0; k < indices.length; k += 6) if (indices[k] !== indices[k + 1]) vivos.add(indices[k]);
    assert.equal(vivos.size, antes.length / 6 - celdas.length); for (const [i, j] of celdas) assert.ok(!vivos.has(j * ancho + i), `${i},${j}`);
    m.reemplazar([]); assert.deepEqual(indices, antes);
  }
});

test('curvas: el eje suavizado pasa a menos de 1 m del dato, no mueve las puntas y conserva cota y marcas', () => {
  const q = (x, z, y, f = 2 << 5) => ({ x, z, y, w: 7, izq: 0, der: 0, f });
  const dato = [q(0, 0, 100, (2 << 5) | 1), q(0.04, 0, 102), q(0.078, 0.012, 104, (2 << 5) | 8), q(0.112, 0.034, 106)]; const r = suavizar(dato);
  const giro = (t) => Math.max(...t.slice(1, -1).map((b, i) => { const [a, c] = [t[i], t[i + 2]]; return Math.abs(Math.atan2((b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x), (b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z))); }));
  const lejos = (p) => Math.min(...dato.slice(1).map((b, i) => { const a = dato[i]; const [dx, dz] = [b.x - a.x, b.z - a.z]; const u = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz))); return Math.hypot(p.x - a.x - dx * u, p.z - a.z - dz * u); })) * 1000;
  assert.ok(r.length > dato.length && giro(r) < giro(dato) * 0.6, `${giro(r)} contra ${giro(dato)}`);
  assert.ok(r.every((p) => lejos(p) <= 1.001)); assert.deepEqual([r[0].x, r.at(-1).z], [0, 0.034]);
  assert.ok(r.every((p, i) => !i || p.y >= r[i - 1].y)); assert.equal(r.filter((p) => p.f & 8).length, 1); assert.equal(r.filter((p) => p.f & 1).length, 1);
});

test('ancho: se abre poco a poco y las puntas guardan el suyo; un ramal dentro de otra calzada no lleva banca ni muro', () => {
  const q = (x, w, z = 0) => ({ x, z, y: 100, w, izq: 0, der: 0, f: 2 << 5 });
  const r = abocinar([q(0, 10.5), q(0.008, 7), q(0.02, 7), q(0.1, 7)]);
  assert.deepEqual([r[0].w, r[3].w], [10.5, 7]); assert.ok(Math.abs(r[1].w - 9.7) < 1e-9 && Math.abs(r[2].w - 8.5) < 1e-9);
  const o = { paso: 0.018, berma: [1, 1, 1, 1, 1, 1], suelo: () => 0 }; const [A, B] = [[q(0, 14), q(0.1, 14)], [q(0, 7, 0.001), q(0.1, 7, 0.001)]];
  const solas = armar([A], [], o).visibles + armar([B], [], o).visibles;
  assert.ok(armar([A, B], [], o).visibles < solas);
});
