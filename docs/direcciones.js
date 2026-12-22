// Busqueda de direcciones del Valle de Aburra, resuelta en el dispositivo: lo que la persona escribe no sale de su
// celular. Sin DOM. Los datos (geo/calles.idx.json y geo/limites.json) los genera geo/indice.mjs con
// (c) OpenStreetMap contributors (ODbL).

const R_TIERRA = 6371008.8;
const rad = Math.PI / 180;

export function metros(lat1, lon1, lat2, lon2) {
  const x = (lon2 - lon1) * rad * Math.cos(((lat1 + lat2) / 2) * rad);
  return Math.hypot(x, (lat2 - lat1) * rad) * R_TIERRA;
}

// ---------------------------------------------------------------------------
// Texto y nomenclatura
// ---------------------------------------------------------------------------

const ABREV = {
  cra: 'carrera', cr: 'carrera', kr: 'carrera', kra: 'carrera', k: 'carrera', carr: 'carrera', crr: 'carrera',
  cl: 'calle', cll: 'calle', cal: 'calle', cle: 'calle',
  cq: 'circular', cir: 'circular', circ: 'circular', cirular: 'circular',
  tv: 'transversal', trv: 'transversal', transv: 'transversal', tr: 'transversal', trans: 'transversal',
  dg: 'diagonal', diag: 'diagonal', dig: 'diagonal',
  av: 'avenida', avda: 'avenida', ave: 'avenida',
};
const TIPO = { calle: 'c', carrera: 'k', circular: 'q', transversal: 't', diagonal: 'd', avenida: 'a' };
const NOMBRE_TIPO = { c: 'Calle', k: 'Carrera', q: 'Circular', t: 'Transversal', d: 'Diagonal', a: 'Avenida' };

/** Minusculas, sin tildes, abreviaturas de via expandidas, "#" suelto y espacios limpios. */
export function normalizar(texto) {
  const t = String(texto ?? '')
    .slice(0, 160)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(?:n[°º]|nro\.?|num\.?|numero|no\.?)\s*(?=\d)/g, ' # ')
    .replace(/#/g, ' # ')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[,;.()'"°º]/g, ' ')
    .replace(/\s*-\s*/g, '-')
    .replace(/\b(cra|cr|kr|kra|k|cl|cll|cq|tv|tr|dg|av|calle|carrera)(?=\d)/g, '$1 ')
    .replace(/\s+/g, ' ')
    .trim();
  return t.split(' ').map((w) => ABREV[w] ?? w).join(' ');
}

// numero, letras, bis, letra despues del bis y punto cardinal
const NUM = String.raw`(\d{1,3})(?:\s?(?!bis\b|sur\b|con\b)([a-h]{1,3})(?![a-z])|([i-z])(?![a-z]))?(?:\s?(bis)(?![a-z])(?:\s?([a-h])(?![a-z]))?)?(?:\s?(sur|norte|este|oeste)(?![a-z]))?`;
const RE_VIA = new RegExp(String.raw`^(calle|carrera|circular|transversal|diagonal|avenida)(?:\s(calle|carrera))?\s?${NUM}`);
const RE_NUM = new RegExp(String.raw`^${NUM}`);
const RE_PLACA = new RegExp(String.raw`^(?:#\s?)?${NUM}(?:\s?#\s?|-|\s)(\d{1,3})(?![0-9a-z])(?:\s(sur|este)(?![a-z]))?`);

function designacion(tipo, m, i) {
  return { tipo, num: Number(m[i]), letra: m[i + 1] ?? m[i + 2] ?? '', bis: m[i + 3] ? `bis${m[i + 4] ?? ''}` : '', cardinal: m[i + 5] ?? '' };
}

/** Clave corta de una via: "k70", "c44a", "c5s" (sur), "k10e" (este), "c31abis". */
export function claveVia(v) {
  const card = { sur: 's', este: 'e', norte: 'n', oeste: 'o' }[v.cardinal] ?? '';
  return `${v.tipo}${v.num}${v.letra}${v.bis}${card ? `_${card}` : ''}`;
}

const RE_CLAVE = /^([ckqtda])(\d+)([a-z]*?)(bis[a-h]?)?(?:_([seno]))?$/;
function leerClave(k) {
  const m = RE_CLAVE.exec(k);
  return m && { tipo: m[1], num: Number(m[2]), letra: m[3], bis: m[4] ?? '', cardinal: { s: 'sur', e: 'este', n: 'norte', o: 'oeste' }[m[5]] ?? '' };
}

/** Via al comienzo de un texto ya normalizado, o null. */
export function leerVia(t) {
  const m = RE_VIA.exec(t);
  if (!m) return null;
  return { via: designacion(TIPO[m[2] ?? m[1]], m, 3), resto: t.slice(m[0].length).trim() };
}

/** Parte distintiva del nombre de una via: "Avenida El Poblado" y "el poblado" dan "poblado". */
export function nucleoNombre(nombre) {
  return normalizar(nombre)
    .replace(/^(?:(?:avenida|autopista|boulevard|bulevar|calle|carrera|transversal|diagonal|circular|via|la|el|las|los|de|del) )+/, '')
    .trim();
}

// ---------------------------------------------------------------------------
// Limites
// ---------------------------------------------------------------------------

function prepararZonas(limites) {
  const e = limites.escala;
  return limites.zonas.map(([t, nombre, anillos]) => {
    const caja = [Infinity, Infinity, -Infinity, -Infinity];
    const g = anillos.map((a) => {
      const p = [];
      let x = 0;
      let y = 0;
      for (let i = 0; i < a.length; i += 2) {
        x += a[i];
        y += a[i + 1];
        p.push(x / e, y / e);
        caja[0] = Math.min(caja[0], x / e);
        caja[1] = Math.min(caja[1], y / e);
        caja[2] = Math.max(caja[2], x / e);
        caja[3] = Math.max(caja[3], y / e);
      }
      return p;
    });
    return { t, nombre, g, caja };
  });
}

function dentro(z, lon, lat) {
  if (lon < z.caja[0] || lon > z.caja[2] || lat < z.caja[1] || lat > z.caja[3]) return false;
  let si = false;
  for (const p of z.g) {
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      if (p[i + 1] > lat !== p[j + 1] > lat && lon < ((p[j] - p[i]) * (lat - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) si = !si;
    }
  }
  return si;
}

// ---------------------------------------------------------------------------
// Buscador
// ---------------------------------------------------------------------------

/** Los diez municipios del Area Metropolitana del Valle de Aburra. El buscador no sale de ellos. */
export const MUNICIPIOS = ['Medellín', 'Bello', 'Itagüí', 'Envigado', 'Sabaneta', 'La Estrella', 'Caldas', 'Copacabana', 'Girardota', 'Barbosa'];
const ORDEN_MUN = MUNICIPIOS;

/**
 * Municipios cercanos con su centro urbano dentro del mapa. Solo salen si la persona escribe el nombre: una direccion
 * suelta se busca unicamente en el Area Metropolitana. [nombre en OpenStreetMap, otras formas de escribirlo]
 */
export const VECINOS = new Map([
  ['Rionegro', []], ['Guarne', []], ['Marinilla', []], ['El Carmen de Viboral', ['carmen de viboral', 'el carmen']], ['La Ceja', ['la ceja del tambo']],
  ['El Retiro', ['retiro']], ['El Santuario', ['santuario']], ['San Vicente', ['san vicente ferrer']], ['Amagá', []], ['Angelópolis', []], ['Heliconia', []],
  ['San Jerónimo', []], ['San Pedro de Los Milagros', ['san pedro']], ['Donmatías', ['don matias']], ['Concepción', []], ['El Peñol', ['penol']],
  ['Santa Fe de Antioquia', ['santafe de antioquia', 'santa fe']], ['Sopetrán', []],
]);

// Otros municipios y ciudades que la gente escribe al final de una direccion. Sin esta lista, "Calle 10 #5-20 Bogota"
// terminaria en una calle 10 de aqui.
const DE_AFUERA = ['la union', 'santo domingo', 'ebejico', 'armenia mantequilla', 'fredonia', 'titiribi', 'santa barbara', 'montebello', 'entrerrios', 'santa rosa de osos', 'cisneros', 'guatape', 'cocorna', 'bogota', 'cali', 'barranquilla', 'cartagena', 'bucaramanga', 'pereira', 'manizales', 'armenia', 'ibague', 'cucuta', 'santa marta', 'monteria', 'villavicencio', 'pasto', 'neiva', 'soacha', 'apartado', 'turbo', 'caucasia'];
const RE_AFUERA = new RegExp(`(?:^|\\d[a-z]{0,3}\\b.*? )(?:en )?(?:${DE_AFUERA.join('|')})(?: antioquia| colombia)?$`);

/** true si lo escrito nombra un municipio que el mapa no cubre ("Calle 10 #5-20 Bogota", "Guatape"). */
export function fueraDelArea(texto) {
  return RE_AFUERA.test(normalizar(texto));
}

// Lo que puede ir después de la placa sin cambiar el sitio: apartamento, torre, barrio y parecidos.
const RE_COMPLEMENTO = /^(?:(?:apto|apartamento|ap|piso|torre|bloque|bl|int|interior|casa|local|oficina|of|edificio|ed|urbanizacion|urb|unidad|conjunto|cc|barrio|br|sector|vereda|antioquia|colombia)(?![a-z]).*|\d.*)$/;
/**
 * Lo escrito al final de una dirección que el buscador no usó ("tunja" en "Calle 47 #70-20 Tunja"), o ''.
 * La página lo dice, para que nadie crea que se tuvo en cuenta. conocidos = nombres de aquí, ya normalizados.
 */
export function sobrante(texto, conocidos = []) {
  const v = leerVia(normalizar(texto));
  const p = v && RE_PLACA.exec(v.resto);
  if (!p) return '';
  const fin = v.resto.slice(p[0].length).trim();
  return !fin || RE_COMPLEMENTO.test(fin) || conocidos.some((c) => ` ${fin} `.includes(` ${c} `)) ? '' : fin;
}
const ORDEN_TIPO = { municipio: 0, comuna: 1, barrio: 2, lugar: 3 };

// Precision declarada, en metros: percentil 90 del error en la mitad de ajuste de la muestra, sin contar los casos
// donde el sector elegido estaba mal (mas de 1 km). "cruce" (esquinas) no se ha medido. Ver geo/README.md.
export const PRECISION = Object.freeze({ direccion: 70, sinCruceExacto: 270, cruce: 30, sinSentido: 210 });

// Map.groupBy no existe en celulares de hace un par de anos.
function agruparPor(lista, clave) {
  const m = new Map();
  for (const x of lista) {
    const k = clave(x);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(x);
  }
  return m;
}

const orden = (d) => d.num * 10000 + [...d.letra].reduce((s, c, i) => s + (c.charCodeAt(0) - 96) * [200, 10, 1][i], 0) + (d.bis ? 5 : 0);

/** Arma el buscador con el indice y los limites ya cargados. */
export function crearBuscador(indice, limites) {
  const zonas = prepararZonas(limites);
  const claves = indice.claves;
  const n = indice.lat.length;
  const lat = new Float64Array(n);
  const lon = new Float64Array(n);
  const deVia = claves.map(() => []);
  const clavesDe = new Array(n);
  for (let i = 0, la = 0, lo = 0, j = 0; i < n; i++) {
    la += indice.lat[i];
    lo += indice.lon[i];
    lat[i] = la / 1e5;
    lon[i] = lo / 1e5;
    const k = indice.n[i];
    clavesDe[i] = indice.k.slice(j, j + k);
    for (const v of clavesDe[i]) deVia[v].push(i);
    j += k;
  }
  const idClave = new Map(claves.map((k, i) => [k, i]));
  const datos = claves.map(leerClave);
  const nombres = new Map(Object.entries(indice.nombres));
  const sitios = indice.sitios.map(([nombre, tipo, la, lo, precisionM, alias]) => ({
    nombre, tipo, lat: la / 1e5, lon: lo / 1e5, precisionM, nombres: [normalizar(nombre), ...(alias ?? []).map(normalizar)],
  }));

  function zonaDe(la, lo) {
    const z = { municipio: null, comuna: null, barrio: null };
    let vereda = null;
    for (const x of zonas) {
      if (!dentro(x, lo, la)) continue;
      if (x.t === 'm') z.municipio ??= x.nombre;
      else if (x.t === 'c' || x.t === 'g') z.comuna ??= x.nombre;
      else if (x.t === 'b') z.barrio ??= x.nombre;
      else vereda ??= x.nombre;
    }
    z.barrio ??= vereda;
    return z;
  }

  const corregimientos = new Set(zonas.filter((z) => z.t === 'g').map((z) => z.nombre));
  const cache = new Map();
  function zonaPunto(i) {
    if (!cache.has(i)) {
      const z = zonaDe(lat[i], lon[i]);
      // La numeracion se repite entre municipios y en los corregimientos de Medellin: esos son grupos aparte.
      const corr = corregimientos.has(z.comuna) ? z.comuna : '';
      cache.set(i, { ...z, grupo: `${z.municipio ?? ''}|${corr}`, corr });
    }
    return cache.get(i);
  }

  // Donde se permite buscar en esta consulta. Por defecto, solo el Area Metropolitana.
  const metropolitano = (z) => MUNICIPIOS.includes(z.municipio);
  let ambito = metropolitano;
  const puntosDe = (v) => deVia[v].filter((i) => ambito(zonaPunto(i)));

  const ordenGrupo = (z) => {
    const m = ORDEN_MUN.indexOf(z.municipio);
    return (m < 0 ? ORDEN_MUN.length : m) * 2 + (z.corr ? 1 : 0);
  };
  const lugarTexto = (z) => [z.barrio, z.comuna, z.municipio].filter(Boolean).join(', ');

  /** Claves de via que corresponden a una designacion escrita, con los reemplazos razonables. */
  function idsDe(v) {
    const exacta = idClave.get(claveVia(v));
    if (exacta !== undefined) return [exacta];
    if (v.tipo !== 'a') return [];
    return ['k', 'c'].map((tipo) => idClave.get(claveVia({ ...v, tipo }))).filter((x) => x !== undefined);
  }

  /** Lee la via del comienzo del texto: por numero o por nombre ("san juan", "avenida el poblado"). */
  function viaInicial(t) {
    const sinArticulo = t.replace(/^(?:la|el) (?=(?:calle|carrera|\d))/, '');
    const v = leerVia(sinArticulo);
    if (v) return { ids: idsDe(v.via), via: v.via, resto: v.resto };
    const palabras = t.split(' ');
    for (let k = Math.min(palabras.length, 7); k > 0; k--) {
      const trozo = palabras.slice(0, k).join(' ');
      const ids = nombres.get(nucleoNombre(trozo));
      if (ids) return { ids, via: null, nombre: trozo, resto: palabras.slice(k).join(' ') };
    }
    return null;
  }

  function agrupar(cands, radio = 250) {
    const salida = [];
    for (const i of cands) {
      const g = zonaPunto(i).grupo;
      const c = salida.find((x) => x.grupo === g && x.puntos.some((j) => metros(lat[i], lon[i], lat[j], lon[j]) < radio));
      if (c) c.puntos.push(i);
      else salida.push({ grupo: g, puntos: [i] });
    }
    for (const c of salida) {
      c.lat = c.puntos.reduce((s, i) => s + lat[i], 0) / c.puntos.length;
      c.lon = c.puntos.reduce((s, i) => s + lon[i], 0) / c.puntos.length;
      c.z = zonaPunto(c.puntos[0]);
    }
    return salida;
  }

  /** Orden de preferencia del tipo de la via que cruza. La existencia del cruce es la que manda. */
  const preferidos = (tipo) => (tipo === 'c' ? 'ktdqac' : tipo === 'k' ? 'cdtqak' : tipo === 'd' ? 'ktcqda' : 'ckdqta');

  function cruces(ids, filtro) {
    const salida = [];
    for (const v of ids) {
      for (const i of puntosDe(v)) {
        for (const o of clavesDe[i]) {
          if (!ids.includes(o) && datos[o] && filtro(datos[o], o)) {
            salida.push([i, datos[o]]);
            break;
          }
        }
      }
    }
    return salida;
  }

  /** Cruces de las vias `ids` con la via pedida (numero y letra). Devuelve grupos, uno por sector. */
  function buscarCruce(ids, tipoVia, c) {
    const igual = (d) => d.num === c.num && d.letra === c.letra && d.bis === c.bis;
    let todos = cruces(ids, igual);
    const conCardinal = todos.filter(([, d]) => d.cardinal === c.cardinal);
    if (conCardinal.length) todos = conCardinal;
    else if (c.cardinal) return [];
    const porGrupo = agruparPor(todos, ([i]) => zonaPunto(i).grupo);
    const salida = [];
    for (const lista of porGrupo.values()) {
      let elegidos = lista;
      if (c.tipo) elegidos = lista.filter(([, d]) => d.tipo === c.tipo);
      if (!elegidos.length || !c.tipo) {
        const pref = preferidos(tipoVia);
        const mejor = Math.min(...lista.map(([, d]) => pref.indexOf(d.tipo)));
        elegidos = lista.filter(([, d]) => pref.indexOf(d.tipo) === mejor);
      }
      const d = elegidos[0][1];
      for (const g of agrupar(elegidos.map(([i]) => i))) salida.push({ ...g, d });
    }
    return salida;
  }

  /** Desde un cruce, avanza `placa` metros hacia la calle siguiente siguiendo los cruces de la via. */
  function ubicarPlaca(ids, g, placa) {
    const base = orden(g.d);
    const vecinos = cruces(ids, (d) => d.tipo === g.d.tipo && d.cardinal === g.d.cardinal && orden(d) !== base)
      .filter(([i]) => zonaPunto(i).grupo === g.grupo)
      .map(([i, d]) => ({ i, r: orden(d), m: metros(g.lat, g.lon, lat[i], lon[i]) }))
      .filter((x) => x.m > 15 && x.m < 320);
    const mejor = (lista, signo) => lista.sort((p, q) => signo * (p.r - q.r) || p.m - q.m)[0];
    let sig = mejor(vecinos.filter((x) => x.r > base && x.r - base <= 25000), 1);
    let sentido = 1;
    if (!sig) {
      sig = mejor(vecinos.filter((x) => x.r < base && base - x.r <= 25000), -1);
      sentido = -1;
    }
    if (!sig) return { lat: g.lat, lon: g.lon, precisionM: PRECISION.sinSentido };
    // La placa son los metros desde la esquina: 950 en una cuadra de 100 es un error al escribir, no una dirección.
    if (placa > 250 && placa > sig.m * 2.5) return null;
    const f = Math.min(placa, sig.m * (sentido > 0 ? 0.9 : 1.5)) / sig.m;
    return {
      lat: g.lat + sentido * (lat[sig.i] - g.lat) * f,
      lon: g.lon + sentido * (lon[sig.i] - g.lon) * f,
      precisionM: placa > sig.m * 1.3 ? PRECISION.sinSentido : PRECISION.direccion,
    };
  }

  /** La via no cruza exactamente ese numero: se interpola entre el anterior y el siguiente que si existen. */
  function entreCruces(ids, c) {
    const meta = orden(c);
    const lista = cruces(ids, (d) => d.cardinal === c.cardinal && (c.tipo ? d.tipo === c.tipo : true) && Math.abs(d.num - c.num) <= 2)
      .map(([i, d]) => ({ i, r: orden(d), d }));
    const salida = [];
    for (const items of agruparPor(lista, (x) => zonaPunto(x.i).grupo).values()) {
      let par = null;
      for (const a of items) {
        if (a.r >= meta) continue;
        for (const b of items) {
          if (b.r <= meta || b.d.tipo !== a.d.tipo) continue;
          const m = metros(lat[a.i], lon[a.i], lat[b.i], lon[b.i]);
          const costo = (meta - a.r) + (b.r - meta) + m * 20;
          if (m < 450 && (!par || costo < par.costo)) par = { a, b, m, costo };
        }
      }
      if (!par) continue;
      const f = (meta - par.a.r) / (par.b.r - par.a.r);
      salida.push({
        grupo: zonaPunto(par.a.i).grupo, z: zonaPunto(par.a.i), d: c, aprox: Math.max(PRECISION.sinCruceExacto, Math.round(par.m / 2)),
        lat: lat[par.a.i] + (lat[par.b.i] - lat[par.a.i]) * f, lon: lon[par.a.i] + (lon[par.b.i] - lon[par.a.i]) * f,
      });
    }
    return salida;
  }

  /** Las dos vias no se tocan en el mapa: el punto de la via pedida que mas se acerca a la otra, si queda cerca. */
  function casiCruces(ids, c) {
    const otras = claves.flatMap((_, v) => {
      const d = datos[v];
      return d && d.num === c.num && d.letra === c.letra && d.cardinal === c.cardinal && (!c.tipo || d.tipo === c.tipo) && !ids.includes(v) ? [v] : [];
    });
    const porGrupo = new Map();
    for (const i of ids.flatMap(puntosDe)) {
      for (const v of otras) {
        for (const j of deVia[v]) {
          if (Math.abs(lat[i] - lat[j]) > 0.0025 || Math.abs(lon[i] - lon[j]) > 0.0025) continue;
          const m = metros(lat[i], lon[i], lat[j], lon[j]);
          const g = zonaPunto(i).grupo;
          if (m < 250 && !(porGrupo.get(g)?.m <= m)) porGrupo.set(g, { i, m, d: datos[v] });
        }
      }
    }
    return [...porGrupo].map(([grupo, { i, m, d }]) => ({ grupo, z: zonaPunto(i), d, lat: lat[i], lon: lon[i], aprox: Math.max(PRECISION.sinCruceExacto, Math.round(m)) }));
  }

  const rotulo = (v, nombre) =>
    v ? [NOMBRE_TIPO[v.tipo], `${v.num}${v.letra.toUpperCase()}${v.bis ? ' bis' : ''}`, v.cardinal && v.cardinal[0].toUpperCase() + v.cardinal.slice(1)].filter(Boolean).join(' ') : titulo(nombre);
  const titulo = (s) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());

  function armar(tipo, nombre, p, precisionM, z, nota) {
    const la = Math.round(p.lat * 1e6) / 1e6;
    const lo = Math.round(p.lon * 1e6) / 1e6;
    const aqui = zonaDe(la, lo);
    return { tipo, nombre, detalle: [lugarTexto(aqui.municipio ? aqui : z), nota].filter(Boolean).join('. '), lat: la, lon: lo, precisionM: Math.round(precisionM), _o: ordenGrupo(z) };
  }

  function cerrar(lista) {
    const salida = [];
    for (const r of lista.sort((a, b) => (a.precisionM >= PRECISION.sinCruceExacto) - (b.precisionM >= PRECISION.sinCruceExacto) || a._o - b._o || a.precisionM - b.precisionM)) {
      if (salida.some((s) => s.nombre === r.nombre && metros(s.lat, s.lon, r.lat, r.lon) < 300)) continue;
      salida.push(r);
    }
    return salida.slice(0, 6).map(({ _o, ...r }) => r);
  }

  function resolver(t) {
    const v = viaInicial(t);
    if (!v || !v.ids.length) return null;
    const tipoVia = v.via?.tipo ?? datos[v.ids.find((i) => datos[i]) ?? -1]?.tipo ?? '';
    const nombreVia = rotulo(v.via, v.nombre);
    // En una via con nombre, sus claves de numero tambien cuentan como "la misma via".
    const ids = v.ids;
    let resto = v.resto;

    const con = /^(?:con|y|x|esquina)\s+(?:la |el )?(.*)$/.exec(resto);
    let cruce = null;
    let otro = null;
    let placa = null;
    if (con) {
      const b = leerVia(con[1]);
      const m = !b && RE_NUM.exec(con[1]);
      if (b) cruce = b.via;
      else if (m) cruce = designacion('', m, 1);
      else {
        otro = viaInicial(con[1]);
        if (!otro) return [];
      }
    } else {
      const conTipo = leerVia(resto.replace(/^#\s?/, ''));
      const p = RE_PLACA.exec(resto);
      if (p) {
        cruce = designacion('', p, 1);
        placa = Number(p[7]);
        if (p[8] && !cruce.cardinal) cruce.cardinal = p[8];
      } else if (conTipo) cruce = conTipo.via;
      else {
        const m = RE_NUM.exec(resto.replace(/^#\s?/, ''));
        if (m) cruce = designacion('', m, 1);
        else if (resto.startsWith('#') || /^\d/.test(resto)) return [];
      }
    }

    if (otro) {
      const s = new Set(otro.ids);
      const pts = ids.flatMap(puntosDe).filter((i) => clavesDe[i].some((k) => s.has(k)));
      return cerrar(agrupar([...new Set(pts)]).map((g) => armar('cruce', `${nombreVia} con ${rotulo(otro.via, otro.nombre)}`, g, PRECISION.cruce, g.z)));
    }

    if (!cruce) {
      // Solo la via: se da un punto unicamente si es corta; si no, falta el cruce.
      return cerrar(agrupar(ids.flatMap(puntosDe), 400).flatMap((g) => {
        const lejos = Math.max(...g.puntos.map((i) => metros(g.lat, g.lon, lat[i], lon[i])));
        if (g.puntos.length < 2 || lejos > 700) return [];
        const cerca = g.puntos.reduce((a, i) => (metros(g.lat, g.lon, lat[i], lon[i]) < metros(g.lat, g.lon, lat[a], lon[a]) ? i : a));
        return [armar('lugar', nombreVia, { lat: lat[cerca], lon: lon[cerca] }, lejos, g.z, 'Es toda la vía: escribe el cruce para ubicarte mejor')];
      }));
    }

    const nombreCruce = (d) => rotulo(cruce.tipo ? cruce : d, '');
    const hallados = buscarCruce(ids, tipoVia, cruce);
    const nombre = (d) =>
      placa === null ? `${nombreVia} con ${nombreCruce(d)}`
        : `${nombreVia} #${cruce.num}${cruce.letra.toUpperCase()}${cruce.bis ? ' bis' : ''}${d.cardinal === 'sur' ? ' Sur' : d.cardinal === 'este' ? ' Este' : ''}-${String(placa).padStart(2, '0')}`;
    const salida = hallados.flatMap((g) => {
      if (placa === null) return armar('cruce', nombre(g.d), g, PRECISION.cruce, g.z);
      const p = ubicarPlaca(ids, g, placa);
      return p === null ? [] : armar('direccion', nombre(g.d), p, p.precisionM, g.z);
    });
    const ya = new Set(hallados.map((g) => g.grupo));
    for (const g of [...entreCruces(ids, cruce), ...casiCruces(ids, cruce)]) {
      if (ya.has(g.grupo)) continue;
      ya.add(g.grupo);
      const d = { ...cruce, tipo: cruce.tipo || (tipoVia === 'c' ? 'k' : 'c') };
      salida.push(armar(placa === null ? 'cruce' : 'direccion', nombre(d), g, g.aprox, g.z, 'Aproximado: el cruce no está en el mapa'));
    }
    return cerrar(salida);
  }

  function buscarSitio(t) {
    const q = t.replace(/^(?:barrio|br|vereda|municipio de|sector) /, '');
    if (q.length < 3) return [];
    const palabras = q.split(' ').filter((p) => !['de', 'del', 'la', 'el', 'las', 'los'].includes(p));
    if (!palabras.length) return [];
    const hallados = [];
    for (const s of sitios) {
      let p = 9;
      for (const nom of s.nombres) {
        if (nom === q) p = Math.min(p, 0);
        else if (nom.startsWith(q)) p = Math.min(p, 1);
        else if (palabras.every((w) => ` ${nom}`.includes(` ${w}`))) p = Math.min(p, 2);
      }
      if (p < 9) {
        const z = zonaDe(s.lat, s.lon);
        if (!ambito(z)) continue;
        hallados.push({ s, p, z, o: ordenGrupo({ ...z, corr: '' }) });
      }
    }
    hallados.sort((a, b) => a.p - b.p || ORDEN_TIPO[a.s.tipo] - ORDEN_TIPO[b.s.tipo] || a.o - b.o || a.s.nombre.localeCompare(b.s.nombre, 'es'));
    const salida = [];
    for (const { s, z } of hallados) {
      if (salida.some((r) => normalizar(r.nombre) === normalizar(s.nombre) && metros(r.lat, r.lon, s.lat, s.lon) < 2000)) continue;
      const det = [z.comuna, z.municipio].filter((x) => x && x !== s.nombre).join(', ');
      salida.push({ tipo: s.tipo, nombre: s.nombre, detalle: det, lat: s.lat, lon: s.lon, precisionM: s.precisionM });
      if (salida.length === 6) break;
    }
    return salida;
  }

  // Municipio o corregimiento escrito despues de la direccion: filtra, no adivina otro.
  const filtros = zonas.filter((z) => z.t === 'm' || z.t === 'g')
    .flatMap((z) => [z.nombre, ...(VECINOS.get(z.nombre) ?? [])].map((n) => ({ nombre: z.nombre, q: normalizar(n), t: z.t })))
    .sort((a, b) => b.q.length - a.q.length);

  const nombresVecinos = new Map([...VECINOS].flatMap(([n, otros]) => [n, ...otros].map((x) => [normalizar(x), n])));

  function buscar(texto) {
    let t = normalizar(texto);
    if (!t) return [];
    let filtro = null;
    for (const f of filtros) {
      // solo despues de un numero, para no confundir la via "Avenida Las Vegas" o el barrio con el municipio
      const re = new RegExp(`(\\d[a-z]{0,3}\\b.*?) (?:en )?${f.q}(?= |$)`);
      if (re.test(t)) {
        filtro = f;
        t = t.replace(re, '$1').trim();
        break;
      }
    }
    ambito = !filtro ? metropolitano : filtro.t === 'm' ? (z) => z.municipio === filtro.nombre : (z) => z.comuna === filtro.nombre;
    // Sin numeros ni "con", "El Poblado" o "Bello" son un lugar antes que una via que se llame parecido.
    const esLugar = !/\d| (?:con|y|x|esquina) /.test(t);
    let salida = esLugar ? buscarSitio(t) : [];
    // El nombre completo de un municipio cercano gana, salvo que aqui haya un lugar que se llame igual ("San Pedro").
    if (esLugar && nombresVecinos.has(t) && normalizar(salida[0]?.nombre ?? '') !== t) {
      ambito = (z) => z.municipio === nombresVecinos.get(t);
      salida = buscarSitio(normalizar(nombresVecinos.get(t)));
      ambito = metropolitano;
    }
    if (!salida.length && fueraDelArea(texto)) return [];
    if (!salida.length) salida = resolver(t) ?? buscarSitio(t);
    // Un lugar que no existe aqui si puede estar en un municipio cercano: "Rionegro" o "Alto del Medio, Marinilla".
    if (!salida.length && esLugar && !filtro) {
      ambito = (z) => VECINOS.has(z.municipio);
      salida = buscarSitio(t);
      ambito = metropolitano;
    }
    return salida;
  }

  return { buscar, zonaDe };
}

const cargas = new Map();

/** Baja el indice y los limites una sola vez (llamar al enfocar el buscador). */
export function cargarDirecciones(base = 'geo/') {
  if (!cargas.has(base)) {
    const bajar = async (n) => {
      const r = await fetch(base + n);
      if (!r.ok) throw new Error(`${n}: HTTP ${r.status}`);
      return r.json();
    };
    const p = Promise.all([bajar('calles.idx.json'), bajar('limites.json')]).then(([i, l]) => crearBuscador(i, l));
    p.catch(() => cargas.delete(base));
    cargas.set(base, p);
  }
  return cargas.get(base);
}
