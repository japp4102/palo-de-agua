// Edificios. De lejos, los de mayor volumen de todo el valle en un solo archivo (centro.bin). Al acercarse, por
// cuadros de unos 1,6 km, y solo los que la cámara ve.
import { RELIEVE } from './geo.js';
import { pedir as traer } from './pedir.js';

export const DISTANCIA_EDIFICIOS = 9; // km de cámara a partir de los cuales no se piden ni se dibujan los cuadros
const DISTANCIA_CENTRO = 32; // lo mismo para los de mayor volumen
const BYTES = 10;
const A_LA_VEZ = 6;
const REPOSO_MS = 5000; // lo que descansa un cuadro que falló antes de volver a pedirlo

// Caja unitaria sin piso. Techo de dos faldones con cumbrera (y = 2) que el sombreador sube solo en las casas de teja;
// en las demás queda plano. Después van los dos hastiales y los cuatro muros. El orden lo usa el sombreador para la normal.
const C = (x, z, y = 1) => [x, y, z];
const techo = [
  C(-0.5, -0.5), C(-0.5, 0, 2), C(0.5, 0, 2), C(-0.5, -0.5), C(0.5, 0, 2), C(0.5, -0.5),
  C(-0.5, 0, 2), C(-0.5, 0.5), C(0.5, 0.5), C(-0.5, 0, 2), C(0.5, 0.5), C(0.5, 0, 2),
  C(0.5, -0.5), C(0.5, 0, 2), C(0.5, 0.5), C(-0.5, 0.5), C(-0.5, 0, 2), C(-0.5, -0.5),
];
const MUROS = [
  [[0.5, 0, -0.5], [0.5, 1, -0.5], [0.5, 1, 0.5], [0.5, 0, 0.5]], [[-0.5, 0, -0.5], [-0.5, 0, 0.5], [-0.5, 1, 0.5], [-0.5, 1, -0.5]],
  [[-0.5, 0, 0.5], [0.5, 0, 0.5], [0.5, 1, 0.5], [-0.5, 1, 0.5]], [[-0.5, 0, -0.5], [-0.5, 1, -0.5], [0.5, 1, -0.5], [0.5, 0, -0.5]],
];
const FORMA = [...techo, ...MUROS.flatMap((f) => [0, 1, 2, 0, 2, 3].map((i) => f[i]))].flat();
export const VERTICES = FORMA.length / 3;

export function crearEdificios(g, base, cancelar) {
  const { gl } = g;
  const caja = g.buffer(new Float32Array(FORMA));
  let cuadros = null;
  let pidiendo = 0;
  let falla = false;
  let indiceDesde = 0;
  let porClave = null;
  let version = 0;
  const centro = { clave: 'centro', estado: 'pendiente' };

  async function indice() {
    cuadros = [];
    try {
      const d = await traer(`${base}edificios/indice.json`, { signal: cancelar }, (r) => r.json());
      const [ax, az] = [RELIEVE.ancho / d.nx, RELIEVE.alto / d.nz];
      cuadros = Object.entries(d.cuadros).map(([clave, { n }]) => {
        const [z, x] = clave.split('_').map(Number);
        return { clave, n, centro: [RELIEVE.x0 + (x + 0.5) * ax, 2.8, RELIEVE.z0 + (z + 0.5) * az], radio: Math.hypot(ax, az) / 2 + 0.5, estado: 'pendiente' };
      });
      porClave = new Map(cuadros.map((c) => [c.clave, c]));
      version += 1;
    } catch (e) {
      // Si fue la red, se vuelve a pedir pasado un rato; si el índice no existe, no hay nada que esperar.
      if (e.status === 404) falla = true; else { cuadros = null; indiceDesde = performance.now() + REPOSO_MS; }
    }
  }

  async function pedir(c, t, cupo = 0) {
    c.estado = 'pidiendo';
    pidiendo += 1;
    try {
      // El del valle viene de mayor a menor: se pide solo el comienzo que se va a dibujar. Si el servidor no parte archivos, llega entero.
      const datos = new Uint8Array(await traer(`${base}edificios/${c.clave}.bin`, { signal: cancelar, ...(cupo ? { headers: { Range: `bytes=0-${cupo * BYTES - 1}` } } : {}) }));
      if (cancelar.aborted) return;
      c.n = Math.floor(datos.length / BYTES);
      if (c !== centro) { c.datos = datos; version += 1; } // los árboles la usan para no nacer sobre un techo
      c.b = g.buffer(datos);
      c.v = g.malla([
        [0, caja, 3], [1, c.b, 4, gl.UNSIGNED_SHORT, true, BYTES, 0, 1], [2, c.b, 2, gl.UNSIGNED_BYTE, true, BYTES, 8, 1],
      ]);
      c.desde = t();
      c.estado = 'listo';
    } catch (e) { c.estado = 'falla'; c.otraVez = e.status === 404 ? Infinity : performance.now() + REPOSO_MS; } finally { pidiendo -= 1; }
  }

  const revivir = (c) => { if (c.estado === 'falla' && performance.now() >= c.otraVez) c.estado = 'pendiente'; };

  return {
    get falla() { return falla; },
    get cargados() { return cuadros?.filter((c) => c.estado === 'listo').length ?? 0; },
    get pendientes() { return pidiendo; },
    get version() { return version; },
    /** Cuadro por columna y fila, para saber qué hay construido. Mientras no llega el índice cuenta como pendiente. */
    cuadro(x, z) { return cuadros || falla ? porClave?.get(`${z}_${x}`) : { estado: 'pendiente' }; },
    get centro() { return centro.estado === 'listo'; },
    /** Lista de {cuadro, n, alza} por dibujar. Pide los que faltan, del más cercano al más lejano. */
    elegir({ dist, conCentro, ojo, foco, ve, nivel, t, quieto }) {
      const lejanos = () => {
        if (dist > DISTANCIA_CENTRO || !conCentro) return [];
        revivir(centro);
        if (centro.estado === 'pendiente') pedir(centro, t, nivel.centro);
        if (centro.estado !== 'listo') return [];
        const e = quieto ? 1 : Math.min(1, (t() - centro.desde) / 1.4);
        return [{ v: centro.v, n: Math.min(centro.n, nivel.centro), alza: (1 - (1 - e) ** 3) * Math.min(1, (DISTANCIA_CENTRO - dist) / 5) }];
      };
      if (dist > DISTANCIA_EDIFICIOS || falla) return lejanos();
      if (!cuadros) { if (performance.now() >= indiceDesde) indice(); return lejanos(); }
      const alcance = nivel.radio;
      const cerca = [];
      for (const c of cuadros) {
        // Cuenta desde el punto que se mira y desde la cámara: lo que está más cerca de cualquiera de los dos va primero.
        const d = Math.min(Math.hypot(c.centro[0] - foco[0], c.centro[2] - foco[2]), Math.hypot(c.centro[0] - ojo[0], c.centro[2] - ojo[2]) * 0.8);
        if (d < alcance && ve(c.centro, c.radio)) cerca.push([d, c]);
      }
      cerca.sort((a, b) => a[0] - b[0]);
      const lista = [];
      // Cada cuadro viene de mayor a menor volumen: lejos bastan los más grandes. Si no caben todos se recorta parejo,
      // para que ningún municipio del fondo quede vacío.
      const parte = (d) => Math.min(1, Math.max(0.25, 1.2 - d / (alcance * 0.55)));
      const piden = cerca.reduce((s, [d, c]) => s + (d < 1.7 ? 0 : c.n * parte(d)), 0);
      const fijos = cerca.reduce((s, [d, c]) => s + (d < 1.7 ? c.n : 0), 0);
      // Lo cercano puede usar hasta el 70 % del cupo; si no cabe (el centro en un celular), quedan los más grandes.
      const deCerca = Math.min(1, (nivel.edificios * 0.7) / Math.max(1, fijos));
      const recorte = Math.min(1, (nivel.edificios - fijos * deCerca) / Math.max(1, piden));
      for (const [d, c] of cerca) {
        revivir(c);
        if (c.estado === 'pendiente' && pidiendo < A_LA_VEZ) pedir(c, t);
        if (c.estado !== 'listo') continue;
        const n = Math.ceil(d < 1.7 ? c.n * deCerca : c.n * parte(d) * recorte);
        const e = quieto ? 1 : Math.min(1, (t() - c.desde) / 0.9);
        const acerca = Math.min(1, (DISTANCIA_EDIFICIOS - dist) / 2.5);
        lista.push({ v: c.v, n, cerca: d < 3.2, alza: (1 - (1 - e) ** 3) * acerca });
      }
      // De cerca, con los cuadros ya puestos, los del archivo del valle sobran: son los mismos edificios.
      return dist < DISTANCIA_EDIFICIOS - 3 && cerca.length && cerca.every(([, c]) => c.estado === 'listo') ? lista : [...lejanos(), ...lista];
    },
  };
}
