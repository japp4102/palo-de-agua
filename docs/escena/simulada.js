// Tormenta inventada. Solo se usa con simulada: true y nunca recibe ni toca datos reales.
import { LADO, centroDeCelda, codificar } from './campo.js';
import { aLat, aLon, aX, aZ, limitar } from './geo.js';

// Celdas del prototipo: posición y avance por minuto (grados), radio (grados), intensidad (mm/h), minuto pico y duración.
const CELDAS = [
  { lon: -75.485, lat: 6.2, vx: -0.0021, vy: 0.0007, r: 0.056, mmh: 64, pico: 36, dura: 40 },
  { lon: -75.42, lat: 6.35, vx: -0.0021, vy: -0.0005, r: 0.046, mmh: 34, pico: 46, dura: 36 },
  { lon: -75.6, lat: 6.1, vx: -0.0012, vy: 0.0013, r: 0.036, mmh: 22, pico: 6, dura: 30 },
];
/** La tormenta cruza el valle en 90 minutos inventados, que pasan en 50 segundos. Después vuelve a empezar. */
export const MINUTOS = 90;
export const MINUTOS_POR_SEGUNDO = 1.8;
export const VISTA_TORMENTA = Object.freeze({ lat: 6.226, lon: -75.55, dist: 19, incl: 17, giro: 168 });
/** Entre un rayo simulado y el siguiente pasa al menos este tiempo: menos de un destello por segundo. */
export const PAUSA_MINIMA_S = 1.4;
export const DURACION_RAYO_S = 0.75;

export const celdas = (min) => CELDAS.map((c) => ({
  x: aX(c.lon + c.vx * min), z: aZ(c.lat + c.vy * min), r: c.r * 111, mmh: c.mmh * Math.exp(-((min - c.pico) ** 2) / (2 * c.dura ** 2)),
}));

export function lluviaSimulada(min, lat, lon) {
  const x = aX(lon);
  const z = aZ(lat);
  let s = 0;
  for (const c of celdas(min)) s += c.mmh * Math.exp(-((x - c.x) ** 2 + (z - c.z) ** 2) / c.r ** 2);
  return s < 0.4 ? 0 : s;
}

export function campoSimulado(min, salida = new Uint8Array(LADO * LADO * 4)) {
  const cs = celdas(min);
  for (let j = 0; j < LADO; j += 1) {
    for (let i = 0; i < LADO; i += 1) {
      const [x, z] = centroDeCelda(i, j);
      // Borde irregular, para que la celda no se vea como un círculo.
      const a = x + 1.3 * Math.sin(z * 0.55 + 1) + 0.7 * Math.sin(z * 1.3 + x * 0.4);
      const b = z + 1.3 * Math.sin(x * 0.5) + 0.7 * Math.sin(x * 1.2 - z * 0.3);
      let agua = 0;
      let nube = 0;
      for (const c of cs) {
        const d = ((a - c.x) ** 2 + (b - c.z) ** 2) / c.r ** 2;
        agua += c.mmh * Math.exp(-d);
        nube += c.mmh * Math.exp(-d * 0.38);
      }
      const k = (j * LADO + i) * 4;
      const n = limitar(nube / 26, 0, 1);
      salida[k] = codificar(agua < 0.4 ? 0 : agua);
      salida[k + 1] = 0;
      salida[k + 2] = Math.round(255 * (0.36 + 0.62 * n));
      salida[k + 3] = Math.round(255 * (0.22 + 0.78 * n * n));
    }
  }
  return salida;
}

/** Brillo de un rayo según su edad en segundos: un solo pulso que se apaga, sin parpadeo. */
export const brillo = (edad) => (edad < 0 || edad > DURACION_RAYO_S ? 0 : edad < 0.05 ? edad / 0.05 : (1 - (edad - 0.05) / (DURACION_RAYO_S - 0.05)) ** 1.6);

function trazo(azar) {
  const ramas = [];
  const partir = (a, b, veces, grosor) => {
    let v = [a, b];
    for (let n = 0; n < veces; n += 1) {
      const o = [];
      for (let i = 0; i < v.length - 1; i += 1) {
        const [p, q] = [v[i], v[i + 1]];
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
        o.push(p, [(p[0] + q[0]) / 2 + (azar() - 0.5) * l * 0.42, (p[1] + q[1]) / 2 + (azar() - 0.5) * l * 0.2]);
      }
      o.push(v.at(-1));
      v = o;
    }
    ramas.push({ v, grosor });
    return v;
  };
  // Coordenadas de 0 (suelo) a -1 (nube).
  const tronco = partir([(azar() - 0.5) * 0.5, -1], [0, 0], 5, 2.2);
  for (let i = 0; i < 3; i += 1) {
    const s = tronco[4 + Math.floor(azar() * 18)];
    partir(s, [s[0] + (azar() - 0.5) * 0.6, s[1] + 0.12 + azar() * 0.2], 3, 1);
  }
  return ramas;
}

export function crearTormenta(azar = Math.random) {
  let rayos = [];
  let proximo = 2;
  return {
    paso(t, min) {
      rayos = rayos.filter((r) => t - r.t < 12);
      if (t < proximo) return;
      proximo = t + PAUSA_MINIMA_S + azar() * 3;
      const fuertes = celdas(min).filter((c) => c.mmh > 12);
      if (!fuertes.length) return;
      // El primero cae en la celda principal, que es la que queda en cuadro.
      const c = !rayos.length ? fuertes[0] : fuertes[Math.min(fuertes.length - 1, Math.floor(azar() * azar() * fuertes.length * 1.3))];
      // Y en su lado del valle, para que se vea también en la pantalla angosta del celular.
      const a = !rayos.length ? Math.PI : azar() * 2 * Math.PI;
      const d = !rayos.length ? c.r * 0.8 : Math.sqrt(azar()) * c.r * 0.9;
      const [x, z] = [c.x + Math.cos(a) * d, c.z + Math.sin(a) * d * 0.8];
      rayos.push({ t, x, z, lat: aLat(z), lon: aLon(x), ramas: trazo(azar) });
    },
    reiniciar(t) { rayos = []; proximo = t + 2; },
    get rayos() { return rayos; },
  };
}
