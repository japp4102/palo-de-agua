// Vehículos del Metro modelados aquí con medidas aproximadas de los reales y sin logos. x: adelante, y: arriba, z: derecha. Metros.
// Vértice: posición (3) + normal (3) + material. 0 carrocería, 1 techo y equipos, 2 bajos y ruedas, 3 fuelle, 4 metal.
const caja = (v, x, y, z, l, h, a, mat) => {
  for (const [eje, s] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) {
    const n = [0, 0, 0]; n[eje] = s;
    for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) {
      const c = [0, 0, 0]; c[eje] = s; c[(eje + 1) % 3] = p; c[(eje + 2) % 3] = q * s;
      v.push(x + (c[0] * l) / 2, y + (c[1] * h) / 2, z + (c[2] * a) / 2, ...n, mat);
    }
  }
};
/** Carrocería: un contorno redondeado que se estira por anillos [x, escala de ancho, piso, techo]. */
function cuerpo(v, anillos, ancho, redondo) {
  const N = 20;
  const contorno = ([x, k, y0, y1]) => Array.from({ length: N }, (_, i) => {
    const t = (i / N) * Math.PI * 2; const c = Math.cos(t); const s = Math.sin(t); const e = redondo;
    return [x, (y0 + y1) / 2 + (Math.sign(s) * Math.abs(s) ** e * (y1 - y0)) / 2, (Math.sign(c) * Math.abs(c) ** e * ancho * k) / 2];
  });
  const r = anillos.map(contorno);
  const resta = (a, b) => a.map((q, i) => q - b[i]);
  const cruz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norma = (a) => { const l = Math.hypot(...a) || 1; return a.map((q) => q / l); };
  const normal = r.map((an, j) => an.map((p, i) => {
    const dx = resta(r[Math.min(j + 1, r.length - 1)][i], r[Math.max(j - 1, 0)][i]);
    const dt = resta(an[(i + 1) % N], an[(i + N - 1) % N]);
    const n = norma(cruz(dt, dx)); const fuera = n[1] * (p[1] - (anillos[j][2] + anillos[j][3]) / 2) + n[2] * p[2];
    return fuera < 0 ? n.map((q) => -q) : n;
  }));
  const pone = (j, i) => v.push(...r[j][i], ...normal[j][i], 0);
  for (let j = 0; j + 1 < r.length; j += 1) for (let i = 0; i < N; i += 1) {
    const k = (i + 1) % N;
    pone(j, i); pone(j + 1, i); pone(j + 1, k); pone(j, i); pone(j + 1, k); pone(j, k);
  }
  for (const [j, s] of [[0, -1], [r.length - 1, 1]]) for (let i = 0; i < N; i += 1) {
    const c = [anillos[j][0], (anillos[j][2] + anillos[j][3]) / 2, 0];
    for (const q of s > 0 ? [c, r[j][i], r[j][(i + 1) % N]] : [c, r[j][(i + 1) % N], r[j][i]]) v.push(...q, s, 0, 0, 0);
  }
}
const ruedas = (v, xs, radio, ancho) => xs.forEach((x) => [-1, 1].forEach((s) => caja(v, x, radio, s * ancho, radio * 1.9, radio * 1.9, 0.28, 2)));

function tren(punta) {
  const v = []; const L = 22.3 / 2;
  cuerpo(v, punta ? [[-L, 1, 1.0, 3.75], [L - 1.7, 1, 1.0, 3.75], [L - 0.7, 0.985, 0.98, 3.68], [L - 0.12, 0.93, 0.95, 3.3], [L, 0.88, 0.95, 2.6]] : [[-L, 1, 1.0, 3.75], [L, 1, 1.0, 3.75]], 3.2, 0.26);
  for (const x of [-7.4, 7.4]) { caja(v, x, 0.55, 0, 3.6, 0.55, 2.3, 2); ruedas(v, [x - 1.1, x + 1.1], 0.43, 0.85); }
  caja(v, 0, 0.78, 0, 8.5, 0.5, 2.5, 2);
  for (const x of [-4.6, 4.6]) caja(v, x, 3.92, 0, 4.2, 0.34, 2.1, 1);
  caja(v, -L - 0.25, 2.2, 0, 0.55, 2.2, 1.9, 3);
  if (!punta) for (const s of [-1, 1]) { caja(v, 1.2 * s, 4.35, 0, 0.09, 0.85, 1.4, 4); caja(v, 0.6, 4.78, 0.35 * s, 0.35, 0.07, 1.0, 4); }
  return v;
}
function tranvia(punta) {
  const v = []; const L = 7.6 / 2;
  cuerpo(v, punta ? [[-L, 1, 0.32, 3.05], [L - 2.4, 1, 0.32, 3.05], [L - 1.1, 0.95, 0.32, 2.86], [L - 0.3, 0.80, 0.36, 2.15], [L, 0.62, 0.42, 1.35]] : [[-L, 1, 0.32, 3.05], [L, 1, 0.32, 3.05]], 2.2, 0.34);
  ruedas(v, [punta ? -L + 0.5 : 0], 0.36, 0.95);
  caja(v, punta ? -0.8 : 0, 3.14, 0, 3.6, 0.24, 1.6, 1);
  caja(v, -L - 0.16, 1.7, 0, 0.36, 2.4, 1.85, 3);
  return v;
}
function bus(frente) {
  const v = []; const L = (frente ? 9.8 : 7.6) / 2;
  cuerpo(v, frente ? [[-L, 1, 0.38, 3.15], [L - 0.7, 1, 0.38, 3.15], [L - 0.15, 0.97, 0.40, 3.08], [L, 0.93, 0.44, 2.9]] : [[-L, 0.96, 0.44, 3.05], [-L + 0.2, 1, 0.38, 3.15], [L, 1, 0.38, 3.15]], 2.55, 0.2);
  ruedas(v, frente ? [L - 2.5, -L + 1.4] : [-L + 2.2], 0.48, 1.08);
  caja(v, 0, 3.24, 0, 3.0, 0.24, 1.7, 1);
  if (frente) caja(v, -L - 0.4, 1.75, 0, 0.85, 2.5, 2.2, 3);
  return v;
}
function cabina() {
  // y = 0 en el cable; la cabina cuelga.
  const v = [];
  cuerpo(v, [[-1.25, 0.62, -4.75, -3.15], [-1.08, 0.86, -4.95, -2.95], [-0.6, 1, -5.0, -2.85], [0.6, 1, -5.0, -2.85], [1.08, 0.86, -4.95, -2.95], [1.25, 0.62, -4.75, -3.15]], 2.05, 0.42);
  caja(v, 0, -1.55, 0.16, 0.12, 2.75, 0.12, 4); caja(v, 0, -2.86, 0, 1.3, 0.1, 0.5, 4); caja(v, 0, -0.12, 0.06, 0.9, 0.26, 0.3, 4);
  for (const s of [-1, 1]) caja(v, 0, -4.2, s * 1.05, 1.5, 0.08, 0.08, 4);
  return v;
}
export const MALLAS = { trenPunta: () => tren(true), trenMedio: () => tren(false), tranviaPunta: () => tranvia(true), tranviaMedio: () => tranvia(false), busFrente: () => bus(true), busCola: () => bus(false), cabina };
// Composición: [malla, metros desde el centro del vehículo, mira hacia atrás]
export const FORMACION = {
  tren: [['trenPunta', 23, false], ['trenMedio', 0, false], ['trenPunta', -23, true]],
  tranvia: [['tranviaPunta', 15.9, false], ['tranviaMedio', 7.95, false], ['tranviaMedio', 0, false], ['tranviaMedio', -7.95, false], ['tranviaPunta', -15.9, true]],
  bus: [['busFrente', 4.3, false], ['busCola', -5.3, false]],
  cable: [['cabina', 0, false]],
};
