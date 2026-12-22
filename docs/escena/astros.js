// Sol y luna vistos desde Medellín. Fórmulas cortas de efemérides (error de hasta 0,2 grados en
// el sol y hasta 4 en la luna, y de pocos minutos en las horas). Sin DOM: sirve en la página y en las pruebas.
const { sin, cos, tan, asin, acos, atan2, PI } = Math;
const R = PI / 180;
const LAT = 6.245 * R;
const LON = 75.57;
const OBLICUIDAD = 23.4397 * R;
const DIA = 864e5;
const DESFASE = 5 * 36e5; // Colombia, UTC-5 todo el año
const BORDE_SOL = 0.0145; // refracción y medio disco

const ecuatorial = (l, b) => ({
  ra: atan2(sin(l) * cos(OBLICUIDAD) - tan(b) * sin(OBLICUIDAD), cos(l)),
  de: asin(sin(b) * cos(OBLICUIDAD) + cos(b) * sin(OBLICUIDAD) * sin(l)),
});

function enElCielo({ ra, de }, sideral) {
  const h = sideral - ra;
  const x = -cos(de) * sin(h);
  const norte = cos(LAT) * sin(de) - sin(LAT) * cos(de) * cos(h);
  const y = sin(LAT) * sin(de) + cos(LAT) * cos(de) * cos(h);
  // dir usa los ejes de la escena: oriente, arriba, sur.
  return { altura: asin(y) / R, azimut: (atan2(x, norte) / R + 360) % 360, dir: [x, y, -norte] };
}

/** Posición y fase en un instante, sin horas de salida (rápida: se usa en cada cuadro). */
export function posiciones(ms) {
  const d = ms / DIA - 10957.5;
  const m = R * (357.5291 + 0.98560028 * d);
  const ls = m + R * (1.9148 * sin(m) + 0.02 * sin(2 * m) + 0.0003 * sin(3 * m)) + 102.9372 * R + PI;
  const ml = R * (134.963 + 13.064993 * d);
  const ll = R * (218.316 + 13.176396 * d) + R * 6.289 * sin(ml);
  const bl = R * 5.128 * sin(R * (93.272 + 13.22935 * d));
  const s = ecuatorial(ls, 0);
  const l = ecuatorial(ll, bl);
  const sideral = R * (280.16 + 360.9856235 * d - LON);
  const separacion = acos(sin(s.de) * sin(l.de) + cos(s.de) * cos(l.de) * cos(s.ra - l.ra));
  const angulo = atan2(149598000 * sin(separacion), 385001 - 20905 * cos(ml) - 149598000 * cos(separacion));
  const fase = (((ll - ls) / (2 * PI)) % 1 + 1) % 1; // 0 nueva, 0,25 creciente, 0,5 llena, 0,75 menguante
  return {
    sol: enElCielo(s, sideral),
    luna: { ...enElCielo(l, sideral), iluminada: (1 + cos(angulo)) / 2, fase, creciente: fase < 0.5 },
  };
}

const alturaDe = { sol: (ms) => posiciones(ms).sol.altura * R + BORDE_SOL, luna: (ms) => posiciones(ms).luna.altura * R };

function cruce(cual, inicio, sube) {
  const paso = 6e5;
  const f = alturaDe[cual];
  for (let t = inicio, a = f(t); t < inicio + DIA; t += paso) {
    const b = f(t + paso);
    if (sube ? a < 0 && b >= 0 : a >= 0 && b < 0) {
      let [x, y] = [t, t + paso];
      while (y - x > 1000) {
        const c = (x + y) / 2;
        if (f(c) >= 0 === sube) y = c; else x = c;
      }
      return Math.round(y);
    }
    a = b;
  }
  return null;
}

let guardado = { dia: null };
/** Horas del día de Colombia al que pertenece ms. null si ese día no sale o no se pone. */
export function horarios(ms) {
  const inicio = Math.floor((ms - DESFASE) / DIA) * DIA + DESFASE;
  if (guardado.dia !== inicio) {
    guardado = {
      dia: inicio,
      sol: { sale: cruce('sol', inicio, true), sePone: cruce('sol', inicio, false) },
      luna: { sale: cruce('luna', inicio, true), sePone: cruce('luna', inicio, false) },
    };
  }
  return guardado;
}

/** {sol, luna} con altura y azimut en grados, dir, sale y sePone (ms o null); la luna trae iluminada y fase. */
export function astros(ms) {
  const p = posiciones(ms);
  const h = horarios(ms);
  return { sol: { ...p.sol, ...h.sol }, luna: { ...p.luna, ...h.luna } };
}

/** Instante de ese día en que el astro pasa más cerca de una dirección. Para arrastrarlo por el cielo. */
export function instanteCercano(cual, ms, distancia) {
  const inicio = Math.floor((ms - DESFASE) / DIA) * DIA + DESFASE;
  let mejor = null;
  let menor = Infinity;
  const mirar = (t) => {
    const p = posiciones(t)[cual];
    if (p.altura < -4) return;
    const d = distancia(p.dir) + Math.abs(t - ms) / 6e4 * 0.02;
    if (d < menor) [menor, mejor] = [d, t];
  };
  for (let t = inicio; t < inicio + DIA; t += 6e5) mirar(t);
  if (mejor !== null) for (let t = mejor - 6e5, fin = mejor + 6e5; t <= fin; t += 6e4) if (t >= inicio && t < inicio + DIA) mirar(t);
  return mejor;
}
