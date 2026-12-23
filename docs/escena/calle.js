// El registro de las calles pintadas (docs/geo/vias, lo escribe geo/calles_pintadas.py) y las medidas con que se dibuja
// cualquier vía: las usan la pintada, la vía en 3D, los árboles y el riel. Un solo lugar para que todas coincidan.
import { RELIEVE } from './geo.js';

export const BYTES = 12;
export const [UNA, EN3D, SINRAYA, CRUCE_A, CRUCE_B] = [8, 16, 32, 64, 128]; // marcas; los 3 bits bajos son la clase
export const RIEL = 7; // clase del balasto del tren: quita el agua de debajo, sin calzada
export const ENSANCHE = 0.35; // la calzada se dibuja este tanto más ancha que la medida
export const ANDEN = 2; // m de andén a cada lado en la ciudad
const BERMA = [1.8, 1, 0.7, 0.7, 0.7, 0.7]; // m por clase, desde el borde de la calzada: la misma de vias3d/indice.json, mínimo 0,7

/** Media calzada dibujada y su filo con berma, en metros. La vía en 3D estira la sección entera, así que la berma también crece un poco. */
export function mediaDe(clase, ancho) {
  if (clase === RIEL) return { calzada: 9, filo: 9 };
  const hw = ancho / 2; const b = BERMA[clase] ?? 0.7; const filo = hw * (1 + ENSANCHE) + b;
  return { calzada: (hw * filo) / (hw + b), filo };
}

/** El tramo que empieza en el byte `o`: puntas en la escena (km), clase, marcas y ancho medido en metros. */
export function tramoDe(d, o) {
  const fino = d.getUint16(o + 10, true); const en = (k) => (d.getUint16(o + k * 2, true) + ((fino >> (k * 4)) & 15) / 16) / 65535;
  const info = d.getUint8(o + 8);
  return { ax: RELIEVE.x0 + en(0) * RELIEVE.ancho, az: RELIEVE.z0 + en(1) * RELIEVE.alto, bx: RELIEVE.x0 + en(2) * RELIEVE.ancho, bz: RELIEVE.z0 + en(3) * RELIEVE.alto, clase: info & 7, info, ancho: d.getUint8(o + 9) / 4 };
}

/** Arma registros a partir de [a, b, clase con marcas, ancho en metros]; a y b traen x, z de la escena. */
export function registrosDe(lista) {
  const d = new DataView(new ArrayBuffer(lista.length * BYTES));
  lista.forEach(([a, b, info, ancho = 4.7], k) => {
    let fino = 0;
    [(a.x - RELIEVE.x0) / RELIEVE.ancho, (a.z - RELIEVE.z0) / RELIEVE.alto, (b.x - RELIEVE.x0) / RELIEVE.ancho, (b.z - RELIEVE.z0) / RELIEVE.alto].forEach((w, j) => {
      const q = Math.min(65535 * 16 + 15, Math.round(Math.max(0, Math.min(1, w)) * 65535 * 16)); d.setUint16(k * BYTES + j * 2, q >> 4, true); fino |= (q & 15) << (j * 4);
    });
    d.setUint8(k * BYTES + 8, info); d.setUint8(k * BYTES + 9, Math.round(ancho * 4)); d.setUint16(k * BYTES + 10, fino, true);
  });
  return new Uint8Array(d.buffer);
}

const PASO_RAYA = 9; // m de la línea cortada: raya y espacio
/** Lo que lee el sombreador por tramo: puntas (km), media calzada medida (m), clase con marcas y dónde va la línea cortada. */
export function instancias(bytes) {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); const n = Math.floor(d.byteLength / BYTES); const v = new Float32Array(n * 7);
  let [x, z, s] = [NaN, NaN, 0];
  for (let k = 0; k < n; k += 1) {
    const t = tramoDe(d, k * BYTES);
    if (Math.abs(t.ax - x) > 2e-4 || Math.abs(t.az - z) > 2e-4) s = 0; // empieza otra vía: la raya sigue de un tramo al siguiente
    v.set([t.ax, t.az, t.bx, t.bz, t.ancho / 2, t.info, s], k * 7);
    s = (s + Math.hypot(t.bx - t.ax, t.bz - t.az) * 1000) % PASO_RAYA; [x, z] = [t.bx, t.bz];
  }
  return { n, v };
}

/** La malla de esos tramos: una tira de cuatro puntos por instancia. */
export function mallaDe(g, tira, bytes) {
  const { n, v } = instancias(bytes); const b = g.buffer(v); const { gl } = g;
  return { n, b, v: g.malla([[0, tira, 2], [1, b, 4, gl.FLOAT, false, 28, 0, 1], [2, b, 3, gl.FLOAT, false, 28, 16, 1]]) };
}
