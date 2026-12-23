// Relieve y calles: carga, consulta de altura, malla por bloques y los cálculos que se guardan en texturas.
import { EXAGERACION, RELIEVE, aX, aZ, limitar, aLat, aLon } from './geo.js';
import { pedir } from './pedir.js';
import { aMedia, enTriangulo } from './suelo.js';

const BLOQUES = 8;

/** Lee una imagen sin que el navegador le corrija el color: los canales son números, no colores. */
export async function leerImagen(ruta, aviso) {
  return createImageBitmap(await pedir(ruta, { signal: aviso }, (r) => r.blob()), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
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
  for (let i = 0; i < datos.length; i += 1) datos[i] = aMedia(((d[i * 4] * 256 + d[i * 4 + 1]) / 16000) * EXAGERACION); // lo que de verdad guarda la tarjeta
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
      const { ancho, alto } = mapa;
      return enTriangulo(mapa, this.salto, limitar((x - RELIEVE.x0) / RELIEVE.ancho, 0, 1) * (ancho - 1), limitar((z - RELIEVE.z0) / RELIEVE.alto, 0, 1) * (alto - 1));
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
        i0, i1, j0, j1, inicio, cuenta: n - inicio,
        centro: [RELIEVE.x0 + ((bx + 0.5) / BLOQUES) * RELIEVE.ancho, 3, RELIEVE.z0 + ((bz + 0.5) / BLOQUES) * RELIEVE.alto],
        radio: Math.hypot(RELIEVE.ancho, RELIEVE.alto) / BLOQUES / 2 + 2.6,
      });
    }
  }
  const b = g.buffer(puntos);
  const e = g.buffer(indices, g.gl.ELEMENT_ARRAY_BUFFER);
  const v = g.malla([[0, b, 2]], e);
  let quitadas = new Map();
  /** Saca de la malla las celdas que reemplaza el suelo afinado (sus triángulos quedan en un punto) y devuelve las que ya no. */
  function reemplazar(parcelas) {
    const nuevas = new Map();
    for (const p of parcelas) for (const [i, j] of p.celdas) nuevas.set(j * xs.length + i, [i, j]);
    const cambia = [...[...quitadas].filter(([k]) => !nuevas.has(k)).map(([, c]) => [c, true]), ...[...nuevas].filter(([k]) => !quitadas.has(k)).map(([, c]) => [c, false])];
    if (cambia.length) { g.gl.bindVertexArray(null); g.gl.bindBuffer(g.gl.ELEMENT_ARRAY_BUFFER, e); }
    for (const [[i, j], vuelve] of cambia) {
      const b = bloques.find((q) => i >= q.i0 && i < q.i1 && j >= q.j0 && j < q.j1); const o = j * xs.length + i;
      g.gl.bufferSubData(g.gl.ELEMENT_ARRAY_BUFFER, (b.inicio + ((j - b.j0) * (b.i1 - b.i0) + i - b.i0) * 6) * 4, new Uint32Array(vuelve ? [o, o + xs.length, o + 1, o + 1, o + xs.length, o + xs.length + 1] : 6));
    }
    if (cambia.length) g.gl.bindBuffer(g.gl.ELEMENT_ARRAY_BUFFER, null);
    quitadas = nuevas;
  }
  return { v, bloques, reemplazar, soltar: () => { g.soltar('VertexArray', v); g.soltar('Buffer', b); g.soltar('Buffer', e); } };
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
