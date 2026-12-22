// Qué se puede decir sobre la llegada de la lluvia a un punto del Valle de Aburrá.
// Función pura: sin DOM y sin red. Las reglas salen de la comprobación con aguaceros reales
// (IDEAM, noviembre y 1 a 20 de diciembre de 2026). Resultado de esa comprobación:
//  - Ningún método dio un rango de minutos mejor que decir siempre la mediana: rangoMin es null.
//  - El movimiento de las nubes acertó la dirección de llegada apenas como el azar: rumbo es null.
//  - El satélite no sirvió para decir cuándo llega y la muestra de rayos fue muy pequeña para decidir:
//    aquí nubes y rayos no cambian la respuesta.
// Por eso 'viene' no se usa. Si una comprobación futura sostiene un rango, se cambia aquí.
import { distanciaKm, estadoDelDato, horaColAMs, RADIO_CERCA_KM } from './nucleo.js';

export { RADIO_CERCA_KM };
/** Hasta dónde un pluviómetro mojado cuenta como "llueve cerca". */
export const RADIO_VECINO_KM = 15;
/** Desde este ritmo se dice que un pluviómetro mide lluvia (el mismo de nucleo.js). */
export const UMBRAL_MMH = 0.1;
/** Lluvia del modelo en la próxima hora desde la que se menciona. */
export const UMBRAL_MODELO_MM = 0.3;

// confianza: en 'cerca' y 'nada' es la frecuencia medida en la prueba (diciembre, redondeada).
// En 'llueve' es una decisión propia. El radio de 3 km (en 'llueve' y en 'nada') no se midió: la prueba
// se hizo con la lluvia en la misma estación y sin parejas de estaciones a menos de 3 km.
export const CONFIANZA = Object.freeze({ llueve: 0.8, cerca: 0.2, nada: 0.95, nadaConModelo: 0.85, noSeSabe: 0 });

const salida = (estado, base, confianza, motivo, por, distKm = null) => ({ estado, rangoMin: null, rumbo: null, base, confianza, por, motivo, distKm });

/** Lectura usable: con número, sin marca de vieja y, si trae hora, con menos de 30 minutos. */
function vigente(e, ahoraMs) {
  if (!e || !Number.isFinite(e.lat) || !Number.isFinite(e.lon) || !Number.isFinite(e.mmh) || e.mmh < 0) return false;
  if (e.estado !== undefined && e.estado !== 'vigente') return false;
  const ms = typeof e.t === 'number' ? e.t * 1000 : typeof e.hora === 'string' ? Date.parse(e.hora) : null;
  if (ms !== null) return Number.isFinite(ms) && ms <= ahoraMs + 600000 && estadoDelDato(ms / 1000, ahoraMs).estado === 'vigente';
  return e.estado === 'vigente';
}

/**
 * Milímetros que el modelo marca para la próxima hora, o null si faltan datos.
 * modelo15 = { time: ['AAAA-MM-DDTHH:MM' en hora de Colombia], precipitation: [mm] }, la forma de
 * minutely_15 de Open-Meteo: cada valor es la suma de los 15 minutos que terminan en su hora.
 */
export function modeloProximaHora(modelo15, ahoraMs) {
  const t = modelo15?.time;
  const p = modelo15?.precipitation;
  if (!Array.isArray(t) || !Array.isArray(p)) return null;
  const v = t.map((x, i) => ({ fin: horaColAMs(x), mm: p[i] })).filter((x) => x.fin > ahoraMs && x.fin <= ahoraMs + 3600000 && Number.isFinite(x.mm));
  return v.length >= 4 ? v.reduce((s, x) => s + x.mm, 0) : null;
}

/**
 * llegada({ punto:{lat,lon}, estaciones:[{lat,lon,mmh,estado,hora|t}], nubes, rayos, modelo15, ahoraMs })
 * -> { estado, rangoMin, rumbo, base, confianza, por, motivo, distKm }
 * nubes y rayos se reciben por la interfaz, pero no cambian la respuesta (ver arriba).
 */
export function llegada({ punto, estaciones, modelo15, ahoraMs } = {}) {
  if (!Number.isFinite(punto?.lat) || !Number.isFinite(punto?.lon) || !Number.isFinite(ahoraMs)) {
    return salida('no_se_sabe', 'medido', CONFIANZA.noSeSabe, 'sin_punto', 'Falta el punto.');
  }
  const lista = (Array.isArray(estaciones) ? estaciones : [])
    .filter((e) => vigente(e, ahoraMs))
    .map((e) => ({ mmh: e.mmh, distKm: distanciaKm(punto.lat, punto.lon, e.lat, e.lon) }))
    .sort((a, b) => a.distKm - b.distKm);
  const mojada = lista.find((e) => e.mmh >= UMBRAL_MMH && e.distKm <= RADIO_VECINO_KM);
  if (mojada && mojada.distKm <= RADIO_CERCA_KM) {
    return salida('llueve', 'medido', CONFIANZA.llueve, 'llueve_medido', 'Un pluviómetro a menos de 3 km mide lluvia.', mojada.distKm);
  }
  if (mojada) {
    return salida('cerca', 'medido', CONFIANZA.cerca, 'cerca_medido', `Llueve a unos ${Math.round(mojada.distKm)} km. No se puede decir si llega ni cuándo.`, mojada.distKm);
  }
  const mm = modeloProximaHora(modelo15, ahoraMs);
  const modeloLluvia = mm !== null && mm >= UMBRAL_MODELO_MM;
  if (lista.length && lista[0].distKm <= RADIO_CERCA_KM) {
    return modeloLluvia
      ? salida('nada', 'medido', CONFIANZA.nadaConModelo, 'seco_modelo_lluvia', 'No se mide lluvia cerca. El modelo marca lluvia en la próxima hora.', lista[0].distKm)
      : salida('nada', 'medido', CONFIANZA.nada, 'seco_medido', 'No se mide lluvia cerca. Puede empezar sin que se vea venir.', lista[0].distKm);
  }
  return modeloLluvia
    ? salida('no_se_sabe', 'modelo', CONFIANZA.noSeSabe, 'sin_estacion_modelo_lluvia', 'No hay medición cerca. El modelo marca lluvia en la próxima hora.')
    : salida('no_se_sabe', 'medido', CONFIANZA.noSeSabe, 'sin_estacion', 'No hay un pluviómetro con lectura reciente a menos de 3 km.');
}
