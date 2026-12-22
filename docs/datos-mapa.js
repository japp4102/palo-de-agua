// Lo que el mapa 3D necesita saber, sin DOM y sin red: qué estaciones miden, qué horas tienen datos,
// qué se puede decir de los rayos y cuándo conviene el mapa plano. Tiene pruebas en pruebas/mapa.test.mjs.
import { distanciaKm, estadoDelDato, horaColAMs, ritmoDeP10m } from './nucleo.js';

const HORA = 3600000;
export const HORAS_ATRAS = 6;
export const HORAS_ADELANTE = 12;
/** Pasado este tiempo sin una corrida nueva del recolector, no se dice nada de rayos. */
export const RAYOS_VIEJOS_MS = 45 * 60000;

/** Una sola forma para la escena y para llegada.js. Lo viejo va sin valor: nunca se dibuja como lluvia. */
export function estacionesDelMapa(sitios, ahoraMs) {
  return sitios.map((e) => {
    const { estado } = estadoDelDato(e.t, ahoraMs);
    const mide = estado === 'vigente' && Number.isFinite(e.p10m);
    return { id: e.codigo, lat: e.lat, lon: e.lon, t: e.t, otraVertiente: Boolean(e.otraVertiente), mmh: mide ? ritmoDeP10m(e.p10m) : null, estado: estado === 'vigente' && !mide ? 'sin_datos' : estado };
  });
}

/**
 * Horas con dato del modelo en todos los puntos, de 6 atrás a 12 adelante. Una hora incompleta no se ofrece.
 * En Open-Meteo cada valor es la lluvia de la hora que termina en su etiqueta: mm en una hora = mm/h.
 */
export function horasConDatos(respuestas, puntos, ahoraMs) {
  if (!Array.isArray(respuestas) || respuestas.length !== puntos.length) return [];
  const series = respuestas.map((r) => new Map((Array.isArray(r?.hourly?.time) ? r.hourly.time : []).map((x, i) => [horaColAMs(x), r.hourly.precipitation?.[i]])));
  const actual = Math.floor(ahoraMs / HORA) * HORA;
  const salida = [];
  for (let k = -HORAS_ATRAS; k <= HORAS_ADELANTE; k += 1) {
    const iniMs = actual + k * HORA;
    const valores = series.map((s) => s.get(iniMs + HORA));
    if (!valores.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0)) continue;
    salida.push({ iniMs, puntos: puntos.map((p, i) => ({ lat: p.lat, lon: p.lon, nombre: p.nombre, mmh: valores[i] })) });
  }
  return salida;
}

/** La hora del modelo que contiene un instante, o null si no hay datos para él. */
export const horaDelModelo = (horas, ms) => horas.find((h) => ms >= h.iniMs && ms < h.iniMs + HORA) ?? null;

/** Paradas de la línea de tiempo: las horas pasadas, ahora y las que vienen. La hora en curso es "ahora". */
export function paradas(horas, ahoraMs) {
  const actual = Math.floor(ahoraMs / HORA) * HORA;
  const una = (tipo) => (h) => ({ tipo, iniMs: h.iniMs, ms: h.iniMs + HORA / 2, hora: h });
  return [
    ...horas.filter((h) => h.iniMs < actual).map(una('pasado')),
    { tipo: 'ahora', iniMs: null, ms: null, hora: null },
    ...horas.filter((h) => h.iniMs > actual).map(una('futuro')),
  ];
}

/** Dónde llueve más en una hora del modelo, o null si no pasa de 0,1 mm. */
export function masLluvia(hora) {
  const m = hora.puntos.reduce((a, b) => (b.mmh > a.mmh ? b : a));
  return m.mmh >= 0.1 ? m : null;
}

/**
 * Qué se puede decir de los rayos. Que no haya habido solo se dice con una lectura reciente y completa.
 * @returns {{caso:'sin_lectura'|'ninguno'|'incompleta'|'hay', n:number, ultimoMs:number|null, hastaMs:number|null}}
 */
export function resumenRayos(datos, ahoraMs) {
  const generado = Date.parse(datos?.generado ?? '');
  const nada = { caso: 'sin_lectura', n: 0, ultimoMs: null, hastaMs: null };
  if (!Array.isArray(datos?.rayos) || !Number.isFinite(generado) || ahoraMs - generado > RAYOS_VIEJOS_MS || generado > ahoraMs + 10 * 60000) return nada;
  const hastaMs = Number.isFinite(Date.parse(datos.hasta ?? '')) ? Date.parse(datos.hasta) : generado;
  const ms = datos.rayos.map((r) => r?.[2] * 1000).filter((x) => Number.isFinite(x) && x <= ahoraMs && ahoraMs - x <= HORA);
  if (ms.length) return { caso: 'hay', n: ms.length, ultimoMs: Math.max(...ms), hastaMs };
  return { ...nada, caso: datos.cobertura_completa === true ? 'ninguno' : 'incompleta', hastaMs };
}

/** Hasta aquí un rayo cuenta como "cerca". Decisión propia y amplia a propósito: el sensor lo ubica con varios km de error. */
export const RADIO_RAYO_KM = 15;

/** Los rayos que se pueden dibujar o contar: los mismos que cuenta resumenRayos, con el mismo reloj. Si la lectura no sirve, ninguno. */
export function rayosVigentes(datos, ahoraMs) {
  if (resumenRayos(datos, ahoraMs).caso !== 'hay') return [];
  return datos.rayos.filter((r) => { const ms = r?.[2] * 1000; return Number.isFinite(ms) && ms <= ahoraMs && ahoraMs - ms <= HORA; });
}

/**
 * Los rayos de la última hora a RADIO_RAYO_KM o menos de un punto.
 * @returns {{caso:'hay'|'ninguno'|'no_se_sabe', n:number, ultimoMs:number|null}}
 */
export function rayosCerca(datos, punto, ahoraMs) {
  const cerca = rayosVigentes(datos, ahoraMs).filter((r) => distanciaKm(punto.lat, punto.lon, r[1], r[0]) <= RADIO_RAYO_KM);
  if (cerca.length) return { caso: 'hay', n: cerca.length, ultimoMs: Math.max(...cerca.map((r) => r[2] * 1000)) };
  const { caso } = resumenRayos(datos, ahoraMs);
  const seSabe = caso === 'ninguno' || (caso === 'hay' && datos.cobertura_completa === true);
  return { caso: seSabe ? 'ninguno' : 'no_se_sabe', n: 0, ultimoMs: null };
}

/**
 * Lo que el modelo espera después de las 2 horas de la vista corta y hasta la sexta hora, o null si no llega a 0,1 mm.
 * horas = filas de proximasHoras. La hora que empieza antes de ese corte cuenta solo por la
 * parte que falta, y ahí seguida es true: no hay un hueco entre las dos vistas.
 */
export function lluviaDespues(horas, ahoraMs) {
  const corte = ahoraMs + 2 * HORA;
  const l = horas.map((q) => ({ ini: q.iniMs, fin: q.iniMs + HORA, mm: q.mm })).filter((q) => q.fin > corte)
    .map((q) => ({ ...q, mm: (q.mm * (q.fin - Math.max(q.ini, corte))) / HORA }));
  const mm = Math.round(l.reduce((s, q) => s + q.mm, 0) * 10) / 10;
  if (!(mm >= 0.1)) return null;
  const moja = l.filter((q) => q.mm >= 0.05);
  const con = moja.length ? moja : l;
  return { mm, desdeMs: con[0].ini, hastaMs: con.at(-1).fin, seguida: con[0].ini < corte };
}

/**
 * Qué se dice en "Qué hacer", en orden. "Nada" sale solo si se sabe que no hay nada: sin rayos registrados cerca,
 * sin lluvia medida a 15 km o menos y con las 6 horas del modelo leídas y secas. Lo que no se sabe se dice.
 * @param {{rayos:'hay'|'ninguno'|'no_se_sabe', consejo:boolean, senal:boolean, lejos:boolean, despues:boolean, falta:string|null, cargando:boolean, horas:number}} p
 * @returns {string[]} rayos | consejo | senal | lejos | despues | falta | cargando | nada | nada_sin_rayos
 */
export function decidirQueHacer({ rayos, consejo, senal, lejos, despues, falta, cargando, horas }) {
  const s = rayos === 'hay' ? ['rayos'] : [];
  if (consejo) return [...s, 'consejo'];
  if (senal) s.push('senal');
  if (lejos) s.push('lejos');
  if (falta) s.push('falta');
  if (despues) s.push('despues');
  if (s.length) return s;
  if (cargando) return ['cargando'];
  if (horas < 6) return ['falta'];
  return [rayos === 'ninguno' ? 'nada' : 'nada_sin_rayos'];
}

/** Mapa 3D o plano. Lo que elige la persona manda, salvo que el navegador no pueda. */
export function elegirMapa({ webgl2, ahorro, red, elegido }) {
  if (!webgl2) return { modo: '2d', motivo: 'sin_webgl2' };
  if (elegido === '3d' || elegido === '2d') return { modo: elegido, motivo: 'elegido' };
  if (ahorro || /(^|-)2g$/.test(red ?? '')) return { modo: '2d', motivo: 'ahorro' };
  return { modo: '3d', motivo: null };
}

const NOTAS = [
  ['Aproximado: el cruce no está en el mapa', 'Approximate: that corner is not on the map'],
  ['Es toda la vía: escribe el cruce para ubicarte mejor', 'This is the whole street: add the crossing street to place you better'],
];
/** El buscador escribe sus notas en español; aquí pasan al inglés. Los nombres de los lugares no cambian. */
export const notaEn = (idioma, texto) => (idioma === 'en' ? NOTAS.reduce((s, [es, en]) => s.replace(es, en), texto) : texto);

/**
 * Pone al día la lista de estaciones sin botar lo ya leído: la que sigue conserva su lectura y toma nombre y ubicación
 * nuevos; la que ya no está en la lista sale. Sirve para pasar de la copia que viaja con la página a la lista en vivo.
 */
export function juntarLista(actuales, nueva) {
  const antes = new Map(actuales.map((e) => [e.codigo, e]));
  return nueva.map((e) => {
    const vieja = antes.get(e.codigo);
    if (!vieja) return e;
    const { nombre, mun, comuna, lat, lon, repetido, otraVertiente } = e;
    return Object.assign(vieja, { nombre, mun, comuna, lat, lon, repetido, otraVertiente });
  });
}
