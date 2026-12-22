// Calles de cerca: se piden por cuadros y se pintan en dos texturas alrededor del punto que se mira (fina y amplia).
// El suelo las lee desde ahí, así quedan pegadas al relieve y no pelean con él.
import { RELIEVE, aX, aZ } from './geo.js';

const BYTES = 10;
const A_LA_VEZ = 6;
export const AMPLIA = 4; // la segunda ventana cubre cuatro veces el lado de la primera

/** Lado en km de la ventana fina según la distancia de la cámara. */
export const ladoFino = (dist) => Math.min(6, Math.max(1.5, 1.5 * 2 ** Math.round(Math.log2(Math.max(0.1, dist) / 1.5))));

export function crearVias(g, base, cancelar) {
  const { gl } = g;
  const tira = g.buffer(new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]));
  let cuadros = null;
  let pidiendo = 0;
  let version = 0;
  let falla = false;
  let nombres = null;
  let porClave = null;

  async function indice() {
    cuadros = [];
    try {
      const r = await fetch(`${base}vias/indice.json`, { signal: cancelar });
      if (!r.ok) throw new Error(String(r.status));
      const d = await r.json();
      const [ax, az] = [RELIEVE.ancho / d.nx, RELIEVE.alto / d.nz];
      cuadros = d.cuadros.map((clave) => {
        const [z, x] = clave.split('_').map(Number);
        return { clave, x0: RELIEVE.x0 + x * ax, x1: RELIEVE.x0 + (x + 1) * ax, z0: RELIEVE.z0 + z * az, z1: RELIEVE.z0 + (z + 1) * az, estado: 'pendiente' };
      });
      porClave = new Map(cuadros.map((c) => [c.clave, c]));
      version += 1;
    } catch { falla = true; }
  }

  async function pedir(c) {
    c.estado = 'pidiendo';
    pidiendo += 1;
    try {
      const r = await fetch(`${base}vias/${c.clave}.bin`, { signal: cancelar });
      if (!r.ok) throw new Error(String(r.status));
      const datos = new Uint8Array(await r.arrayBuffer());
      if (cancelar.aborted) return;
      c.n = Math.floor(datos.length / BYTES);
      c.datos = datos; // los árboles la usan para no nacer sobre la calzada
      const b = g.buffer(datos);
      c.v = g.malla([[0, tira, 2], [1, b, 4, gl.UNSIGNED_SHORT, true, BYTES, 0, 1], [2, b, 1, gl.UNSIGNED_BYTE, false, BYTES, 8, 1]]);
      c.estado = 'listo';
      version += 1;
    } catch { c.estado = 'falla'; } finally { pidiendo -= 1; }
  }

  async function pedirNombres() {
    nombres = [];
    try {
      const r = await fetch(`${base}vias/nombres.json`, { signal: cancelar });
      if (!r.ok) return;
      nombres = (await r.json()).map(([nombre, clase, ...p]) => ({ nombre, clase, en: Array.from({ length: p.length / 2 }, (_, i) => ({ lat: p[i * 2], lon: p[i * 2 + 1], x: aX(p[i * 2 + 1]), z: aZ(p[i * 2]) })) }));
      version += 1;
    } catch { /* sin nombres, las calles se ven igual */ }
  }

  return {
    /** El lugar más cercano de cada vía con nombre alrededor del punto que se mira. */
    nombres(foco, dist) {
      if (dist > 6 || falla) return [];
      if (!nombres) { pedirNombres(); return []; }
      const cerca = [];
      for (const v of nombres) {
        if (!v.clase && dist > 2.4) continue;
        let mejor = null;
        for (const p of v.en) { const d = Math.hypot(p.x - foco[0], p.z - foco[2]); if (d < dist * 1.1 && (!mejor || d < mejor.d)) mejor = { ...p, d }; }
        if (mejor) cerca.push({ nombre: v.nombre, clase: v.clase, ...mejor });
      }
      return cerca.sort((a, b) => b.clase - a.clase || a.d - b.d).slice(0, 9);
    },
    /** Cuadro por columna y fila. */
    cuadro(x, z) { return porClave?.get(`${z}_${x}`); },
    get version() { return version; },
    get pendientes() { return pidiendo; },
    get falla() { return falla; },
    /** Cuadros listos que tocan la ventana {x0, z0, lado}; pide los que falten, del centro hacia afuera. */
    en({ x0, z0, lado }) {
      if (falla) return [];
      if (!cuadros) { indice(); return []; }
      const [mx, mz] = [x0 + lado / 2, z0 + lado / 2];
      const toca = cuadros.filter((c) => c.x1 > x0 && c.x0 < x0 + lado && c.z1 > z0 && c.z0 < z0 + lado);
      toca.sort((a, b) => Math.hypot((a.x0 + a.x1) / 2 - mx, (a.z0 + a.z1) / 2 - mz) - Math.hypot((b.x0 + b.x1) / 2 - mx, (b.z0 + b.z1) / 2 - mz));
      for (const c of toca) if (c.estado === 'pendiente' && pidiendo < A_LA_VEZ) pedir(c);
      return toca.filter((c) => c.estado === 'listo');
    },
  };
}
