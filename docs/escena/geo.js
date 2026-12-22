// Proyección de la escena: 1 unidad = 1 km. x crece al oriente, z al sur, y hacia arriba.
// La altura se exagera para que las montañas se lean desde lejos.
export const CAJA = Object.freeze({ lon0: -75.92, lon1: -75.2, lat0: 5.99, lat1: 6.62 });
export const EXAGERACION = 1.75;
const KX = 110.6;
const KZ = 111.2;
const LON = -75.55;
const LAT = 6.25;

export const aX = (lon) => (lon - LON) * KX;
export const aZ = (lat) => (LAT - lat) * KZ;
export const aLon = (x) => x / KX + LON;
export const aLat = (z) => LAT - z / KZ;
export const RELIEVE = Object.freeze({
  x0: aX(CAJA.lon0), z0: aZ(CAJA.lat1),
  ancho: (CAJA.lon1 - CAJA.lon0) * KX, alto: (CAJA.lat1 - CAJA.lat0) * KZ,
});
/** Franja del borde (0 centro, 1 orilla) donde el suelo se funde con el cielo. La mirada se detiene antes. */
export const ORILLA = Object.freeze([0.945, 0.998]);
export const dentro = (lat, lon) => lon > CAJA.lon0 && lon < CAJA.lon1 && lat > CAJA.lat0 && lat < CAJA.lat1;
export const km = (a, b) => Math.hypot((a.lon - b.lon) * KX, (a.lat - b.lat) * KZ);
export const limitar = (v, a, b) => Math.max(a, Math.min(b, v));
export const suave = (a, b, v) => {
  const t = limitar((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
