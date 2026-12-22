// Lector de PNG para las pruebas, sin librerías.
import { inflateSync } from 'node:zlib';

/** Lector de PNG de 8 bits por canal (gris, RGB o RGBA), lo justo para las pruebas. En RGBA los datos quedan en rgba. */
export function png(bytes) {
  const b = Buffer.from(bytes);
  let [i, ancho, alto, canales] = [8, 0, 0, 4];
  const partes = [];
  while (i < b.length) {
    const n = b.readUInt32BE(i);
    const tipo = b.toString('latin1', i + 4, i + 8);
    if (tipo === 'IHDR') [ancho, alto, canales] = [b.readUInt32BE(i + 8), b.readUInt32BE(i + 12), { 0: 1, 2: 3, 6: 4 }[b[i + 17]]];
    if (tipo === 'IDAT') partes.push(b.subarray(i + 8, i + 8 + n));
    i += 12 + n;
  }
  const r = inflateSync(Buffer.concat(partes));
  const paso = ancho * canales;
  const o = new Uint8Array(paso * alto);
  for (let y = 0; y < alto; y += 1) {
    const filtro = r[y * (paso + 1)];
    for (let k = 0; k < paso; k += 1) {
      const a = k >= canales ? o[y * paso + k - canales] : 0;
      const u = y ? o[(y - 1) * paso + k] : 0;
      const c = y && k >= canales ? o[(y - 1) * paso + k - canales] : 0;
      const q = a + u - c;
      const [pa, pb, pc] = [Math.abs(q - a), Math.abs(q - u), Math.abs(q - c)];
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? u : c;
      o[y * paso + k] = r[y * (paso + 1) + 1 + k] + [0, a, u, (a + u) >> 1, paeth][filtro];
    }
  }
  return { ancho, alto, canales: canales, rgba: o };
}
