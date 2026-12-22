// Nucleo del tablero: logica pura, sin DOM, sin red y sin reloj propio.
// Lo importan la pagina (docs/app.js) y el recolector (recolector/recolectar.mjs),
// asi la misma regla corre en el celular y en GitHub Actions.
//
// Que NO hace: no emite avisos oficiales ni predice movimientos en masa. Calcula
// "senales de lluvia" a partir de umbrales publicados (ver UMBRALES) y dice
// cuando no alcanza la historia. Todo texto saliente pasa por la prueba que
// prohibe las palabras de seguridad absoluta (pruebas/nucleo.test.mjs).

export const VERSION_REGLAS = '2026-12-22.1';

// ---------------------------------------------------------------------------
// Constantes de tiempo y calidad
// ---------------------------------------------------------------------------

/** El campo "date" de SIATA cuenta la hora de Colombia como si fuera UTC. */
export const DESFASE_SIATA_S = 18000;
/** Ventana que se supone mide p10m (diez minutos hasta "date"). NO verificada. */
export const VENTANA_P10M_S = 600;
/** Una fecha mas de 10 min adelante de la hora real o de Last-Modified se rechaza. */
export const MARGEN_FUTURO_S = 600;
/** Una lectura con mas de 2 h al momento de recogerla no se guarda como medicion. */
export const EDAD_MAX_GUARDAR_S = 2 * 3600;
/** Hasta esta edad una lectura cuenta como actual. */
export const EDAD_VIGENTE_MIN = 30;
/** Mas viejo que esto: la estacion se considera sin transmitir. */
export const EDAD_SIN_TRANSMITIR_MIN = 24 * 60;
/**
 * Cobertura minima de una ventana para que una senal use el acumulado.
 * Con una lectura cada 15 min y p10m de 10 min, lo maximo posible es 0,667.
 */
export const COBERTURA_MIN = 0.5;

export const LIMITES_VALIDOS = Object.freeze({
  temp: [-5, 45], // grados C
  hum: [0, 100], // %
  pres: [600, 1100], // hPa; 0 es dato invalido
  p10m: [0, 50], // mm en 10 min; mas de 50 (300 mm/h) se trata como imposible
});

// ---------------------------------------------------------------------------
// Umbrales publicados (dato, no codigo). Cada uno lleva cita y limites.
// ---------------------------------------------------------------------------

export const UMBRALES = Object.freeze({
  antecedente: {
    id: 'antecedente',
    cita:
      'Aristizábal, E.; Gamboa, M. F.; Leoz, F. J. (2010). Sistema de alerta temprana por movimientos en masa inducidos por lluvia para el valle de Aburrá, Colombia. Revista EIA 13, 155-169. Curva de Moreno et al. (2006).',
    url: 'https://dialnet.unirioja.es/descarga/articulo/3274762.pdf',
    // [lluvia de 15 dias en mm, lluvia de 3 dias en mm que marca la curva]
    curva: [
      [0, 73],
      [50, 49],
      [100, 25],
      [150, 0],
    ],
    d15Atencion: 70, // region C: 15 dias entre 70 y 150 mm (20 % de los eventos)
    d15Alta: 150, // region D: 15 dias de 150 mm o mas (55 % de los eventos del estudio)
    verificada: false,
    limites: [
      'La tabla de la curva se extrajo con un conversor y no se cotejó contra la figura original.',
      'Otro estudio (Echeverri y Valencia, 2004, citado en Aristizábal et al. 2011) da 110 mm de antecedente de 15 días; el artículo de 2010 da 120 mm.',
      'Es una curva para todo Antioquia (405 eventos, 1929 a 1999), no para el valle: los autores piden umbrales locales.',
      'El 25 % de los eventos del estudio ocurrió con poca lluvia acumulada, así que quedar por debajo no descarta uno. Tampoco hay una tasa de falsas señales publicada.',
      'No queda claro si los 15 días incluyen los 3.',
    ],
    limitesEn: [
      'The curve table was extracted with a converter and was not checked against the original figure.',
      'Another study (Echeverri and Valencia, 2004, cited in Aristizábal et al. 2011) gives 110 mm of 15-day antecedent rain; the 2010 paper gives 120 mm.',
      'It is a curve for all of Antioquia (405 events, 1929 to 1999), not for the valley: the authors call for local thresholds.',
      '25% of the events in the study happened with little accumulated rain, so being below does not rule one out. No false signal rate was published either.',
      'It is unclear whether the 15 days include the 3.',
    ],
  },
  intensidad_omm: {
    id: 'intensidad_omm',
    cita:
      'OMM, Guía de instrumentos y métodos de observación (WMO-No. 8), edición preliminar 2018, cap. 14, anexo sobre intensidad ligera, moderada y fuerte.',
    url: 'https://old.wmo.int/extranet/pages/prog/www/IMOP/publications/CIMO-Guide/Prelim_2018_ed/8_I_14_en_MR_clean.pdf',
    // limites superiores en mm/h: debil < 2,5; moderada < 10; fuerte < 50; violenta desde 50
    cortes: [2.5, 10, 50],
    verificada: true,
    limites: [
      'La OMM mide la intensidad en periodos de 3 minutos; aquí se estima desde una lectura de 10 minutos por 6.',
      'Es una edición preliminar; la definitiva no se revisó.',
    ],
    limitesEn: [
      'WMO measures intensity over 3-minute periods; here it is estimated from a 10-minute reading times 6.',
      'It is a preliminary edition; the final one was not reviewed.',
    ],
  },
  intensidad_ideam: {
    id: 'intensidad_ideam',
    cita:
      'Clasificación tipo IDEAM según Ramírez-Carabalí, Sarmiento-Herrera y García-López (2024), Revista Cenicafé 75(1), e75103, que cita a IDEAM (s. f.).',
    url: 'https://doi.org/10.38141/10778/75103',
    cortes: [10, 20, 40, 60],
    verificada: false,
    limites: ['Solo se encontró por fuente secundaria; el documento del IDEAM no se pudo leer.'],
    limitesEn: [
      'Only found through a secondary source; the IDEAM document could not be read.',
    ],
  },
});

export const NIVELES = Object.freeze(['falta_historia', 'sin_senal', 'atencion', 'alta']);

// ---------------------------------------------------------------------------
// Lectura defensiva de respuestas
// ---------------------------------------------------------------------------

/** Convierte un texto en numero; -999 y cualquier valor menor a -990 es "sin dato". */
export function numero(v) {
  if (v === null || v === undefined) return null;
  const n = typeof v === 'number' ? v : Number.parseFloat(String(v).trim());
  if (!Number.isFinite(n) || n <= -990) return null;
  return n;
}

/**
 * Parsea JSON sin lanzar. Detecta HTML servido con 200 (paginas de error, mantenimiento).
 * @returns {{ok:true,datos:any}|{ok:false,motivo:string}}
 */
export function parsearJSON(texto, tipoContenido = '') {
  if (typeof texto !== 'string' || texto.trim() === '') return { ok: false, motivo: 'vacio' };
  const ini = texto.trimStart();
  if (/html/i.test(tipoContenido) || /^<(!doctype|html|\?xml|head|body)/i.test(ini) || ini[0] === '<') {
    return { ok: false, motivo: 'html' };
  }
  try {
    const datos = JSON.parse(texto);
    if (datos === null || typeof datos !== 'object') return { ok: false, motivo: 'no_objeto' };
    return { ok: true, datos };
  } catch {
    return { ok: false, motivo: 'json_invalido' };
  }
}

/**
 * Fija el instante real (segundos UTC) de una lectura de SIATA.
 * Regla: real = date + 18000. Si eso queda en el futuro y el valor crudo no, la fuente
 * ya corrigio su hora y se usa el crudo. Se compara con Last-Modified cuando existe.
 */
export function instanteSiata(dateCrudo, ahoraMs, lastModifiedMs = null) {
  const raw = Number.parseFloat(String(dateCrudo ?? '').trim());
  if (!Number.isFinite(raw) || raw <= 0) return { ok: false, motivo: 'fecha_invalida' };
  const ahora = ahoraMs / 1000;
  const tope = lastModifiedMs == null ? ahora + MARGEN_FUTURO_S : Math.min(ahora, lastModifiedMs / 1000) + MARGEN_FUTURO_S;
  let t = raw + DESFASE_SIATA_S;
  let corregidaPorFuente = false;
  if (t > tope) {
    if (raw <= tope) {
      t = raw;
      corregidaPorFuente = true;
    } else {
      return { ok: false, motivo: 'fecha_futura' };
    }
  }
  return { ok: true, t: Math.round(t), corregidaPorFuente };
}

/**
 * Convierte el archivo de una estacion en una muestra limpia.
 * Los filtros de calidad son filtros, no senales: dejan un campo en null y cuentan el motivo.
 * @returns {{ok:boolean, muestra?:{t:number,p10m:number|null,temp:number|null,hum:number|null}, rechazos:string[]}}
 */
export function leerMuestraSiata(obj, { ahoraMs, lastModifiedMs = null } = {}) {
  const rechazos = [];
  if (!obj || typeof obj !== 'object') return { ok: false, rechazos: ['no_objeto'] };
  const f = instanteSiata(obj.date, ahoraMs, lastModifiedMs);
  if (!f.ok) return { ok: false, rechazos: [f.motivo] };
  if (f.corregidaPorFuente) rechazos.push('hora_ya_corregida_por_fuente');
  const edad = ahoraMs / 1000 - f.t;
  if (edad > EDAD_MAX_GUARDAR_S) return { ok: false, rechazos: [...rechazos, 'fecha_vieja'] };

  const dentro = (v, [a, b]) => v !== null && v >= a && v <= b;
  let p10m = numero(obj.p10m);
  if (p10m !== null && !dentro(p10m, LIMITES_VALIDOS.p10m)) {
    rechazos.push(p10m < 0 ? 'lluvia_negativa' : 'lluvia_imposible');
    p10m = null;
  }
  let temp = numero(obj.t);
  if (temp !== null && !dentro(temp, LIMITES_VALIDOS.temp)) {
    rechazos.push('temp_fuera_de_rango');
    temp = null;
  }
  let hum = numero(obj.h);
  if (hum !== null && !dentro(hum, LIMITES_VALIDOS.hum)) {
    rechazos.push('hum_fuera_de_rango');
    hum = null;
  }
  const pres = numero(obj.p);
  if (pres !== null && !dentro(pres, LIMITES_VALIDOS.pres)) rechazos.push('presion_invalida');
  return { ok: true, muestra: { t: f.t, p10m, temp, hum }, rechazos };
}

// ---------------------------------------------------------------------------
// Acumulados desde lecturas de p10m (siempre un minimo, con su cobertura)
// ---------------------------------------------------------------------------

/**
 * Suma la lluvia medida en [desdeS, hastaS] sin interpolar entre huecos.
 * Cada lectura cubre los 10 min anteriores a su hora. Si dos lecturas se solapan,
 * la segunda aporta solo la parte nueva, proporcional (se asume lluvia pareja
 * dentro de la ventana de 10 min). El resultado es "al menos mm" y cobS son los
 * segundos realmente cubiertos.
 * @param {Array<[number, number|null]>|Array<{t:number,p10m:number|null}>} muestras
 */
export function acumularRango(muestras, desdeS, hastaS) {
  const lista = muestras
    .map((m) => (Array.isArray(m) ? { t: m[0], p10m: m[1] } : m))
    .filter((m) => m.p10m !== null && m.p10m !== undefined && Number.isFinite(m.t) && m.t <= hastaS)
    .sort((a, b) => a.t - b.t);
  let mm = 0;
  let cobS = 0;
  let n = 0;
  let finPrevio = -Infinity;
  let ultimaT = null;
  for (const m of lista) {
    const ini = m.t - VENTANA_P10M_S;
    const efectivo = Math.max(ini, finPrevio, desdeS);
    if (m.t <= efectivo) {
      finPrevio = Math.max(finPrevio, m.t);
      continue;
    }
    const frac = (m.t - efectivo) / VENTANA_P10M_S;
    mm += m.p10m * frac;
    cobS += m.t - efectivo;
    n += 1;
    ultimaT = m.t;
    finPrevio = m.t;
  }
  const largo = Math.max(1, hastaS - desdeS);
  return {
    mm: Math.round(mm * 100) / 100,
    cobS: Math.round(cobS),
    cobertura: Math.round(Math.min(1, cobS / largo) * 1000) / 1000,
    n,
    ultimaT,
  };
}

export const VENTANAS = Object.freeze({
  h1: 3600,
  h6: 6 * 3600,
  h24: 24 * 3600,
  d3: 3 * 86400,
  d7: 7 * 86400,
  d15: 15 * 86400,
});

/** Acumulados de 1, 6, 24 h y 3, 7, 15 dias terminados en ahoraMs. */
export function acumulados(muestras, ahoraMs) {
  const fin = ahoraMs / 1000;
  const salida = {};
  for (const [k, s] of Object.entries(VENTANAS)) salida[k] = { ...acumularRango(muestras, fin - s, fin), hastaMs: ahoraMs };
  return salida;
}

// ---------------------------------------------------------------------------
// Open-Meteo: lluvia horaria estimada por modelo (nunca dispara senales)
// ---------------------------------------------------------------------------

/** "2026-12-21T19:00" (hora de Colombia) -> milisegundos UTC. */
export function horaColAMs(texto) {
  const ms = Date.parse(String(texto).slice(0, 16) + ':00Z');
  return Number.isFinite(ms) ? ms + DESFASE_SIATA_S * 1000 : NaN;
}

/** Milisegundos UTC -> "YYYY-MM-DDTHH" en hora de Colombia. */
export function msAHoraCol(ms) {
  return new Date(ms - DESFASE_SIATA_S * 1000).toISOString().slice(0, 13);
}

/** "HH:MM" en hora de Colombia. */
export function horaCorta(ms) {
  return new Date(ms - DESFASE_SIATA_S * 1000).toISOString().slice(11, 16);
}

/** "YYYY-MM-DD" en hora de Colombia. */
export function diaCol(ms) {
  return new Date(ms - DESFASE_SIATA_S * 1000).toISOString().slice(0, 10);
}

// Las claves de hora se repiten miles de veces (15 puntos por 360 horas): se guardan.
const claves = new Map();
function claveHora(ms) {
  let k = claves.get(ms);
  if (k === undefined) {
    if (claves.size > 5000) claves.clear();
    claves.set(ms, (k = msAHoraCol(ms)));
  }
  return k;
}

/**
 * Suma de lluvia horaria estimada. Cada valor es la lluvia de la hora que TERMINA en su
 * etiqueta (convencion de Open-Meteo). La ventana termina en la ultima hora completa
 * y tiene exactamente ventanaH horas: (fin - ventanaH h, fin].
 * @param {Record<string, number|null>} horas  clave "YYYY-MM-DDTHH" (hora de Colombia)
 */
export function acumuladoModelo(horas, ahoraMs, ventanaH) {
  const finMs = Math.floor(ahoraMs / 3600000) * 3600000;
  let mm = 0;
  let presentes = 0;
  for (let i = 0; i < ventanaH; i += 1) {
    const v = horas[claveHora(finMs - i * 3600000)];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      mm += v;
      presentes += 1;
    }
  }
  return {
    mm: Math.round(mm * 100) / 100,
    cobertura: Math.round((presentes / ventanaH) * 1000) / 1000,
    hastaMs: finMs,
    estimada: true,
  };
}

// ---------------------------------------------------------------------------
// Intensidad y senales
// ---------------------------------------------------------------------------

const CLASES_OMM = [
  { id: 'debil', es: 'débil', en: 'light' },
  { id: 'moderada', es: 'moderada', en: 'moderate' },
  { id: 'fuerte', es: 'fuerte', en: 'heavy' },
  { id: 'violenta', es: 'violenta', en: 'violent' },
];
const CLASES_IDEAM = [
  { id: 'ligera', es: 'ligera', en: 'slight' },
  { id: 'ligera_moderada', es: 'ligera a moderada', en: 'slight to moderate' },
  { id: 'moderada_fuerte', es: 'moderada a fuerte', en: 'moderate to heavy' },
  { id: 'fuerte', es: 'fuerte', en: 'heavy' },
  { id: 'torrencial', es: 'torrencial', en: 'torrential' },
];
const SIN_LLUVIA = { id: 'sin_lluvia', es: 'sin lluvia', en: 'no rain' };

/** Clase de intensidad segun la OMM y segun la clasificacion tipo IDEAM. mmh = mm por hora. */
export function intensidad(mmh) {
  if (mmh === null || mmh === undefined || !Number.isFinite(mmh) || mmh < 0) return null;
  if (mmh < 0.1) return { omm: SIN_LLUVIA, ideam: SIN_LLUVIA, mmh };
  const c1 = UMBRALES.intensidad_omm.cortes;
  const i1 = c1.findIndex((c) => mmh < c);
  const c2 = UMBRALES.intensidad_ideam.cortes;
  const i2 = mmh <= c2[0] ? 0 : mmh <= c2[1] ? 1 : mmh <= c2[2] ? 2 : mmh <= c2[3] ? 3 : 4;
  return { omm: CLASES_OMM[i1 === -1 ? 3 : i1], ideam: CLASES_IDEAM[i2], mmh };
}

/** mm en 10 min -> mm/h (supone que p10m mide 10 min). */
export function ritmoDeP10m(p10m) {
  return p10m === null || p10m === undefined ? null : Math.round(p10m * 6 * 100) / 100;
}

/** Edad de un dato y estado: vigente, vieja o sin_transmitir. */
export function estadoDelDato(tS, ahoraMs) {
  if (tS === null || tS === undefined) return { estado: 'sin_transmitir', edadMin: null };
  const edadMin = Math.max(0, Math.round((ahoraMs / 1000 - tS) / 60));
  const estado = edadMin <= EDAD_VIGENTE_MIN ? 'vigente' : edadMin <= EDAD_SIN_TRANSMITIR_MIN ? 'vieja' : 'sin_transmitir';
  return { estado, edadMin };
}

/** Lluvia de 3 dias que marca la curva para un antecedente de 15 dias. */
export function umbralDe3dias(mm15) {
  const c = UMBRALES.antecedente.curva;
  if (mm15 <= c[0][0]) return c[0][1];
  for (let i = 1; i < c.length; i += 1) {
    if (mm15 <= c[i][0]) {
      const [x0, y0] = c[i - 1];
      const [x1, y1] = c[i];
      return y0 + ((y1 - y0) * (mm15 - x0)) / (x1 - x0);
    }
  }
  return c[c.length - 1][1];
}

const pct = (x) => `${Math.round(x * 100)} %`;
const redond = (x) => (Math.round(x * 10) / 10).toString().replace('.', ',');
const redondEn = (x) => (Math.round(x * 10) / 10).toString();

/**
 * Senal por lluvia antecedente (3 y 15 dias) con la curva de Aristizabal et al. (2010).
 * Solo usa acumulados MEDIDOS, que son un minimo. Con cobertura menor a COBERTURA_MIN dice
 * que falta historia. Con cobertura suficiente solo dice "sin senal" cuando lo medido,
 * llevado al 100 % del tiempo, tampoco cruzaria un umbral; si no, dice que falta historia.
 * @param {{d3:{mm:number,cobertura:number}|null, d15:{mm:number,cobertura:number}|null}} a
 */
export function senalAntecedente(a) {
  const base = { id: 'antecedente', fuente: 'A', estimada: false };
  const d3 = a?.d3 ?? null;
  const d15 = a?.d15 ?? null;
  const U = UMBRALES.antecedente;
  const nivelDe = (x3, x15) => (x15 >= U.d15Alta ? 'alta' : x15 >= U.d15Atencion || x3 >= umbralDe3dias(x15) ? 'atencion' : 'sin_senal');
  const falta = [];
  if (!d3 || d3.cobertura < COBERTURA_MIN) falta.push({ ventana: '3 días', windowEn: '3 days', cobertura: d3?.cobertura ?? 0 });
  if (!d15 || d15.cobertura < COBERTURA_MIN) falta.push({ ventana: '15 días', windowEn: '15 days', cobertura: d15?.cobertura ?? 0 });
  if (falta.length) {
    const es = falta.map((f) => `${f.ventana} (${pct(f.cobertura)} medido)`).join(' y ');
    const en = falta.map((f) => `${f.windowEn} (${pct(f.cobertura)} measured)`).join(' and ');
    return {
      ...base,
      nivel: 'falta_historia',
      mensaje: {
        es: `Falta historia: la medición de ${es} no llega al ${pct(COBERTURA_MIN)} que exige la regla. Aquí no se calcula esta señal.`,
        en: `Not enough history: measurement over ${en} is below the ${pct(COBERTURA_MIN)} the rule requires. This signal is not computed here.`,
      },
      valores: { d3mm: d3?.mm ?? null, d15mm: d15?.mm ?? null },
    };
  }
  const mm3 = d3.mm;
  const mm15 = Math.max(d15.mm, mm3);
  const u3 = umbralDe3dias(mm15);
  const nivel = nivelDe(mm3, mm15);
  const cob3 = d3.cobertura;
  const cob15 = d15.cobertura;
  const cob = Math.min(cob3, cob15);
  const valores = { d3mm: mm3, d15mm: mm15, umbral3dmm: Math.round(u3 * 10) / 10, cobertura3d: cob3, cobertura15d: cob15 };
  if (nivel === 'sin_senal') {
    const lleno3 = mm3 / cob3;
    const lleno15 = Math.max(d15.mm / cob15, lleno3);
    if (nivelDe(lleno3, lleno15) !== 'sin_senal') {
      return {
        ...base,
        nivel: 'falta_historia',
        valores,
        mensaje: {
          es: `Lo medido (al menos ${redond(mm3)} mm en 3 días y ${redond(mm15)} mm en 15) no llega a los umbrales, pero solo cubre ${pct(cob)} del tiempo y con lo que falta podría pasarlos. No se puede descartar.`,
          en: `What was measured (at least ${redondEn(mm3)} mm in 3 days and ${redondEn(mm15)} mm in 15) does not reach the thresholds, but it covers only ${pct(cob)} of the time and the missing part could push it over. It cannot be ruled out.`,
        },
      };
    }
  }
  const enRango = mm15 >= U.d15Atencion;
  const mensajes = {
    sin_senal: {
      es: `Lo medido (al menos ${redond(mm3)} mm en 3 días y ${redond(mm15)} mm en 15) queda por debajo de los umbrales publicados. La medición cubre ${pct(cob)} del tiempo. El 25 % de los eventos del estudio ocurrió con poca lluvia acumulada.`,
      en: `What was measured (at least ${redondEn(mm3)} mm in 3 days and ${redondEn(mm15)} mm in 15) is below the published thresholds. Measurement covers ${pct(cob)} of the time. 25% of the events in the study happened with little accumulated rain.`,
    },
    atencion: {
      es: `Lluvia acumulada de al menos ${redond(mm3)} mm en 3 días y ${redond(mm15)} mm en 15: ${enRango ? 'está en el rango de 70 a 150 mm en 15 días, donde ocurrió el 20 % de los eventos de un estudio para Antioquia (Aristizábal y colegas, 2010)' : 'supera la curva de 3 días de un estudio para Antioquia (Aristizábal y colegas, 2010)'}. Es una señal de lluvia, no un aviso oficial.`,
      en: `Accumulated rain of at least ${redondEn(mm3)} mm in 3 days and ${redondEn(mm15)} mm in 15: ${enRango ? "it is in the range of 70 to 150 mm in 15 days, which held 20% of the events in a study for Antioquia (Aristizábal et al., 2010)" : 'it exceeds the 3-day curve of a study for Antioquia (Aristizábal et al., 2010)'}. It is a rain signal, not an official notice.`,
    },
    alta: {
      es: `Lluvia de 15 días de al menos ${redond(mm15)} mm, desde 150 mm: el rango que reunió el 55 % de los eventos de un estudio para Antioquia (Aristizábal y colegas, 2010). No dice que vaya a ocurrir uno. Sigue los avisos oficiales.`,
      en: `15-day rain of at least ${redondEn(mm15)} mm, from 150 mm up: the range holding 55% of the events in a study for Antioquia (Aristizábal et al., 2010). It does not say one will happen. Follow the official notices.`,
    },
  };
  return { ...base, nivel, valores, mensaje: mensajes[nivel] };
}

/**
 * Senal por intensidad ahora (OMM): solo con una lectura vigente.
 * @param {{p10m:number|null, t:number}|null} ultima  lectura mas reciente de la estacion
 */
export function senalIntensidad(ultima, ahoraMs) {
  const base = { id: 'intensidad', fuente: 'D', estimada: false };
  if (!ultima || ultima.p10m === null || ultima.p10m === undefined) {
    return { ...base, nivel: 'falta_historia', mensaje: { es: 'No hay una lectura de lluvia de esta estación.', en: 'There is no rain reading from this station.' } };
  }
  const { estado, edadMin } = estadoDelDato(ultima.t, ahoraMs);
  if (estado !== 'vigente') {
    return {
      ...base,
      nivel: 'falta_historia',
      edadMin,
      mensaje: {
        es: `La última lectura de lluvia es de hace ${edadMin} min y ya no cuenta como actual.`,
        en: `The latest rain reading is ${edadMin} min old and no longer counts as current.`,
      },
    };
  }
  const mmh = ritmoDeP10m(ultima.p10m);
  const c = intensidad(mmh);
  const nivel = c.omm.id === 'violenta' ? 'alta' : c.omm.id === 'fuerte' ? 'atencion' : 'sin_senal';
  return {
    ...base,
    nivel,
    edadMin,
    valores: { mmh, clase: c.omm.id, claseIdeam: c.ideam.id },
    mensaje: {
      es:
        nivel === 'sin_senal'
          ? (c.omm.id === 'sin_lluvia' ? `Sin lluvia medida hace ${edadMin} min.` : `Lluvia ${c.omm.es} medida hace ${edadMin} min (${redond(mmh)} mm/h).`)
          : `Lluvia ${c.omm.es} medida hace ${edadMin} min: ${redond(mmh)} mm/h. La OMM la llama así desde ${nivel === 'alta' ? 50 : 10} mm/h.`,
      en:
        nivel === 'sin_senal'
          ? (c.omm.id === 'sin_lluvia' ? `No rain measured ${edadMin} min ago.` : `${c.omm.en[0].toUpperCase()}${c.omm.en.slice(1)} rain measured ${edadMin} min ago (${redondEn(mmh)} mm/h).`)
          : `${c.omm.en[0].toUpperCase()}${c.omm.en.slice(1)} rain measured ${edadMin} min ago: ${redondEn(mmh)} mm/h. WMO uses that name from ${nivel === 'alta' ? 50 : 10} mm/h.`,
    },
  };
}

/**
 * Donde queda el estimado del modelo frente al estudio, para decirlo en palabras. No es una senal.
 * 'alta' = 150 mm o mas en 15 dias; 'atencion' = entre 70 y 150; 'curva' = 3 dias sobre la curva; 'debajo'.
 * u3 = valor de la curva para 3 dias, 0 si el estudio ya no fija un minimo.
 */
export function lecturaLaderas({ mm3, mm15 }) {
  const total = Math.max(mm15, mm3);
  const u3 = umbralDe3dias(total);
  const U = UMBRALES.antecedente;
  const nivel = total >= U.d15Alta ? 'alta' : total >= U.d15Atencion ? 'atencion' : mm3 >= u3 ? 'curva' : 'debajo';
  return { nivel, u3 };
}

/**
 * Contraste con el modelo: se muestra, pero nunca dispara senal.
 * Dice si el modelo estima un acumulado sobre el umbral que lo medido no alcanza.
 */
export function contrasteModelo(modelo3d, modelo15d, senal) {
  if (!modelo3d || !modelo15d) return null;
  const mm15 = Math.max(modelo15d.mm, modelo3d.mm);
  const arriba = mm15 >= UMBRALES.antecedente.d15Atencion || modelo3d.mm >= umbralDe3dias(mm15);
  const medidoNoAlcanza = !senal || senal.nivel === 'falta_historia' || senal.nivel === 'sin_senal';
  return {
    estimada: true,
    modeloSobreUmbral: arriba,
    mensaje: {
      es: `Modelo (estimado, malla de 9 a 13 km): ${redond(modelo3d.mm)} mm en 3 días y ${redond(modelo15d.mm)} mm en 15. ${
        arriba && medidoNoAlcanza ? 'El modelo supera un umbral que lo medido aquí no confirma; no cuenta como señal.' : 'No cuenta como señal.'
      }`,
      en: `Model (estimate, 9 to 13 km grid): ${redondEn(modelo3d.mm)} mm in 3 days and ${redondEn(modelo15d.mm)} mm in 15. ${
        arriba && medidoNoAlcanza ? 'The model exceeds a threshold that what is measured here does not confirm; it does not count as a signal.' : 'It does not count as a signal.'
      }`,
    },
  };
}

/** Junta las senales de un punto. El nivel general es el mayor entre las que si se calcularon. */
export function evaluarPunto({ ultima, acum, modelo, ahoraMs }) {
  const antecedente = senalAntecedente(acum ? { d3: acum.d3, d15: acum.d15 } : null);
  const intens = senalIntensidad(ultima ?? null, ahoraMs);
  const todas = [antecedente, intens];
  const calculadas = todas.filter((s) => s.nivel !== 'falta_historia');
  const nivel = calculadas.length ? calculadas.reduce((m, s) => (NIVELES.indexOf(s.nivel) > NIVELES.indexOf(m) ? s.nivel : m), 'sin_senal') : 'falta_historia';
  return {
    nivel,
    // true cuando alguna regla no se pudo calcular: "sin senal" entonces no significa que esten todas al dia.
    incompleta: calculadas.length < todas.length,
    senales: todas,
    modelo: modelo ? contrasteModelo(modelo.d3, modelo.d15, antecedente) : null,
    reglas: VERSION_REGLAS,
  };
}

// ---------------------------------------------------------------------------
// Avisos y canales oficiales
// ---------------------------------------------------------------------------

export const AVISO = Object.freeze({
  es: 'Esto son señales de lluvia calculadas con datos públicos. No reemplaza los avisos oficiales del SIATA, el DAGRD, el IDEAM ni la UNGRD. En una emergencia llama al 123.',
  en: 'These are rain signals computed from public data. They do not replace official notices from SIATA, DAGRD, IDEAM or UNGRD. In an emergency call 123.',
});

/** Solo se muestran los canales con verificado:true; el resto lo confirma quien publica. */
export const CANALES = Object.freeze([
  { id: '123', nombre: 'Línea 123', tel: '123', url: 'https://www.medellin.gov.co/es/dagrd/linea-123/', verificado: true },
  { id: 'siata', nombre: 'SIATA', url: 'https://siata.gov.co/', tel: '4038870', verificado: true },
  { id: 'siammo', nombre: 'SIAMMO (SIATA)', url: 'https://siata.gov.co/geotecnia/siammo.html', verificado: true },
  { id: 'dagrd', nombre: 'DAGRD Medellín', url: 'https://www.medellin.gov.co/es/dagrd/', verificado: true },
  { id: 'ideam', nombre: 'IDEAM', url: 'https://www.ideam.gov.co/', verificado: false },
  { id: 'ungrd', nombre: 'UNGRD', url: 'https://portal.gestiondelriesgo.gov.co/', verificado: true },
]);

// ---------------------------------------------------------------------------
// Geometria
// ---------------------------------------------------------------------------

const RAD = Math.PI / 180;

/** Distancia en km entre dos puntos. */
export function distanciaKm(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * RAD;
  const dLon = (lon2 - lon1) * RAD;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 6371.0088 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Estaciones mas cercanas a un punto, con su distancia en km. */
export function cercanas(lat, lon, lista, { n = 3, radioKm = Infinity } = {}) {
  return lista
    .map((e) => ({ ...e, distKm: distanciaKm(lat, lon, e.lat, e.lon) }))
    .filter((e) => e.distKm <= radioKm)
    .sort((a, b) => a.distKm - b.distKm)
    .slice(0, n);
}

// ---------------------------------------------------------------------------
// Movimiento: solo hechos medidos, con su hora. No hay reglas de consejo sin fuente.
// ---------------------------------------------------------------------------

/** Pluviometros de los deprimidos viales, por nombre en el listado de SIATA. */
export function esDeprimido(nombre) {
  return /deprimido/i.test(String(nombre ?? ''));
}

/**
 * Hasta tres hechos medidos para quien se mueve por una zona. No dicen que hacer:
 * las reglas de consejo exigen una fuente oficial citada y todavia no hay una verificada.
 * @param {{estaciones:Array, deprimidos:Array, pronostico2h:{mm:number}|null, ahoraMs:number}} p
 */
export function hechosDeMovilidad({ estaciones = [], deprimidos = [], pronostico2h = null, ahoraMs }) {
  const hechos = [];
  const cerca = estaciones.find((e) => e.ultima);
  if (cerca) {
    const { estado, edadMin } = estadoDelDato(cerca.ultima.t, ahoraMs);
    const mmh = ritmoDeP10m(cerca.ultima.p10m);
    const clase = mmh === null ? null : intensidad(mmh);
    if (estado === 'vigente' && clase) {
      hechos.push({
        id: 'estacion_cercana',
        dato: { codigo: cerca.codigo, distKm: Math.round(cerca.distKm * 10) / 10, mmh, clase: clase.omm.id, edadMin },
        es: `${cerca.nombre}, a ${redond(cerca.distKm)} km, midió lluvia ${clase.omm.es} hace ${edadMin} min (${redond(mmh)} mm/h).`,
        en: `${cerca.nombre}, ${redondEn(cerca.distKm)} km away, measured ${clase.omm.en} rain ${edadMin} min ago (${redondEn(mmh)} mm/h).`,
      });
    }
  }
  for (const d of deprimidos) {
    if (hechos.length >= 3) break;
    const { estado, edadMin } = estadoDelDato(d.ultima?.t ?? null, ahoraMs);
    if (estado === 'vigente' && d.ultima?.p10m !== null && d.ultima?.p10m !== undefined) {
      const mmh = ritmoDeP10m(d.ultima.p10m);
      const c = intensidad(mmh);
      if (c && c.omm.id !== 'sin_lluvia') {
        hechos.push({
          id: 'deprimido_con_lluvia',
          dato: { codigo: d.codigo, mmh, clase: c.omm.id, edadMin },
          es: `En ${d.nombre} se midió lluvia ${c.omm.es} hace ${edadMin} min (${redond(mmh)} mm/h).`,
          en: `At ${d.nombre}, ${c.omm.en} rain was measured ${edadMin} min ago (${redondEn(mmh)} mm/h).`,
        });
      }
    } else if (estado !== 'vigente') {
      hechos.push({
        id: 'deprimido_sin_dato',
        dato: { codigo: d.codigo, estado },
        es: `El pluviómetro de ${d.nombre} no está transmitiendo: no hay dato de lluvia para ese punto.`,
        en: `The rain gauge at ${d.nombre} is not transmitting: there is no rain data for that spot.`,
      });
    }
  }
  if (pronostico2h && hechos.length < 3) {
    hechos.push({
      id: 'pronostico_2h',
      dato: { mm: pronostico2h.mm },
      es: `Pronóstico del modelo para las próximas 2 horas: ${redond(pronostico2h.mm)} mm. Es un pronóstico, no una medición, y no tiene precisión por minuto.`,
      en: `Model forecast for the next 2 hours: ${redondEn(pronostico2h.mm)} mm. It is a forecast, not a measurement, and has no per-minute accuracy.`,
    });
  }
  return {
    hechos: hechos.slice(0, 3),
    sinReglas: {
      es: 'No hay una fuente oficial abierta en vivo de cierres ni de tráfico. Para decidir tu ruta consulta los canales oficiales de movilidad.',
      en: 'There is no open live official source for closures or traffic. To decide your route, check the official mobility channels.',
    },
  };
}

/**
 * Consejos con fuente oficial citada. Cada uno se enciende con un dato visible en la pagina.
 * Las fechas son las de publicacion de cada boletin (leidos el 21-dic-2026).
 */
export const FUENTES_CONSEJO = Object.freeze({
  dagrd_vias: { nombre: 'DAGRD, 6 de abril de 2024', nameEn: 'DAGRD, 6 April 2024', url: 'https://www.medellin.gov.co/es/sala-de-prensa/noticias/comienza-la-primera-temporada-de-lluvias-del-ano-el-dagrd-entrega-recomendaciones/' },
  movilidad_lluvia: { nombre: 'Secretaría de Movilidad de Medellín, 3 de mayo de 2024', nameEn: 'Medellín transport department, 3 May 2024', url: 'https://www.medellin.gov.co/es/sala-de-prensa/noticias/en-la-temporada-de-lluvias-medellin-registra-incremento-en-la-incidentalidad-vial/' },
  quebradas: { nombre: 'Alcaldía de Medellín, 14 de marzo de 2023', nameEn: 'City of Medellín, 14 March 2023', url: 'https://www.medellin.gov.co/es/sala-de-prensa/noticias/inicio-la-primera-temporada-de-lluvias-del-ano-autoridades-hacen-recomendaciones-para-reducir-el-riesgo-de-desastres/' },
});

/** Distancia hasta la que una estacion cuenta como "cerca". Decision propia: las celdas de lluvia del valle pueden medir de uno a pocos km (Aristizabal et al. 2010). */
export const RADIO_CERCA_KM = 3;

/** Hasta aqui se mira si hay lluvia fuerte que todavia no llega al punto. Decision propia. */
export const RADIO_ENTORNO_KM = 6;

const vigenteConLluvia = (e, ahoraMs) => e.p10m !== null && e.p10m !== undefined && estadoDelDato(e.t, ahoraMs).estado === 'vigente';
const llueve = (e) => ritmoDeP10m(e.p10m) >= 0.1;

const esFuerte = (e) => ['fuerte', 'violenta'].includes(intensidad(ritmoDeP10m(e.p10m)).omm.id);

/** La estacion que mas mide entre el radio cercano y el del entorno, si llega a 10 mm/h. */
export function lluviaFuerteAlrededor(estaciones, ahoraMs) {
  return estaciones
    .filter((e) => e.distKm > RADIO_CERCA_KM && e.distKm <= RADIO_ENTORNO_KM && vigenteConLluvia(e, ahoraMs) && esFuerte(e))
    .sort((a, b) => b.p10m - a.p10m || a.distKm - b.distKm)[0] ?? null;
}

/** Hasta donde se menciona la lluvia medida lejos del punto: el mismo radio de llegada.js. */
export const RADIO_LEJOS_KM = 15;

/**
 * La lluvia medida entre 3 y 15 km: la estacion mojada mas cercana y, si otra mas lejana ya mide 10 mm/h o mas,
 * tambien esa. null si no hay. Asi la pagina dice una sola distancia por lluvia, y con su intensidad.
 */
export function lluviaLejos(estaciones, ahoraMs) {
  const l = estaciones.filter((e) => e.distKm > RADIO_CERCA_KM && e.distKm <= RADIO_LEJOS_KM && vigenteConLluvia(e, ahoraMs) && llueve(e)).sort((a, b) => a.distKm - b.distKm);
  if (!l.length) return null;
  const fuerte = l.find(esFuerte) ?? null;
  return { cercana: l[0], fuerte };
}

/**
 * Que decir de las proximas 2 horas. El modelo no manda sobre lo que ya se mide:
 * 'no_ve' = se mide lluvia cerca (o fuerte alrededor) y el modelo no espera nada.
 */
export function lecturaDe2h({ respuesta, fuerteAlrededor, p2h }) {
  if (!p2h) return 'sin_pronostico';
  if (p2h.mm >= 0.1) return 'espera';
  return respuesta?.tipo === 'llueve' || fuerteAlrededor ? 'no_ve' : 'nada';
}

/** Que falta para poder decir que ningun dato enciende un consejo: 'todo', 'medicion', 'pronostico' o null. */
export function faltaParaConsejos({ respuesta, p2h }) {
  const sinMedicion = !respuesta || respuesta.tipo === 'sin_medicion';
  if (sinMedicion && !p2h) return 'todo';
  return sinMedicion ? 'medicion' : p2h ? null : 'pronostico';
}

/**
 * Maximo tres consejos para moverse, cada uno atado a un dato medido o pronosticado.
 * No dice que una via este cerrada ni que se pueda pasar: eso no se mide aqui.
 * @param {{estaciones:Array<{nombre,t,p10m,distKm}>, deprimidos:Array<{nombre,t,p10m}>, pronostico2h:{mm:number}|null, ahoraMs:number}} p
 */
export function consejosDeMovilidad({ estaciones = [], deprimidos = [], pronostico2h = null, ahoraMs }) {
  const salida = [];
  const cerca = estaciones.filter((e) => e.distKm <= RADIO_CERCA_KM && vigenteConLluvia(e, ahoraMs) && llueve(e));
  const alrededor = lluviaFuerteAlrededor(estaciones, ahoraMs);
  const fuertes = [...deprimidos.filter((e) => vigenteConLluvia(e, ahoraMs) && llueve(e)), ...cerca].filter(esFuerte);
  if (fuertes.length || alrededor) {
    const e = fuertes[0] ?? alrededor;
    const c = intensidad(ritmoDeP10m(e.p10m)).omm;
    const lejos = e === alrededor;
    salida.push({
      id: 'zona_inundada', fuente: 'dagrd_vias',
      es: `En ${e.nombre}${lejos ? `, a ${redond(e.distKm)} km,` : ''} se midió lluvia ${c.es} a las ${horaCorta(e.t * 1000)}. No manejes por zonas inundadas: busca otra vía.`,
      en: `${c.en[0].toUpperCase()}${c.en.slice(1)} rain was measured at ${e.nombre}${lejos ? `, ${redondEn(e.distKm)} km away,` : ''} at ${horaCorta(e.t * 1000)}. Do not drive through flooded areas: find another road.`,
    });
  }
  if (cerca.length) {
    salida.push({
      id: 'pavimento_mojado', fuente: 'movilidad_lluvia',
      es: 'Se mide lluvia cerca y el pavimento puede estar mojado. En moto, baja la velocidad y lleva el casco abrochado. En carro, enciende las luces aunque sea de día.',
      en: 'Rain is being measured nearby and the road may be wet. On a motorcycle, slow down and keep your helmet fastened. In a car, turn your lights on even in daytime.',
    });
  }
  if (pronostico2h && pronostico2h.mm >= 0.1) {
    salida.push({
      id: 'planear_ruta', fuente: 'movilidad_lluvia',
      es: `El modelo espera ${redond(pronostico2h.mm)} mm en las próximas 2 horas. Revisa el tráfico y el clima antes de salir y planea la ruta.`,
      en: `The model expects ${redondEn(pronostico2h.mm)} mm in the next 2 hours. Check traffic and weather before you leave and plan your route.`,
    });
  }
  return salida.slice(0, 3);
}

/** Consejo sobre quebradas: si se mide lluvia cerca, si es fuerte alrededor o si el modelo la espera en 6 horas. */
export function consejoQuebradas({ estaciones = [], mm6h = null, ahoraMs }) {
  const mide = estaciones.some((e) => e.distKm <= RADIO_CERCA_KM && vigenteConLluvia(e, ahoraMs) && llueve(e));
  if (!mide && !lluviaFuerteAlrededor(estaciones, ahoraMs) && !(mm6h >= 0.1)) return null;
  return {
    fuente: 'quebradas',
    es: 'Cuando llueve, no entres a las quebradas ni a sus orillas: el agua puede crecer de repente.',
    en: 'When it rains, stay out of streams and off their banks: the water can rise suddenly.',
  };
}

// ---------------------------------------------------------------------------
// Respuesta de la pagina: que se mide ahora en un punto y en el valle
// ---------------------------------------------------------------------------

const TILDES = {
  medellin: 'Medellín', jardin: 'Jardín', botanico: 'Botánico', politecnico: 'Politécnico', institucion: 'Institución', itagui: 'Itagüí',
  maria: 'María', jesus: 'Jesús', jose: 'José', mejia: 'Mejía', gaitan: 'Gaitán', eliecer: 'Eliécer', tomas: 'Tomás', nacion: 'Nación',
  joaquin: 'Joaquín', fiscalia: 'Fiscalía', agronomia: 'Agronomía', alcaldia: 'Alcaldía', proveeduria: 'Proveeduría', musicos: 'Músicos', bulerias: 'Bulerías', amsterdam: 'Ámsterdam',
};

/** Nombre legible de una estacion: sin la marca del equipo y con sus tildes. */
export function nombreLimpio(nombre) {
  const sin = String(nombre ?? '')
    .replace(/-?\s*(meteorol[oó]gica|meteorolog[ií]a|pluviogr[aá]fica|vaisala|thiess?)\b/gi, ' ')
    .replace(/I\.E\b\.?/g, 'I. E.')
    .replace(/\s+/g, ' ')
    .replace(/^[\s-]+|[\s-]+$/g, '');
  const con = sin.replace(/[A-Za-z]+/g, (w) => TILDES[w.toLowerCase()] ?? w);
  return con || String(nombre ?? '');
}

/**
 * Lectura para la pantalla. A diferencia de leerMuestraSiata, si la lectura es vieja devuelve
 * su hora para poder decir desde cuando no transmite, pero no sus valores.
 */
export function lecturaEnVivo(obj, { ahoraMs, lastModifiedMs = null } = {}) {
  const r = leerMuestraSiata(obj, { ahoraMs, lastModifiedMs });
  if (r.ok) return { ...r.muestra };
  if (!r.rechazos.includes('fecha_vieja')) return { t: null, p10m: null, temp: null, hum: null };
  return { t: instanteSiata(obj.date, ahoraMs, lastModifiedMs).t, p10m: null, temp: null, hum: null };
}

/** Cuantas estaciones transmiten y en cuales se mide lluvia, de mayor a menor. */
export function resumenRed(estaciones, ahoraMs) {
  const vivas = estaciones.filter((e) => estadoDelDato(e.t, ahoraMs).estado === 'vigente');
  const conLluvia = vivas.filter((e) => e.p10m !== null && e.p10m !== undefined);
  const lloviendo = conLluvia.filter(llueve).sort((a, b) => b.p10m - a.p10m);
  return { total: estaciones.length, transmiten: vivas.length, miden: conLluvia.length, lloviendo, ultimaT: conLluvia.reduce((m, e) => Math.max(m, e.t), 0) || null };
}

/**
 * Que se mide ahora cerca de un punto. Si varias estaciones estan cerca, manda la que mas
 * lluvia mide. Si no hay ninguna con lectura vigente a RADIO_CERCA_KM, dice sin_medicion y
 * entrega la mas cercana que si mide, para mostrarla con su distancia.
 */
export function respuestaDePunto(estaciones, lat, lon, ahoraMs) {
  const orden = cercanas(lat, lon, estaciones.filter((e) => vigenteConLluvia(e, ahoraMs)), { n: Infinity });
  const cerca = orden.filter((e) => e.distKm <= RADIO_CERCA_KM);
  if (!cerca.length) return { tipo: 'sin_medicion', estacion: orden[0] ?? null, cerca: 0 };
  const moja = cerca.filter(llueve).sort((a, b) => b.p10m - a.p10m || a.distKm - b.distKm)[0];
  const e = moja ?? cerca[0];
  const mmh = ritmoDeP10m(e.p10m);
  // Si la que manda no es la mas cercana y esta marca cero, se dice: las dos cosas son ciertas.
  const seca = moja && !llueve(cerca[0]) ? cerca[0] : null;
  return { tipo: moja ? 'llueve' : 'no_mide', estacion: e, mmh, clase: intensidad(mmh).omm, cerca: cerca.length, seca };
}

/** Distancia maxima para usar la temperatura de una estacion. El listado del SIATA no trae la altura. */
export const RADIO_TEMPERATURA_KM = 5;
export function temperaturaCerca(estaciones, ahoraMs) {
  return estaciones
    .filter((e) => e.distKm <= RADIO_TEMPERATURA_KM && e.temp !== null && e.temp !== undefined && estadoDelDato(e.t, ahoraMs).estado === 'vigente')
    .sort((a, b) => a.distKm - b.distKm)[0] ?? null;
}

/** Un sitio por cada grupo de equipos a menos de 60 m: con dos equipos queda el que tiene dato, y de esos el que mas mide. */
export function sitiosDe(estaciones, ahoraMs) {
  const sitios = [];
  const valor = (e) => (vigenteConLluvia(e, ahoraMs) ? 1000 + e.p10m : estadoDelDato(e.t, ahoraMs).estado === 'vigente' ? 500 : (e.t ?? 0) / 1e10);
  for (const e of estaciones) {
    const i = sitios.findIndex((s) => Math.abs(s.lat - e.lat) < 0.001 && distanciaKm(s.lat, s.lon, e.lat, e.lon) < 0.06);
    if (i < 0) sitios.push(e);
    else if (valor(e) > valor(sitios[i])) sitios[i] = e;
  }
  return sitios;
}

/** Sitios con dato de lluvia que suele haber en el valle: 37 el 22 de diciembre de 2026, a las 00:11. */
export const SITIOS_HABITUALES = 37;

/**
 * Que se puede decir del valle entero. Sin lluvia medida y con menos de la mitad de los sitios
 * habituales no se afirma nada: 'pocos'.
 */
export function estadoDelValle(red, habituales = SITIOS_HABITUALES) {
  if (!red.miden) return 'sin_datos';
  if (red.lloviendo.length) return 'llueve';
  return red.miden * 2 < Math.min(habituales, red.total) ? 'pocos' : 'seco';
}

/**
 * Cuanto esperar una lectura antes de cortarla y pedirla de nuevo. El servidor a veces deja colgada
 * una conexion reutilizada, y cortarla abre una nueva. El limite sale de lo que tardo la ultima
 * respuesta: 2,5 segundos en una red rapida y hasta 8 en una lenta. Sin una respuesta reciente
 * (null) se esperan los 8: es mejor esperar de mas que pedirle dos veces lo mismo al SIATA.
 */
export const ESPERA_LECTURA_MS = 8000;
export const esperaDeLectura = (tardoMs) => (tardoMs === null ? ESPERA_LECTURA_MS : Math.min(ESPERA_LECTURA_MS, Math.max(2500, 1500 + 3 * tardoMs)));

/** Sin lluvia, pero con estaciones cercanas sin contestar: la respuesta puede cambiar y el titular lo dice. */
export const esProvisional = ({ tipo, pendientes }) => tipo === 'no_mide' && pendientes > 0;

/** Pasado este tiempo se responde con las cercanas que ya contestaron y se dice cuantas faltan. */
export const ESPERA_MAX_MS = 1500;

/** Del valle entero se sigue contando hasta aqui; despues se dice que con las que contestaron no alcanza, y cuantas faltan. */
export const ESPERA_VALLE_MS = 6000;

/**
 * En que va la lectura. Lo vencido nunca se da por respuesta: si se esta leyendo otra vez, se dice, con la
 * hora del ultimo dato. Se responde antes de terminar solo si ya se mide lluvia o si la espera paso el tope.
 * @param {{hayVigente:boolean, llueve?:boolean, pendientes?:number, fallaron?:boolean, ultimaT?:number|null, esperaMs?:number}} p
 *   pendientes = estaciones que faltan por contestar y no tienen un dato vigente
 * @returns {'leyendo'|'releyendo'|'lista'|'caida'}
 */
export function faseDeLectura({ hayVigente, llueve: moja = false, pendientes = 0, fallaron = false, ultimaT = null, esperaMs = 0 }) {
  if (pendientes > 0 && !(hayVigente && (moja || esperaMs >= ESPERA_MAX_MS))) return ultimaT && !hayVigente ? 'releyendo' : 'leyendo';
  return !hayVigente && fallaron ? 'caida' : 'lista';
}

/** Minutos de espera antes de volver a pedir una fuente que fallo: 5, 10, 20 y hasta 40. */
export const esperaTrasFalla = (fallas) => (fallas > 0 ? Math.min(40, 5 * 2 ** (fallas - 1)) * 60000 : 0);

// ---------------------------------------------------------------------------
// Vigencia del modelo y del archivo del recolector
// ---------------------------------------------------------------------------

/** Pasada 1 hora la lectura del modelo se marca vieja; pasadas 2 deja de mostrarse. */
export const MODELO_VIEJO_MS = 3600000;
export const MODELO_MAX_MS = 2 * 3600000;
export function edadDelModelo(leidoMs, ahoraMs) {
  if (!Number.isFinite(leidoMs) || leidoMs > ahoraMs + MARGEN_FUTURO_S * 1000 || ahoraMs - leidoMs > MODELO_MAX_MS) return 'vencido';
  return ahoraMs - leidoMs > MODELO_VIEJO_MS ? 'viejo' : 'vigente';
}

/** Suma de las proximas n horas completas desde [{hora, mm}], donde hora es la que termina. null si falta alguna. */
export function sumaHorasFuturas(lista, ahoraMs, n = 6) {
  const base = Math.floor(ahoraMs / 3600000) * 3600000;
  const por = new Map((lista ?? []).map((x) => [x.hora, x.mm]));
  let mm = 0;
  for (let i = 1; i <= n; i += 1) {
    const v = por.get(msAHoraCol(base + i * 3600000));
    if (typeof v !== 'number' || !Number.isFinite(v)) return null;
    mm += v;
  }
  return Math.round(mm * 100) / 100;
}

const redondearCelda = (la, lo) => (Number.isFinite(la) && Number.isFinite(lo) ? [Math.round(la * 1e4) / 1e4, Math.round(lo * 1e4) / 1e4] : null);

/**
 * Panorama del valle desde reciente.json. Devuelve null si el archivo no sirve para hablar de ahora:
 * si el modelo se leyo hace mas de 2 horas, si faltan horas del pronostico o si un acumulado esta
 * incompleto. Entonces la pagina le pregunta al modelo directamente.
 */
export function valleDeArchivo(datos, ahoraMs) {
  const leidoMs = datos?.fuentes?.modelo?.leidoMs;
  if (edadDelModelo(leidoMs, ahoraMs) === 'vencido' || edadDelModelo(datos?.generadoMs, ahoraMs) === 'vencido') return null;
  const puntos = (Array.isArray(datos.puntos) ? datos.puntos : [])
    .filter((x) => x.fuente === 'modelo')
    .map((x) => ({ id: x.id, nombre: x.nombre, celda: x.celda ?? null, acum: { h24: x.acum?.h24, d3: x.acum?.d3, d15: x.acum?.d15 }, mm6: sumaHorasFuturas(x.pron, ahoraMs) }));
  const completo = (x) => x.mm6 !== null && Object.values(x.acum).every((a) => a?.cobertura === 1 && ahoraMs - a.hastaMs <= MODELO_MAX_MS + 3600000);
  return puntos.length && puntos.every(completo) ? { ms: leidoMs, puntos } : null;
}

/** Panorama del valle desde la respuesta directa de Open-Meteo, un elemento por punto. */
export function valleDeModelo(respuestas, puntosFijos, ahoraMs) {
  return {
    ms: ahoraMs,
    puntos: respuestas.map((d, i) => {
      const hs = horasDeModelo(d.hourly);
      const futuras = proximasHoras(d.hourly, ahoraMs, 6);
      return {
        id: puntosFijos[i].id, nombre: puntosFijos[i].nombre, celda: redondearCelda(d.latitude, d.longitude),
        acum: { h24: acumuladoModelo(hs, ahoraMs, 24), d3: acumuladoModelo(hs, ahoraMs, 72), d15: acumuladoModelo(hs, ahoraMs, 360) },
        mm6: futuras.length === 6 ? Math.round(futuras.reduce((s, x) => s + x.mm, 0) * 100) / 100 : null,
      };
    }),
  };
}

/** Acumulados medidos por codigo, solo si el archivo y cada acumulado terminan hace menos de 2 horas. */
export function medidosVigentes(datos, ahoraMs) {
  const salida = {};
  if (edadDelModelo(datos?.generadoMs, ahoraMs) === 'vencido') return salida;
  for (const x of Array.isArray(datos.puntos) ? datos.puntos : []) {
    if (x.fuente !== 'medida' || !x.acum) continue;
    const bien = Object.entries(x.acum).filter(([, a]) => edadDelModelo(a?.hastaMs, ahoraMs) !== 'vencido');
    if (bien.length) salida[String(x.id).replace('siata:', '')] = Object.fromEntries(bien);
  }
  return salida;
}

/** Junta los lugares que caen en la misma celda del modelo: ahi el valor es uno solo. valor(p) da los mm. */
export function agruparPorCelda(puntos, valor) {
  const grupos = new Map();
  for (const p of puntos) {
    const k = p.celda ? p.celda.join(',') : p.id;
    if (!grupos.has(k)) grupos.set(k, { nombres: [], mm: valor(p) });
    grupos.get(k).nombres.push(p.nombre);
  }
  return [...grupos.values()].sort((a, b) => b.mm - a.mm || (a.nombres[0] < b.nombres[0] ? -1 : 1));
}

/** Los grupos que empatan en el primer puesto con el decimal que se muestra. */
export function primeros(grupos) {
  const d = (x) => Math.round(x.mm * 10);
  return grupos.filter((g) => d(g) === d(grupos[0]));
}

// ---------------------------------------------------------------------------
// IDEAM: un total diario no es firme solo porque llego
// ---------------------------------------------------------------------------

/** Registros esperados por dia (uno cada 10 minutos) y minimo para llamarlo total: 90 %. */
export const IDEAM_REGISTROS_DIA = 144;
export const IDEAM_REGISTROS_MIN = 130;
/** Desde este total se busca respaldo en las otras estaciones del dia. Decision propia. */
export const IDEAM_DUDOSO_MM = 100;

/** Marca cada fila de un mismo dia: 'firme', 'parcial' (faltan registros) o 'dudoso' (muy alto y sin respaldo). */
export function calidadIdeam(filas) {
  return filas.map((f, i) => {
    const otras = filas.filter((x, j) => j !== i && x.n >= IDEAM_REGISTROS_MIN).map((x) => x.mm);
    const respaldo = otras.some((mm) => mm >= f.mm * 0.1);
    const calidad = !(f.n >= IDEAM_REGISTROS_MIN) ? 'parcial' : f.mm >= IDEAM_DUDOSO_MM && !respaldo ? 'dudoso' : 'firme';
    return { ...f, calidad };
  });
}

/** Lluvia del modelo en las proximas 2 horas, desde bloques de 15 minutos (cada valor es la suma del bloque que termina en su hora). */
export function proximas2h(bloques, ahoraMs) {
  const t = bloques?.time;
  const p = bloques?.precipitation;
  if (!Array.isArray(t) || !Array.isArray(p)) return null;
  const vistos = t.map((x, i) => ({ fin: horaColAMs(x), mm: p[i] })).filter((x) => x.fin > ahoraMs && x.fin <= ahoraMs + 2 * 3600000 && Number.isFinite(x.mm));
  if (vistos.length < 8) return null;
  const primero = vistos.find((x) => x.mm >= 0.05);
  return { mm: Math.round(vistos.reduce((s, x) => s + x.mm, 0) * 10) / 10, desdeMs: primero ? primero.fin - 900000 : null };
}

/** Las proximas n horas del modelo. Cada fila es la hora que EMPIEZA en iniMs, con la lluvia que cae en ella. */
export function proximasHoras(h, ahoraMs, n = 6) {
  if (!Array.isArray(h?.time) || !Array.isArray(h?.precipitation)) return [];
  const actual = Math.floor(ahoraMs / 3600000) * 3600000;
  const valor = (serie, i) => numero(serie?.[i]);
  return h.time
    .map((x, i) => ({ iniMs: horaColAMs(x) - 3600000, mm: valor(h.precipitation, i), prob: valor(h.precipitation_probability, i), temp: valor(h.temperature_2m, i - 1), sensacion: valor(h.apparent_temperature, i - 1) }))
    .filter((x) => x.iniMs >= actual && x.mm !== null)
    .slice(0, n);
}

/** Convierte la serie horaria de Open-Meteo al formato de acumuladoModelo. */
export function horasDeModelo(h) {
  const salida = {};
  (h?.time ?? []).forEach((x, i) => {
    const v = numero(h.precipitation?.[i]);
    if (v !== null && v >= 0) salida[String(x).slice(0, 13)] = v;
  });
  return salida;
}

/** Lo escrito, sin lo que sobra: "barrio X", "comuna de X" y "X Medellin". */
function claveLugar(texto) {
  const q = normalizarDireccion(texto).replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
  const corto = q.replace(/^(el |la )?(barrio|sector|vereda|municipio|corregimiento|comuna)( de)? (?!\d)/, '').replace(/^(.+?) (de )?medellin$/, '$1');
  return corto || q;
}
const DEL_AREA = / (medellin|bello|itagui|envigado|sabaneta|la estrella|caldas|copacabana|girardota|barbosa)$/;
/** El municipio del Area Metropolitana escrito al final, sin tildes y en minusculas, o null. */
export const areaEscrita = (texto) => DEL_AREA.exec(normalizarDireccion(texto).replace(/[,.\s]+/g, ' ').trimEnd())?.[1] ?? null;
const nombresDe = (l) => [l.nombre, ...(l.alias ?? [])].map(claveLugar);

/** Lugares cuyo nombre o alias contiene lo escrito; primero los que son iguales y los que empiezan igual. */
export function buscarLugares(texto, lugares, n = 6) {
  const q = claveLugar(texto);
  if (q.length < 2) return [];
  const puntaje = (l) => Math.min(...nombresDe(l).map((k) => (k === q ? 0 : k.startsWith(q) ? 1 : k.includes(` ${q}`) ? 2 : k.includes(q) && q.length > 2 ? 3 : 9)));
  return lugares
    .map((l) => ({ l, p: puntaje(l) }))
    .filter((x) => x.p < 9)
    .sort((a, b) => a.p - b.p || (a.l.orden ?? 0) - (b.l.orden ?? 0) || a.l.nombre.localeCompare(b.l.nombre, 'es'))
    .slice(0, n)
    .map((x) => x.l);
}

/**
 * Decide si lo escrito es un solo lugar. Nunca escoge a ciegas: solo con un nombre igual, o cuando hay
 * una unica comuna, corregimiento o municipio que coincide. Si no, devuelve la lista para preguntar.
 * Un municipio de fuera del Area Metropolitana (cercano: true) solo entra directo con su nombre completo o un alias, y si
 * no se escribio un municipio del Area: "Santa Fe" y "San Pedro, Medellin" son otros sitios.
 * @returns {{estado:'ok'|'varios'|'nada', lugares:Array}}
 */
export function elegirLugar(texto, lugares) {
  const q = claveLugar(texto);
  const lista = buscarLugares(texto, lugares, 6);
  if (!lista.length) return { estado: 'nada', lugares: [] };
  const deAqui = areaEscrita(texto) !== null;
  const iguales = lista.filter((l) => nombresDe(l).includes(q) && !(l.cercano && deAqui));
  if (iguales.length) {
    const mejor = Math.min(...iguales.map((l) => l.orden ?? 0));
    const primero = iguales.find((l) => (l.orden ?? 0) === mejor);
    // Un barrio con el mismo nombre en otro municipio también se pregunta, aunque el otro sea una comuna.
    const top = iguales.filter((l) => (l.orden ?? 0) === mejor || (l.tipo === 'barrio' && l.mun !== primero.mun));
    return top.length === 1 ? { estado: 'ok', lugares: top } : { estado: 'varios', lugares: top };
  }
  const zonas = buscarLugares(texto, lugares, Infinity).filter((l) => (l.orden ?? 0) <= 1);
  return zonas.length === 1 && !zonas[0].cercano ? { estado: 'ok', lugares: zonas } : { estado: 'varios', lugares: lista };
}

/**
 * Estaciones del Metro que coinciden con lo escrito. pidio: escribio "estacion", "metro" o "parada".
 * @returns {{pidio:boolean, resto:string, sitios:Array}} primero las de nombre igual; si hay iguales, solo esas
 */
export function buscarEstacionMetro(texto, sitios = []) {
  const limpio = (s) => normalizarDireccion(s).replace(/[-().,]/g, ' ').replace(/\s+/g, ' ').trim();
  const q = limpio(texto);
  const pedida = q.replace(/^(la |el )?(estacion|parada|metro|tranvia|metrocable)( del?)?( metro| tranvia| metrocable)?( de)?( la| el)? /, '').replace(/ (del )?metro( medellin)?$/, '');
  const resto = pedida.replace(/ medellin$/, '');
  if (pedida === q || resto.length < 3) return { pidio: false, resto: q, sitios: [] };
  const clave = (s) => limpio(s.nombre).replace(/^(la|el) /, '');
  const iguales = sitios.filter((s) => clave(s) === resto);
  return { pidio: true, resto, sitios: iguales.length ? iguales : sitios.filter((s) => ` ${clave(s)}`.includes(` ${resto}`)).slice(0, 6) };
}

/** El municipio cercano que trae escrito una direccion al final, o undefined. */
export function cercanoEscrito(texto, cercanos) {
  const q = normalizarDireccion(texto).replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
  return cercanos.find((c) => [c.nombre, ...(c.alias ?? [])].some((n) => q.endsWith(` ${normalizarDireccion(n)}`)));
}

/** El lugar conocido mas cercano a un punto, si queda a menos de maxKm. */
export function lugarCercano(lat, lon, lugares, maxKm = 2) {
  return cercanas(lat, lon, lugares, { n: 1, radioKm: maxKm })[0] ?? null;
}

// ---------------------------------------------------------------------------
// Direcciones de Medellin (se resuelven en el dispositivo, sin enviarlas a nadie)
// ---------------------------------------------------------------------------

const ABREV = {
  cra: 'carrera', cr: 'carrera', kr: 'carrera', kra: 'carrera', carr: 'carrera', carrera: 'carrera',
  cl: 'calle', cll: 'calle', cal: 'calle', calle: 'calle',
  cq: 'circular', circ: 'circular', circular: 'circular',
  tv: 'transversal', trv: 'transversal', transv: 'transversal', tr: 'transversal', transversal: 'transversal',
  dg: 'diagonal', diag: 'diagonal', diagonal: 'diagonal',
  av: 'avenida', avda: 'avenida', avenida: 'avenida',
};

/** Minusculas, sin tildes, con abreviaturas de via expandidas y espacios limpios. */
export function normalizarDireccion(texto) {
  let t = String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/n[°º.]\s*/g, '#')
    .replace(/\bno\.?\s*(?=\d)/g, '#')
    .replace(/#/g, ' # ')
    .replace(/[,;.]/g, ' ')
    .replace(/(\d)\s*([a-z])\b/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
  t = t
    .split(' ')
    .map((w) => ABREV[w] ?? w)
    .join(' ');
  return t.replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------------------
// Descarga
// ---------------------------------------------------------------------------

/** CSV con comillas cuando hace falta. columnas = [[clave, encabezado], ...]. */
export function aCSV(filas, columnas) {
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const cab = columnas.map(([, h]) => esc(h)).join(',');
  return [cab, ...filas.map((f) => columnas.map(([k]) => esc(f[k])).join(','))].join('\n') + '\n';
}
