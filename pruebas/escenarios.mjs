// Escenarios inventados para mirar la página sin depender del clima. Solo los usa pruebas/servidor.mjs.
// Cada uno devuelve la respuesta de una URL: {json}, {archivo}, {estado} (código http) o {nunca:true} (no contesta).
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PUNTOS_MODELO, DEPRIMIDOS } from '../docs/puntos.js';
import { DESFASE_SIATA_S, msAHoraCol } from '../docs/nucleo.js';

const aqui = dirname(fileURLToPath(import.meta.url));
/** Red de estaciones inventada: nombres y puntos no son los de la red real. */
const RED = [
  // [nombre, municipio, lat, lon, lluvia de 10 minutos en los escenarios con lluvia]
  ['Ladera Oriental', 'Medellin', 6.2790, -75.5360, 9.2], ['Institucion Educativa Las Orquideas del Norte', 'Medellin', 6.2905, -75.5420, 2.2],
  ['Colegio Occidental', 'Medellin', 6.2560, -75.6210, 6.4], ['Parque Central', 'Medellin', 6.2700, -75.5650, 1.4], ['Loma Sur', 'Medellin', 6.2130, -75.5560, 4.1],
  ['Mirador de Prueba', 'Medellin', 6.2300, -75.5480, 3.3], ['Bosque Alto', 'Medellin', 6.2190, -75.5590, 2.6], ['Unidad Deportiva Sur', 'Itagui', 6.1790, -75.6010, 0.9],
  ['Escuela del Rio', 'Bello', 6.3400, -75.5520, 0.3], ['Vereda Norte', 'Bello', 6.3340, -75.5610, 0.2], ['Estadio de Prueba', 'Medellin', 6.2510, -75.5880, 0],
  ['Biblioteca', 'Medellin', 6.2460, -75.5740, 0], ['Molino', 'Medellin', 6.2350, -75.5860, 0], ['Vivero', 'Medellin', 6.2620, -75.5770, 0], ['Loma Occidental', 'Medellin', 6.2340, -75.6110, 0],
  ['Cerro Norte', 'Medellin', 6.2990, -75.5730, 0], ['Quebrada Seca', 'Medellin', 6.2950, -75.5640, 0], ['Casa Comunal', 'Medellin', 6.2850, -75.5800, 0], ['Plaza Sur', 'Medellin', 6.2140, -75.5780, 0],
  ['Alto del Viento', 'Medellin', 6.2520, -75.5060, 0], ['Finca Oriental', 'Medellin', 6.2210, -75.5010, 0], ['Vereda Lejana', 'Medellin', 6.3370, -75.6980, 0], ['Corregimiento Sur', 'Medellin', 6.1860, -75.6560, 0],
  ['Alcaldia de Prueba', 'Envigado', 6.1710, -75.5860, 0], ['Loma del Escobero', 'Envigado', 6.1560, -75.5560, 0], ['Parque Sur', 'Sabaneta', 6.1510, -75.6150, 0], ['Hospital de Prueba', 'La Estrella', 6.1570, -75.6430, 0],
  ['Bomberos', 'Caldas', 6.0920, -75.6360, 0], ['Vereda del Sur', 'Caldas', 6.0700, -75.6300, 0], ['Puente Norte', 'Copacabana', 6.3480, -75.5080, 0], ['Colegio Norte', 'Girardota', 6.3780, -75.4450, 0], ['Vereda Fria', 'Girardota', 6.4050, -75.4300, 0], ['Parque del Norte', 'Barbosa', 6.4390, -75.3320, 0],
];
/** Comuna como la escribe el listado real: con número y a veces sin tildes. */
const COMUNA = { 'Ladera Oriental': '01 Popular', 'Parque Central': '04 Aranjuez', 'Cerro Norte': '05 Castilla', 'Casa Comunal': '07 Robledo', Vivero: '10 La Candelaria', 'Estadio de Prueba': '11 Laureles - Estadio', 'Loma Sur': '14 El Poblado', Molino: '16 Belen' };
export const CATALOGO = { estaciones: RED.map(([nombre, ciudad, latitud, longitud], i) => ({ codigo: 9001 + i, nombre: i % 4 ? nombre : `${nombre} - Vaisala`, latitud, longitud, ciudad, comuna: COMUNA[nombre] ?? '', valor: 0 })) };
export const NOMBRES = ['lluvia', 'seco', 'media-red', 'viejo', 'caidas', 'primera', 'sin-modelo', 'con-historia', 'cargando', 'lejos', 'una', 'archivo-viejo', 'ladera', 'rayos', 'rayos-viejos', 'rayos-a-medias', 'fuerte-lejos', 'tarde', 'lista-caida'];

const DIA = 86400;
const horaCol = (ms) => `${msAHoraCol(ms)}:00`;

const LLUVIA = Object.fromEntries(RED.map((r, i) => [9001 + i, r[4]]));

function modelo(ahora, lat, moja, lon = -75.6, ladera = false, tarde3h = false) {
  const base = Math.floor(ahora / 3600000) * 3600000;
  const time = [];
  const mm = [];
  const prob = [];
  const temp = [];
  for (let i = -360; i <= 72; i += 1) {
    const ms = base + i * 3600000;
    const h = Number(msAHoraCol(ms).slice(11, 13));
    const tarde = h >= 15 && h <= 19;
    time.push(horaCol(ms));
    const futuro = i > 0 && i <= 6;
    // 'tarde': 15 mm por hora durante 4 horas, y la primera empieza cuando ya pasaron las 2 horas de la vista corta
    const v = tarde3h ? (i >= 4 && i <= 7 ? 15 : 0) : !moja ? 0 : futuro ? [0.4, 2.6, 5.2, 1.8, 0.2, 0][i - 1] * (0.3 + ((lat * 1000) % 11) / 9) : tarde ? 1.4 + (lat * 1000 % 7) / 4 : 0;
    // 90 mm en 3 días y 180 en 15: sobre los dos valores del estudio
    const extra = ladera && !futuro ? (i > -72 ? 90 / 72 : 90 / 288) : 0;
    mm.push(Math.round((v + extra) * 100) / 100);
    prob.push(moja ? (futuro ? [45, 80, 92, 70, 35, 12][i - 1] : 40) : 3);
    temp.push(Math.round((21 + 5 * Math.sin(((h - 8) / 24) * 2 * Math.PI)) * 10) / 10);
  }
  const b15 = Math.floor(ahora / 900000) * 900000;
  const min = Array.from({ length: 12 }, (_, i) => b15 + (i + 1) * 900000);
  const dias = Array.from({ length: 19 }, (_, i) => msAHoraCol(base + (i - 15) * DIA * 1000).slice(0, 10));
  return {
    latitude: Math.round(lat * 10) / 10, longitude: Math.round(lon * 10) / 10,
    hourly: { time, precipitation: mm, precipitation_probability: prob, temperature_2m: temp, apparent_temperature: temp.map((x) => x + 1.2) },
    minutely_15: { time: min.map((x) => new Date(x - DESFASE_SIATA_S * 1000).toISOString().slice(0, 16)), precipitation: min.map((_, i) => (moja && i > 1 ? 0.6 : 0)) },
    daily: { time: dias, temperature_2m_max: dias.map((_, i) => 26 + (i % 4)), temperature_2m_min: dias.map((_, i) => 16 + (i % 3)), precipitation_sum: dias.map((_, i) => (moja ? 4.2 + (i % 5) : 0)), precipitation_probability_max: dias.map((_, i) => (moja ? 70 + (i % 5) * 5 : 6)) },
  };
}

const EDADES = { rayos: [5, 8, 12], 'rayos-viejos': [52, 55] };
const rayos = (ahora, hay, nombre) => ({
  version: 1, generado: new Date(ahora - (nombre === 'rayos-viejos' ? 50 : 4) * 60000).toISOString(), desde: new Date(ahora - 64 * 60000).toISOString(), hasta: new Date(ahora - 5 * 60000).toISOString(),
  fuente: 'inventada', rayos: EDADES[nombre] ? EDADES[nombre].map((m, i) => [-75.59 + i / 200, 6.252, Math.round(ahora / 1000) - m * 60, 0.5]) : hay ? [[-75.62, 6.27, Math.round(ahora / 1000) - 1500, 0.4], [-75.55, 6.29, Math.round(ahora / 1000) - 700, 0.6]] : [], archivos_leidos: 180, archivos_fallidos: 0, cobertura_completa: nombre !== 'rayos-a-medias',
});

/** Respuesta de una URL en un escenario. ahora en ms. */
export function responder(nombre, url, ahora) {
  const u = new URL(url);
  const moja = ['lluvia', 'media-red', 'con-historia'].includes(nombre);
  // La copia de la lista viaja con la página: responde aunque lo demás esté caído.
  if (u.pathname === '/estaciones.json') return { json: CATALOGO };
  if (nombre === 'cargando' || (nombre === 'lista-caida' && u.pathname.endsWith('PluviometricaMeteo.json'))) return { nunca: true };
  if (nombre === 'caidas') return { estado: 503 };
  if (u.host === 'siata.gov.co') {
    if (u.pathname.endsWith('PluviometricaMeteo.json')) return { json: CATALOGO };
    const codigo = Number(u.pathname.match(/(\d+)\.json$/)?.[1]);
    if (DEPRIMIDOS.some((d) => d.codigo === codigo)) {
      const vivo = nombre === 'lluvia' && codigo === 447;
      return { json: { date: String(Math.round(ahora / 1000) - DESFASE_SIATA_S - (vivo ? 200 : 31 * DIA)), t: '-999', h: '-999', p: '-999', p10m: vivo ? '5.8' : '0.0' } };
    }
    const i = CATALOGO.estaciones.findIndex((e) => e.codigo === codigo);
    if (nombre === 'media-red' && i % 2) return i % 4 === 1 ? { estado: 500 } : { json: { date: String(Math.round(ahora / 1000) - DESFASE_SIATA_S - 31 * DIA), p10m: '0.0', t: '20', h: '80', p: '850' } };
    const edad = nombre === 'viejo' || (nombre === 'una' && i > 0) ? 5 * 3600 + i * 60 : 120 + (i % 5) * 60;
    return { json: { date: String(Math.round(ahora / 1000) - DESFASE_SIATA_S - edad), t: String(16 + (i % 9)), h: String(70 + (i % 25)), p: '850', ws: '1', wd: '10', p10m: String(moja ? (LLUVIA[codigo] ?? 0) : nombre === 'fuerte-lejos' ? (i === 23 ? 12 : 0) : nombre === 'lejos' && CATALOGO.estaciones[i].nombre.startsWith('Colegio Occidental') ? 12 : 0), p1h: '-999', p24h: '-999' } };
  }
  if (u.host === 'api.open-meteo.com') {
    if (nombre === 'sin-modelo') return { estado: 429 };
    const lats = u.searchParams.get('latitude').split(',').map(Number);
    const lons = u.searchParams.get('longitude').split(',').map(Number);
    const todos = lats.map((la, i) => modelo(ahora, la, moja, lons[i], nombre === 'ladera', nombre === 'tarde'));
    return { json: todos.length > 1 ? todos : todos[0] };
  }
  // Nubes de una tormenta real de octubre, servidas como si fueran de ahora. En los demás escenarios no hay imagen.
  if (u.host === 'gibs.earthdata.nasa.gov') return moja ? { archivo: join(aqui, 'fixtures', 'nubes_tormenta_2026-10-20T2000.png') } : { estado: 503 };
  const conRayos = ['lluvia', 'rayos', 'rayos-viejos', 'rayos-a-medias', 'fuerte-lejos', 'tarde'].includes(nombre); // en los demás están apagados
  if (u.pathname.endsWith('/rayos.json')) return conRayos ? { json: rayos(ahora, nombre === 'lluvia', nombre) } : { estado: 404 };
  if (u.host === 'raw.githubusercontent.com') {
    if (conRayos) return { json: { generadoMs: ahora - 4 * 60000, fuentes: { modelo: { leidoMs: null }, rayos: {} }, puntos: [] } };
    if (!['con-historia', 'archivo-viejo', 'ladera'].includes(nombre)) return { estado: 404 };
    // En archivo-viejo el recolector corrió hace un momento, pero el modelo no contesta hace 10 horas
    // y la lluvia medida se quedó hace 10 días. La página no puede usar ninguna de las dos.
    const viejo = nombre === 'archivo-viejo';
    const ac = (mm, c, atras = 0) => ({ mm, cobertura: c, hastaMs: ahora - atras });
    const ayer = msAHoraCol(ahora - DIA * 1000).slice(0, 10);
    const futuras = (f) => Array.from({ length: viejo ? 2 : 12 }, (_, k) => ({ hora: msAHoraCol(Math.floor(ahora / 3600000) * 3600000 + (k + 1) * 3600000), mm: f(k) }));
    return {
      json: {
        generadoMs: ahora - 9 * 60000,
        fuentes: {
          modelo: { leidoMs: ahora - (viejo ? 10 * 3600000 : 9 * 60000) },
          ideam: {
            ayer: nombre === 'ladera'
              ? [{ dia: ayer, codigo: '1', nombre: 'Medellín Santa Elena', lat: 6.19686, lon: -75.51686, mm: 207.1, n: 144 }, { dia: ayer, codigo: '2', nombre: 'Medellín Olaya Herrera', lat: 6.22464, lon: -75.5882, mm: 0.2, n: 144 }, { dia: ayer, codigo: '3', nombre: 'Caldas La Salada', lat: 6.04836, lon: -75.62467, mm: 0, n: 12 }]
              : [{ dia: ayer, codigo: '1', nombre: 'Medellín Santa Elena', lat: 6.19686, lon: -75.51686, mm: 14.2, n: 140 }, { dia: ayer, codigo: '2', nombre: 'Caldas La Salada', lat: 6.04836, lon: -75.62467, mm: 6.8, n: 139 }],
          },
        },
        puntos: [
          ...CATALOGO.estaciones.slice(0, 40).map((e) => ({ id: `siata:${e.codigo}`, fuente: 'medida', acum: { h1: ac(3.1, 0.66), h6: ac(8, 0.66), h24: ac(21.4, 0.66), d3: ac(41.2, 0.62), d7: ac(60, 0.6), d15: ac(96.5, 0.58) } })).map((p) => (viejo ? { ...p, acum: Object.fromEntries(Object.entries(p.acum).map(([k, a]) => [k, { ...a, mm: 0, hastaMs: ahora - 10 * DIA * 1000 }])) } : p)),
          ...PUNTOS_MODELO.map((p, i) => ({ id: p.id, nombre: p.nombre, fuente: 'modelo', celda: [Math.round(p.lat * 10) / 10, Math.round(p.lon * 10) / 10], acum: { h24: ac(4 + i, viejo ? 0.583 : 1), d3: ac(12 + i * 2.3, 1), d15: ac(60 + i * 5, 1) }, pron: futuras((k) => (viejo ? 0 : k === 0 && i % 3 ? 0.8 : k === 1 ? i / 4 : 0)) })),
        ],
      },
    };
  }
  return null;
}
