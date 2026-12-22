// Rayos de la ultima hora alrededor del Valle de Aburra, desde el GLM de GOES-19
// (producto L2 LCFA, cubo publico noaa-goes19 en AWS). Cada archivo trae 20 segundos de
// destellos de todo el disco; aqui se guardan solo los de la caja del valle mas 60 km.
//
// En cada corrida se bajan solo los archivos de la ultima hora que no se habian leido. Lo
// leido queda en rayos_estado.json (junto a rayos.json, en la rama de datos).
// Un archivo que no baja o no se entiende se cuenta como fallido y se reintenta en la
// corrida siguiente: nunca se rellena. Si no se puede listar el cubo, no se toca el
// rayos.json anterior (su hora dice que es viejo).
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { leerGLM } from './hdf5.mjs';

export const BASE_GLM = 'https://noaa-goes19.s3.amazonaws.com/';
export const FUENTE = 'NOAA GOES-19 GLM L2 LCFA';
/** Caja del valle (lon -75.75 a -75.20, lat 5.99 a 6.52) mas 60 km por cada lado. */
export const CAJA_RAYOS = Object.freeze({ lonMin: -76.3, lonMax: -74.65, latMin: 5.44, latMax: 7.07 });
/** Extremos fijos, en julios, para la energia relativa (escala logaritmica). Son el rango valido del producto. */
export const ENERGIA_J = Object.freeze({ min: 3e-16, max: 6.6e-11 });

export const DEFECTOS_RAYOS = Object.freeze({
  ventanaMs: 3600000,
  concurrencia: 8,
  intentos: 3,
  timeoutMs: 20000,
  // Tope de toda la parte de rayos; el trabajo de GitHub tiene 10 minutos para todo.
  topeMs: 150000,
  esperaReintentoMs: 1000,
  maxBytes: 5 * 1024 * 1024,
});

const CLAVE = /^GLM-L2-LCFA\/\d{4}\/\d{3}\/\d{2}\/OR_GLM-L2-LCFA_G19_s(\d{14})_e\d{14}_c\d{14}\.nc$/;
const DURACION_MS = 20000;

export function energiaRelativa(j) {
  if (!(j > 0)) return 0;
  const v = Math.log(j / ENERGIA_J.min) / Math.log(ENERGIA_J.max / ENERGIA_J.min);
  return Math.round(Math.min(1, Math.max(0, v)) * 100) / 100;
}

/** Inicio de la ventana del archivo segun su nombre (AAAA DDD hh mm ss d), en ms Unix. */
export function inicioDeClave(clave) {
  const m = CLAVE.exec(clave);
  if (!m) return null;
  const s = m[1];
  return Date.UTC(+s.slice(0, 4), 0, +s.slice(4, 7), +s.slice(7, 9), +s.slice(9, 11), +s.slice(11, 13), +s.slice(13) * 100);
}

/** Carpetas por hora UTC (AAAA/DDD/HH) que cubren de desdeMs a hastaMs, con cambio de dia y de anio. */
export function prefijos(desdeMs, hastaMs) {
  const sal = [];
  for (let h = Math.floor(desdeMs / 3600000) * 3600000; h <= hastaMs; h += 3600000) {
    const d = new Date(h);
    const doy = Math.floor((h - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000) + 1;
    sal.push(`GLM-L2-LCFA/${d.getUTCFullYear()}/${String(doy).padStart(3, '0')}/${String(d.getUTCHours()).padStart(2, '0')}/`);
  }
  return sal;
}

const dormir = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

/** GET con reintentos y tope de tiempo. Devuelve { ok, bytes } o { ok: false, motivo }. */
async function bajar(ctx, url) {
  let motivo = 'sin_tiempo';
  for (let i = 0; i < ctx.cfg.intentos; i += 1) {
    const quedan = ctx.finMs - Date.now();
    if (quedan <= 0) break;
    try {
      const res = await ctx.fetchFn(url, { signal: AbortSignal.timeout(Math.min(ctx.cfg.timeoutMs, quedan)) });
      if (res.ok) {
        const bytes = Buffer.from(await res.arrayBuffer());
        ctx.bajados += bytes.length;
        if (bytes.length > ctx.cfg.maxBytes) return { ok: false, motivo: 'archivo_demasiado_grande' };
        return { ok: true, bytes };
      }
      motivo = `http_${res.status}`;
      if (res.status === 404 || res.status === 403) break;
    } catch (e) {
      motivo = e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'tiempo_agotado' : 'red';
    }
    if (i + 1 < ctx.cfg.intentos) await dormir(Math.min(ctx.cfg.esperaReintentoMs * (i + 1), Math.max(0, ctx.finMs - Date.now())));
  }
  return { ok: false, motivo };
}

async function listarPrefijo(ctx, prefijo) {
  const claves = [];
  let marca = '';
  for (let pagina = 0; pagina < 5; pagina += 1) {
    const r = await bajar(ctx, `${BASE_GLM}?list-type=2&prefix=${encodeURIComponent(prefijo)}${marca}`);
    if (!r.ok) return { ok: false, motivo: r.motivo };
    const xml = r.bytes.toString('utf8');
    if (!xml.includes('<ListBucketResult')) return { ok: false, motivo: 'listado_inesperado' };
    for (const m of xml.matchAll(/<Key>([^<]+)<\/Key>/g)) claves.push(m[1]);
    const sig = /<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(xml);
    if (!sig) return { ok: true, claves };
    marca = `&continuation-token=${encodeURIComponent(sig[1])}`;
  }
  return { ok: false, motivo: 'listado_sin_fin' };
}

function leerJSON(ruta) {
  try {
    return JSON.parse(readFileSync(ruta, 'utf8'));
  } catch {
    return null;
  }
}

function escribir(ruta, datos) {
  mkdirSync(dirname(ruta), { recursive: true });
  const tmp = `${ruta}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  writeFileSync(tmp, JSON.stringify(datos));
  renameSync(tmp, ruta);
}

const enCaja = (d, c) => d.lon >= c.lonMin && d.lon <= c.lonMax && d.lat >= c.latMin && d.lat <= c.latMax;
const r4 = (x) => Math.round(x * 1e4) / 1e4;

/**
 * Una corrida de rayos. Escribe salida/rayos.json y salida/rayos_estado.json.
 * ahoraMs fija la ventana; el tope de tiempo usa el reloj real.
 */
export async function recogerRayos({ fetchFn = globalThis.fetch, ahoraMs = Date.now(), salida, cfg = {} }) {
  const c = { ...DEFECTOS_RAYOS, ...cfg };
  const ctx = { fetchFn, cfg: c, finMs: Date.now() + c.topeMs, bajados: 0 };
  const t0 = Date.now();
  const desde = ahoraMs - c.ventanaMs;
  const estado = { ok: false, rechazos: {}, nuevos: 0, bytes: 0, ms: 0 };
  const cerrar = (extra) => ({ ...estado, ...extra, bytes: ctx.bajados, ms: Date.now() - t0 });
  const suma = (k) => {
    estado.rechazos[k] = (estado.rechazos[k] ?? 0) + 1;
  };

  const porInicio = new Map(); // un archivo por ventana de 20 s; si hay dos, el creado despues
  for (const p of prefijos(desde, ahoraMs)) {
    const l = await listarPrefijo(ctx, p);
    if (!l.ok) return cerrar({ motivo: `listado_${l.motivo}` });
    for (const k of l.claves.sort()) {
      const ini = inicioDeClave(k);
      if (ini === null) suma('clave_desconocida');
      else if (ini >= desde && ini <= ahoraMs) porInicio.set(ini, k);
    }
  }
  const claves = [...porInicio.values()].sort();

  const rutaEstado = join(salida, 'rayos_estado.json');
  const previo = leerJSON(rutaEstado);
  const sirve = previo?.version === 1 && JSON.stringify(previo.caja) === JSON.stringify(CAJA_RAYOS);
  const leidos = {};
  for (const k of claves) if (sirve && previo.archivos?.[k]) leidos[k] = previo.archivos[k];

  const pendientes = claves.filter((k) => !leidos[k]).reverse(); // lo mas nuevo primero
  let turno = 0;
  const obrero = async () => {
    while (turno < pendientes.length) {
      const k = pendientes[turno];
      turno += 1;
      const r = await bajar(ctx, BASE_GLM + k);
      if (!r.ok) {
        suma(r.motivo);
        continue;
      }
      try {
        const g = leerGLM(r.bytes);
        if (Math.abs(g.tMs - inicioDeClave(k)) > 2000) throw new Error('la hora del contenido no es la del nombre');
        const t = Math.floor(g.tMs / 1000);
        leidos[k] = {
          degradados: g.destellos.filter((d) => d.calidad !== 0 && enCaja(d, CAJA_RAYOS)).length,
          r: g.destellos.filter((d) => enCaja(d, CAJA_RAYOS)).map((d) => [r4(d.lon), r4(d.lat), t, energiaRelativa(d.energiaJ)]),
        };
        estado.nuevos += 1;
      } catch (e) {
        suma('archivo_ilegible');
        estado.detalle = String(e?.message ?? e).slice(0, 100);
      }
    }
  };
  await Promise.all(Array.from({ length: c.concurrencia }, obrero));

  const buenas = claves.filter((k) => leidos[k]);
  const inicios = buenas.map(inicioDeClave);
  const hastaMs = inicios.length ? Math.max(...inicios) + DURACION_MS : desde;
  const desdeMs = inicios.length ? Math.min(...inicios) : desde;
  const fallidos = claves.length - buenas.length;
  // Completa: nada fallido, sin huecos en el cubo (se toleran dos archivos) y al dia (5 min).
  const esperados = Math.floor((Math.min(hastaMs, ahoraMs) - desde) / DURACION_MS);
  const completa = fallidos === 0 && buenas.length >= esperados - 2 && ahoraMs - hastaMs <= 5 * 60000;
  const datos = {
    version: 1,
    generado: new Date(ahoraMs).toISOString(),
    desde: new Date(desdeMs).toISOString(),
    hasta: new Date(hastaMs).toISOString(),
    fuente: FUENTE,
    rayos: buenas.flatMap((k) => leidos[k].r).sort((a, b) => a[2] - b[2] || a[0] - b[0] || a[1] - b[1]),
    archivos_leidos: buenas.length,
    archivos_fallidos: fallidos,
    cobertura_completa: completa,
    calidad_degradada: buenas.reduce((s, k) => s + (leidos[k].degradados ?? 0), 0),
  };
  escribir(rutaEstado, { version: 1, caja: CAJA_RAYOS, archivos: leidos });
  escribir(join(salida, 'rayos.json'), datos);
  const ok = claves.length > 0 && buenas.length > 0;
  return cerrar({ ok, ...(ok ? {} : { motivo: claves.length ? 'ningun_archivo_leido' : 'sin_archivos_en_la_ultima_hora' }), leidos: buenas.length, fallidos, destellos: datos.rayos.length, completa });
}
