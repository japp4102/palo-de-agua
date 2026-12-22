// Convierte los datos recibidos en una sola textura que la escena lee. Aquí se decide dónde se ve lluvia
// y dónde se ven nubes: si un dato no llegó, su canal queda en cero y no se dibuja nada.
//   R lluvia medida   G lluvia del modelo   B cobertura de nubes   A grosor de la nube (tope más frío, más alta)
import { aLat, aLon, aX, aZ, limitar, suave } from './geo.js';

export const LADO = 176;
export const REGION = Object.freeze({ x0: -46.7, z0: -55.5, lado: 110 });
/** Un pluviómetro solo pinta lluvia a menos de 3 km: pleno hasta 1,5 km y de ahí se desvanece. */
export const RADIO_MEDIDO_KM = 3;
/** Cada punto del modelo representa un área mayor, hasta 6 km, y solo donde no hay pluviómetro. */
export const RADIO_MODELO_KM = 6;
export const LLUVIA_MINIMA = 0.1; // mm/h
const ESCALA = 7; // log2(1 + mm/h) / 7: llega a 127 mm/h

export const codificar = (mmh) => (mmh < LLUVIA_MINIMA ? 0 : Math.round(255 * limitar(Math.log2(1 + mmh) / ESCALA, 0, 1)));
export const decodificar = (byte) => 2 ** ((byte / 255) * ESCALA) - 1;

const SIN_LECTURA = new Set(['vieja', 'sin_transmitir', 'sin_datos', 'fuera']);
export const mide = (e) => Number.isFinite(e?.mmh) && !SIN_LECTURA.has(e.estado);

const cx = (i) => REGION.x0 + ((i + 0.5) / LADO) * REGION.lado;
const cz = (j) => REGION.z0 + ((j + 0.5) / LADO) * REGION.lado;

/**
 * Promedio por distancia: peso = (1 - d/radio)^2 / (d^2 + 0,3). Los puntos que miden cero también cuentan
 * y frenan el agua. `presencia` va de 1 cerca de un punto a 0 en el radio.
 */
export function interpolar(puntos, radio) {
  const suma = new Float32Array(LADO * LADO);
  const peso = new Float32Array(LADO * LADO);
  const presencia = new Float32Array(LADO * LADO);
  const celda = REGION.lado / LADO;
  for (const p of puntos) {
    const x = aX(p.lon);
    const z = aZ(p.lat);
    const i0 = Math.max(0, Math.floor((x - radio - REGION.x0) / celda));
    const i1 = Math.min(LADO - 1, Math.ceil((x + radio - REGION.x0) / celda));
    const j0 = Math.max(0, Math.floor((z - radio - REGION.z0) / celda));
    const j1 = Math.min(LADO - 1, Math.ceil((z + radio - REGION.z0) / celda));
    for (let j = j0; j <= j1; j += 1) {
      for (let i = i0; i <= i1; i += 1) {
        const d = Math.hypot(cx(i) - x, cz(j) - z);
        if (d >= radio) continue;
        const k = j * LADO + i;
        const w = (1 - d / radio) ** 2 / (d * d + 0.3);
        suma[k] += w * p.mmh;
        peso[k] += w;
        presencia[k] = Math.max(presencia[k], 1 - suave(radio * 0.5, radio, d));
      }
    }
  }
  for (let k = 0; k < suma.length; k += 1) suma[k] = peso[k] ? suma[k] / peso[k] : 0;
  return { valor: suma, presencia };
}

/** Acepta la caja como {lon0, lon1, lat0, lat1}, {lonMin...}, {oeste, este, sur, norte} o [oeste, sur, este, norte]. */
export function leerCaja(c) {
  if (!c) return null;
  const v = Array.isArray(c) ? c : [
    c.lon0 ?? c.lonMin ?? c.oeste ?? c.minLon ?? c.o, c.lat0 ?? c.latMin ?? c.sur ?? c.minLat ?? c.s,
    c.lon1 ?? c.lonMax ?? c.este ?? c.maxLon ?? c.e, c.lat1 ?? c.latMax ?? c.norte ?? c.maxLat ?? c.n,
  ];
  return v.length === 4 && v.every(Number.isFinite) && v[2] > v[0] && v[3] > v[1] ? { oeste: v[0], sur: v[1], este: v[2], norte: v[3] } : null;
}

/** Muestra la rejilla del satélite (primera fila al norte). Devuelve null si la rejilla no sirve. */
export function muestreador(nubes) {
  const caja = leerCaja(nubes?.caja);
  const { ancho, alto, cobertura, topeC } = nubes ?? {};
  if (!caja || !(ancho > 1 && alto > 1) || cobertura?.length !== ancho * alto) return null;
  const leer = (datos, u, v) => {
    // Curva suave de 3 x 3 celdas: con la mezcla de 4 se notaban los bordes rectos de cada celda del satélite.
    const x = u * ancho - 0.5;
    const y = v * alto - 0.5;
    const [i, j] = [Math.round(x), Math.round(y)];
    const peso = (f) => [0.5 * (0.5 - f) ** 2, 0.75 - f * f, 0.5 * (0.5 + f) ** 2];
    const [px, py] = [peso(x - i), peso(y - j)];
    let s = 0;
    let w = 0;
    for (let b = -1; b <= 1; b += 1) for (let a = -1; a <= 1; a += 1) {
      const d = datos[limitar(j + b, 0, alto - 1) * ancho + limitar(i + a, 0, ancho - 1)];
      const q = px[a + 1] * py[b + 1];
      if (Number.isFinite(d)) { s += d * q; w += q; }
    }
    return w > 0.01 ? s / w : NaN;
  };
  return (lat, lon) => {
    const u = (lon - caja.oeste) / (caja.este - caja.oeste);
    const v = (caja.norte - lat) / (caja.norte - caja.sur);
    if (u < 0 || u > 1 || v < 0 || v > 1) return [0, 0];
    const c = leer(cobertura, u, v);
    const t = topeC?.length === ancho * alto ? leer(topeC, u, v) : NaN;
    return [Number.isFinite(c) ? limitar(c, 0, 1) : 0, Number.isFinite(t) ? limitar((15 - t) / 85, 0.08, 1) : 0.25];
  };
}

/** Una imagen de satélite sirve hasta 90 minutos después de tomada; sin hora no se dibuja. */
export const VIGENCIA_NUBES_MS = 90 * 6e4;
export const nubesVigentes = (nubes, ms) => Boolean(nubes) && Number.isFinite(nubes.tMs) && ms - nubes.tMs <= VIGENCIA_NUBES_MS && nubes.tMs - ms <= 10 * 6e4;

/** Campo con datos reales. */
export function campoReal({ estaciones = [], modelo = null, nubes = null } = {}, salida = new Uint8Array(LADO * LADO * 4)) {
  const medido = interpolar(estaciones.filter(mide), RADIO_MEDIDO_KM);
  const estimado = interpolar((modelo?.puntos ?? []).filter((p) => Number.isFinite(p.mmh)), RADIO_MODELO_KM);
  const cielo = muestreador(nubes);
  for (let j = 0; j < LADO; j += 1) {
    for (let i = 0; i < LADO; i += 1) {
      const k = j * LADO + i;
      const [c, g] = cielo ? cielo(aLat(cz(j)), aLon(cx(i))) : [0, 0];
      salida[k * 4] = codificar(medido.valor[k] * medido.presencia[k]);
      salida[k * 4 + 1] = codificar(estimado.valor[k] * estimado.presencia[k] * (1 - medido.presencia[k]));
      salida[k * 4 + 2] = Math.round(c * 255);
      salida[k * 4 + 3] = Math.round(g * 255);
    }
  }
  return salida;
}

/** Lee el campo en un punto, para etiquetas y pruebas. */
export function leerCampo(campo, lat, lon) {
  const i = Math.floor(((aX(lon) - REGION.x0) / REGION.lado) * LADO);
  const j = Math.floor(((aZ(lat) - REGION.z0) / REGION.lado) * LADO);
  if (i < 0 || j < 0 || i >= LADO || j >= LADO) return null;
  const k = (j * LADO + i) * 4;
  return { medida: decodificar(campo[k]), modelo: decodificar(campo[k + 1]), nubes: campo[k + 2] / 255, grosor: campo[k + 3] / 255 };
}

export const centroDeCelda = (i, j) => [cx(i), cz(j)];
