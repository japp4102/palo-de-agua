// Página: lee las fuentes desde el navegador, pinta y atiende a la persona.
// Las reglas (umbrales, vigencia, señales, consejos, fases de lectura) viven en nucleo.js, que tiene pruebas.
import * as N from './nucleo.js';
import { COMUNAS, PUNTOS_CERCANOS, PUNTOS_MODELO, DEPRIMIDOS, LUGARES } from './puntos.js';
import { T, METODO } from './textos.js';
import { crearPortada } from './portada.js';
import { decidirQueHacer, estacionesDelMapa, juntarLista, lluviaDespues, notaEn, rayosCerca, RADIO_RAYO_KM } from './datos-mapa.js';
import { llegada } from './llegada.js';
import { enElValle } from './contorno.js';

const URLS = {
  catalogo: 'https://siata.gov.co/data/siata_app/PluviometricaMeteo.json',
  copiaCatalogo: 'estaciones.json',
  estacion: (c) => `https://siata.gov.co/data/siata_app/${c}.json`,
  modelo: 'https://api.open-meteo.com/v1/forecast',
  reciente: 'https://raw.githubusercontent.com/japp4102/palo-de-agua/datos/reciente.json',
  repo: 'https://github.com/japp4102/palo-de-agua',
};
const CADA_MS = 5 * 60000; // cada estación se lee como mucho una vez cada 5 minutos por visitante
const MUDA_MS = 30 * 60000; // la que lleva más de un día sin transmitir, cada media hora
const CATALOGO_MS = 6 * 3600000;
const MODELO_MS = 15 * 60000;
const EN_PARALELO = 6;
const FALLAS_SEGUIDAS = 12;
const FILAS = 10;
const FILAS_BARRAS = 5;

const $ = (id) => document.getElementById(id);
const html = document.documentElement;
const params = new URLSearchParams(location.search);

const nueva = (e) => ({ ...e, t: null, p10m: null, temp: null, hum: null, ms: null, fallo: false, fallas: 0, azar: Math.random() });
const E = {
  idioma: html.lang === 'en' ? 'en' : 'es',
  ventana: ['h24', 'd3', 'd15'].includes(params.get('periodo')) ? params.get('periodo') : 'd3',
  orden: ['lluvia', 'temp', 'hora', 'nombre'].includes(params.get('orden')) ? params.get('orden') : null,
  vista: 'cerca',
  todas: false,
  barras: { q1: false, q2: false, q3: false }, // listas completas
  punto: null, // {lat, lon, nombre, origen, margenKm, nota}
  valleAbierto: false, // con un punto elegido, el resto del valle solo se lee si la persona lo abre
  catalogo: 'cargando', // cargando | ok | caida
  catalogoMs: 0,
  deCopia: false, // la lista salió de la copia que viaja con la página y falta la de hoy
  estaciones: [], // todos los equipos
  sitios: [], // un equipo por sitio
  deprimidos: DEPRIMIDOS.map(nueva),
  modelo: {}, // por id de punto: {ms, datos, fallas, intentoMs, cargando}
  archivo: {}, // reciente.json: {ms, datos, fallas, intentoMs}
  valle: {}, // {ms, puntos, fallas, intentoMs}
};
const t = () => T[E.idioma];
const num = (v, d = 1) => (Math.round(v * 10 ** d) / 10 ** d).toLocaleString(E.idioma === 'en' ? 'en-US' : 'es-CO', { maximumFractionDigits: d });
const hora = (s) => N.horaCorta(s * 1000);
const fecha = (ms, op) => new Date(ms).toLocaleDateString(E.idioma === 'en' ? 'en-GB' : 'es-CO', { timeZone: 'America/Bogota', ...op });
const diaMes = (ms) => fecha(ms, { day: 'numeric', month: 'long' });
const esHoy = (s) => N.diaCol(s * 1000) === N.diaCol(Date.now());
/** Hora si es de hoy; si no, día y hora. */
const cuando = (s) => (esHoy(s) ? hora(s) : `${diaMes(s * 1000)}, ${hora(s)}`);
const deCuando = (s) => (esHoy(s) ? t().deHoras(hora(s)) : t().delDia(diaMes(s * 1000), hora(s)));
const desdeCuando = (s) => (esHoy(s) ? t().desdeHoras(hora(s)) : t().desdeDia(diaMes(s * 1000), hora(s)));
const mayus = (s) => s[0].toUpperCase() + s.slice(1);
const vigente = (e, ahora = Date.now()) => N.estadoDelDato(e.t, ahora).estado === 'vigente';
/** En español la "y" cambia a "e" antes de i: "Altavista e Itagüí". */
const juntarTodos = (l) => l.join(', ').replace(/, ([^,]*)$/, (_, u) => ` ${E.idioma === 'es' && /^h?i(?!e)/i.test(u) ? 'e' : t().y} ${u}`);
/** "A", "A y B", "A, B y otros 2". */
const juntar = (l) => (l.length <= 3 ? juntarTodos(l) : `${l.slice(0, 2).join(', ')} ${t().yOtros(l.length - 2)}`);

// ------------------------------------------------------------------- DOM

/** Crea un elemento. Todo texto entra como texto, nunca como HTML: los nombres vienen de afuera. */
function h(etq, props, ...hijos) {
  const svg = /^(svg|g|path|circle|line|text)$/.test(etq);
  const el = svg ? document.createElementNS('http://www.w3.org/2000/svg', etq) : document.createElement(etq);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') Object.assign(el.style, v);
    else el.setAttribute(k === 'clase' ? 'class' : k, v === true ? '' : v);
  }
  // La cifra no se separa de su unidad al partir la línea.
  el.append(...hijos.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false).map((x) => (typeof x === 'string' ? (E.idioma === 'en' ? x.replace(/(\d) %/g, '$1%') : x).replace(/(\d) (?=mm|km|°C|%)/g, '$1\u00a0') : x)));
  return el;
}
const icono = (n) => h('span', { clase: 'icono', 'data-icono': n, 'aria-hidden': 'true' });
const p = (clase, ...x) => h('p', { clase }, ...x);
const enlace = (url, txt, clase) => h('a', { href: url, clase, target: '_blank', rel: 'noopener noreferrer' }, txt);
const frases = (...x) => x.filter(Boolean).join(' ');

/** Cambia el contenido solo si es distinto, y conserva el foco si estaba adentro. */
function pintar(nodo, ...hijos) {
  const nuevo = h('div', null, ...hijos);
  if (nodo.innerHTML === nuevo.innerHTML && nodo.dataset.pintado) return;
  const foco = nodo.contains(document.activeElement) ? document.activeElement.id : null;
  nodo.replaceChildren(...nuevo.childNodes);
  nodo.dataset.pintado = '1';
  if (foco) $(foco)?.focus({ preventScroll: true });
}
const huesos = (n) => h('div', { clase: 'esqueleto', 'aria-hidden': 'true' }, Array.from({ length: n }, () => h('div', { clase: 'hueso hueso-fila' })));

// ------------------------------------------------------------------- red

async function pedir(url, ms = 12000) {
  // Con AbortController y no con AbortSignal.any, que falta en iPhones de antes de 2024.
  const corte = new AbortController();
  const reloj = setTimeout(() => corte.abort(), ms);
  let r;
  let texto;
  try {
    r = await fetch(url, { signal: corte.signal, credentials: 'omit' });
    if (!r.ok) throw new Error(`http ${r.status}`);
    texto = await r.text();
  } finally {
    clearTimeout(reloj);
  }
  const j = N.parsearJSON(texto, r.headers.get('content-type') ?? '');
  if (!j.ok) throw new Error(j.motivo);
  const lm = Date.parse(r.headers.get('last-modified') ?? '');
  return { datos: j.datos, lastModifiedMs: Number.isFinite(lm) ? lm : null };
}

/** Pide una fuente si ya toca. Tras una falla conserva lo anterior y espera 5, 10, 20 y hasta 40 minutos. */
async function alDia(caja, cadaMs, traer) {
  const ahora = Date.now();
  if (caja.cargando) return;
  if (caja.fallas ? ahora - caja.intentoMs < N.esperaTrasFalla(caja.fallas) : caja.ms && ahora - caja.ms < cadaMs) return;
  caja.cargando = true;
  try {
    Object.assign(caja, { ms: Date.now(), ...(await traer()), fallas: 0 });
  } catch {
    caja.fallas = (caja.fallas ?? 0) + 1;
    caja.intentoMs = Date.now();
  } finally {
    caja.cargando = false;
    pintarPronto();
  }
}

// ---------- estaciones del SIATA: solo las que hacen falta, primero las cercanas

/** Municipios del listado que no son del valle. Guarne es el vivero de Piedras Blancas, en la otra vertiente. */
const FUERA = ['rionegro', 'guarne', 'puerto triunfo', 'taraza', 'caucasia'];
const sinTildes = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function leerCatalogo(datos) {
  const lista = (Array.isArray(datos?.estaciones) ? datos.estaciones : [])
    .map((e) => nueva({ codigo: Number(e.codigo), nombre: N.nombreLimpio(String(e.nombre ?? '').slice(0, 80)), mun: N.nombreLimpio(e.ciudad), comuna: /^medell/i.test(e.ciudad) ? COMUNAS[Number(String(e.comuna ?? '').match(/^\d{1,2}(?=\s)/)?.[0]) - 1] ?? '' : '', lat: Number(e.latitud), lon: Number(e.longitud) }))
    .filter((e) => Number.isInteger(e.codigo) && e.lat > 5.95 && e.lat < 6.55 && e.lon > -75.8 && e.lon < -75.2 && !FUERA.includes(sinTildes(e.mun)));
  const veces = {};
  for (const e of lista) veces[e.nombre] = (veces[e.nombre] ?? 0) + 1;
  // Palmitas es de Medellín, pero mira al río Cauca: se muestra y no entra en las cuentas del valle.
  for (const e of lista) Object.assign(e, { repetido: veces[e.nombre] > 1, otraVertiente: e.lon < -75.68 && e.lat > 6.3 });
  return lista;
}

const R = { enCurso: new Set(), tardoMs: null, activos: 0, desdeMs: 0, pausaMs: 0, pausas: 0, malas: 0 };
const muda = (e) => e.t !== null && N.estadoDelDato(e.t, Date.now()).estado === 'sin_transmitir';
const pausada = () => Date.now() < R.pausaMs;
function toca(e) {
  if (e.ms === null || e.forzar) return true;
  // Si falló la red de la persona se vuelve pronto (1, 2, 4 minutos); si falló el servidor, de 5 en adelante.
  if (e.fallo) return Date.now() - e.ms >= N.esperaTrasFalla(e.fallas) / (e.fallo === 'red' ? 5 : 1);
  return Date.now() - e.ms >= (muda(e) ? MUDA_MS : CADA_MS);
}

/** Las que responden por el punto: a 3 km o menos o, si no hay, las 3 más cercanas. */
function primeras() {
  if (!E.punto) return E.estaciones.filter((e) => !e.otraVertiente);
  const d = E.estaciones.map((e) => [N.distanciaKm(E.punto.lat, E.punto.lon, e.lat, e.lon), e]).sort((a, b) => a[0] - b[0]);
  const cerca = d.filter(([km]) => km <= N.RADIO_CERCA_KM);
  return (cerca.length ? cerca : d.slice(0, 3)).map(([, e]) => e);
}
/** Orden de lectura: 0 cercanas, 1 alrededor y deprimidos, 2 el resto. Lo que no hace falta no se pide. */
function planDeLectura() {
  if (!E.punto) return E.estaciones.map((e) => [0, e]);
  // El mapa 3D muestra todo el valle: ahí las lejanas también se leen, después de las que responden por el punto.
  const todas = E.valleAbierto || (P.es3D() && !P.ahorro());
  const cerca = new Set(primeras());
  const plan = E.deprimidos.map((e) => [1, e]);
  let alguna = false;
  const lejos = [];
  for (const e of E.estaciones) {
    const g = cerca.has(e) ? 0 : N.distanciaKm(E.punto.lat, E.punto.lon, e.lat, e.lon) <= N.RADIO_ENTORNO_KM ? 1 : 2;
    if (g < 2) { plan.push([g, e]); alguna ||= vigente(e) || e.ms === null; } else lejos.push([2, e]);
  }
  return todas || !alguna ? [...plan, ...lejos] : plan;
}
function siguiente() {
  if (pausada() || document.hidden) return null;
  let mejor = null;
  for (const [g, e] of planDeLectura()) {
    if (R.enCurso.has(e) || !toca(e)) continue;
    const peso = g + (e.intento ? 0.5 : 0) + e.azar * 0.4; // al azar dentro de cada grupo
    if (!mejor || peso < mejor[0]) mejor = [peso, e];
  }
  return mejor?.[1] ?? null;
}
async function leerUna(e) {
  R.enCurso.add(e);
  const desde = Date.now();
  try {
    const r = await pedir(URLS.estacion(e.codigo), e.intento ? N.ESPERA_LECTURA_MS : N.esperaDeLectura(R.tardoMs));
    R.tardoMs = Date.now() - desde;
    Object.assign(e, N.lecturaEnVivo(r.datos, { ahoraMs: Date.now(), lastModifiedMs: r.lastModifiedMs }), { ms: Date.now(), fallo: false, fallas: 0, intento: false, forzar: false });
    R.malas = 0;
    R.pausas = 0;
  } catch (err) {
    const servidor = /^http (429|5)/.test(err?.message);
    // Una falla suelta de red se intenta otra vez al final. Ante 429 o 5xx no se insiste.
    R.malas += 1;
    if (!servidor) R.tardoMs = null; // si una se cortó, las que siguen esperan completo
    if (!e.intento && !servidor && navigator.onLine && R.malas < FALLAS_SEGUIDAS) e.intento = true;
    else Object.assign(e, { ms: Date.now(), fallo: servidor ? 'servidor' : 'red', fallas: e.fallas + 1, intento: false, forzar: false });
    // Doce fallas seguidas: no es una estación, es la señal o la fuente. Se deja de pedir un rato.
    if (R.malas >= FALLAS_SEGUIDAS || (servidor && R.malas >= EN_PARALELO)) {
      R.pausas += 1;
      R.malas = 0;
      R.pausaMs = Date.now() + N.esperaTrasFalla(R.pausas) / (servidor ? 1 : 5);
    }
  } finally {
    R.enCurso.delete(e);
    pintarPronto();
  }
}
function lanzar() {
  const trabajar = async () => {
    for (let e = siguiente(); e; e = siguiente()) await leerUna(e);
    R.activos -= 1;
    if (!R.activos) { R.tardoMs = null; guardarSesion(); } // la próxima vez la red puede ser otra
  };
  if (!E.estaciones.length || !siguiente()) return;
  if (!R.activos) R.desdeMs = Date.now();
  for (let i = R.activos; i < EN_PARALELO; i += 1) { R.activos += 1; trabajar(); }
  for (const ms of [N.ESPERA_MAX_MS, N.ESPERA_VALLE_MS]) setTimeout(pintarPronto, ms + 50);
}

function guardarSesion() {
  try { sessionStorage.setItem('lecturas', JSON.stringify({ v: 2, ms: E.catalogoMs, deCopia: E.deCopia, estaciones: E.estaciones, deprimidos: E.deprimidos })); } catch { /* sin espacio */ }
}
function recuperarSesion() {
  try {
    const g = JSON.parse(sessionStorage.getItem('lecturas') ?? 'null');
    if (g?.v === 2 && g.estaciones?.length && Date.now() - g.ms < CATALOGO_MS) Object.assign(E, { estaciones: g.estaciones, deprimidos: g.deprimidos, catalogo: 'ok', catalogoMs: g.ms, deCopia: Boolean(g.deCopia) });
  } catch { /* sin memoria de sesión: se lee de la fuente */ }
}

let pidiendoLista = false;
let listaFallas = 0;
async function leerEstaciones({ forzar = false } = {}) {
  if (forzar) {
    Object.assign(R, { pausaMs: 0, pausas: 0, malas: 0 });
    for (const e of [...E.estaciones, ...E.deprimidos]) if (e.fallo) e.forzar = true;
  }
  if (E.estaciones.length) lanzar();
  if (E.estaciones.length && !E.deCopia) return undefined;
  if (pidiendoLista || (!forzar && listaFallas && Date.now() - E.catalogoMs < N.esperaTrasFalla(listaFallas))) return undefined;
  pidiendoLista = true;
  if (!E.estaciones.length) E.catalogo = 'cargando';
  const usar = (datos, deCopia) => {
    const lista = leerCatalogo(datos);
    if (!lista.length) throw new Error('catalogo vacio');
    Object.assign(E, { estaciones: juntarLista(E.estaciones, lista), deCopia, catalogo: 'ok', catalogoMs: Date.now() });
    lanzar();
    pintarPronto();
  };
  // La copia que viaja con la página deja leer estaciones de una vez, aunque la lista del SIATA tarde o se cuelgue.
  const copia = E.estaciones.length ? null : pedir(URLS.copiaCatalogo, 15000).then((r) => { if (!E.estaciones.length) usar(r.datos, true); });
  const viva = pedir(URLS.catalogo, 6000).catch((err) => { if (/^http/.test(err?.message)) throw err; return pedir(URLS.catalogo, 15000); }).then((r) => usar(r.datos, false));
  const [, enVivo] = await Promise.allSettled([copia, viva]);
  pidiendoLista = false;
  if (enVivo.status === 'fulfilled') listaFallas = 0;
  else {
    listaFallas += 1;
    E.catalogoMs = Date.now();
    if (!E.estaciones.length) E.catalogo = 'caida';
  }
  pintarPronto();
  return undefined;
}

/** En qué va la lectura de lo que se está mirando. */
function lectura(ahora) {
  if (!E.estaciones.length) return { fase: E.catalogo === 'caida' ? 'caida' : 'leyendo', pendientes: 0, total: 0, ultimaT: null, fallaron: 0 };
  const base = primeras();
  const espera = pausada() || !R.activos ? [] : base.filter((e) => !vigente(e, ahora) && !muda(e) && (R.enCurso.has(e) || toca(e)));
  const ultimaT = base.reduce((m, e) => Math.max(m, e.t ?? 0), 0) || null;
  const sinLeer = base.filter((e) => e.fallo || e.ms === null).length;
  let fase = N.faseDeLectura({ hayVigente: base.some((e) => vigente(e, ahora)), llueve: Boolean(E.punto) && base.some((e) => vigente(e, ahora) && N.ritmoDeP10m(e.p10m) >= 0.1), pendientes: espera.length, fallaron: sinLeer === base.length, ultimaT, esperaMs: ahora - R.desdeMs });
  // Del valle entero no se dice nada hasta tener con qué: con pocas respuestas se sigue contando.
  if (!E.punto && espera.length && fase === 'lista' && ahora - R.desdeMs < N.ESPERA_VALLE_MS && N.estadoDelValle(N.resumenRed(delValle(), ahora)) === 'pocos') fase = 'leyendo';
  return { fase, pendientes: espera.length, total: base.length, ultimaT, fallaron: espera.length ? 0 : sinLeer };
}
const leyendoAun = (l) => l.fase === 'leyendo' || l.fase === 'releyendo';

// ---------- modelo y archivo del recolector

const zonaHoraria = 'cell_selection=nearest&timezone=America%2FBogota';
function leerModelo() {
  const pm = puntoModelo();
  return alDia(E.modelo[pm.id] ??= {}, MODELO_MS, async () => {
    const url = `${URLS.modelo}?latitude=${pm.lat}&longitude=${pm.lon}&minutely_15=precipitation&forecast_minutely_15=20&hourly=precipitation,precipitation_probability,temperature_2m,apparent_temperature&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max&past_days=15&forecast_days=4&${zonaHoraria}`;
    const { datos } = await pedir(url, 20000);
    if (!Array.isArray(datos?.hourly?.time)) throw new Error('sin horas');
    return { datos };
  });
}
/** El resumen del recolector: lluvia medida guardada, IDEAM y panorama del valle. */
const leerArchivo = () => alDia(E.archivo, MODELO_MS, async () => ({ datos: (await pedir(URLS.reciente)).datos }));
/** Panorama del valle: primero lo que ya calculó el recolector; si no sirve para ahora, el modelo directo. */
async function leerValle() {
  await leerArchivo();
  P.leerRayos();
  if (E.punto && !E.valleAbierto) return;
  await alDia(E.valle, MODELO_MS, async () => {
    const guardado = N.valleDeArchivo(E.archivo.datos, Date.now());
    if (guardado) return { puntos: guardado.puntos, leidoMs: guardado.ms };
    const url = `${URLS.modelo}?latitude=${PUNTOS_MODELO.map((x) => x.lat).join(',')}&longitude=${PUNTOS_MODELO.map((x) => x.lon).join(',')}&hourly=precipitation&past_days=15&forecast_days=2&${zonaHoraria}`;
    const { datos } = await pedir(url, 25000);
    if (!Array.isArray(datos) || datos.length !== PUNTOS_MODELO.length) throw new Error('puntos');
    return { puntos: N.valleDeModelo(datos, PUNTOS_MODELO, Date.now()).puntos, leidoMs: Date.now() };
  });
}
const modeloSirve = (leidoMs, ahora) => N.edadDelModelo(leidoMs, ahora) !== 'vencido';
/** "Pronóstico leído a las 00:16." y, si toca, que ya está viejo o que no se pudo actualizar. */
function notaModelo(leidoMs, caja, ahora) {
  const x = t();
  return frases(x.leidoA(N.horaCorta(leidoMs)), N.edadDelModelo(leidoMs, ahora) === 'viejo' && x.leidoViejo, caja.fallas > 0 && x.noActualizo(N.horaCorta(caja.intentoMs)));
}

/** Calles y límites de OpenStreetMap: se bajan una vez, cuando la persona va a buscar. Resuelven la dirección en su dispositivo. */
let D = null;
const cargarDirecciones = () => import('./direcciones.js').then((m) => m.cargarDirecciones('geo/')).then((b) => { D = b; pintarPronto(); return b; });

// ------------------------------------------------------------------- lugares

const DETALLE = {
  municipio: { es: () => 'Municipio', en: () => 'Municipality' }, comuna: { es: () => 'Comuna de Medellín', en: () => 'District of Medellín' },
  corregimiento: { es: () => 'Corregimiento de Medellín', en: () => 'Rural district of Medellín' },
  barrio: { es: (m) => `Barrio o sector de ${m}`, en: (m) => `Neighbourhood in ${m}` }, sitio: { es: (m) => `Lugar en ${m}`, en: (m) => `Place in ${m}` },
  metro: { es: (m) => `Estación del Metro, ${m}`, en: (m) => `Metro station, ${m}` },
  estacion: { es: (m) => `Estación en ${m}`, en: (m) => `Station in ${m}` },
};
const detalle = (l) => DETALLE[l.tipo][E.idioma](l.mun);
const CERCANOS = PUNTOS_CERCANOS.map((q) => ({ nombre: q.nombre, tipo: 'municipio', mun: q.mun, codigo: null, lat: q.lat, lon: q.lon, alias: q.alias ?? [], orden: 0, cercano: true }));
const lugares = () => [...LUGARES, ...CERCANOS, ...N.sitiosDe(E.estaciones, Date.now()).map((e) => ({ nombre: rotuloEst(e), tipo: 'estacion', mun: e.mun, lat: e.lat, lon: e.lon, orden: 4 }))];
/** Nombre de la estación, con su código si hay otra que se llama igual en otro sitio. */
const rotuloEst = (e) => (e.repetido && E.sitios.filter((s) => s.nombre === e.nombre).length > 1 ? `${e.nombre} (${e.codigo})` : e.nombre);

function describirZona(lat, lon) {
  const z = D?.zonaDe(lat, lon);
  return z?.municipio ? [z.comuna, z.municipio].filter(Boolean).join(', ') : null;
}

/** El municipio cercano (fuera del Área Metropolitana) donde cae el punto, o undefined. Necesita los límites. */
const cercanoDe = (lat, lon) => { const m = !enElValle(lat, lon) && D?.zonaDe(lat, lon).municipio; return m ? PUNTOS_CERCANOS.find((q) => q.mun === m) : undefined; };
const enCobertura = (lat, lon) => enElValle(lat, lon) || cercanoDe(lat, lon) !== undefined;

function elegir(punto) {
  if (punto.origen !== 'estacion' && !enCobertura(punto.lat, punto.lon)) {
    if (!D) { // fuera del valle: hay que mirar los límites para saber si es uno de los municipios cercanos
      cargarDirecciones().then(() => { if (elegir(punto)) irALaRespuesta(); }, () => noSalio(t().errIndice));
      return false;
    }
    noSalio(t().errLejos);
    return false;
  }
  E.punto = punto;
  E.vista = 'cerca';
  E.valleAbierto = false;
  limpiarEstado();
  if (punto.origen !== 'compartido') quitarPuntoDeURL();
  $('limpiar').hidden = false;
  if (['mapa', 'gps', 'compartido'].includes(punto.origen)) $('lugar').value = '';
  R.desdeMs = Date.now(); // la espera se cuenta desde que la persona pregunta
  // La zona sale de los límites. Con ahorro de datos no se bajan solo para eso.
  if (!D && ['mapa', 'gps', 'compartido'].includes(punto.origen) && !P.ahorro()) cargarDirecciones().catch(() => {});
  leerEstaciones();
  leerModelo();
  render();
  setTimeout(pintarPronto, N.ESPERA_MAX_MS + 50);
  return true;
}

/** Lleva la vista y el foco a la respuesta. Quita el foco del campo, que en el celular cierra el teclado. */
function irALaRespuesta() {
  const titulo = $('titular');
  titulo.focus({ preventScroll: true });
  if (P.explorando()) return; // la tarjeta ya está a la vista
  // Se baja solo lo que haga falta para leer el titular: así el mapa y "¿Es aquí?" siguen a la vista.
  const r = titulo.getBoundingClientRect();
  if (r.top < $('cabeza').getBoundingClientRect().bottom || r.bottom > innerHeight - 8) titulo.scrollIntoView({ block: r.top < 0 ? 'center' : 'nearest' });
}

function volverAlValle({ conTexto = false } = {}) {
  E.punto = null;
  if (!conTexto) $('lugar').value = '';
  $('limpiar').hidden = !conTexto;
  limpiarEstado();
  quitarPuntoDeURL();
  leerEstaciones();
  leerValle();
  render();
}
function abrirValle() {
  E.valleAbierto = true;
  leerEstaciones();
  leerValle();
}

const puntoModelo = () => E.punto && (cercanoDe(E.punto.lat, E.punto.lon) ?? N.cercanas(E.punto.lat, E.punto.lon, PUNTOS_MODELO, { n: 1 })[0]);
/** Un punto sin nombre toma el del lugar conocido más cercano. Sale de los datos propios: nadie puede escribir el titular desde la URL. */
function nombrePunto() {
  if (E.punto.origen === 'gps') return t().tuUbicacion;
  // Con el municipio al lado: hay calles y barrios que se llaman igual en dos.
  if (E.punto.nombre) return E.punto.mun && !E.punto.nombre.includes(E.punto.mun) ? `${E.punto.nombre}, ${E.punto.mun}` : E.punto.nombre;
  return describirZona(E.punto.lat, E.punto.lon)?.split(',')[0] ?? N.lugarCercano(E.punto.lat, E.punto.lon, LUGARES)?.nombre ?? t().esePunto;
}

// ------------------------------------------------------------------- URL

/** La dirección vigente. El mapa a pantalla completa agrega una entrada al historial; al volver, la entrada vieja recibe esta. */
let urlViva = location.href;
let hashPropio = null;
/** Conserva la marca del historial con la que el gesto atrás cierra el mapa. */
function escribirURL(u) {
  history.replaceState(history.state, '', u);
  urlViva = location.href;
}
function reponerURL() {
  if (location.href === urlViva) return;
  const antes = location.hash;
  history.replaceState(history.state, '', urlViva);
  if (location.hash !== antes) hashPropio = location.hash; // este cambio no es un enlace nuevo
}
function alCambiarHash() {
  const propio = hashPropio;
  hashPropio = null;
  if (propio === location.hash) return;
  urlViva = location.href;
  abrirEnlace();
}
function ponerURL(k, v) {
  const u = new URL(location.href);
  if (v === null) u.searchParams.delete(k);
  else u.searchParams.set(k, v);
  escribirURL(u);
}
/** El punto va después del #, que el navegador no le envía a ningún servidor. */
function quitarPuntoDeURL() {
  if (location.hash.startsWith('#punto=')) escribirURL(location.pathname + location.search);
}
function puntoDeURL() {
  const m = /^#punto=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(location.hash);
  const [lat, lon] = m ? [Number(m[1]), Number(m[2])] : [];
  return m ? { lat, lon, origen: 'compartido' } : null;
}

// ------------------------------------------------------------------- respuesta

const sitiosCerca = () => N.cercanas(E.punto.lat, E.punto.lon, E.sitios, { n: Infinity });

function datosPunto(ahora) {
  const pm = puntoModelo();
  const m = E.modelo[pm.id] ?? {};
  const sirve = m.datos && modeloSirve(m.ms, ahora);
  const hs = sirve ? N.horasDeModelo(m.datos.hourly) : null;
  const cercanas = sitiosCerca();
  const r = N.respuestaDePunto(E.sitios, E.punto.lat, E.punto.lon, ahora);
  const medidos = N.medidosVigentes(E.archivo.datos, ahora);
  const ac = hs ? Object.fromEntries([['h1', 1], ['h24', 24], ['d3', 72], ['d15', 360]].map(([k, n]) => [k, N.acumuladoModelo(hs, ahora, n)])) : null;
  const cerca = r.tipo === 'sin_medicion' ? null : r.estacion;
  const med = cerca ? medidos[cerca.codigo] ?? null : null;
  const ev = N.evaluarPunto({ ultima: cerca ? { t: cerca.t, p10m: cerca.p10m } : null, acum: med, modelo: ac ? { d3: ac.d3, d15: ac.d15 } : null, ahoraMs: ahora });
  const p2h = sirve ? N.proximas2h(m.datos.minutely_15, ahora) : null;
  const horas = sirve ? N.proximasHoras(m.datos.hourly, ahora, 6) : [];
  // Que llueve cerca y no se sabe si llega lo decide llegada.js; aquí solo se busca cuál estación es.
  const ll = llegada({ punto: E.punto, estaciones: estacionesDelMapa(E.sitios, ahora), modelo15: sirve ? m.datos.minutely_15 : null, ahoraMs: ahora });
  const lejos = ll.estado === 'cerca' ? N.lluviaLejos(cercanas, ahora) : null;
  const despues = lluviaDespues(horas, ahora);
  const celdaKm = sirve && Number.isFinite(m.datos.latitude) ? N.distanciaKm(E.punto.lat, E.punto.lon, m.datos.latitude, m.datos.longitude) : null;
  return { l: lectura(ahora), pm, m, sirve, cercanas, r, med, ac, ev, p2h, horas, despues, lejos, rayos: rayosCerca(P.rayos(), E.punto, ahora), celdaKm, nota: sirve ? notaModelo(m.ms, m, ahora) : '', ideam: ideamCerca(ahora) };
}
/** La estación del IDEAM a 5 km o menos con total de ayer. */
function ideamCerca(ahora) {
  const l = ideamAyer(ahora).filter((x) => Number.isFinite(x.lat));
  return N.cercanas(E.punto.lat, E.punto.lon, l, { n: 1, radioKm: 5 })[0] ?? null;
}
function ideamAyer(ahora) {
  const ayer = N.diaCol(ahora - 86400000);
  const l = E.archivo.datos?.fuentes?.ideam?.ayer;
  return N.calidadIdeam((Array.isArray(l) ? l : []).filter((x) => x.dia === ayer && Number.isFinite(x.mm)));
}
const textoIdeam = (q) => t().ideamFila[q.calidad](q.nombre, num(q.mm), q.n, N.IDEAM_REGISTROS_DIA);

function titular(ahora, d, l, red) {
  const x = t();
  if (l.fase === 'leyendo') return E.punto ? x.cargandoPunto(nombrePunto()) : x.cargandoTitular;
  if (l.fase === 'releyendo') return E.punto ? x.releyendoPunto(nombrePunto()) : x.releyendoValle;
  if (l.fase === 'caida') return x.hCaida;
  if (!E.punto) return { sin_datos: x.hValleSin, llueve: x.hValle(red.lloviendo.length, red.miden), pocos: x.hPocos(red.miden), seco: x.hValleNada(red.miden) }[N.estadoDelValle(red)];
  if (d.r.tipo === 'llueve') {
    // Con la estación más cercana en cero, "cerca de tu dirección" se leería como que llueve ahí: se dice a cuánto está la que mide.
    const otra = d.r.seca && E.punto.origen !== 'zona' ? num(d.r.estacion.distKm) : null;
    return otra ? x.hLlueveA(d.r.clase[E.idioma], otra, nombrePunto()) : x.hLlueve(d.r.clase[E.idioma], nombrePunto());
  }
  if (N.esProvisional({ tipo: d.r.tipo, pendientes: l.pendientes })) return x.hNoMideAun(nombrePunto());
  // Si llueve a 15 km o menos, el titular lo dice: solo "no se mide" suena a que no pasa nada.
  if (d.lejos) return (d.r.tipo === 'no_mide' ? x.hNoMidePero : x.hSinPero)(nombrePunto(), num(d.lejos.cercana.distKm));
  return d.r.tipo === 'no_mide' ? x.hNoMide(nombrePunto()) : x.hSin(nombrePunto());
}

/** Cuántas transmiten y, aparte, cuántas no contestaron en esta lectura. */
function textoRed(red) {
  const sin = E.sitios.filter((e) => e.fallo && !e.otraVertiente).length;
  return frases(t().transmiten(red.transmiten, red.total, red.miden), sin > 0 && t().noRespondieron(sin));
}

function chipSenal(nivel) {
  if (nivel !== 'atencion' && nivel !== 'alta') return null;
  return h('p', { clase: `senal senal-${nivel} body-5` }, icono(nivel === 'alta' ? 'warning' : 'warning-circle'), t().nivel[nivel]);
}

const NIVELES_LLUVIA = ['sin_lluvia', 'debil', 'moderada', 'fuerte', 'violenta'];
const RADIO_MARCA = [4, 6, 8, 10, 12];
const nivelDe = (e) => NIVELES_LLUVIA.indexOf(N.intensidad(N.ritmoDeP10m(e.p10m)).omm.id);
const muestraNivel = (n) => h('svg', { width: 26, height: 26, 'aria-hidden': 'true' }, h('circle', { clase: `est est-${n}`, cx: 13, cy: 13, r: RADIO_MARCA[n] }));
/** La escala del mapa, con el nivel de ahora marcado. Se repite en el titular, el mapa y la tabla. */
const escala = (n) => h('ol', { clase: 'escala' }, t().escala.map((rot, i) => h('li', { clase: `escala-paso ${i === n ? 'caption-3' : 'caption-5'}`, 'aria-current': i === n ? 'true' : null }, muestraNivel(i), rot)));

const esZona = () => E.punto.origen === 'zona';
/** "Torre SIATA, a 1,6 km". Sin distancia si es el mismo sitio o si se buscó una zona: ahí el punto es una referencia, no la casa de nadie. */
const conKm = (e) => (esZona() || e.distKm < 0.1 ? rotuloEst(e) : t().aKm(rotuloEst(e), num(e.distKm)));
const lugarMedido = (e, corto) => {
  const x = t();
  if (esZona()) return (corto ? x.fMedidaZona : x.medidoZona)(rotuloEst(e), e.comuna || e.mun, hora(e.t));
  return (corto ? x.fMedida : x.medido)(conKm(e), hora(e.t));
};

function textoLectura(l) {
  const x = t();
  return l.pendientes ? (E.punto ? x.faltan(l.pendientes, l.total) : x.van(l.pendientes)) : '';
}

const claseDe = (e) => N.intensidad(N.ritmoDeP10m(e.p10m)).omm[E.idioma];
/** Lo que sigue: si se mide lluvia a 15 km o menos, que no se sabe si llega; y el pronóstico de 2 horas y de ahí a la sexta. */
function queViene(ahora, d, l) {
  const x = t();
  const de2h = N.lecturaDe2h({ respuesta: leyendoAun(l) ? null : d.r, fuerteAlrededor: d.lejos?.fuerte, p2h: d.p2h });
  const seis = d.horas.length === 6;
  const modelo = de2h === 'sin_pronostico' ? (d.m.cargando && !d.m.fallas ? x.p2hCarga : x.p2hSin)
    : frases(de2h === 'espera' ? x.p2h(num(d.p2h.mm), N.horaCorta(Math.max(ahora, d.p2h.desdeMs))) : de2h === 'no_ve' ? x.p2hNoVe : seis && !d.despues ? x.p6hNada : x.p2hNada, de2h !== 'no_ve' && (d.despues ? x.p6hDespues(num(d.despues.mm), d.despues.seguida ? null : N.horaCorta(d.despues.desdeMs), N.horaCorta(d.despues.hastaMs)) : !seis && x.p6hFalta), d.nota);
  const e = d.lejos?.cercana;
  return frases(!leyendoAun(l) && e && (e === d.lejos.fuerte ? x.fuerteNoSabe : x.cercaNoSabe(claseDe(e), num(e.distKm))), modelo);
}
/** El punto está en un municipio de fuera del Área Metropolitana: allá no aplican el DAGRD, la Movilidad ni los deprimidos de Medellín. */
const enCercano = () => Boolean(E.punto && cercanoDe(E.punto.lat, E.punto.lon));
function consejosDe(d, ahora) {
  return {
    consejos: N.consejosDeMovilidad({ estaciones: d.cercanas.map((e) => ({ ...e, nombre: rotuloEst(e) })), deprimidos: enCercano() ? [] : E.deprimidos, pronostico2h: d.p2h, ahoraMs: ahora }),
    falta: d.m.cargando && !d.m.fallas && !d.sirve ? null : N.faltaParaConsejos({ respuesta: d.r, p2h: d.p2h }),
  };
}
/** La decisión está en decidirQueHacer, que tiene pruebas; aquí solo se le ponen las palabras. */
function queHacer(d, ahora) {
  const x = t();
  const { consejos, falta } = consejosDe(d, ahora);
  // Una señal a la vista nunca va con "ningún dato pide cuidado": se dice qué la enciende y qué hacer.
  const senal = d.ev.senales.find((s) => s.nivel === 'alta') ?? d.ev.senales.find((s) => s.nivel === 'atencion');
  const partes = decidirQueHacer({ rayos: d.rayos.caso, consejo: consejos.length > 0, senal: Boolean(senal), lejos: Boolean(d.lejos), despues: Boolean(d.despues), falta, cargando: !d.sirve, horas: d.horas.length });
  const decir = {
    rayos: () => (partes.length > 1 ? x.hayRayos : enCercano() ? x.hacerRayosCerca : x.hacerRayos)(d.rayos.n, N.horaCorta(d.rayos.ultimoMs), RADIO_RAYO_KM),
    consejo: () => consejos[0][E.idioma],
    senal: () => frases(senal.mensaje[E.idioma], senal.id === 'antecedente' && (enCercano() ? x.hacerLaderaCerca : x.hacerLadera)),
    lejos: () => x.hacerLejos,
    despues: () => x.hacerDespues(N.horaCorta(d.despues.desdeMs)),
    falta: () => x.movFalta[falta ?? 'pronostico'],
    cargando: () => x.p2hCarga,
    nada: () => x.hacerNada,
    nada_sin_rayos: () => x.hacerNadaSinRayos,
  };
  return frases(...partes.map((k) => decir[k]()));
}
/** Lo que espera el modelo en el valle: la misma cuenta de la tercera pregunta. */
function vieneValle(ahora) {
  const x = t();
  const v = E.valle;
  if (!v.puntos || !modeloSirve(v.leidoMs, ahora)) return v.cargando || E.archivo.cargando || !v.fallas ? x.p2hCarga : x.p2hSin;
  if (!v.puntos.every((q) => q.mm6 !== null)) return x.q3Incompleto;
  const seis = N.agruparPorCelda(v.puntos, (q) => q.mm6).filter((q) => q.mm >= 0.1);
  return frases(seis.length ? (seis[0].mm < 1 ? x.vieneVallePoca : x.vieneValle)(juntar(N.primeros(seis).flatMap((q) => q.nombres)), num(seis[0].mm)) : x.vieneValleNada, notaModelo(v.leidoMs, v, ahora));
}
const renglon = (rot, ...cuerpo) => h('div', { clase: 'renglon' }, h('h2', { clase: 'title-4 apoyo' }, rot), ...cuerpo);

function pintarHero(ahora, d, red) {
  const x = t();
  const l = d?.l ?? lectura(ahora);
  $('hero').setAttribute('aria-busy', String(leyendoAun(l)));
  const tit = titular(ahora, d, l, red).replace(/ (\S+)$/, '\u00a0$1'); // las dos últimas palabras van juntas para que ninguna quede sola
  if ($('titular').textContent !== tit) {
    $('titular').textContent = tit;
    if (!leyendoAun(l)) $('anuncio').textContent = tit;
  }
  const partes = [];
  const botonesFalla = () => h('div', { clase: 'acciones' },
    h('button', { type: 'button', clase: 'boton boton-primario button-sm', id: 'reintentar', disabled: R.activos > 0 || pidiendoLista, onclick: reintentar }, x.reintentar),
    enlace('https://siata.gov.co/', [x.irSiata, icono('arrow-square-out')], 'boton boton-secundario button-sm'));
  const hayDato = !leyendoAun(l) && l.fase !== 'caida';
  if (leyendoAun(l)) {
    partes.push(p('body-3', frases(l.fase === 'releyendo' && x.ultimoDato(deCuando(l.ultimaT)), textoLectura(l)) || x.unMomento));
    if (!E.punto) partes.push(h('div', { clase: 'esqueleto', 'aria-hidden': 'true' }, h('div', { clase: 'hueso' }), h('div', { clase: 'hueso hueso-medio' })));
  } else if (l.fase === 'caida') {
    partes.push(p('body-3', navigator.onLine ? x.caidaTxt(N.horaCorta(E.estaciones.length ? Math.max(...primeras().map((e) => e.ms ?? 0)) || ahora : E.catalogoMs)) : x.sinRed), botonesFalla());
  } else if (!E.punto) {
    if (!red.miden) partes.push(p('body-3', l.ultimaT ? x.viejoTxt(deCuando(l.ultimaT)) : x.viejoNada), botonesFalla());
    else {
      partes.push(renglon(x.ahora, p('body-6', frases(red.lloviendo[0] && x.dondeLlueve([rotuloEst(red.lloviendo[0]), red.lloviendo[0].mun].filter(Boolean).join(', '), num(N.ritmoDeP10m(red.lloviendo[0].p10m)), hora(red.lloviendo[0].t)), x.medidoValle(hora(red.ultimaT)), textoLectura(l)))));
      partes.push(renglon(x.viene, p('body-6', vieneValle(ahora))));
      partes.push(renglon(x.hacer, p('body-6', x.hacerValle)));
    }
  } else {
    const e = d.r.estacion;
    partes.push(chipSenal(d.ev.nivel));
    partes.push(renglon(x.ahora,
      d.r.tipo === 'sin_medicion'
        ? p('body-6', frases(l.fallaron ? x.sinLeer(l.fallaron, l.total) : x.sinCerca(N.RADIO_CERCA_KM), e && e.codigo !== d.lejos?.fuerte?.codigo && x.masCercana(rotuloEst(e), num(e.distKm), hora(e.t), N.ritmoDeP10m(e.p10m) >= 0.1 ? x.mideTxt(num(N.ritmoDeP10m(e.p10m))) : x.noMideTxt)))
        : p('body-6', h('strong', { clase: 'body-4 cifras' }, `${num(d.r.mmh)} mm/h`), '. ', frases(lugarMedido(e), d.r.seca && (esZona() ? x.otraSeca : x.masCercanaSeca)(conKm(d.r.seca), hora(d.r.seca.t)), textoLectura(l))),
      d.lejos?.fuerte && p('nota body-5', icono('warning-circle'), h('span', null, x.alrededor(rotuloEst(d.lejos.fuerte), num(d.lejos.fuerte.distKm), claseDe(d.lejos.fuerte), num(N.ritmoDeP10m(d.lejos.fuerte.p10m)), hora(d.lejos.fuerte.t))))));
  }
  const irAlDetalle = hayDato && h('button', { type: 'button', clase: 'boton boton-terciario button-sm', id: 'ver-detalle', onclick: () => P.salirExplorar(() => $('detalle').scrollIntoView()) }, x.verDetalle);
  if (!E.punto && hayDato && red.miden) partes.push(h('div', { clase: 'acciones' }, irAlDetalle));
  if (E.punto) {
    partes.push(renglon(x.viene, p('body-6', queViene(ahora, d, l))));
    if (hayDato) partes.push(renglon(x.hacer, p('body-6', queHacer(d, ahora))));
    const donde = dondeEs(d);
    if (donde) partes.push(p('caption-5 apoyo', donde));
    partes.push(h('div', { clase: 'acciones' },
      h('button', { type: 'button', clase: 'boton boton-secundario button-sm', id: 'compartir', onclick: compartir }, icono('share-network'), h('span', { id: 'compartir-texto' }, x.compartir)),
      enlace(`https://www.google.com/maps/dir/?api=1&destination=${E.punto.lat.toFixed(5)},${E.punto.lon.toFixed(5)}`, [icono('path'), x.ruta], 'boton boton-terciario button-sm'), irAlDetalle));
  }
  pintar($('hero-datos'), ...partes);
}

/** El detalle de ahora: la escala, por qué hay señal, la red y la temperatura. */
function bloqueAhora(d, ahora) {
  const x = t();
  const { l } = d;
  if (leyendoAun(l)) return seccion(x.ahoraDetalleTitulo, huesos(2));
  const partes = [];
  if (d.r.tipo !== 'sin_medicion') partes.push(h('div', { clase: 'cifra' }, h('p', { clase: 'heading-2 cifras' }, `${num(d.r.mmh)} mm/h`), escala(NIVELES_LLUVIA.indexOf(d.r.clase.id))));
  const porque = d.ev.senales.find((s) => s.nivel === d.ev.nivel && (s.nivel === 'atencion' || s.nivel === 'alta'));
  if (porque) partes.push(p('body-3', porque.mensaje[E.idioma]));
  if (d.r.tipo === 'sin_medicion') partes.push(p('body-3', l.fallaron ? x.sinLeer(l.fallaron, l.total) : x.sinCerca(N.RADIO_CERCA_KM)));
  else if (l.fallaron) partes.push(p('body-3', x.noRespondieron(l.fallaron)));
  const te = N.temperaturaCerca(d.cercanas, ahora);
  const sens = d.horas[0]?.sensacion;
  if (te) partes.push(p('body-3', h('strong', { clase: 'body-1' }, `${num(te.temp, 0)} °C`), ' ', frases(x.tempDe(conKm(te), hora(te.t)), te.hum !== null && x.humedad(num(te.hum, 0)), Number.isFinite(sens) && x.sensacion(num(sens, 0)))));
  else if (l.fase !== 'caida') partes.push(p('body-3', x.tempSin(N.RADIO_TEMPERATURA_KM)));
  return seccion(x.ahoraDetalleTitulo, ...partes);
}

/** La zona que se entendió, para que la persona la confirme. */
function dondeEs(d) {
  const x = t();
  const { origen, nombre, margenKm, lat, lon } = E.punto;
  const zona = describirZona(lat, lon);
  // El nombre ya va en el titular y la pregunta "¿Es aquí?" va junto al buscador: aquí solo el margen, si se conoce.
  if (origen === 'direccion') return margenKm > 0 ? x.margenDir(num(Math.round(margenKm * 100) * 10, 0)) : '';
  if (origen === 'zona') return x.zonaNota(nombre);
  if (margenKm > 1) return x.margen(num(margenKm, 0));
  if (origen === 'estacion' || d.cercanas[0]?.distKm < 0.1) return x.puntoEstacion(rotuloEst(d.cercanas[0] ?? { nombre }));
  return zona ? x.puntoEn(zona) : d.cercanas[0] ? x.puntoA(num(d.cercanas[0].distKm), rotuloEst(d.cercanas[0])) : x.puntoLibre;
}

const fila = (rot, nota, valor) => h('li', { clase: 'fila' }, h('div', { clase: 'fila-texto' }, h('span', { clase: 'title-3' }, rot), h('span', { clase: 'caption-2 apoyo' }, nota)), h('span', { clase: 'fila-valor heading-6 cifras' }, valor));
const seccion = (tit, ...x) => h('section', { clase: 'parte' }, h('h2', { clase: 'heading-5' }, tit), ...x);
/** Qué mostrar cuando el modelo no sirve: que se está leyendo o que no llegó. */
const sinModelo = (caja, filas) => (caja.cargando && !caja.fallas ? huesos(filas) : p('body-3', t().p2hSin));

function bloqueLluvia(d) {
  const x = t();
  const filas = [];
  let estimado = false;
  if (!leyendoAun(d.l)) {
    const e = d.r.estacion;
    const valor = (q) => `${num(N.ritmoDeP10m(q.p10m))} mm/h`;
    if (d.r.tipo === 'sin_medicion') filas.push(fila(x.ahora, d.l.fallaron || d.l.fase === 'caida' ? x.sinLeerCorto : x.sinCerca(N.RADIO_CERCA_KM), x.sinDato));
    else filas.push(fila(x.ahora, lugarMedido(e, true), valor(e)));
    if (d.r.seca) filas.push(fila(esZona() ? x.ahoraOtra : x.ahoraCerca, x.fMedida(conKm(d.r.seca), hora(d.r.seca.t)), valor(d.r.seca)));
  }
  for (const k of ['h1', 'h24', 'd3', 'd15']) {
    const med = d.med?.[k];
    if (med && med.cobertura >= N.COBERTURA_MIN) filas.push(fila(x[k], x.fHistoria(Math.round(med.cobertura * 100)), `${num(med.mm)} mm`));
    else if (d.ac && d.ac[k].cobertura >= 0.9) { estimado = true; filas.push(fila(x[k], d.ac[k].cobertura < 1 ? x.fEstimadaParcial(Math.round(d.ac[k].cobertura * 100)) : x.fEstimada, `${num(d.ac[k].mm)} mm`)); }
  }
  if (d.ideam) filas.push(fila(x.ayer, x.fIdeam[d.ideam.calidad](d.ideam.nombre, num(d.ideam.distKm), d.ideam.n, N.IDEAM_REGISTROS_DIA), `${num(d.ideam.mm)} mm`));
  return seccion(x.lluviaTitulo,
    filas.length > 0 && h('ul', { clase: 'filas' }, filas),
    d.ac ? estimado && p('caption-2 apoyo', frases(x.lluviaNota(d.celdaKm === null ? null : num(d.celdaKm)), d.nota)) : sinModelo(d.m, 4));
}

function bloqueHoras(d) {
  const x = t();
  if (!d.sirve) return seccion(x.horasTitulo, sinModelo(d.m, 3));
  if (d.horas.length < 6) return seccion(x.horasTitulo, p('body-3', x.horasIncompleto));
  const tope = Math.max(5, ...d.horas.map((q) => q.mm));
  const grados = (v) => (v === null ? '' : `${num(v, 0)}°`);
  const dias = d.m.datos.daily;
  const hoy = N.diaCol(Date.now());
  const filasDia = (dias?.time ?? []).map((f, i) => ({ f, i })).filter((q) => q.f > hoy).slice(0, 3).map(({ f, i }) => h('li', { clase: 'dia' },
    h('span', { clase: 'title-3' }, mayus(fecha(Date.parse(`${f}T17:00:00Z`), { weekday: 'long', day: 'numeric' }))),
    h('span', { clase: 'body-3 cifras' }, x.maxMin(num(dias.temperature_2m_max[i], 0), num(dias.temperature_2m_min[i], 0))),
    h('span', { clase: 'fila-valor' }, h('span', { clase: 'body-2 cifras' }, `${num(dias.precipitation_sum[i])} mm`), h('br'), h('span', { clase: 'caption-2 apoyo cifras' }, x.prob(dias.precipitation_probability_max[i] ?? '?')))));
  return seccion(x.horasTitulo,
    h('ol', { clase: 'horas' }, d.horas.map((q) => h('li', { clase: 'hora' },
      h('span', { clase: 'oculto' }, x.horaDe(N.horaCorta(q.iniMs), num(q.mm), q.prob === null ? '?' : `${q.prob} %`, grados(q.temp))),
      d.horas.some((z) => z.mm > 0) && h('div', { clase: 'hora-columna', 'aria-hidden': 'true' }, q.mm > 0 && h('div', { clase: 'hora-barra', style: { height: `${Math.max(3, (q.mm / tope) * 100)}%` } })),
      h('div', { clase: 'hora-base', 'aria-hidden': 'true' }),
      h('span', { clase: 'caption-1 cifras apoyo', 'aria-hidden': 'true' }, N.horaCorta(q.iniMs)),
      h('span', { clase: 'body-1 cifras', 'aria-hidden': 'true' }, num(q.mm)),
      h('span', { clase: 'caption-2 cifras', 'aria-hidden': 'true' }, q.prob === null ? '' : `${q.prob} %`),
      h('span', { clase: 'caption-2 cifras apoyo', 'aria-hidden': 'true' }, grados(q.temp))))),
    p('caption-2 apoyo', frases(x.horasNota, d.nota)),
    filasDia.length > 0 && h('div', { clase: 'parte' }, h('h3', { clase: 'title-3' }, x.diasTitulo), h('ul', { clase: 'filas' }, filasDia)));
}

const verFuente = (k) => {
  const f = N.FUENTES_CONSEJO[k];
  return p('caption-2 apoyo ver-fuente', `${t().fuente}: `, enlace(f.url, E.idioma === 'en' ? f.nameEn : f.nombre));
};

/** Los deprimidos, uno por uno: el que transmite, el que se detuvo (con su fecha) y el que no se pudo leer ahora. */
function textoDeprimidos(ahora) {
  const x = t();
  const vivos = [];
  const quietos = new Map();
  const sinLeer = [];
  for (const { nombre, ...d } of E.deprimidos.map((q) => ({ ...q, nombre: q.nombre.replace(/^Deprimido /, '') }))) {
    if (vigente(d, ahora) && d.p10m !== null) vivos.push(`${nombre}, ${num(N.ritmoDeP10m(d.p10m))} mm/h (${hora(d.t)})`);
    else if (d.fallo || d.ms === null || d.t === null) sinLeer.push(nombre);
    else { const f = desdeCuando(d.t); quietos.set(f, [...(quietos.get(f) ?? []), nombre]); }
  }
  if (E.deprimidos.every((d) => d.ms === null) && R.activos) return x.deprimidosLeyendo;
  return frases(vivos.length && x.deprimidosOk(vivos.join('; ')), ...[...quietos].map(([f, l]) => x.deprimidosSin(juntarTodos(l), l.length, f)), sinLeer.length && x.deprimidosNoLeidos(juntarTodos(sinLeer), sinLeer.length), (quietos.size || sinLeer.length) && x.deprimidosNoSabemos);
}

function bloqueMovilidad(d, ahora) {
  const x = t();
  if (leyendoAun(d.l)) return seccion(x.movTitulo, huesos(2));
  const { consejos, falta } = consejosDe(d, ahora);
  const iconos = { zona_inundada: 'warning', pavimento_mojado: 'motorcycle', planear_ruta: 'path' };
  return seccion(x.movTitulo,
    consejos.length > 0 && h('ul', { clase: 'filas' }, consejos.map((c) => h('li', { clase: 'consejo' }, icono(iconos[c.id]), h('div', null, p('body-3', c[E.idioma]), verFuente(c.fuente))))),
    falta ? p('body-3', x.movFalta[falta]) : !consejos.length && p('body-3', d.sirve ? x.movNada : x.p2hCarga),
    !enCercano() && p('body-6 apoyo', textoDeprimidos(ahora)),
    enCercano() ? p('body-6 apoyo', x.movCierres) : p('body-6 apoyo', x.movCierres, ' ', enlace('https://www.medellin.gov.co/es/secretaria-de-movilidad/', x.movCanal), '.'));
}

/** El Metro cerca del punto: horas programadas, nunca la posición real. Se baja una vez, cuando hay un punto. */
let metro = null;
let bajandoMetro = null;
let modMetro = null;
function traerMetro() {
  bajandoMetro ??= Promise.all([import('./metro.js'), pedir('geo/metro.json', 20000)]).then(([m, r]) => { modMetro = m; metro = m.crearMetro(r.datos); pintarPronto(); }, () => { bajandoMetro = null; });
  return bajandoMetro;
}
const A_PIE_KM = 1.2;
function bloqueMetro(ahora) {
  if (!metro) { traerMetro(); return null; }
  const x = t();
  const vistas = new Set();
  const cerca = N.cercanas(E.punto.lat, E.punto.lon, metro.estaciones, { n: Infinity, radioKm: A_PIE_KM }).filter((q) => !vistas.has(q.sitio) && vistas.add(q.sitio)).slice(0, 3);
  if (!cerca.length) return null;
  const arvi = cerca.some((q) => [...q.sitio.lineas].some((l) => metro.lineas[l].id === 'L'));
  const cerradoHoy = modMetro.cierraArvi(ahora);
  return seccion(x.metroTitulo,
    h('ul', { clase: 'filas' }, cerca.map((q) => {
      const sale = metro.proximos(q.sitio, ahora).filter((s) => s.ms - ahora < 2 * 3600000).slice(0, 8);
      return h('li', { clase: 'consejo' }, icono('path'), h('div', null,
        p('title-3', x.metroEstacion(q.sitio.rotulo, num(q.distKm * 1000 < 950 ? Math.round(q.distKm * 20) * 50 : q.distKm, 1), q.distKm * 1000 < 950)),
        sale.length ? sale.map((s) => p('body-6 cifras', x.metroSale(metro.lineas[s.l].nombre, s.hacia, N.horaCorta(s.ms), !s.cabecera))) : (!cerradoHoy || [...q.sitio.lineas].some((l) => metro.lineas[l].id !== 'L')) && p('body-6', x.metroCerrado)));
    })),
    arvi && p('body-6', cerradoHoy ? x.metroArviHoy : x.metroArvi),
    modMetro.horarioEspecial(ahora) && p('body-6', x.metroEspecial),
    p('body-6 apoyo', x.metroNota, ' ', enlace('https://www.metrodemedellin.gov.co/', x.metroCanal), '.'));
}

function medidor(rot, mm, marcas) {
  const tope = Math.max(mm, 1, ...marcas) * 1.12;
  return h('li', { clase: 'medidor' },
    h('div', { clase: 'medidor-cabeza' }, h('span', { clase: 'title-3' }, rot), h('span', { clase: 'heading-6 cifras' }, `${num(mm)} mm`)),
    // Sin un valor del estudio con qué comparar, la barra no diría nada.
    marcas.length > 0 && h('div', { clase: 'medidor-pista', 'aria-hidden': 'true' }, h('div', { clase: 'medidor-fondo' }), h('div', { clase: 'medidor-barra', style: { width: `${(mm / tope) * 100}%` } }), marcas.map((v) => h('div', { clase: 'medidor-marca', style: { left: `${(v / tope) * 100}%` } }))),
    marcas.length > 0 && h('div', { clase: 'medidor-pie caption-3 cifras' }, marcas.map((v) => h('span', { style: { left: `${(v / tope) * 100}%` } }, `${num(v, 0)} mm`))));
}

function bloqueLaderas(d, ahora) {
  const x = t();
  const ant = d.ev.senales.find((s) => s.id === 'antecedente');
  const cq = leyendoAun(d.l) ? null : N.consejoQuebradas({ estaciones: d.cercanas, mm6h: d.horas.reduce((s, q) => s + q.mm, 0), ahoraMs: ahora });
  const lee = d.ac && d.ac.d15.cobertura >= 0.9 ? N.lecturaLaderas({ mm3: d.ac.d3.mm, mm15: d.ac.d15.mm }) : null;
  const U = N.UMBRALES.antecedente;
  return seccion(x.ladTitulo,
    lee ? [
      p('body-3', frases(x.ladLee[lee.nivel](num(d.ac.d3.mm), num(d.ac.d15.mm), num(lee.u3, 0)), enCercano() ? x.ladEtiquetaCerca : x.ladEtiqueta)),
      h('ul', { clase: 'filas' }, medidor(x.d3, d.ac.d3.mm, lee.u3 > 0 ? [lee.u3] : []), medidor(x.d15, d.ac.d15.mm, [U.d15Atencion, U.d15Alta])),
      p('caption-2 apoyo', x.ladIntro),
    ] : sinModelo(d.m, 2),
    p('body-3', x.ladCorto, ' ', d.ideam && x.ladIdeam(textoIdeam(d.ideam))),
    ant.nivel === 'falta_historia' && !d.med ? p('body-6 apoyo', x.sinHistoria)
      : h('div', { clase: 'parte-texto' }, h('h3', { clase: 'title-3' }, x.ladMedida), chipSenal(ant.nivel) ?? p('body-5', x.nivel[ant.nivel]), p('body-6 apoyo', ant.mensaje[E.idioma])),
    cq && h('div', { clase: 'parte-texto' }, p('body-3', cq[E.idioma]), verFuente(cq.fuente)),
    p('body-6 apoyo', x.ladQuebradas, ' ', enlace('https://siata.gov.co/geotecnia/siammo.html', x.ladSiammo), '.'));
}

// ------------------------------------------------------------------- mapa

const M = { mira: null, w: 0, alto: 0 };
/** Encuadre de todo el valle: lo que ocupan las estaciones, con un margen para los nombres. */
function caja() {
  const l = E.estaciones.length ? E.estaciones : LUGARES;
  const la = l.map((e) => e.lat);
  const lo = l.map((e) => e.lon);
  return { norte: Math.max(...la), sur: Math.min(...la), este: Math.max(...lo), oeste: Math.min(...lo) };
}

function proyeccion() {
  const { w, alto } = M;
  const cosLat = Math.cos((6.24 * Math.PI) / 180);
  const cerca = E.punto && E.vista === 'cerca';
  const b = caja();
  const grados = Math.max(0.115, ((E.punto?.margenKm ?? 0) * 2.3) / 111.2);
  const escala = cerca ? Math.min(w, alto) / grados : Math.min((w - 72) / ((b.este - b.oeste) * cosLat), (alto - 72) / (b.norte - b.sur));
  const c = cerca ? E.punto : { lat: (b.norte + b.sur) / 2, lon: (b.este + b.oeste) / 2 };
  return {
    cerca, escala,
    xy: (lat, lon) => [(lon - c.lon) * cosLat * escala + w / 2, (c.lat - lat) * escala + alto / 2],
    inv: (px, py) => ({ lat: c.lat - (py - alto / 2) / escala, lon: (px - w / 2) / (cosLat * escala) + c.lon }),
  };
}

/** En la vista de todo el valle las marcas van más pequeñas, para que no se tapen. */
function marca(e, ahora, cerca) {
  if (e.p10m === null || !vigente(e, ahora)) return { c: 'est-sin', r: 2.5, n: -1 };
  const n = nivelDe(e);
  return { c: `est est-${n}`, r: RADIO_MARCA[n] * (cerca ? 1 : 0.7), n };
}

function pintarMapa(ahora) {
  const nodo = $('mapa');
  M.w = nodo.clientWidth;
  M.alto = nodo.clientHeight;
  if (!M.w) return;
  const pr = proyeccion();
  M.pr = pr;
  const dentro = ([x, y], m = 0) => x > m && y > m && x < M.w - m && y < M.alto - m;
  const capas = [];
  const enKm = (km) => (km / 111.2) * pr.escala;
  if (pr.cerca) capas.push(h('circle', { clase: 'cerca', cx: M.w / 2, cy: M.alto / 2, r: enKm(N.RADIO_CERCA_KM) }));
  if (E.punto?.margenKm > 1) { const q = pr.xy(E.punto.lat, E.punto.lon); capas.push(h('circle', { clase: 'margen', cx: q[0], cy: q[1], r: enKm(E.punto.margenKm) })); }

  // Solo las que ya se leyeron: una sin leer no es una estación sin dato.
  const orden = E.sitios.filter((e) => e.ms !== null).map((e) => ({ e, m: marca(e, ahora, pr.cerca), q: pr.xy(e.lat, e.lon) })).filter((s) => dentro(s.q, 4)).sort((a, b) => a.m.n - b.m.n);
  for (const s of orden) capas.push(h('circle', { clase: s.m.c, cx: s.q[0].toFixed(1), cy: s.q[1].toFixed(1), r: s.m.r }));

  // Rótulos sin choques: primero el punto y los valores de lluvia, después los nombres de zona.
  const cajas = pr.cerca ? [[M.w / 2 - 16, M.alto / 2 - 16, M.w / 2 + 16, M.alto / 2 + 16]] : [];
  const cabe = (x, y, ancho, alto) => {
    const b = [x - ancho / 2, y - alto, x + ancho / 2, y + 4];
    if (b[0] < 4 || b[1] < 4 || b[2] > M.w - 4 || b[3] > M.alto - 4) return false;
    if (cajas.some((c) => b[0] < c[2] && b[2] > c[0] && b[1] < c[3] && b[3] > c[1])) return false;
    cajas.push(b);
    return true;
  };
  for (const s of orden) if (pr.cerca || s.m.n >= 0) cajas.push([s.q[0] - s.m.r, s.q[1] - s.m.r, s.q[0] + s.m.r, s.q[1] + s.m.r]);
  for (const s of [...orden].reverse()) {
    if (s.m.n < 1) continue;
    const v = num(N.ritmoDeP10m(s.e.p10m));
    const y = [s.q[1] - s.m.r - 5, s.q[1] + s.m.r + 15].find((k) => cabe(s.q[0], k, 9 * v.length, 14));
    if (y !== undefined) capas.push(h('text', { clase: 'valor body-4', x: s.q[0], y, 'text-anchor': 'middle' }, v));
  }
  const rotulos = LUGARES.filter((l) => l.orden === 0 && (!pr.cerca || l.nombre !== 'Medellín') || pr.cerca && l.orden === 1 || l.alias.includes('Palmitas'));
  for (const { nombre: n, lat, lon, alias } of rotulos) {
    const q = pr.xy(lat, lon);
    const rot = alias?.includes('Palmitas') ? 'Palmitas' : n;
    const ancho = 7 * rot.length;
    // A los lados solo en el valle entero, donde arriba y abajo hay otras estaciones.
    const sitio = [[0, -10], [0, 20], [0, -24], [0, 34], ...(pr.cerca ? [] : [[ancho / 2 + 10, 4], [-ancho / 2 - 10, 4]])].map(([dx, dy]) => [q[0] + dx, q[1] + dy]).find(([x, y]) => cabe(x, y, ancho, 12));
    if (sitio) capas.push(h('text', { clase: 'rotulo caption-4', x: sitio[0], y: sitio[1] }, rot));
  }
  if (E.punto) {
    const q = pr.xy(E.punto.lat, E.punto.lon);
    capas.push(h('circle', { clase: 'punto-halo', cx: q[0], cy: q[1], r: 13 }), h('circle', { clase: 'punto', cx: q[0], cy: q[1], r: 13 }));
  }
  if (M.mira) {
    const [mx, my] = M.mira;
    capas.push(h('path', { clase: 'mira', d: `M${mx - 12},${my}H${mx + 12}M${mx},${my - 12}V${my + 12}` }));
  }
  const svg = h('svg', { width: M.w, height: M.alto, 'aria-hidden': 'true' }, capas);
  const viejo = nodo.querySelector('svg');
  if (viejo?.outerHTML !== svg.outerHTML) viejo ? viejo.replaceWith(svg) : nodo.prepend(svg);
  $('mapa-vista').hidden = !E.punto;
  for (const b of $('mapa-vista').children) b.setAttribute('aria-pressed', String(b.dataset.vista === E.vista));
  const mudaSvg = h('svg', { width: 12, height: 26, 'aria-hidden': 'true' }, h('circle', { clase: 'est-sin', cx: 6, cy: 13, r: 2.5 }));
  pintar($('mapa-leyenda'), escala(-1), h('span', { clase: 'apoyo' }, mudaSvg, t().leyMuda), h('span', null, t().leyPie));
}

function estacionEn(px, py, radio) {
  let mejor = null;
  for (const e of E.sitios) {
    if (e.ms === null) continue;
    const [x, y] = M.pr.xy(e.lat, e.lon);
    const d = Math.hypot(x - px, y - py);
    if (d <= radio && (!mejor || d < mejor.d)) mejor = { e, d, x, y };
  }
  return mejor;
}

function globo(s) {
  $('globo')?.remove();
  if (!s) return;
  const x = t();
  const v = s.e.p10m === null || !vigente(s.e) ? x.sinDato : `${num(N.ritmoDeP10m(s.e.p10m))} mm/h`;
  const g = h('div', { clase: 'globo', id: 'globo', role: 'status' }, h('span', { clase: 'body-1' }, v), h('span', { clase: 'caption-2' }, rotuloEst(s.e)), h('span', { clase: 'caption-5' }, s.e.t ? cuando(s.e.t) : x.sinHora));
  $('mapa').append(g);
  g.style.left = `${Math.min(Math.max(8, s.x - g.offsetWidth / 2), M.w - g.offsetWidth - 8)}px`;
  g.style.top = `${s.y > g.offsetHeight + 20 ? s.y - g.offsetHeight - 16 : s.y + 16}px`;
}

const puntoEstacion = (e) => ({ lat: e.lat, lon: e.lon, nombre: rotuloEst(e), origen: 'estacion' });
/** Una estación tocada en el mapa también queda escrita en el buscador, para que la caja y la respuesta hablen del mismo sitio. */
function elegirEstacion(e) {
  const antes = $('lugar').value;
  $('lugar').value = rotuloEst(e);
  const bien = elegir(puntoEstacion(e));
  if (!bien) $('lugar').value = antes;
  return bien;
}
function elegirEnMapa(px, py) {
  const s = estacionEn(px, py, 14);
  M.mira = null;
  globo(null);
  // En el celular el mapa queda lejos del titular: se vuelve a la respuesta para que el cambio se vea.
  if (s ? elegirEstacion(s.e) : elegir({ ...M.pr.inv(px, py), origen: 'mapa' })) irALaRespuesta();
}

// ------------------------------------------------------------------- valle y tabla

/** Barras con las primeras filas a la vista y el resto detrás de un botón. */
function barras(filas, unidad, k) {
  const tope = Math.max(...filas.map((f) => f.mm), 1);
  const ver = E.barras[k] ? filas : filas.slice(0, FILAS_BARRAS);
  return [
    h('ul', { clase: 'barras' }, ver.map((f) => h('li', { clase: 'barra-fila body-6' }, h('span', null, f.nombre), h('div', { clase: 'barra-pista', 'aria-hidden': 'true' }, h('div', { clase: 'barra-dato', style: { width: `${(f.mm / tope) * 100}%` } })), h('span', { clase: 'cifras body-5' }, `${num(f.mm)} ${unidad}`)))),
    filas.length > FILAS_BARRAS && h('div', { clase: 'acciones' }, h('button', { type: 'button', clase: 'boton boton-secundario button-sm', id: `b-${k}`, 'aria-expanded': String(E.barras[k]), onclick: () => { E.barras[k] = !E.barras[k]; render(); } }, E.barras[k] ? t().verMenos : t().verFilas(filas.length))),
  ];
}

const delValle = () => E.sitios.filter((e) => !e.otraVertiente);

function pintarValle(ahora, red) {
  const x = t();
  const l = lectura(ahora);
  const pregunta = (q, resp, pie, cuerpo, extra) => h('div', { clase: 'pregunta' }, h('div', { clase: 'pregunta-texto' }, h('h3', { clase: 'heading-6' }, q), resp && p('body-3', resp), extra), h('div', { clase: 'parte' }, cuerpo, pie && p('caption-2 apoyo', pie)));
  // Con un punto elegido, la fase de arriba es la de ese punto; aquí cuenta cuántas del valle se han leído.
  const leidas = E.sitios.filter((e) => e.ms !== null).length;
  const esperando = !E.sitios.length ? E.catalogo !== 'caida' : R.activos > 0 && leidas < E.sitios.length;
  const estado = N.estadoDelValle(red);
  const moja = red.lloviendo.map((e) => ({ nombre: rotuloEst(e), mm: N.ritmoDeP10m(e.p10m) }));
  const r1 = (E.punto ? esperando && estado !== 'llueve' : leyendoAun(l)) ? null : { sin_datos: x.q1Sin, pocos: `${x.hPocos(red.miden)}.`, seco: x.q1Nada(red.miden), llueve: moja.length && x.q1Hay(moja.length, red.miden, moja[0].nombre, num(moja[0].mm)) }[estado];

  const v = E.valle;
  const sirve = v.puntos && modeloSirve(v.leidoMs, ahora);
  const w = E.ventana;
  const celdas = sirve ? new Set(v.puntos.map((q) => q.celda?.join(',') ?? q.id)).size : 0;
  const nota = sirve && notaModelo(v.leidoMs, v, ahora);
  const grupos = (valor) => N.agruparPorCelda(v.puntos, valor);
  const deBarras = (g) => g.map((q) => ({ nombre: juntarTodos(q.nombres), mm: q.mm }));
  const lugaresDe = (g) => juntar(N.primeros(g).flatMap((q) => q.nombres));
  const mas = sirve && grupos((q) => q.acum[w].mm);
  const completo = sirve && v.puntos.every((q) => q.mm6 !== null);
  const seis = completo && grupos((q) => q.mm6).filter((q) => q.mm >= 0.1);
  const falla = !sirve && (v.fallas > 0 || !v.cargando);
  const esperaModelo = !sirve && !falla;
  const periodo = h('div', { clase: 'opciones', role: 'group', 'aria-label': x.ventanaRotulo }, ['h24', 'd3', 'd15'].map((k) => h('button', { type: 'button', clase: 'opcion button-sm', id: `v-${k}`, 'aria-pressed': String(k === w), onclick: () => { E.ventana = k; ponerURL('periodo', k); render(); } }, x.ventanas[k])));
  const ideam = ideamAyer(ahora);
  pintar($('preguntas'),
    pregunta(x.q1, r1, moja.length > 0 && x.q1Pie, r1 === null ? huesos(2) : moja.length > 0 && barras(moja, 'mm/h', 'q1')),
    pregunta(x.q2, falla ? x.modeloSin : mas && (mas[0].mm >= 0.1 ? x.q2Hay(lugaresDe(mas), num(mas[0].mm), x.ventanas[w]) : x.q2Nada(x.ventanas[w])), mas && frases(x.q2Pie(v.puntos.length, celdas), nota), mas ? mas[0].mm >= 0.1 && barras(deBarras(mas), 'mm', 'q2') : esperaModelo && huesos(4), [sirve && periodo, ideam.length > 0 && p('body-6 apoyo', x.ideam(ideam.map(textoIdeam).join('; ')))]),
    pregunta(x.q3, falla ? x.modeloSin : sirve && (!completo ? x.q3Incompleto : seis.length ? x.q3Hay(seis.length, celdas, lugaresDe(seis), num(seis[0].mm)) : x.q3Nada(celdas)), sirve && completo && frases(seis.length > 0 && x.q3Pie, nota), seis ? seis.length > 0 && barras(deBarras(seis), 'mm', 'q3') : esperaModelo && huesos(2)));
}

function filasTabla(ahora) {
  const base = E.punto ? sitiosCerca() : E.sitios;
  const orden = E.orden ?? (E.punto ? 'km' : 'lluvia');
  const vig = (e) => vigente(e, ahora);
  const val = {
    km: (e) => e.distKm ?? 0,
    lluvia: (e) => -(vig(e) ? (e.p10m ?? -1) : -2),
    temp: (e) => -(vig(e) ? (e.temp ?? -50) : -60),
    hora: (e) => -(e.t ?? 0),
    nombre: () => 0,
  }[orden];
  // Las que llevan más de un día calladas van siempre al final, detrás de "Ver las N estaciones".
  return { orden, filas: [...base].sort((a, b) => muda(a) - muda(b) || val(a) - val(b) || a.nombre.localeCompare(b.nombre, 'es')) };
}

function pintarTabla(ahora, red) {
  const x = t();
  $('csv').disabled = !red.transmiten;
  $('estaciones-resumen').textContent = E.sitios.length ? frases(textoRed(red), x.cadencia) : '';
  if (!E.sitios.length) return pintar($('tabla'), E.catalogo === 'caida' ? p('body-3', x.tablaSin) : huesos(6));
  const { orden, filas } = filasTabla(ahora);
  const col = (k, rot, num_) => h('th', { scope: 'col', clase: num_ ? 'num' : null, 'aria-sort': orden === k ? (k === 'nombre' || k === 'km' ? 'ascending' : 'descending') : null }, h('button', { type: 'button', clase: 'ordenar button-sm', id: `o-${k}`, title: x.ordenarPor(rot.toLowerCase()), 'aria-pressed': String(orden === k), onclick: () => { E.orden = k; if (k !== 'km') ponerURL('orden', k); render(); } }, rot));
  const corta = (e) => (esHoy(e.t) ? hora(e.t) : fecha(e.t * 1000, { day: 'numeric', month: 'short', year: N.diaCol(e.t * 1000).slice(0, 4) === N.diaCol(ahora).slice(0, 4) ? undefined : 'numeric' }));
  const cuerpo = (E.todas ? filas : filas.slice(0, FILAS)).map((e) => {
    const vig = vigente(e, ahora);
    const apoyo = (s) => h('span', { clase: 'apoyo' }, s);
    const conDato = vig && e.p10m !== null;
    return h('tr', null,
      h('th', { scope: 'row' }, h('button', { type: 'button', clase: 'ver', id: `e-${e.codigo}`, onclick: () => { $('lugar').value = e.nombre; if (elegir(puntoEstacion(e))) irALaRespuesta(); } }, h('span', { clase: 'body-5' }, rotuloEst(e)), h('span', { clase: 'caption-5 apoyo' }, [e.otraVertiente ? x.otraVertiente : e.mun, E.punto && `${num(e.distKm)} km`].filter(Boolean).join(', ')))),
      h('td', { clase: 'num body-6 cifras' }, conDato ? h('span', { clase: 'con-nivel' }, `${num(N.ritmoDeP10m(e.p10m))} mm/h`, muestraNivel(nivelDe(e))) : apoyo(x.sinPluvio)),
      h('td', { clase: 'num body-6 cifras' }, vig && e.temp !== null ? `${num(e.temp, 0)} °C` : apoyo(x.sinPluvio)),
      h('td', { clase: 'num body-6 cifras' }, e.t === null ? apoyo(e.ms === null ? x.sinLeerAun : x.sinHora) : vig ? hora(e.t) : [h('span', null, corta(e)), h('br'), h('span', { clase: 'caption-5 apoyo' }, e.fallo ? x.sinHora : x.viejo)]));
  });
  pintar($('tabla'),
    h('table', { clase: 'tabla' }, h('caption', { clase: 'oculto' }, x.estacionesTitulo), h('thead', null, h('tr', null, col(E.punto ? 'km' : 'nombre', E.punto ? `${x.cEst} (${x.cKm.toLowerCase()})` : x.cEst), col('lluvia', x.cLluvia, 1), col('temp', x.cTemp, 1), col('hora', x.cHora, 1))), h('tbody', null, cuerpo)),
    filas.length > FILAS && h('div', { clase: 'acciones', style: { paddingTop: 'var(--spacing-200)' } }, h('button', { type: 'button', clase: 'boton boton-secundario button-sm', id: 'ver-todas', 'aria-expanded': String(E.todas), onclick: () => { E.todas = !E.todas; render(); } }, E.todas ? x.verMenos : x.verTodas(filas.filter(muda).length))));
  return undefined;
}

function bajarCSV() {
  const ahora = Date.now();
  const filas = E.estaciones.map((e) => {
    const { estado } = N.estadoDelDato(e.t, ahora);
    const vig = estado === 'vigente';
    return { codigo: e.codigo, nombre: e.nombre, municipio: e.mun, lat: e.lat, lon: e.lon, hora: e.t === null ? null : new Date((e.t - N.DESFASE_SIATA_S) * 1000).toISOString().slice(0, 19) + '-05:00', estado: e.t !== null ? estado : e.ms === null ? 'sin_leer' : 'sin_respuesta', p10m: vig ? e.p10m : null, mmh: vig ? N.ritmoDeP10m(e.p10m) : null, temp: vig ? e.temp : null, hum: vig ? e.hum : null, fuente: 'SIATA' };
  });
  const csv = N.aCSV(filas, [['codigo', 'codigo'], ['nombre', 'estacion'], ['municipio', 'municipio'], ['lat', 'lat'], ['lon', 'lon'], ['hora', 'hora_lectura'], ['estado', 'estado'], ['p10m', 'lluvia_10min_mm'], ['mmh', 'lluvia_mm_h_calculada'], ['temp', 'temperatura_c'], ['hum', 'humedad_pct'], ['fuente', 'fuente']]);
  const a = h('a', { href: URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv' })), download: `estaciones-${N.msAHoraCol(ahora).replace('T', '-')}h.csv` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ------------------------------------------------------------------- textos fijos

/** Con un punto del mapa, de la ubicación o de un enlace, el campo muestra su nombre en vez del ejemplo. */
const pintarCampo = () => { $('lugar').placeholder = E.punto && !E.punto.nombre ? mayus(nombrePunto()) : t().ejemplo; };

function pintarFijos() {
  const x = t();
  html.lang = E.idioma;
  document.title = x.tituloDoc;
  for (const el of document.querySelectorAll('[data-t]')) if (el.id !== 'titular') el.textContent = x[el.dataset.t];
  for (const b of document.querySelectorAll('[data-idioma]')) b.setAttribute('aria-pressed', String(b.dataset.idioma === E.idioma));
  $('mapa').setAttribute('aria-label', x.mapaAria);
  $('mapa-vista').setAttribute('aria-label', x.mapaVista);
  pintarTema();
  const parrafo = (s) => {
    if (Array.isArray(s)) return p('body-3', s.map((q) => (typeof q === 'string' ? q : enlace(q.url, q.txt))));
    if (s !== '@umbrales') return p('body-3', s);
    return h('ul', { clase: 'body-6' }, Object.values(N.UMBRALES).map((u) => h('li', null, enlace(u.url, u.cita), ' ', (E.idioma === 'en' ? u.limitesEn : u.limites).join(' '))));
  };
  pintar($('metodo'), METODO[E.idioma].map(([tit, ps]) => h('details', null, h('summary', { clase: 'title-3' }, tit), h('div', { clase: 'metodo-cuerpo' }, ps.map(parrafo)))));
  pintar($('pie'),
    h('div', null, p('title-3', x.pieNota), p('body-6', x.creditos, ' ', enlace('https://www.openstreetmap.org/copyright', '© OpenStreetMap contributors'), ' (ODbL). ', x.creditosMapa, ' ', enlace('https://github.com/tilezen/joerd/blob/master/docs/attribution.md', x.creditoRelieve), '.'), h('div', { clase: 'enlaces body-5' }, enlace(URLS.repo, x.codigo), enlace('https://linkedin.com/in/japp4102', x.autor), enlace('https://open-meteo.com/', 'Weather data by Open-Meteo.com'))),
    h('div', null, h('h2', { clase: 'title-3' }, x.canales), h('div', { clase: 'enlaces body-5' }, N.CANALES.filter((c) => c.verificado).map((c) => enlace(c.url, c.id === '123' && E.idioma === 'en' ? '123 line' : c.nombre)))));
  P.textos();
}

const oscuro = () => (html.dataset.theme ? html.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
function pintarTema() {
  $('tema').firstElementChild.dataset.icono = oscuro() ? 'sun' : 'moon';
  $('tema-texto').textContent = oscuro() ? t().temaClaro : t().temaOscuro;
  $('tema').setAttribute('aria-label', $('tema-texto').textContent);
}

function render() {
  const ahora = Date.now();
  E.sitios = N.sitiosDe(E.estaciones, ahora);
  const d = E.punto ? datosPunto(ahora) : null;
  const red = N.resumenRed(delValle(), ahora);
  const conValle = !d || E.valleAbierto;
  // Con una respuesta en pantalla la ayuda sobra; vuelve al borrar el punto.
  $('buscar-ayuda').hidden = Boolean(d);
  pintarCampo();
  pintarHero(ahora, d, red);
  pintar($('resto'), ...(d ? [bloqueAhora(d, ahora), bloqueHoras(d), bloqueMovilidad(d, ahora), bloqueMetro(ahora)] : []));
  pintar($('laderas'), d && bloqueLluvia(d), d && bloqueLaderas(d, ahora));
  pintarMapa(ahora);
  $('valle-cerrado').hidden = conValle;
  $('valle-cerrado-texto').textContent = P.es3D() && !P.ahorro() ? t().valleCerrado3d : t().valleCerradoTxt;
  $('valle').hidden = !conValle;
  $('estaciones').hidden = !conValle;
  if (conValle) {
    pintarValle(ahora, red);
    pintarTabla(ahora, red);
  }
  P.pintar();
}
let relojPintar = null;
/** Junta los avisos de varias lecturas en un solo pintado: en un celular lento cada pintado cuesta. */
function pintarPronto() {
  relojPintar ??= setTimeout(() => { relojPintar = null; render(); }, 200);
}

// ------------------------------------------------------------------- búsqueda

function decir(msg, ...extra) {
  $('lugar').setAttribute('aria-invalid', 'true');
  pintar($('buscar-estado'), h('p', { clase: 'nota nota-error body-5' }, icono('warning-circle'), h('span', null, msg)), ...extra);
}
/** Un error de búsqueda no cambia la respuesta de abajo: se dice de qué lugar es. */
const noSalio = (msg) => decir(frases(msg, E.punto && t().sigues(nombrePunto())));
function limpiarEstado() {
  $('lugar').removeAttribute('aria-invalid');
  pintar($('buscar-estado'));
}
function preguntarCual(ops, titulo = t().cual) {
  limpiarEstado();
  pintar($('buscar-estado'), p('body-5', titulo), h('div', { clase: 'elegir' }, ops.map(([txt, usar]) => h('button', { type: 'button', clase: 'boton boton-secundario button-sm opcion-lugar', onclick: usar }, txt))));
}

let opciones = [];
let activa = -1;
function cerrarLista() {
  $('sugerencias').hidden = true;
  $('lugar').setAttribute('aria-expanded', 'false');
  $('lugar').removeAttribute('aria-activedescendant');
  activa = -1;
}
/** Con número o con "con" es una dirección; "comuna 14" no. */
const pareceDireccion = (s) => !/^\s*comuna\s/i.test(s) && (/\d/.test(s) || /\s(con|y|x)\s/i.test(s));
/** Lo que encuentra el buscador de calles, con la forma de LUGARES. Lo que cae fuera del valle no se ofrece. */
const enCalles = (texto) => (D ? D.buscar(texto) : []).filter((r) => enCobertura(r.lat, r.lon)).map((r) => ({ ...r, calle: true }));
/**
 * El margen en metros solo se dice con una única opción y el cruce exacto. Con varias, la primera quedó a más de
 * 1 km en 46 de 102 búsquedas de la muestra (con una, en 8 de 326): ahí la duda es el municipio, no los metros.
 */
const conMargen = (o, ops) => o.calle && ops.length === 1 && /^(direccion|cruce)$/.test(o.tipo) && o.precisionM < 270;
const detalleDe = (o, ops) => (o.calle ? frases(notaEn(E.idioma, o.detalle), conMargen(o, ops) && `(${t().margenCorto(num(o.precisionM, 0))})`) : detalle(o));
/** Estaciones del Metro para el buscador, solo si se escribió "estación", "metro" o "parada". */
const enMetro = (texto) => N.buscarEstacionMetro(texto, metro?.sitios).sitios.map((s) => ({ nombre: `${E.idioma === 'en' ? 'Station' : 'Estación'} ${s.nombre}`, tipo: 'metro', mun: [...s.lineas].map((l) => metro.lineas[l].nombre).join(', '), lat: s.lat, lon: s.lon }));
/** Todo lo que se llama así: estaciones del Metro y pluviómetros con ese nombre exacto. */
function enEstaciones(texto) {
  const { resto } = N.buscarEstacionMetro(texto, []);
  return [...enMetro(texto), ...lugares().filter((l) => l.tipo === 'estacion' && sinTildes(l.nombre) === resto)].slice(0, 6);
}
function mostrarLista() {
  const texto = $('lugar').value;
  const calles = texto.trim().length > 2 ? enCalles(texto) : [];
  const conocidos = pareceDireccion(texto) && calles.length ? [] : N.buscarLugares(texto, lugares());
  const nuevas = calles.filter((o) => !conocidos.some((l) => N.distanciaKm(l.lat, l.lon, o.lat, o.lon) < 3 && sinTildes(l.nombre).replace(/-/g, ' ') === sinTildes(o.nombre).replace(/-/g, ' ')));
  const pidio = N.buscarEstacionMetro(texto).pidio;
  if (pidio && !metro) traerMetro();
  opciones = [...(pidio ? enEstaciones(texto) : []), ...conocidos, ...nuevas].slice(0, 6);
  if (!opciones.length) return cerrarLista();
  $('sugerencias').replaceChildren(...opciones.map((o, i) => h('li', { role: 'option', id: `op-${i}`, 'aria-selected': String(i === activa), onmousedown: (ev) => { ev.preventDefault(); tomar(o, opciones); } }, h('span', { clase: 'body-3' }, o.nombre), h('span', { clase: 'caption-2 apoyo' }, detalleDe(o, opciones)))));
  $('sugerencias').hidden = false;
  $('lugar').setAttribute('aria-expanded', 'true');
  return undefined;
}
let preguntarSiEs = null; // vuelve a pintar "¿Es aquí?" cuando cambia el idioma
/** Lleva a un lugar. Una dirección se muestra en el mapa y se puede corregir ahí mismo; ops = las opciones que había. */
function tomar(o, ops = [o], aviso = '') {
  $('lugar').value = o.nombre;
  cerrarLista();
  const exacta = o.calle && /^(direccion|cruce|lugar)$/.test(o.tipo);
  const mun = o.calle ? D?.zonaDe(o.lat, o.lon).municipio : /^(barrio|sitio)$/.test(o.tipo) || LUGARES.filter((l) => l.nombre === o.nombre).length > 1 ? o.mun : null;
  if (!elegir({ lat: o.lat, lon: o.lon, nombre: o.nombre, mun, origen: o.tipo === 'estacion' || o.tipo === 'metro' ? o.tipo : exacta ? 'direccion' : 'zona', ...(exacta ? { margenKm: conMargen(o, ops) ? o.precisionM / 1000 : 0, nota: o.detalle } : {}) })) return;
  if (exacta) {
    preguntarSiEs = () => pintar($('buscar-estado'), h('div', { clase: 'confirmar' },
      p('body-5', frases(aviso, t().esAqui, notaEn(E.idioma, o.detalle))),
      h('button', { type: 'button', id: 'no-es-aqui', clase: 'boton boton-secundario button-sm', onclick: () => noEsAqui(ops, aviso) }, t().noEsAqui)));
    preguntarSiEs();
  }
  irALaRespuesta();
}
const elegirDe = (ops, titulo, aviso) => preguntarCual(ops.map((o) => [`${o.nombre}, ${detalleDe(o, ops)}`, () => tomar(o, ops, aviso)]), frases(aviso, titulo));
/** "No es aquí": con varias opciones vuelve a mostrarlas; con una, dice cómo afinar lo escrito. */
function noEsAqui(ops, aviso) {
  volverAlValle({ conTexto: true });
  if (ops.length > 1) elegirDe(ops, t().cual, aviso);
  else noSalio(t().noEsAquiAyuda);
  $('lugar').focus({ preventScroll: true });
}

/** Lo que se llama así en el Área Metropolitana, también sin el municipio al final. Con el municipio escrito, solo lo de ahí. */
function parecidosAqui(texto) {
  const area = N.areaEscrita(texto);
  const todos = [...enCalles(texto), ...(area ? enCalles(texto.trim().split(/[\s,]+/).slice(0, -area.split(' ').length).join(' ')) : [])];
  const deAhi = todos.filter((o) => !area || sinTildes(D.zonaDe(o.lat, o.lon).municipio ?? '') === area);
  return deAhi.filter((o, i) => deAhi.findIndex((q) => q.nombre === o.nombre && q.detalle === o.detalle) === i);
}
async function buscar(ev) {
  ev.preventDefault();
  const x = t();
  const texto = $('lugar').value.trim();
  if (activa >= 0 && opciones[activa]) return tomar(opciones[activa], opciones);
  cerrarLista();
  if (!texto) return noSalio(x.errVacio);
  const estacion = N.buscarEstacionMetro(texto);
  if (estacion.pidio) {
    await traerMetro();
    const l = enEstaciones(texto);
    if (l.length === 1) return tomar(l[0]);
    if (l.length) { if (E.punto) volverAlValle({ conTexto: true }); return elegirDe(l, x.cual, ''); }
  }
  const r = pareceDireccion(texto) ? { estado: 'nada' } : N.elegirLugar(texto, lugares());
  if (r.estado === 'ok') return tomar(r.lugares[0]);
  if (!D) {
    pintar($('buscar-estado'), p('body-5', x.cargandoCalles));
    try { await cargarDirecciones(); } catch { return r.estado === 'varios' ? preguntarCual(r.lugares.map((l) => [`${l.nombre} (${detalle(l)})`, () => tomar(l)])) : noSalio(x.errIndice); }
    if ($('lugar').value.trim() !== texto) return undefined; // siguió escribiendo mientras cargaba
  }
  // Si lo único parecido es un municipio de fuera, también se ofrece lo que se llame así aquí: "San Pedro" es un barrio.
  const soloCercanos = r.estado === 'varios' && r.lugares.every((l) => l.cercano);
  const ops = soloCercanos ? [...parecidosAqui(texto).filter((o) => !r.lugares.some((l) => l.nombre === o.nombre)), ...r.lugares].slice(0, 6) : r.estado === 'varios' ? r.lugares : enCalles(texto);
  const { VECINOS, fueraDelArea, normalizar, sobrante } = await import('./direcciones.js');
  // Sin municipio escrito solo se busca en el Área Metropolitana; con el nombre de uno cercano, allá.
  if (!ops.length && fueraDelArea(texto)) return noSalio(x.errAfuera);
  const alla = !ops.length && pareceDireccion(texto) && N.cercanoEscrito(texto, CERCANOS);
  if (alla) return decir(x.sinCalleCerca(alla.nombre), h('button', { type: 'button', clase: 'boton boton-secundario button-sm', onclick: () => tomar(alla) }, x.verCentro(alla.nombre)));
  if (!ops.length) return noSalio(pareceDireccion(texto) ? x.errDireccion(texto) : x.errLugar(texto));
  const sobra = sobrante(texto, [...LUGARES.flatMap((l) => [l.nombre, ...l.alias]), ...[...VECINOS].flat(2)].map(normalizar));
  const conSur = ops.length === 1 && ops[0].tipo === 'direccion' && / sur\b/i.test(ops[0].nombre) && !/\bsur\b|\ds\b/i.test(texto);
  const aviso = frases(soloCercanos && ops.every((o) => o.cercano) && x.noAqui, sobra && x.sinUsar(sobra), conSur && x.conSur);
  // Con una sola opción se va al sitio y se pregunta ahí, con el punto en el mapa. Con varias elige la persona:
  // la numeración se repite entre municipios. La respuesta anterior se quita, para que nadie la lea como si fuera de aquí.
  if (ops.length === 1 && r.estado !== 'varios') return tomar(ops[0], ops, aviso);
  if (E.punto) volverAlValle({ conTexto: true });
  return elegirDe(ops, ops.length === 1 ? x.cualUno : x.cual, aviso);
}

function ubicar() {
  const x = t();
  const b = $('ubicacion');
  const nombrar = (v) => { b.lastElementChild.textContent = v; b.setAttribute('aria-label', v); };
  const fin = (f) => { b.disabled = false; nombrar(x.ubicacion); f?.(); };
  if (!navigator.geolocation) return noSalio(x.errUbicacion);
  b.disabled = true;
  nombrar(x.ubicando);
  return navigator.geolocation.getCurrentPosition(
    (g) => fin(() => { if (elegir({ lat: g.coords.latitude, lon: g.coords.longitude, origen: 'gps', margenKm: (g.coords.accuracy ?? 0) / 1000 })) irALaRespuesta(); }),
    (e) => fin(() => noSalio(e.code === 1 ? x.errPermiso : x.errUbicacion)),
    { timeout: 12000, maximumAge: 60000, enableHighAccuracy: false },
  );
}

async function compartir() {
  const u = new URL(location.href);
  u.hash = `punto=${E.punto.lat.toFixed(4)},${E.punto.lon.toFixed(4)}`;
  escribirURL(u);
  let msg = t().copiado;
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      await navigator.share({ title: document.title, url: u.href });
      return;
    }
    await navigator.clipboard.writeText(u.href);
  } catch (e) {
    if (e?.name === 'AbortError') return;
    msg = t().noCopiado;
  }
  $('compartir-texto').textContent = msg;
  $('anuncio').textContent = msg;
  setTimeout(() => { if ($('compartir-texto')) $('compartir-texto').textContent = t().compartir; }, 4000);
}

/** Pide ya lo que había fallado, sin esperar su turno. */
function reintentar() {
  leerEstaciones({ forzar: true });
  for (const c of [E.valle, E.archivo, ...Object.values(E.modelo)]) c.fallas = 0;
  leerValle();
  if (E.punto) leerModelo();
  render();
}

// ------------------------------------------------------------------- arranque

function escuchar() {
  $('buscar').addEventListener('submit', buscar);
  $('lugar').addEventListener('input', () => { activa = -1; limpiarEstado(); $('limpiar').hidden = !$('lugar').value && !E.punto; mostrarLista(); });
  $('lugar').addEventListener('focus', () => { if (!D) cargarDirecciones().then(() => { if (document.activeElement === $('lugar') && $('lugar').value) mostrarLista(); }).catch(() => {}); });
  $('lugar').addEventListener('blur', cerrarLista);
  $('lugar').addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') { if (!$('sugerencias').hidden) ev.stopPropagation(); return cerrarLista(); }
    if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return undefined;
    if ($('sugerencias').hidden) mostrarLista();
    if (!opciones.length) return undefined;
    ev.preventDefault();
    activa = (activa + (ev.key === 'ArrowDown' ? 1 : -1) + opciones.length) % opciones.length;
    [...$('sugerencias').children].forEach((li, i) => li.setAttribute('aria-selected', String(i === activa)));
    $('lugar').setAttribute('aria-activedescendant', `op-${activa}`);
    return undefined;
  });
  $('limpiar').addEventListener('click', () => { volverAlValle(); $('lugar').focus(); });
  $('ubicacion').addEventListener('click', ubicar);
  $('csv').addEventListener('click', bajarCSV);
  $('abrir-valle').addEventListener('click', () => { abrirValle(); render(); $('t-valle').focus({ preventScroll: true }); });
  for (const b of document.querySelectorAll('[data-idioma]')) b.addEventListener('click', () => { E.idioma = b.dataset.idioma; ponerURL('idioma', E.idioma === 'en' ? 'en' : null); pintarFijos(); if ($('no-es-aqui')) preguntarSiEs(); render(); });
  $('tema').addEventListener('click', () => { const v = oscuro() ? 'light' : 'dark'; html.dataset.theme = v; ponerURL('tema', v === 'dark' ? 'oscuro' : 'claro'); pintarTema(); });
  for (const b of $('mapa-vista').children) b.addEventListener('click', () => { E.vista = b.dataset.vista; M.mira = null; if (E.vista === 'valle') abrirValle(); render(); });

  const mapa = $('mapa');
  const pos = (ev) => { const r = mapa.getBoundingClientRect(); return [ev.clientX - r.left - 1, ev.clientY - r.top - 1]; };
  mapa.addEventListener('click', (ev) => elegirEnMapa(...pos(ev)));
  mapa.addEventListener('pointermove', (ev) => { if (ev.pointerType === 'mouse') globo(estacionEn(...pos(ev), 24)); });
  mapa.addEventListener('pointerleave', () => globo(null));
  mapa.addEventListener('blur', () => { M.mira = null; globo(null); pintarMapa(Date.now()); });
  mapa.addEventListener('keydown', (ev) => {
    const paso = { ArrowUp: [0, -12], ArrowDown: [0, 12], ArrowLeft: [-12, 0], ArrowRight: [12, 0] }[ev.key];
    if (paso) {
      ev.preventDefault();
      const [x, y] = M.mira ?? [M.w / 2, M.alto / 2];
      M.mira = [Math.min(M.w, Math.max(0, x + paso[0])), Math.min(M.alto, Math.max(0, y + paso[1]))];
      pintarMapa(Date.now());
      globo(estacionEn(...M.mira, 24));
    } else if ((ev.key === 'Enter' || ev.key === ' ') && M.mira) {
      ev.preventDefault();
      elegirEnMapa(...M.mira);
    }
  });
  new ResizeObserver(() => pintarMapa(Date.now())).observe(mapa);
}

/**
 * Cada minuto y al volver a la pestaña. Se pinta de una vez: lo vencido sale de la pantalla antes de que
 * responda nadie, y cada fuente vuelve a pintar cuando llega.
 */
function refrescar() {
  if (document.hidden) return;
  leerEstaciones();
  if (E.punto) leerModelo();
  leerValle();
  P.leer();
  render();
}

function abrirEnlace() {
  const c = puntoDeURL();
  return c ? elegir(c) : false;
}

function arrancar() {
  pintarFijos();
  escuchar();
  recuperarSesion();
  if (!abrirEnlace()) leerEstaciones();
  leerValle();
  render();
  P.leer();
  P.retomar();
  setInterval(refrescar, 60000);
  document.addEventListener('visibilitychange', refrescar);
  addEventListener('hashchange', alCambiarHash);
  addEventListener('online', reintentar);
  addEventListener('offline', render);
}
const P = crearPortada({
  t, h, p, pintar, num, pedir, alDia, ponerURL, reponerURL,
  idioma: () => E.idioma,
  estado: () => ({ punto: E.punto, sitios: E.sitios, leyendo: leyendoAun(lectura(Date.now())) }),
  tocar: (lat, lon, codigo) => { const e = E.sitios.find((q) => q.codigo === codigo); if (e ? elegirEstacion(e) : elegir({ lat, lon, origen: 'mapa' })) irALaRespuesta(); },
  cambio: () => { leerEstaciones(); render(); },
  /** El recolector dice en reciente.json si está leyendo rayos. null: todavía no se sabe. */
  hayRayos: () => (E.archivo.datos ? Boolean(E.archivo.datos.fuentes?.rayos) : E.archivo.fallas ? false : null),
  leyendoLluvia: () => R.activos > 0 || pidiendoLista,
  /** La estación con lluvia que conviene mostrar junto al punto: la fuerte si está a 10 km o menos; si no, la más cercana. */
  lluviaCerca: () => {
    const l = E.punto && E.sitios.length ? datosPunto(Date.now()).lejos : null;
    return l ? (l.fuerte?.distKm <= 10 ? l.fuerte : l.cercana) : null;
  },
});
arrancar();
