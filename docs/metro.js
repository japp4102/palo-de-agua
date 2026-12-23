// Dónde va cada tren, tranvía, cabina y bus del sistema Metro según el horario programado. No es la posición en vivo:
// el Metro no publica una, y la página lo dice. Datos: geo/metro.json (lo arma geo/metro_datos.py).
const DIA = 86400;
const BOGOTA = -5 * 3600; // Colombia no cambia de hora

// --- calendario ---
const guardados = new Map();
const sumar = (d, n) => new Date(d.getTime() + n * 864e5);
const clave = (d) => d.toISOString().slice(0, 10);
/** Festivos de Colombia (Ley 51 de 1983, y Ley 2578 de 2026 para el 9 de julio). */
export function festivos(anio) {
  if (guardados.has(anio)) return guardados.get(anio);
  const f = (m, d) => new Date(Date.UTC(anio, m - 1, d));
  const lunes = (d) => sumar(d, (8 - d.getUTCDay()) % 7);
  const a = anio % 19; const b = Math.floor(anio / 100); const c = anio % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  const p = f(Math.floor(n / 31), (n % 31) + 1);
  const s = new Set([f(1, 1), f(5, 1), f(7, 20), f(8, 7), f(12, 8), f(12, 25), sumar(p, -3), sumar(p, -2), sumar(p, 43), sumar(p, 64), sumar(p, 71),
    ...[[1, 6], [3, 19], [6, 29], [8, 15], [10, 12], [11, 1], [11, 11], ...(anio >= 2026 ? [[7, 9]] : [])].map(([m, d]) => lunes(f(m, d)))].map(clave));
  guardados.set(anio, s);
  return s;
}
/** 0 de lunes a viernes, 1 sábado, 2 domingo o festivo. d: fecha a medianoche UTC. */
const servicio = (d) => (d.getUTCDay() === 0 || festivos(d.getUTCFullYear()).has(clave(d)) ? 2 : d.getUTCDay() === 6 ? 1 : 0);
/** Días en que el Metro suele cambiar el horario. El archivo de 2025 no trae esos cambios. */
export const horarioEspecial = (ms) => ['12-24', '12-25', '12-31', '01-01'].includes(new Date(ms + BOGOTA * 1000).toISOString().slice(5, 10));
/** El Cable Arví (línea L) cierra los martes por mantenimiento y el archivo no lo marca. Un martes festivo se deja como está: no se pudo confirmar. */
const ARVI = 'L';
const mantenimiento = (d) => d.getUTCDay() === 2 && servicio(d) === 0;
/** Es un día en que el Cable Arví suele cerrar. */
export const cierraArvi = (ms) => mantenimiento(new Date(Math.floor((ms / 1000 + BOGOTA) / DIA) * 864e5));
/** Días de servicio que pueden tener vehículos en ruta a esa hora: el de hoy y, después de medianoche, el de ayer. */
function dias(ms) {
  const s = ms / 1000 + BOGOTA;
  const hoy = Math.floor(s / DIA);
  return [0, 1].map((atras) => ({ tipo: servicio(new Date((hoy - atras) * 864e5)), sinArvi: mantenimiento(new Date((hoy - atras) * 864e5)), t: s - (hoy - atras) * DIA, base: ((hoy - atras) * DIA - BOGOTA) * 1000 }));
}

/** Media calzada dibujada en metros según el código de calle de un tramo de bus. Sin calle (0) se dibuja una local. */
export const mediaCalzada = (codigo) => [3.2, 5, 7.5][codigo ? (codigo - 1) % 3 : 0];
/** Medio ancho del bus en metros y lo más que crece de lejos: así cabe en la calzada más angosta. */
export const BUS = Object.freeze({ medio: 1.275, escala: 2.2 });
/**
 * Metros a la derecha del eje por donde va un bus agrandado s veces: por el centro en un solo sentido (códigos 1 a 3);
 * en doble sentido (4 a 6) o sin calle, a la derecha sin salirse de la calzada.
 */
export const carril = (codigo, s) => (codigo >= 1 && codigo <= 3 ? 0 : Math.max(0, Math.min(1.95 * s, mediaCalzada(codigo) - BUS.medio * s)));

/** Primer índice con v[i] > x. */
const despues = (v, x) => { let a = 0; let b = v.length; while (a < b) { const m = (a + b) >> 1; if (v[m] <= x) a = m + 1; else b = m; } return a; };
/** Avance entre dos paradas: arranca y frena suave en los trenes; los cables van parejos. */
const avance = (u, suave) => (suave ? u - (Math.sin(2 * Math.PI * u) / (2 * Math.PI)) * 0.55 : u);

export function crearMetro(d) {
  const lineas = d.lineas.map(([id, nombre, modo, color]) => ({ id, nombre, modo, color: `#${color}` }));
  const estaciones = d.estaciones.map(([nombre, lat, lon]) => ({ nombre, lat, lon, lineas: new Set() }));
  const trazos = d.trazos.map((plano, k) => {
    // Solo los buses traen con qué calle va cada tramo: pares código, cuántos tramos seguidos.
    const calles = (d.calzada?.[k] ?? []).flatMap((c, i, r) => (i % 2 ? [] : Array(r[i + 1]).fill(c)));
    const p = [];
    let lat = 0; let lon = 0; let m = 0;
    for (let i = 0; i < plano.length; i += 2) {
      lat += plano[i]; lon += plano[i + 1];
      const q = { lat: lat / 1e5, lon: lon / 1e5, calle: calles[i / 2] ?? 0 };
      const a = p.at(-1);
      if (a) m += Math.hypot((q.lat - a.lat) * 111200, (q.lon - a.lon) * 110600);
      p.push({ ...q, m });
    }
    return p;
  });
  // Rasante calculada de trenes y tranvía (geo/rasante.py): decímetros cada d.rasante.paso metros, por diferencias.
  // Hay una por malla del relieve (alta, media y liviana), para que en ninguna calidad la vía quede bajo el suelo.
  const perfiles = (d.rasante?.dm ?? []).map((malla) => malla.map((v) => { let z = 0; return v.map((x) => (z += x) / 10); }));
  let ya = [0, 0, 0];
  const suma = (v, i) => (ya = ya.map((x, k) => x + v[i + k]));
  /** Columnas del viaducto: {linea, lat, lon, m}, con m en metros sobre el trazo de ida de su línea. */
  const pilas = (d.pilas ?? []).flatMap((v, linea) => {
    ya = [0, 0, 0];
    return Array.from({ length: v.length / 3 }, (_, i) => { const [lat, lon, m] = suma(v, i * 3); return { linea, lat: lat / 1e5, lon: lon / 1e5, m }; });
  });
  const viajes = d.viajes.map(([l, trazo, tipo, paradas, metros, llega, parada, rle]) => {
    paradas.forEach((e) => estaciones[e].lineas.add(l));
    return { l, trazo, tipo, paradas, metros, llega, parada, dura: llega.at(-1), rle, sale: null };
  });
  // Dos estaciones con el mismo nombre solo son un sitio si quedan a menos de 200 m: Prado de la línea A y Prado del Metroplús están a 760.
  const sitios = [];
  estaciones.forEach((e, i) => {
    let s = sitios.find((q) => q.nombre === e.nombre && Math.hypot((q.lat - e.lat) * 111200, (q.lon - e.lon) * 110600) < 200);
    if (!s) sitios.push(s = { nombre: e.nombre, lat: e.lat, lon: e.lon, indices: [], lineas: new Set() });
    s.indices.push(i);
    e.lineas.forEach((l) => s.lineas.add(l));
    e.sitio = s;
  });
  for (const s of sitios) {
    const repetido = sitios.some((q) => q !== s && q.nombre === s.nombre);
    s.rotulo = repetido ? `${s.nombre} (${[...s.lineas].map((l) => lineas[l].nombre).join(', ')})` : s.nombre;
  }
  // Hasta dónde llega cada trazo: un recorrido que termina antes es parcial.
  const fin = new Map();
  for (const v of viajes) fin.set(v.trazo, Math.max(fin.get(v.trazo) ?? 0, v.metros.at(-1)));
  const cerrada = (v, sinArvi) => sinArvi && lineas[v.l].id === ARVI;
  const salidas = (v) => {
    if (!v.sale) {
      const s = [v.rle[0]];
      for (let i = 1; i < v.rle.length; i += 2) for (let k = 0; k < v.rle[i + 1]; k += 1) s.push(s.at(-1) + v.rle[i]);
      v.sale = Int32Array.from(s);
    }
    return v.sale;
  };

  return {
    lineas, estaciones, trazos, sitios, pilas,
    /** Cota calculada del tablero a m metros del trazo, en metros sobre el mar, para la malla 1, 2 o 3; null en cables y buses. */
    altura(trazo, m, malla = 1) {
      const z = perfiles[malla - 1]?.[trazo];
      if (!z) return null;
      const paso = d.rasante.paso; const fin = trazos[trazo].at(-1).m;
      const i = Math.max(0, Math.min(z.length - 2, Math.floor(m / paso)));
      const largo = i === z.length - 2 ? fin - i * paso : paso;
      return z[i] + (z[i + 1] - z[i]) * Math.max(0, Math.min(1, (m - i * paso) / Math.max(1e-6, largo)));
    },
    vigencia: d.vigencia,
    /** Vehículos en ruta: [{l, trazo, m, hacia, clave}], m = metros recorridos sobre el trazo. */
    vehiculos(ms) {
      const r = [];
      for (const { tipo, t, sinArvi } of dias(ms)) {
        for (const [n, v] of viajes.entries()) {
          if (v.tipo !== tipo || cerrada(v, sinArvi)) continue;
          const s = salidas(v);
          for (let i = despues(s, t - v.dura); i < s.length && s[i] <= t; i += 1) {
            const q = t - s[i];
            const k = Math.min(despues(v.llega, q) - 1, v.llega.length - 2);
            const parte = v.llega[k] + (k ? v.parada : 0);
            const u = Math.max(0, Math.min(1, (q - parte) / Math.max(1, v.llega[k + 1] - parte)));
            r.push({ l: v.l, trazo: v.trazo, m: v.metros[k] + (v.metros[k + 1] - v.metros[k]) * avance(u, lineas[v.l].modo !== 'cable'), hacia: v.paradas.at(-1), clave: `${n}-${tipo}-${s[i]}` });
          }
        }
      }
      return r;
    },
    /**
     * Próximas salidas programadas de una estación (un sitio de `sitios` o un nombre): una por línea y sentido, y si esa
     * es un recorrido parcial, también la siguiente que llega al final de la línea.
     * [{l, hacia, seg, ms, cabecera, parcial}] en orden. cabecera: sale de ahí, así que la hora es la del archivo; en las demás es calculada. Busca hasta 24 horas adelante.
     */
    proximos(donde, ms, soloLineas = null) {
      const es = typeof donde === 'string' ? (e) => estaciones[e].nombre === donde : (e) => donde.indices.includes(e);
      const mejor = new Map();
      const completos = new Map();
      for (let salto = -1; salto <= 1; salto += 1) {
        const [{ tipo, t, base, sinArvi }] = dias(ms + salto * 864e5);
        for (const v of viajes) {
          if (v.tipo !== tipo || cerrada(v, sinArvi) || (soloLineas && !soloLineas.includes(v.l))) continue;
          const k = v.paradas.findIndex((e, i) => i < v.paradas.length - 1 && es(e));
          if (k < 0) continue;
          const pasa = v.llega[k] + (k ? v.parada : 0);
          const s = salidas(v);
          const i = despues(s, t - salto * DIA - pasa - 1);
          if (i >= s.length) continue;
          const cuando = base + (s[i] + pasa) * 1000;
          const id = `${v.l}-${v.trazo}`;
          if (cuando < ms - 1000 || cuando - ms >= 864e5) continue;
          const parcial = v.metros.at(-1) < fin.get(v.trazo) - 300;
          const sale = { l: v.l, hacia: estaciones[v.paradas.at(-1)].nombre, seg: Math.max(0, Math.round((cuando - ms) / 1000)), ms: cuando, cabecera: k === 0, parcial };
          for (const m of parcial ? [mejor] : [mejor, completos]) if (!m.has(id) || cuando < m.get(id).ms) m.set(id, sale);
        }
      }
      return [...new Set([...mejor.values(), ...[...mejor].filter(([, s]) => s.parcial).map(([id]) => completos.get(id)).filter(Boolean)])].sort((a, b) => a.ms - b.ms);
    },
    /** Punto del trazo a m metros: {lat, lon, i, u}. */
    en(trazo, m) {
      const p = trazos[trazo];
      let a = 0; let b = p.length - 1;
      while (b - a > 1) { const c = (a + b) >> 1; if (p[c].m <= m) a = c; else b = c; }
      const u = Math.max(0, Math.min(1, (m - p[a].m) / Math.max(1e-6, p[b].m - p[a].m)));
      return { lat: p[a].lat + (p[b].lat - p[a].lat) * u, lon: p[a].lon + (p[b].lon - p[a].lon) * u, i: a, u };
    },
  };
}
