// Cámara en órbita alrededor de un punto del mapa. Los gestos cambian el objetivo y la cámara lo sigue con
// suavidad. Al inclinar por encima del horizonte la cámara se queda en su sitio y mira al cielo.
import { aLat, aLon, aX, aZ, limitar } from './geo.js';

const R = Math.PI / 180;
export const LIMITES = Object.freeze({ dist: [0.09, 58], incl: [-84, 72] });
const ORBITA_MINIMA = 14; // grados: por debajo de esto ya no baja la cámara, solo sube la mirada
export const VALLE = Object.freeze({ lat: 6.232, lon: -75.578, dist: 13, incl: 21, giro: 187 });

const cruz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const punto = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unidad = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const vuelta = (a) => ((a % 360) + 360) % 360;

export function crearCamara(altura) {
  const actual = { ...VALLE };
  const meta = { ...VALLE };
  let rapidez = 14;
  let impulso = 0;
  const vista = { ojo: [0, 10, 0], M: null, m: new Float32Array(16), F: [0, 0, -1], X: [1, 0, 0], Y: [0, 1, 0], W: 1, H: 1 };

  const acotar = () => {
    meta.dist = limitar(meta.dist, ...LIMITES.dist);
    meta.incl = limitar(meta.incl, ...LIMITES.incl);
  };

  const camara = {
    actual, meta, vista,
    mover({ giro = 0, incl = 0, zoom = 1 }) {
      rapidez = 14;
      meta.giro += giro;
      meta.incl += incl;
      meta.dist *= zoom;
      acotar();
    },
    soltar(velocidad) { impulso = limitar(velocidad, -160, 160); },
    frenar() { impulso = 0; },
    volar(destino, lento = 2.8) {
      impulso = 0;
      rapidez = lento;
      Object.assign(meta, destino);
      acotar();
      // El giro toma el camino corto.
      actual.giro = meta.giro + (((actual.giro - meta.giro + 540) % 360 + 360) % 360) - 180;
    },
    saltar() { Object.assign(actual, meta); impulso = 0; },
    /** Avanza dt segundos. Devuelve true si la imagen cambió. */
    paso(dt) {
      if (Math.abs(impulso) > 0.5) { meta.giro += impulso * dt; impulso *= Math.exp(-4.5 * dt); } else impulso = 0;
      const k = 1 - Math.exp(-dt * rapidez);
      let cambio = impulso !== 0;
      for (const c of ['giro', 'incl', 'lat', 'lon']) {
        const d = meta[c] - actual[c];
        if (Math.abs(d) > (c.startsWith('l') ? 1e-6 : 0.004)) { actual[c] += d * k; cambio = true; } else actual[c] = meta[c];
      }
      const z = Math.log(meta.dist / actual.dist);
      if (Math.abs(z) > 4e-4) { actual.dist *= Math.exp(z * k); cambio = true; } else actual.dist = meta.dist;
      return cambio;
    },
    /** Matrices para un lienzo de W x H puntos con zonas ocupadas por la página (en puntos). */
    calcular(W, H, margen) {
      const { giro, incl, dist } = actual;
      const g = giro * R;
      const orbita = Math.max(incl, ORBITA_MINIMA);
      const eje = (e) => [Math.sin(g) * Math.cos(e * R), -Math.sin(e * R), -Math.cos(g) * Math.cos(e * R)];
      const foco = [aX(actual.lon), altura(actual.lat, actual.lon) + 0.05 * Math.min(1, dist / 7), aZ(actual.lat)];
      const alto = W / H < 0.8;
      const lejos = dist * (alto ? 1.15 : 1);
      const o = eje(orbita);
      const ojo = foco.map((v, k) => v - o[k] * lejos);
      const piso = altura(aLat(ojo[2]), aLon(ojo[0])) + 0.022 + 0.118 * Math.min(1, dist / 1.3) + 0.8 * Math.min(1, dist / 26);
      ojo[1] = Math.max(ojo[1], piso);
      const real = Math.asin(limitar((ojo[1] - foco[1]) / Math.hypot(...foco.map((v, k) => v - ojo[k])), -1, 1)) / R;
      const mirada = real + (incl - orbita);
      const f = eje(mirada);
      // Al mirar arriba el lente se abre, para que quepan a la vez el astro y las montañas.
      const abre = limitar((ORBITA_MINIMA - incl) / 34, 0, 1);
      // En una pantalla angosta el lente se abre lo justo para que quepan 30 grados a lo ancho.
      const lente = alto ? limitar(Math.atan(Math.tan(15 * R) * (H / W)) / R, 27, 38) : 23;
      const medio = lente + 15 * abre * abre * (3 - 2 * abre);
      const r = unidad(cruz(f, [0, 1, 0]));
      const u = cruz(r, f);
      const a = W / H;
      const q = Math.tan(medio * R);
      // Deja ver más cielo sobre el punto. En una pantalla angosta se mide sobre la franja libre: si no, el punto se sale de ella.
      const bajar = 0.16 * limitar((34 - incl) / 20, 0, 1) * (1 - abre) * (alto ? limitar((H - margen.arriba - margen.abajo) / H, 0, 1) : 1);
      const sx = (margen.izquierda - margen.derecha) / W;
      const sy = (margen.abajo - margen.arriba) / H - bajar;
      const n = Math.min(0.06, dist * 0.02);
      const l = 190;
      const V = [
        [r[0] / (q * a), r[1] / (q * a), r[2] / (q * a), -punto(r, ojo) / (q * a)],
        [u[0] / q, u[1] / q, u[2] / q, -punto(u, ojo) / q],
        [-f[0], -f[1], -f[2], punto(f, ojo)],
        [f[0], f[1], f[2], -punto(f, ojo)],
      ];
      const M = [
        V[0].map((v, k) => v + sx * V[3][k]), V[1].map((v, k) => v + sy * V[3][k]),
        V[2].map((v, k) => (v * -(l + n)) / (l - n) - (k === 3 ? (2 * l * n) / (l - n) : 0)), V[3],
      ];
      for (let c = 0; c < 4; c += 1) for (let i = 0; i < 4; i += 1) vista.m[c * 4 + i] = M[i][c];
      Object.assign(vista, {
        ojo, M, W, H, foco, medio, sx, sy,
        F: f.map((v, k) => v - r[k] * sx * q * a - u[k] * sy * q), X: r.map((v) => v * q * a), Y: u.map((v) => v * q),
      });
      return vista;
    },
    /** Punto del espacio a puntos del lienzo: [x, y, profundidad]. */
    proyectar(x, y, z) {
      const p = vista.M.map((l) => l[0] * x + l[1] * y + l[2] * z + l[3]);
      return [((p[0] / p[3]) * 0.5 + 0.5) * vista.W, (0.5 - (p[1] / p[3]) * 0.5) * vista.H, p[3]];
    },
    /** Dirección del cielo a puntos del lienzo; el tercer valor es negativo si queda atrás. */
    proyectarDir(d) {
      const p = vista.M.map((l) => l[0] * d[0] + l[1] * d[1] + l[2] * d[2]);
      return [((p[0] / p[3]) * 0.5 + 0.5) * vista.W, (0.5 - (p[1] / p[3]) * 0.5) * vista.H, p[3]];
    },
    rayoDe(px, py) {
      const a = (px / vista.W) * 2 - 1;
      const b = 1 - (py / vista.H) * 2;
      return unidad(vista.F.map((v, k) => v + vista.X[k] * a + vista.Y[k] * b));
    },
    /**
     * Encuadre para mirar un astro: queda en el tercio de arriba de lo que la página deja libre, con el horizonte abajo si
     * cabe. Se busca la inclinación con la misma cuenta que dibuja, porque en el celular lo libre es una franja.
     */
    haciaElCielo(astro, W = vista.W, H = vista.H, margen = { arriba: 0, derecha: 0, abajo: 0, izquierda: 0 }) {
      const antes = { ...actual };
      const libre = Math.max(60, H - margen.arriba - margen.abajo);
      const quiero = margen.arriba + libre * (libre < H * 0.5 ? 0.5 : 0.36);
      actual.giro = vuelta(astro.azimut);
      actual.dist = Math.max(meta.dist, 9);
      let [a, b] = [LIMITES.incl[0], 13];
      for (let i = 0; i < 16; i += 1) {
        actual.incl = (a + b) / 2;
        camara.calcular(W, H, margen);
        const [, y, z] = camara.proyectarDir(astro.dir);
        // Muy arriba, o por fuera de la vista: hay que levantar más la mirada.
        if (z <= 0 || y < quiero) b = actual.incl; else a = actual.incl;
      }
      const incl = (a + b) / 2;
      Object.assign(actual, antes);
      camara.calcular(W, H, margen);
      return { giro: vuelta(astro.azimut), incl };
    },
    /** Encuadre con un punto adelante y otro detrás: se mira del primero hacia el segundo y los dos caben. */
    entre(p, q) {
      const [dx, dz] = [aX(q.lon) - aX(p.lon), aZ(q.lat) - aZ(p.lat)];
      const km = Math.hypot(dx, dz);
      const k = 0.35;
      return { lat: aLat(aZ(p.lat) + dz * k), lon: aLon(aX(p.lon) + dx * k), giro: vuelta(Math.atan2(dx, -dz) / R), dist: limitar(4 + km * 1.3, 5, 19), incl: 32 };
    },
  };
  return camara;
}
