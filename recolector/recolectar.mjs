// Recolector de lluvia y temperatura para el Valle de Aburra.
// Sin dependencias: Node 22. Corre en GitHub Actions cada 15 minutos y escribe
// en una carpeta (la rama "datos"). Uso:
//   node recolector/recolectar.mjs --salida ../datos [--siata si] [--tope-mb 100]
//
// Reglas que respeta:
//  - Una lectura cada 15 min por el recolector, con espera entre peticiones y un
//    User-Agent generico. Nada de rafagas.
//  - Guardar lecturas de SIATA es un interruptor APAGADO por defecto (--siata si o
//    SIATA_GUARDAR=si): SIATA no ha definido la licencia y hace falta su autorizacion escrita.
//    Apagado, solo se guarda Open-Meteo (CC BY 4.0, marcado como estimado) e IDEAM
//    (CC BY-SA 4.0, en archivos aparte).
//  - Cada fuente falla por separado: una fuente caida o una respuesta HTML con codigo 200
//    no detiene a las otras ni borra nada.
//  - Escrituras atomicas y fusion por estacion y hora: repetir una corrida o correr dos
//    en orden distinto deja los mismos archivos.
import {
  existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, openSync, closeSync, unlinkSync,
} from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  VERSION_REGLAS, acumulados, acumularRango, acumuladoModelo, calidadIdeam, diaCol, estadoDelDato, evaluarPunto,
  horaColAMs, leerMuestraSiata, msAHoraCol, numero, parsearJSON, ritmoDeP10m, DESFASE_SIATA_S, EDAD_VIGENTE_MIN, IDEAM_REGISTROS_MIN,
} from '../docs/nucleo.js';
import { recogerRayos } from './rayos.mjs';
import { PUNTOS_MODELO } from '../docs/puntos.js';

export const URLS = Object.freeze({
  siataBase: 'https://siata.gov.co/data/siata_app',
  catalogo: 'https://siata.gov.co/data/siata_app/PluviometricaMeteo.json',
  openMeteo: 'https://api.open-meteo.com/v1/forecast',
  ideam: 'https://www.datos.gov.co/resource/s54a-sgyg.json',
});
export const UA = 'palo-de-agua-recolector/1.0 (datos abiertos; una lectura cada 15 min)';

/** Estaciones del IDEAM en el Valle de Aburra con datos al 20-dic-2026 (ver FUENTES). */
export const ESTACIONES_IDEAM = Object.freeze([
  { codigo: '0027015310', nombre: 'Bello Metromedellín', lat: 6.32975, lon: -75.55211 },
  { codigo: '0027010810', nombre: 'Medellín Santa Elena', lat: 6.19686, lon: -75.51686 },
  { codigo: '0027015330', nombre: 'Medellín Olaya Herrera', lat: 6.22464, lon: -75.5882 },
  { codigo: '0027015260', nombre: 'Caldas La Salada', lat: 6.04836, lon: -75.62467 },
]);

export const DEFECTOS = Object.freeze({
  guardarSiata: false,
  esperaMs: 500,
  timeoutMs: 30000,
  timeoutIdeamMs: 90000,
  retencionDias: 16,
  // Unas diez veces lo estimado para un anio de datos (ver la prueba de tamano).
  topeBytes: 20 * 1024 * 1024,
  omCadaMs: 55 * 60 * 1000,
  omPasados: 15,
  // Rayos (GOES-19): apagado al importar; la linea de comandos lo enciende salvo --rayos no.
  rayos: false,
});

const dormir = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());
const iso = (ms) => new Date(ms).toISOString();

// ---------------------------------------------------------------------------
// Disco: lectura tolerante, escritura atomica
// ---------------------------------------------------------------------------

export function leerJSON(ruta, porDefecto = null) {
  try {
    return JSON.parse(readFileSync(ruta, 'utf8'));
  } catch {
    return porDefecto;
  }
}

export function escribirAtomico(ruta, contenido) {
  mkdirSync(dirname(ruta), { recursive: true });
  const tmp = `${ruta}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  writeFileSync(tmp, contenido);
  renameSync(tmp, ruta);
}

export function tamanoDir(dir) {
  let total = 0;
  if (!existsSync(dir)) return 0;
  for (const nombre of readdirSync(dir, { withFileTypes: true })) {
    if (nombre.name === '.git') continue;
    const p = join(dir, nombre.name);
    total += nombre.isDirectory() ? tamanoDir(p) : statSync(p).size;
  }
  return total;
}

function listar(dir, ext = '.json') {
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(ext) && !f.includes('.tmp-')).sort() : [];
}

/** Candado por carpeta de salida fuera del repositorio. Caduca a los 15 minutos. */
export function tomarCandado(salida, ahoraMs = Date.now()) {
  const ruta = join(tmpdir(), `palo-de-agua-${createHash('sha1').update(resolve(salida)).digest('hex').slice(0, 12)}.lock`);
  try {
    if (existsSync(ruta) && ahoraMs - statSync(ruta).mtimeMs > 15 * 60 * 1000) unlinkSync(ruta);
    closeSync(openSync(ruta, 'wx'));
    return () => {
      try {
        unlinkSync(ruta);
      } catch {
        /* ya no estaba */
      }
    };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Fusion: union por llave, independiente del orden
// ---------------------------------------------------------------------------

const ordenT = (a, b) => a[0] - b[0];
const jstr = (x) => JSON.stringify(x);

/** Une dos listas de lecturas [t, p10m, temp, hum] por t. Si chocan, gana la que trae lluvia; si empatan, la menor en JSON. */
export function fusionarLecturas(a = [], b = []) {
  const mapa = new Map();
  for (const m of [...a, ...b]) {
    const previa = mapa.get(m[0]);
    if (!previa) mapa.set(m[0], m);
    else {
      const gana = previa[1] === null && m[1] !== null ? m : m[1] === null && previa[1] !== null ? previa : jstr(previa) <= jstr(m) ? previa : m;
      mapa.set(m[0], gana);
    }
  }
  return [...mapa.values()].sort(ordenT);
}

/** Une dos archivos de dia { e: { codigo: [lecturas] } }. */
export function fusionarDia(a, b) {
  const e = {};
  const codigos = new Set([...Object.keys(a?.e ?? {}), ...Object.keys(b?.e ?? {})]);
  for (const c of [...codigos].sort()) e[c] = fusionarLecturas(a?.e?.[c], b?.e?.[c]);
  return { version: 1, dia: a?.dia ?? b?.dia, e };
}

/** Une dos archivos de horas del modelo; gana el que se genero despues, sin perder horas del otro. */
export function fusionarModelo(a, b) {
  if (!a) return b;
  if (!b) return a;
  const [viejo, nuevo] = (a.generadoMs ?? 0) <= (b.generadoMs ?? 0) && !((a.generadoMs ?? 0) === (b.generadoMs ?? 0) && jstr(a) > jstr(b)) ? [a, b] : [b, a];
  const h = {};
  const pts = { ...viejo.pts, ...nuevo.pts };
  for (const id of Object.keys(pts).sort()) h[id] = { ...(viejo.h?.[id] ?? {}), ...(nuevo.h?.[id] ?? {}) };
  const ordenado = {};
  for (const id of Object.keys(h)) ordenado[id] = Object.fromEntries(Object.entries(h[id]).sort(([x], [y]) => (x < y ? -1 : 1)));
  return { version: 1, generadoMs: nuevo.generadoMs, pts, h: ordenado };
}

function guardarDia(salida, dia, datos) {
  const ruta = join(salida, 'siata', 'muestras', `${dia}.json`);
  const previo = leerJSON(ruta, null);
  const fusion = fusionarDia(previo, { ...datos, dia });
  escribirAtomico(ruta, JSON.stringify(fusion));
  return fusion;
}

// ---------------------------------------------------------------------------
// Peticiones
// ---------------------------------------------------------------------------

async function pedir(ctx, url, timeoutMs = ctx.cfg.timeoutMs) {
  try {
    const res = await ctx.fetchFn(url, {
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const texto = await res.text();
    if (!res.ok) return { ok: false, motivo: `http_${res.status}` };
    const tipo = res.headers?.get?.('content-type') ?? '';
    const lm = res.headers?.get?.('last-modified');
    const lastModifiedMs = lm ? Date.parse(lm) : null;
    const p = parsearJSON(texto, tipo);
    if (!p.ok) return { ok: false, motivo: p.motivo };
    return { ok: true, datos: p.datos, lastModifiedMs: Number.isFinite(lastModifiedMs) ? lastModifiedMs : null, bytes: texto.length };
  } catch (e) {
    return { ok: false, motivo: e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'tiempo_agotado' : 'red' };
  }
}

const suma = (obj, k) => {
  obj[k] = (obj[k] ?? 0) + 1;
};

// ---------------------------------------------------------------------------
// SIATA (solo con el interruptor encendido)
// ---------------------------------------------------------------------------

function catalogoValido(datos, rechazos) {
  const lista = Array.isArray(datos?.estaciones) ? datos.estaciones : null;
  if (!lista) return null;
  const salida = [];
  for (const e of lista) {
    const codigo = Number(e?.codigo);
    const lat = Number(e?.latitud);
    const lon = Number(e?.longitud);
    if (!Number.isInteger(codigo) || !Number.isFinite(lat) || !Number.isFinite(lon) || lat < 5 || lat > 8 || lon < -77 || lon > -74) {
      suma(rechazos, 'catalogo_invalido');
      continue;
    }
    salida.push({ codigo, nombre: String(e.nombre ?? '').slice(0, 80), lat, lon, mun: String(e.ciudad ?? '').slice(0, 40), comuna: String(e.comuna ?? '').slice(0, 40) });
  }
  return salida;
}

async function recogerSiata(ctx) {
  const estado = { guardar: true, ok: false, rechazos: {}, total: 0, leidas: 0, vigentes: 0, nuevas: 0 };
  const cat = await pedir(ctx, URLS.catalogo);
  if (!cat.ok) return { ...estado, motivo: `catalogo_${cat.motivo}` };
  const lista = catalogoValido(cat.datos, estado.rechazos);
  if (!lista || lista.length === 0) return { ...estado, motivo: 'catalogo_sin_estaciones' };
  estado.total = lista.length;

  // Ultima hora guardada por estacion, para detectar fechas repetidas o que retroceden.
  const ultimaT = {};
  for (const d of [diaCol(ctx.ahoraMs), diaCol(ctx.ahoraMs - 86400000)]) {
    const arch = leerJSON(join(ctx.salida, 'siata', 'muestras', `${d}.json`), null);
    for (const [c, ls] of Object.entries(arch?.e ?? {})) for (const m of ls) ultimaT[c] = Math.max(ultimaT[c] ?? 0, m[0]);
  }

  const porDia = {};
  let fallas = 0;
  for (const est of lista) {
    const r = await pedir(ctx, `${URLS.siataBase}/${est.codigo}.json`);
    await dormir(ctx.cfg.esperaMs);
    if (!r.ok) {
      suma(estado.rechazos, `estacion_${r.motivo}`);
      fallas += 1;
      continue;
    }
    estado.leidas += 1;
    const lec = leerMuestraSiata(r.datos, { ahoraMs: ctx.ahoraMs, lastModifiedMs: r.lastModifiedMs });
    for (const m of lec.rechazos) suma(estado.rechazos, m);
    if (!lec.ok) continue;
    const m = lec.muestra;
    if (estadoDelDato(m.t, ctx.ahoraMs).edadMin <= EDAD_VIGENTE_MIN) estado.vigentes += 1;
    const previa = ultimaT[est.codigo] ?? 0;
    if (m.t === previa) {
      suma(estado.rechazos, 'repetida');
      continue;
    }
    if (m.t < previa) {
      suma(estado.rechazos, 'fecha_retrocede');
      continue;
    }
    const dia = diaCol(m.t * 1000);
    (porDia[dia] ??= { e: {} }).e[est.codigo] = [[m.t, m.p10m, m.temp, m.hum]];
    estado.nuevas += 1;
  }
  for (const [dia, datos] of Object.entries(porDia)) guardarDia(ctx.salida, dia, datos);
  escribirAtomico(
    join(ctx.salida, 'siata', 'catalogo.json'),
    JSON.stringify({ version: 1, e: Object.fromEntries(lista.map((e) => [e.codigo, [e.nombre, e.lat, e.lon, e.mun, e.comuna]])) }),
  );
  estado.ok = fallas < lista.length * 0.5;
  if (!estado.ok) estado.motivo = 'mas_de_la_mitad_de_estaciones_fallaron';
  return estado;
}

// ---------------------------------------------------------------------------
// Open-Meteo
// ---------------------------------------------------------------------------

async function recogerModelo(ctx) {
  const estado = { ok: false, rechazos: {}, puntos: ctx.puntos.length };
  const url =
    `${URLS.openMeteo}?latitude=${ctx.puntos.map((p) => p.lat).join(',')}&longitude=${ctx.puntos.map((p) => p.lon).join(',')}` +
    `&hourly=precipitation,temperature_2m&past_days=${ctx.cfg.omPasados}&forecast_days=2&cell_selection=nearest&timezone=America%2FBogota`;
  const r = await pedir(ctx, url);
  if (!r.ok) return { ...estado, motivo: r.motivo };
  const lista = Array.isArray(r.datos) ? r.datos : [r.datos];
  if (lista.length !== ctx.puntos.length) return { ...estado, motivo: 'cantidad_de_puntos_distinta' };
  const h = {};
  const pron = {};
  const celda = {}; // centro de la celda que contesto por cada punto: varios puntos pueden compartirla
  const ahoraHora = Math.floor(ctx.ahoraMs / 3600000) * 3600000;
  lista.forEach((resp, i) => {
    const id = ctx.puntos[i].id;
    const t = resp?.hourly?.time;
    const p = resp?.hourly?.precipitation;
    const temp = resp?.hourly?.temperature_2m;
    if (!Array.isArray(t) || !Array.isArray(p) || t.length !== p.length) {
      suma(estado.rechazos, 'respuesta_sin_horas');
      return;
    }
    h[id] = {};
    pron[id] = [];
    const [la, lo] = [numero(resp.latitude), numero(resp.longitude)];
    celda[id] = la !== null && lo !== null ? [Math.round(la * 1e4) / 1e4, Math.round(lo * 1e4) / 1e4] : null;
    t.forEach((hora, k) => {
      const fin = horaColAMs(hora);
      if (!Number.isFinite(fin)) {
        suma(estado.rechazos, 'hora_invalida');
        return;
      }
      const v = numero(p[k]);
      const valido = v !== null && v >= 0 && v <= 200;
      if (!valido && p[k] !== null) suma(estado.rechazos, 'lluvia_modelo_imposible');
      if (fin <= ahoraHora) {
        if (valido) h[id][hora.slice(0, 13)] = Math.round(v * 100) / 100;
      } else if (fin <= ahoraHora + 12 * 3600000) {
        pron[id].push({ hora: hora.slice(0, 13), mm: valido ? Math.round(v * 100) / 100 : null, temp: numero(temp?.[k]) });
      }
    });
  });
  if (Object.keys(h).length === 0) return { ...estado, motivo: 'respuesta_sin_datos' };
  const nuevo = { version: 1, generadoMs: ctx.ahoraMs, pts: Object.fromEntries(ctx.puntos.map((p) => [p.id, { nombre: p.nombre, lat: p.lat, lon: p.lon, mun: p.mun, celda: celda[p.id] ?? null }])), h };
  const ruta = join(ctx.salida, 'om', 'horas.json');
  const fusion = fusionarModelo(leerJSON(ruta, null), nuevo);
  // Retencion: horas mas viejas que retencionDias se descartan (el modelo se puede volver a pedir).
  const corte = msAHoraCol(ctx.ahoraMs - ctx.cfg.retencionDias * 86400000 - 86400000);
  for (const id of Object.keys(fusion.h)) for (const k of Object.keys(fusion.h[id])) if (k < corte) delete fusion.h[id][k];
  escribirAtomico(ruta, JSON.stringify(fusion));
  escribirAtomico(join(ctx.salida, 'om', 'pron.json'), JSON.stringify({ version: 1, generadoMs: ctx.ahoraMs, pron }));
  ctx.pron = pron;
  return { ...estado, ok: true };
}

// ---------------------------------------------------------------------------
// IDEAM: contraste del dia anterior (CC BY-SA 4.0, archivos aparte)
// ---------------------------------------------------------------------------

async function recogerIdeam(ctx) {
  const estado = { ok: false, rechazos: {}, licencia: 'CC BY-SA 4.0, IDEAM, datos.gov.co' };
  const ayer = diaCol(ctx.ahoraMs - 86400000);
  const hoyHora = Number(new Date(ctx.ahoraMs - DESFASE_SIATA_S * 1000).toISOString().slice(11, 13));
  const mes = ayer.slice(0, 7);
  const ruta = join(ctx.salida, 'ideam', `${mes}.json`);
  const arch = leerJSON(ruta, { version: 1, licencia: estado.licencia, e: {}, dias: {} });
  const previo = arch.dias[ayer];
  const completo = previo && Object.values(previo).every((v) => v[1] >= IDEAM_REGISTROS_MIN);
  if (completo) return { ...estado, ok: true, omitida: 'ya_estaba_completo' };
  if (hoyHora < 12) return { ...estado, ok: true, omitida: 'antes_de_las_12' };
  const sig = diaCol(ctx.ahoraMs);
  const cods = ESTACIONES_IDEAM.map((e) => `'${e.codigo}'`).join(',');
  const where = `codigoestacion in(${cods}) AND fechaobservacion >= '${ayer}T00:00:00' AND fechaobservacion < '${sig}T00:00:00' AND valorobservado >= 0`;
  const url = `${URLS.ideam}?$select=${encodeURIComponent('codigoestacion,codigosensor,count(*) as n,sum(valorobservado) as suma')}&$where=${encodeURIComponent(where)}&$group=${encodeURIComponent('codigoestacion,codigosensor')}`;
  const r = await pedir(ctx, url, ctx.cfg.timeoutIdeamMs);
  if (!r.ok) return { ...estado, motivo: r.motivo };
  if (!Array.isArray(r.datos)) return { ...estado, motivo: 'no_es_lista' };
  // Una estacion puede tener varios sensores de lluvia: se toma el que tiene cerca de 144
  // registros por dia (uno cada 10 min) y nunca mas de 150, para no sumar dos veces.
  const elegido = {};
  for (const f of r.datos) {
    const n = Number(f?.n);
    const mm = numero(f?.suma);
    const est = ESTACIONES_IDEAM.find((e) => e.codigo === f?.codigoestacion);
    if (!est || !Number.isFinite(n) || mm === null || mm > 1000) {
      suma(estado.rechazos, 'fila_invalida');
      continue;
    }
    if (n > 150) {
      suma(estado.rechazos, 'sensor_con_mas_de_150_registros');
      continue;
    }
    const previoSensor = elegido[est.codigo];
    if (!previoSensor || n > previoSensor[1] || (n === previoSensor[1] && String(f.codigosensor) < previoSensor[2])) {
      elegido[est.codigo] = [Math.round(mm * 10) / 10, n, String(f.codigosensor)];
      arch.e[est.codigo] = [est.nombre, est.lat, est.lon];
    }
  }
  const dia = elegido;
  if (Object.keys(dia).length === 0) return { ...estado, motivo: 'sin_filas', ok: true };
  arch.dias[ayer] = dia;
  escribirAtomico(ruta, JSON.stringify(arch));
  return { ...estado, ok: true, dia: ayer, estaciones: Object.keys(dia).length };
}

// ---------------------------------------------------------------------------
// Compactacion y tope de tamano
// ---------------------------------------------------------------------------

/** Resumen de un dia de lecturas: [mm medidos al menos, minutos cubiertos, tmin, tmax, n]. */
export function resumenDiario(lecturas, dia) {
  const ini = Date.parse(`${dia}T00:00:00Z`) / 1000 + DESFASE_SIATA_S;
  const a = acumularRango(lecturas, ini, ini + 86400);
  const ts = lecturas.map((m) => m[2]).filter((v) => v !== null && v !== undefined);
  return [a.mm, Math.round(a.cobS / 60), ts.length ? Math.min(...ts) : null, ts.length ? Math.max(...ts) : null, lecturas.length];
}

/** Pasa los dias crudos mas viejos que la retencion a un resumen diario por anio y los borra. */
export function compactar(salida, ahoraMs, retencionDias) {
  const dir = join(salida, 'siata', 'muestras');
  const corte = diaCol(ahoraMs - retencionDias * 86400000);
  let compactados = 0;
  for (const f of listar(dir)) {
    const dia = f.replace('.json', '');
    if (dia >= corte) continue;
    const arch = leerJSON(join(dir, f), null);
    if (arch) {
      const ruta = join(salida, 'siata', 'diario', `${dia.slice(0, 4)}.json`);
      const d = leerJSON(ruta, { version: 1, columnas: ['mm_al_menos', 'min_cubiertos', 'tmin', 'tmax', 'n'], e: {} });
      for (const [c, ls] of Object.entries(arch.e)) (d.e[c] ??= {})[dia] ??= resumenDiario(ls, dia);
      escribirAtomico(ruta, JSON.stringify(d));
    }
    rmSync(join(dir, f), { force: true });
    compactados += 1;
  }
  return compactados;
}

/** Quita el mes mas viejo de un resumen anual; si queda vacio, borra el archivo. */
function recortarDiario(ruta) {
  const d = leerJSON(ruta, null);
  const dias = Object.values(d?.e ?? {}).flatMap((x) => Object.keys(x)).sort();
  const mes = dias[0]?.slice(0, 7);
  for (const c of Object.keys(d?.e ?? {})) {
    for (const k of Object.keys(d.e[c])) if (k.startsWith(mes)) delete d.e[c][k];
    if (Object.keys(d.e[c]).length === 0) delete d.e[c];
  }
  if (!mes || Object.keys(d.e).length === 0) rmSync(ruta, { force: true });
  else escribirAtomico(ruta, JSON.stringify(d));
}

/**
 * Si la carpeta pasa el tope, borra lo mas viejo en este orden: resumenes diarios de SIATA
 * (mes por mes), archivos mensuales de IDEAM y por ultimo dias crudos. Nunca borra lo demas
 * (reciente.json, estado.json, catalogo, modelo). Si eso solo ya pasa el tope, no borra
 * nada, porque perderia la historia sin lograr caber, y lo dice en "excedido".
 */
export function aplicarTope(salida, topeBytes) {
  const borrados = [];
  const candidatos = () => [
    ...listar(join(salida, 'siata', 'diario')).map((f) => join(salida, 'siata', 'diario', f)),
    ...listar(join(salida, 'ideam')).map((f) => join(salida, 'ideam', f)),
    ...listar(join(salida, 'siata', 'muestras')).map((f) => join(salida, 'siata', 'muestras', f)),
  ];
  const piso = tamanoDir(salida) - candidatos().reduce((s, f) => s + statSync(f).size, 0);
  while (piso <= topeBytes && tamanoDir(salida) > topeBytes) {
    const c = candidatos();
    if (c.length === 0) break;
    if (dirname(c[0]) === join(salida, 'siata', 'diario')) recortarDiario(c[0]);
    else rmSync(c[0], { force: true });
    borrados.push(c[0]);
  }
  return { borrados, bytes: tamanoDir(salida), excedido: tamanoDir(salida) > topeBytes };
}

// ---------------------------------------------------------------------------
// reciente.json: lo unico que baja el navegador
// ---------------------------------------------------------------------------

function cargarLecturas(salida, ahoraMs, dias) {
  const porEst = {};
  for (let i = 0; i <= dias; i += 1) {
    const arch = leerJSON(join(salida, 'siata', 'muestras', `${diaCol(ahoraMs - i * 86400000)}.json`), null);
    for (const [c, ls] of Object.entries(arch?.e ?? {})) porEst[c] = fusionarLecturas(porEst[c], ls);
  }
  return porEst;
}

/** Version corta de la senal para reciente.json: los textos los arma la pagina con nucleo.js. */
function resumirSenal(s) {
  return { nivel: s.nivel, incompleta: s.incompleta, reglas: Object.fromEntries(s.senales.map((x) => [x.id, x.nivel])), modeloSobreUmbral: s.modelo?.modeloSobreUmbral ?? null };
}

export function construirReciente(ctx, estados) {
  const { salida, ahoraMs } = ctx;
  const puntos = [];
  const cat = leerJSON(join(salida, 'siata', 'catalogo.json'), { e: {} }).e;
  // Con el interruptor apagado no se publica ninguna lectura de SIATA, aunque queden archivos.
  const lecturas = ctx.cfg.guardarSiata ? cargarLecturas(salida, ahoraMs, 15) : {};
  const modelo = leerJSON(join(salida, 'om', 'horas.json'), null);
  // Pronostico guardado en la ultima descarga del modelo, sin las horas que ya pasaron. Si el modelo lleva
  // horas caido quedan pocas: quien lo lea debe mirar fuentes.modelo.leidoMs y que no falten horas.
  const pronGuardado = ctx.pron ?? leerJSON(join(salida, 'om', 'pron.json'), null)?.pron ?? null;
  const horaActual = msAHoraCol(Math.floor(ahoraMs / 3600000) * 3600000);
  const futuras = (id) => (pronGuardado?.[id] ?? []).filter((x) => x.hora > horaActual);
  const modeloDe = (lat, lon) => {
    if (!modelo) return null;
    let mejor = null;
    let dMejor = Infinity;
    for (const [id, p] of Object.entries(modelo.pts)) {
      const d = (p.lat - lat) ** 2 + (p.lon - lon) ** 2;
      if (d < dMejor) {
        dMejor = d;
        mejor = id;
      }
    }
    return mejor ? { id: mejor, d3: acumuladoModelo(modelo.h[mejor] ?? {}, ahoraMs, 72), d15: acumuladoModelo(modelo.h[mejor] ?? {}, ahoraMs, 360) } : null;
  };
  let vigentes = 0;
  for (const [codigo, ls] of Object.entries(lecturas)) {
    const info = cat[codigo];
    if (!info) continue;
    const [nombre, lat, lon, mun, comuna] = info;
    const conLluvia = ls.filter((m) => m[1] !== null);
    const u = ls.at(-1);
    const ultimaLluvia = conLluvia.at(-1);
    const acum = acumulados(ls, ahoraMs);
    const m = modeloDe(lat, lon);
    const ultima = ultimaLluvia ? { t: ultimaLluvia[0], p10m: ultimaLluvia[1] } : null;
    const st = estadoDelDato(u?.[0] ?? null, ahoraMs);
    if (st.estado === 'vigente') vigentes += 1;
    puntos.push({
      id: `siata:${codigo}`, fuente: 'medida', nombre, lat, lon, mun, comuna,
      ultima: u ? { t: u[0], estado: st.estado, edadMin: st.edadMin, p10m: ultimaLluvia ? ultimaLluvia[1] : null, mmh: ultimaLluvia ? ritmoDeP10m(ultimaLluvia[1]) : null, temp: u[2], hum: u[3] } : null,
      acum,
      senal: resumirSenal(evaluarPunto({ ultima, acum, modelo: m, ahoraMs })),
    });
  }
  if (modelo) {
    for (const [id, p] of Object.entries(modelo.pts)) {
      const h = modelo.h[id] ?? {};
      const ac = { h1: acumuladoModelo(h, ahoraMs, 1), h6: acumuladoModelo(h, ahoraMs, 6), h24: acumuladoModelo(h, ahoraMs, 24), d3: acumuladoModelo(h, ahoraMs, 72), d7: acumuladoModelo(h, ahoraMs, 168), d15: acumuladoModelo(h, ahoraMs, 360) };
      puntos.push({
        id, fuente: 'modelo', estimada: true, nombre: p.nombre, lat: p.lat, lon: p.lon, mun: p.mun, celda: p.celda ?? null,
        acum: ac,
        pron: futuras(id),
        senal: resumirSenal(evaluarPunto({ ultima: null, acum: null, modelo: { d3: ac.d3, d15: ac.d15 }, ahoraMs })),
      });
    }
  }
  const total = estados.siata?.total ?? Object.keys(cat).length;
  const ideam = [];
  for (const f of listar(join(salida, 'ideam')).slice(-2)) {
    const a = leerJSON(join(salida, 'ideam', f), null);
    for (const [dia, filas] of Object.entries(a?.dias ?? {})) for (const [c, v] of Object.entries(filas)) ideam.push({ dia, codigo: c, nombre: a.e[c]?.[0], lat: a.e[c]?.[1], lon: a.e[c]?.[2], mm: v[0], n: v[1] });
  }
  return {
    version: 1,
    reglas: VERSION_REGLAS,
    generado: iso(ahoraMs),
    generadoMs: ahoraMs,
    aviso: 'Señales de lluvia con datos públicos; no son avisos oficiales. Línea 123 en emergencias.',
    fuentes: {
      siata: { guardar: ctx.cfg.guardarSiata, ...(ctx.cfg.guardarSiata ? { total, transmitenAhora: vigentes } : {}) },
      modelo: { nombre: 'Open-Meteo', licencia: 'CC BY 4.0', enlace: 'https://open-meteo.com/', estimada: true, leidoMs: modelo?.generadoMs ?? null },
      ideam: { licencia: 'CC BY-SA 4.0', ayer: calidadIdeam(ideam.filter((x) => x.dia === diaCol(ahoraMs - 86400000))) },
      // Solo va con los rayos encendidos: asi la pagina sabe si debe pedir rayos.json.
      ...(ctx.cfg.rayos ? { rayos: { fuente: 'NOAA GOES-19 GLM', archivo: 'rayos.json' } } : {}),
    },
    puntos,
  };
}

// ---------------------------------------------------------------------------
// Corrida
// ---------------------------------------------------------------------------

/**
 * Una corrida completa. Todo lo externo entra por parametros (fetch, reloj, carpeta), asi
 * las pruebas simulan semanas sin red.
 */
export async function ejecutar(opts) {
  const cfg = { ...DEFECTOS, ...(opts.cfg ?? {}) };
  const ahoraMs = opts.ahoraMs ?? Date.now();
  const salida = resolve(opts.salida);
  const liberar = tomarCandado(salida, ahoraMs);
  if (!liberar) return { ok: false, motivo: 'otra_corrida_activa' };
  try {
    mkdirSync(salida, { recursive: true });
    const ctx = {
      fetchFn: opts.fetchFn ?? globalThis.fetch, ahoraMs, salida, cfg,
      puntos: [...PUNTOS_MODELO],
      pron: null,
    };
    const previo = leerJSON(join(salida, 'estado.json'), {});
    const estados = { siata: { guardar: cfg.guardarSiata, ok: false, omitida: !cfg.guardarSiata }, modelo: { ok: false }, ideam: { ok: false } };
    const intentar = async (nombre, fn) => {
      try {
        estados[nombre] = await fn();
      } catch (e) {
        estados[nombre] = { ok: false, motivo: `error_interno:${e?.message ?? e}`.slice(0, 120) };
      }
    };
    // Los rayos van en paralelo con lo demas, con su propio tope de tiempo y sus archivos.
    const rayos = cfg.rayos ? intentar('rayos', () => recogerRayos({ fetchFn: ctx.fetchFn, ahoraMs, salida, cfg: opts.cfgRayos })) : null;
    if (cfg.guardarSiata) await intentar('siata', () => recogerSiata(ctx));
    const modeloDebe = !previo.modelo?.ultimoOkMs || ahoraMs - previo.modelo.ultimoOkMs >= cfg.omCadaMs || opts.forzarModelo;
    if (ctx.puntos.length && modeloDebe) await intentar('modelo', () => recogerModelo(ctx));
    else estados.modelo = { ok: true, omitida: ctx.puntos.length ? 'aun_vigente' : 'sin_puntos', ultimoOkMs: previo.modelo?.ultimoOkMs ?? null };
    if (estados.modelo.ok && !estados.modelo.omitida) estados.modelo.ultimoOkMs = ahoraMs;
    else if (!estados.modelo.ok) estados.modelo.ultimoOkMs = previo.modelo?.ultimoOkMs ?? null;
    await intentar('ideam', () => recogerIdeam(ctx));

    try {
      await rayos;
      const compactados = compactar(salida, ahoraMs, cfg.retencionDias);
      const reciente = construirReciente(ctx, estados);
      escribirAtomico(join(salida, 'reciente.json'), JSON.stringify(reciente));
      const topes = aplicarTope(salida, cfg.topeBytes);
      const estado = {
        version: 1, ultimaCorrida: iso(ahoraMs), reglas: VERSION_REGLAS, compactados, tope: { bytes: topes.bytes, max: cfg.topeBytes, borrados: topes.borrados.length, excedido: topes.excedido },
        siata: estados.siata, modelo: estados.modelo, ideam: estados.ideam, ...(estados.rayos ? { rayos: estados.rayos } : {}),
      };
      escribirAtomico(join(salida, 'estado.json'), JSON.stringify(estado));
      return { ok: true, estado, puntos: reciente.puntos.length };
    } catch (e) {
      // Una falla al armar lo de lluvia no se lleva los rayos ya escritos (y al reves lo cubre intentar).
      await rayos;
      if (!estados.rayos?.ok) throw e;
      return { ok: true, errorResto: String(e?.message ?? e).slice(0, 200), estado: { siata: estados.siata, modelo: estados.modelo, ideam: estados.ideam, rayos: estados.rayos }, puntos: 0 };
    }
  } finally {
    liberar();
  }
}

// ---------------------------------------------------------------------------
// Linea de comandos
// ---------------------------------------------------------------------------

/**
 * Qué se le avisa a GitHub Actions. codigo 3 = se publica lo que haya, pero la corrida queda en rojo: el modelo y los
 * rayos fallaron a la vez, y sin eso la página se queda sin nada del recolector. Antes terminaba en verde y nadie se enteraba.
 */
export function avisos(estado) {
  const caidas = Object.entries(estado).filter(([, e]) => e && e.ok === false && !e.omitida).map(([nombre, e]) => ({ nombre, motivo: e.motivo ?? 'sin motivo' }));
  const cayo = (nombre) => caidas.some((c) => c.nombre === nombre);
  return { caidas, codigo: cayo('modelo') && (cayo('rayos') || !estado.rayos) ? 3 : 0 };
}

function leerArgs(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i += 1) if (argv[i].startsWith('--')) a[argv[i].slice(2)] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'si';
  return a;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = leerArgs(process.argv.slice(2));
  if (!a.salida) {
    console.error('Falta --salida <carpeta>.');
    process.exit(2);
  }
  const guardarSiata = (a.siata ?? process.env.SIATA_GUARDAR ?? 'no').toLowerCase() === 'si';
  const conRayos = (a.rayos ?? process.env.RAYOS ?? 'si').toLowerCase() !== 'no';
  const cfg = { guardarSiata, rayos: conRayos, ...(a['tope-mb'] ? { topeBytes: Number(a['tope-mb']) * 1024 * 1024 } : {}), ...(a.espera ? { esperaMs: Number(a.espera) } : {}) };
  const r = await ejecutar({ salida: a.salida, cfg, forzarModelo: a['forzar-modelo'] === 'si' });
  if (r.errorResto) console.log(`::warning::fallo el armado de lluvia y solo se actualizaron los rayos: ${r.errorResto}`);
  console.log(JSON.stringify(r.ok ? { ok: true, puntos: r.puntos, siata: r.estado.siata, modelo: r.estado.modelo, ideam: r.estado.ideam, rayos: r.estado.rayos, tope: r.estado.tope } : r));
  // Con otra corrida en marcha no hay estado: no es una falla de las fuentes.
  const { caidas, codigo } = avisos(r.ok ? { siata: r.estado.siata, modelo: r.estado.modelo, ideam: r.estado.ideam, rayos: r.estado.rayos } : {});
  for (const c of caidas) console.log(`::warning::no se pudo leer ${c.nombre}: ${c.motivo}`);
  if (codigo) console.log('::error::fallaron el modelo y los rayos en la misma corrida. Se publica lo que haya.');
  process.exit(codigo);
}
