// Relieve y calles: carga, consulta de altura, malla por bloques y los cálculos que se guardan en texturas.
import { EXAGERACION, RELIEVE, aX, aZ, limitar, aLat, aLon } from './geo.js';

const BLOQUES = 8;

/** Lee una imagen sin que el navegador le corrija el color: los canales son números, no colores. */
export async function leerImagen(ruta, aviso) {
  const r = await fetch(ruta, { signal: aviso });
  if (!r.ok) throw new Error(`${ruta}: ${r.status}`);
  return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
}

export function alturasDe(imagen) {
  const { width: ancho, height: alto } = imagen;
  const c = document.createElement('canvas');
  c.width = ancho;
  c.height = alto;
  const k = c.getContext('2d', { willReadFrequently: true });
  k.drawImage(imagen, 0, 0);
  const d = k.getImageData(0, 0, ancho, alto).data;
  const datos = new Float32Array(ancho * alto);
  for (let i = 0; i < datos.length; i += 1) datos[i] = ((d[i * 4] * 256 + d[i * 4 + 1]) / 16000) * EXAGERACION;
  c.width = 0;
  return { ancho, alto, datos };
}

export function crearTerreno() {
  let mapa = null;
  return {
    get mapa() { return mapa; },
    poner(m) { mapa = m; },
    /** Cada cuántos puntos del relieve se dibuja un vértice (lo pone dibujo.js). */
    salto: 1,
    /** Altura del suelo tal como se dibuja: el triángulo de la malla, que en calidad baja pasa por encima o por debajo del relieve fino. */
    enMalla(x, z) {
      if (!mapa) return 2.7;
      const { ancho, alto, datos } = mapa; const s = this.salto;
      const fx = limitar((x - RELIEVE.x0) / RELIEVE.ancho, 0, 1) * (ancho - 1); const fz = limitar((z - RELIEVE.z0) / RELIEVE.alto, 0, 1) * (alto - 1);
      const i = Math.min(Math.floor(fx / s) * s, ancho - 2); const j = Math.min(Math.floor(fz / s) * s, alto - 2);
      const i1 = Math.min(i + s, ancho - 1); const j1 = Math.min(j + s, alto - 1);
      const u = (fx - i) / (i1 - i); const v = (fz - j) / (j1 - j);
      const [a, b, c, d] = [datos[j * ancho + i], datos[j * ancho + i1], datos[j1 * ancho + i], datos[j1 * ancho + i1]];
      return u + v <= 1 ? a + u * (b - a) + v * (c - a) : d + (1 - u) * (c - d) + (1 - v) * (b - d);
    },
    enXZ(x, z) { return this.altura(aLat(z), aLon(x)); },
    altura(lat, lon) {
      if (!mapa) return 2.7;
      const { ancho, alto, datos } = mapa;
      const x = limitar((aX(lon) - RELIEVE.x0) / RELIEVE.ancho, 0, 1) * (ancho - 1.001);
      const y = limitar((aZ(lat) - RELIEVE.z0) / RELIEVE.alto, 0, 1) * (alto - 1.001);
      const i = x | 0;
      const j = y | 0;
      const f = x - i;
      const g = y - j;
      const k = j * ancho + i;
      return (datos[k] * (1 - f) + datos[k + 1] * f) * (1 - g) + (datos[k + ancho] * (1 - f) + datos[k + ancho + 1] * f) * g;
    },
  };
}

/** Malla alineada con los puntos del relieve; `salto` 1 usa todos, 2 la mitad. Los bloques permiten no dibujar lo que no se ve. */
export function mallaRelieve(g, mapa, salto) {
  const eje = (n) => { const v = []; for (let i = 0; i < n - 1; i += salto) v.push(i); v.push(n - 1); return v; };
  const xs = eje(mapa.ancho);
  const zs = eje(mapa.alto);
  const puntos = new Float32Array(xs.length * zs.length * 2);
  zs.forEach((z, j) => xs.forEach((x, i) => puntos.set([x / (mapa.ancho - 1), z / (mapa.alto - 1)], (j * xs.length + i) * 2)));
  const indices = new Uint32Array((xs.length - 1) * (zs.length - 1) * 6);
  const bloques = [];
  let n = 0;
  for (let bz = 0; bz < BLOQUES; bz += 1) {
    for (let bx = 0; bx < BLOQUES; bx += 1) {
      const [i0, i1] = [bx, bx + 1].map((b) => Math.floor((b * (xs.length - 1)) / BLOQUES));
      const [j0, j1] = [bz, bz + 1].map((b) => Math.floor((b * (zs.length - 1)) / BLOQUES));
      const inicio = n;
      for (let j = j0; j < j1; j += 1) for (let i = i0; i < i1; i += 1) {
        const o = j * xs.length + i;
        indices[n++] = o; indices[n++] = o + xs.length; indices[n++] = o + 1;
        indices[n++] = o + 1; indices[n++] = o + xs.length; indices[n++] = o + xs.length + 1;
      }
      bloques.push({
        inicio, cuenta: n - inicio,
        centro: [RELIEVE.x0 + ((bx + 0.5) / BLOQUES) * RELIEVE.ancho, 3, RELIEVE.z0 + ((bz + 0.5) / BLOQUES) * RELIEVE.alto],
        radio: Math.hypot(RELIEVE.ancho, RELIEVE.alto) / BLOQUES / 2 + 2.6,
      });
    }
  }
  const b = g.buffer(puntos);
  const e = g.buffer(indices, g.gl.ELEMENT_ARRAY_BUFFER);
  const v = g.malla([[0, b, 2]], e);
  return { v, bloques, soltar: () => { g.soltar('VertexArray', v); g.soltar('Buffer', b); g.soltar('Buffer', e); } };
}

/** Planos de la cámara para descartar lo que queda fuera. */
export function visor(M) {
  const planos = [[0, 1], [0, -1], [1, 1], [1, -1]].map(([f, s]) => {
    const p = M[3].map((v, k) => v + s * M[f][k]);
    const l = Math.hypot(p[0], p[1], p[2]);
    return p.map((v) => v / l);
  });
  return (c, radio) => planos.every((p) => p[0] * c[0] + p[1] * c[1] + p[2] * c[2] + p[3] > -radio);
}
