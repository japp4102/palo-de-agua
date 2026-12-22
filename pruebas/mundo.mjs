// Mundo inventado para las pruebas: reloj falso y fuentes falsas. Nada sale a la red.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));

export const leerJ = (ruta) => JSON.parse(readFileSync(ruta, 'utf8'));

// ---------------------------------------------------------------- mundo inventado
export const T0 = Date.parse('2026-12-01T05:00:00Z'); // 00:00 del 1-dic en Colombia
export const DIAS = 20;
export const N_EST = 8; // 8 estaciones para que la prueba corra rapido; el tamano se escala a las 46 reales
export const CODS = Array.from({ length: N_EST }, (_, i) => 101 + i);
export const DIAS_TORMENTA = [1, 9, 14, 18];

export function prng(semilla) {
  let a = semilla;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** mm por 10 min que cae sobre la estacion en el instante tS (segundos UTC). */
export function lluviaP10m(cod, tS) {
  const local = new Date(tS * 1000 - 5 * 3600 * 1000);
  const dia = Math.floor((tS * 1000 - T0) / 86400000);
  const hora = local.getUTCHours();
  return DIAS_TORMENTA.includes(dia) && hora >= 14 && hora < 16 ? 2 + (cod - 101) * 0.25 : 0;
}

export const rango = (desdeDia, hastaDia) => (tS) => {
  const d = (tS * 1000 - T0) / 86400000;
  return d >= desdeDia && d < hastaDia;
};

/** Comportamientos que se le inventan a cada estacion. */
export const COMPORTAMIENTO = {
  102: { silencio: rango(8, 11) }, // tres dias sin responder (HTTP 503)
  103: { congelada: rango(5, 12) }, // archivo congelado una semana y luego reaparece
  104: { imposible: (tS) => Math.floor(tS / 900) % 7 === 0 }, // algunos valores imposibles
  105: { horaFutura: rango(11, 13) }, // hora mal puesta, 7 h adelante
  106: { horaYaCorregida: rango(13, 99) }, // la fuente arregla su hora a partir del dia 13
};

export function crearMundo(semilla = 7) {
  const azar = prng(semilla);
  const mundo = {
    ahoraMs: T0,
    caida: new Set(), // 'siata', 'catalogo', 'om', 'ideam'
    html: new Set(),
    servidas: new Map(), // cod -> Map(t -> p10m) de lo que el recolector debe aceptar
    peticiones: [],
    azar,
  };
  const respuesta = (cuerpo, tipo = 'application/json', extra = {}) => new Response(cuerpo, { status: 200, headers: { 'content-type': tipo, ...extra } });

  mundo.fetchFn = async (url) => {
    const u = String(url);
    mundo.peticiones.push(u);
    const ahoraS = mundo.ahoraMs / 1000;
    const clave = u.includes('PluviometricaMeteo') ? 'catalogo' : u.includes('siata.gov.co') ? 'siata' : u.includes('open-meteo') ? 'om' : 'ideam';
    if (mundo.caida.has(clave) || (clave === 'catalogo' && mundo.caida.has('siata'))) {
      if (mundo.caida.has(`${clave}:red`)) throw new TypeError('fetch failed');
      return new Response('Service Unavailable', { status: 503 });
    }
    if (mundo.html.has(clave)) return respuesta('<!DOCTYPE html><html><body>Sitio en mantenimiento</body></html>', 'text/html');
    if (clave === 'catalogo') {
      return respuesta(JSON.stringify({
        red: 'pluvio',
        estaciones: CODS.map((c, i) => ({ codigo: c, nombre: `Estación inventada ${c}`, latitud: 6.2 + i * 0.01, longitud: -75.6 + i * 0.01, ciudad: 'Medellin', comuna: '07 Robledo', barrio: 'X', subcuenca: 'Q. X', valor: 0 })),
      }));
    }
    if (clave === 'siata') {
      const cod = Number(/\/(\d+)\.json/.exec(u)[1]);
      const comp = COMPORTAMIENTO[cod] ?? {};
      if (comp.silencio?.(ahoraS)) return new Response('Service Unavailable', { status: 503 });
      let t = Math.floor((ahoraS - 60) / 150) * 150;
      if (comp.congelada?.(ahoraS)) t = T0 / 1000 + 5 * 86400 - 150; // queda el ultimo dato del dia 5
      let p10m = lluviaP10m(cod, t);
      let temp = 22 + (cod % 5);
      let date = t - 18000; // la hora de Colombia contada como si fuera UTC
      // una lectura de mas de 2 h al recogerla no se guarda (ver EDAD_MAX_GUARDAR_S)
      let aceptar = ahoraS - t <= 7200;
      if (comp.imposible?.(t)) {
        p10m = 999;
        temp = 85;
        mundo.imposibles = (mundo.imposibles ?? 0) + 1;
      }
      if (comp.horaFutura?.(ahoraS)) {
        date = t + 7 * 3600;
        aceptar = false;
        (mundo.horaMala ??= new Set()).add(t);
      }
      if (comp.horaYaCorregida?.(ahoraS)) date = t;
      if (aceptar) {
        if (!mundo.servidas.has(cod)) mundo.servidas.set(cod, new Map());
        mundo.servidas.get(cod).set(t, p10m === 999 ? null : p10m);
      }
      return respuesta(JSON.stringify({ date: `${date}.0`, t: String(temp), h: '70', p: '850', ws: '1.2', wd: '40', p10m: String(p10m), p1h: '-999', p24h: '-999' }), 'application/json', {
        'last-modified': new Date(t * 1000 + 30000).toUTCString(),
      });
    }
    if (clave === 'om') {
      const params = new URL(u).searchParams;
      const n = params.get('latitude').split(',').length;
      const finMs = Math.floor(mundo.ahoraMs / 3600000) * 3600000;
      const time = [];
      const precipitation = [];
      const temperature_2m = [];
      for (let k = -15 * 24 + 1; k <= 48; k += 1) {
        const ms = finMs + k * 3600000;
        time.push(new Date(ms - 5 * 3600000).toISOString().slice(0, 16));
        const dia = Math.floor((ms - T0) / 86400000);
        precipitation.push(DIAS_TORMENTA.includes(dia) && new Date(ms - 5 * 3600000).getUTCHours() === 15 ? 6.4 : 0);
        temperature_2m.push(21);
      }
      const una = { hourly: { time, precipitation, temperature_2m } };
      const las = params.get('latitude').split(',').map(Number);
      const los = params.get('longitude').split(',').map(Number);
      // La celda que contesta es la de una malla de 0,1 grados: puntos vecinos comparten celda.
      const lista = las.map((la, i) => ({ latitude: Math.round(la * 10) / 10, longitude: Math.round(los[i] * 10) / 10, ...una }));
      return respuesta(JSON.stringify(n === 1 ? lista[0] : lista));
    }
    // IDEAM
    return respuesta(JSON.stringify([
      { codigoestacion: '0027015310', codigosensor: '0240', n: '144', suma: '1.2' },
      { codigoestacion: '0027015330', codigosensor: '0240', n: '144', suma: '0' },
      { codigoestacion: '0027015330', codigosensor: '0257', n: '402', suma: '0' },
    ]));
  };
  return mundo;
}

export const cfgPrueba = { guardarSiata: true, esperaMs: 0, retencionDias: 16 };
export const nuevaSalida = () => mkdtempSync(join(tmpdir(), 'lluvia-sim-'));

