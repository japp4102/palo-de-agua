// Genera docs/geo/calles.idx.json y docs/geo/limites.json a partir de _fuentes-osm.
// Uso: node geo/indice.mjs [carpeta_fuentes]   (por defecto, la carpeta que contiene al repositorio)
// (c) OpenStreetMap contributors (ODbL). No usa las etiquetas addr:* de los edificios: esas quedan para medir.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { normalizar, leerVia, claveVia, nucleoNombre, crearBuscador, metros, MUNICIPIOS, VECINOS } from '../docs/direcciones.js';
import { LUGARES } from '../docs/puntos.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fuentes = path.resolve(process.argv[2] ?? path.join(repo, '..'), '_fuentes-osm');
const salida = path.join(repo, 'docs', 'geo');
const leer = (...n) => [...new Map(n.flatMap((x) => JSON.parse(readFileSync(path.join(fuentes, x), 'utf8')).elements).map((e) => [`${e.type}${e.id}`, e])).values()];
const CAJA = { lon0: -75.92, lon1: -75.2, lat0: 5.99, lat1: 6.62 };
const enCaja = (lat, lon) => lat >= CAJA.lat0 && lat <= CAJA.lat1 && lon >= CAJA.lon0 && lon <= CAJA.lon1;

// ---------------- limites ----------------
const ESCALA = 1e5;
const CORREGIMIENTOS = new Set(['Altavista', 'San Sebastián de Palmitas', 'San Cristóbal', 'San Antonio de Prado', 'Santa Elena']);

function simplificar(p, tol) {
  if (p.length < 3) return p;
  const guardar = new Uint8Array(p.length);
  guardar[0] = guardar[p.length - 1] = 1;
  const pila = [[0, p.length - 1]];
  const kx = 110600;
  const ky = 111200;
  while (pila.length) {
    const [a, b] = pila.pop();
    const ax = p[a][0] * kx, ay = p[a][1] * ky, dx = p[b][0] * kx - ax, dy = p[b][1] * ky - ay, l2 = dx * dx + dy * dy;
    let max = 0, i = -1;
    for (let j = a + 1; j < b; j++) {
      const x = p[j][0] * kx - ax, y = p[j][1] * ky - ay;
      const t = l2 ? Math.max(0, Math.min(1, (x * dx + y * dy) / l2)) : 0;
      const d = Math.hypot(x - t * dx, y - t * dy);
      if (d > max) [max, i] = [d, j];
    }
    if (max > tol) {
      guardar[i] = 1;
      pila.push([a, i], [i, b]);
    }
  }
  return p.filter((_, i) => guardar[i]);
}

// Se simplifica cada tramo compartido (way) antes de unir anillos: dos vecinos quedan con el mismo borde.
function anillos(rel, tol) {
  const tramos = rel.members
    .filter((m) => m.type === 'way' && m.geometry)
    .map((m) => {
      let p = m.geometry.filter(Boolean).map((q) => [q.lon, q.lat]);
      const [a, b] = [p[0], p.at(-1)];
      // sentido canonico, para que el mismo tramo se simplifique igual en las dos zonas
      const volteado = a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);
      if (volteado) p.reverse();
      if (a[0] === b[0] && a[1] === b[1] && p.length > 3) {
        const m2 = p.length >> 1;
        return [...simplificar(p.slice(0, m2 + 1), tol), ...simplificar(p.slice(m2), tol).slice(1)];
      }
      return simplificar(p, tol);
    });
  const igual = (a, b) => a[0] === b[0] && a[1] === b[1];
  const listos = [];
  while (tramos.length) {
    const a = tramos.pop().slice();
    while (!igual(a[0], a.at(-1))) {
      const i = tramos.findIndex((t) => igual(t[0], a.at(-1)) || igual(t.at(-1), a.at(-1)));
      if (i < 0) break;
      const [t] = tramos.splice(i, 1);
      a.push(...(igual(t[0], a.at(-1)) ? t : t.reverse()).slice(1));
    }
    if (a.length >= 4) listos.push({ p: a, cerrado: igual(a[0], a.at(-1)) });
  }
  return listos;
}

const zonas = [];
const sitios = [];
const abiertas = [];
const centros = new Map();
const e5 = (v) => Math.round(v * ESCALA);
for (const rel of leer('limites.json', 'occidente/limites.json')) {
  const nivel = rel.tags.admin_level;
  let nombre = rel.tags.name;
  if (!nombre) continue;
  let t = null;
  const alias = [];
  if (nivel === '6') t = 'm';
  else if (nivel === '7' && CORREGIMIENTOS.has(nombre)) t = 'g';
  else if (nivel === '8' && /^Comuna \d+/.test(nombre)) {
    t = 'c';
    const [, num, resto] = /^Comuna (\d+)\s*-\s*(.*)$/.exec(nombre);
    alias.push(`comuna ${num}`);
    nombre = resto;
  }
  else if (nivel === '8') t = 'v';
  else if (nivel === '9' || nivel === '10') t = 'b';
  if (!t) continue;
  // Solo el Area Metropolitana y los municipios cercanos que el mapa cubre.
  if (t === 'm' && !MUNICIPIOS.includes(nombre) && !VECINOS.has(nombre)) continue;
  if (t === 'm') alias.push(...(VECINOS.get(nombre) ?? []).filter((a) => a !== 'san pedro'));
  const b = rel.bounds;
  if (b.maxlat < CAJA.lat0 || b.minlat > CAJA.lat1 || b.maxlon < CAJA.lon0 || b.minlon > CAJA.lon1) continue;
  const a = anillos(rel, 10);
  if (!a.length) continue;
  if (a.some((x) => !x.cerrado)) abiertas.push(nombre);
  if (t === 'b') nombre = nombre.replace(/^Barrio (?!Centro$)/, '');
  zonas.push([t, nombre, a.map(({ p }) => {
    let x = 0, y = 0;
    return p.flatMap((q) => {
      const d = [e5(q[0]) - x, e5(q[1]) - y];
      [x, y] = [e5(q[0]), e5(q[1])];
      return d;
    });
  })]);
  const zona = zonas.at(-1);
  // punto de la zona para buscarla: su centro administrativo en OSM o, si no, el centroide del anillo mayor
  const nodo = rel.members.find((m) => m.type === 'node' && m.role === 'admin_centre') ?? rel.members.find((m) => m.type === 'node' && m.role === 'label');
  const mayor = a.reduce((m, x) => (x.p.length > m.p.length ? x : m)).p;
  let area = 0, cx = 0, cy = 0;
  for (let i = 0; i < mayor.length - 1; i++) {
    const c = (mayor[i][0] - mayor[0][0]) * (mayor[i + 1][1] - mayor[0][1]) - (mayor[i + 1][0] - mayor[0][0]) * (mayor[i][1] - mayor[0][1]);
    area += c;
    cx += c * (mayor[i][0] + mayor[i + 1][0] - 2 * mayor[0][0]);
    cy += c * (mayor[i][1] + mayor[i + 1][1] - 2 * mayor[0][1]);
  }
  const lat = nodo?.lat ?? mayor[0][1] + cy / (3 * area);
  const lon = nodo?.lon ?? mayor[0][0] + cx / (3 * area);
  const radio = Math.round(Math.sqrt((Math.abs(area) / 2) * 110600 * 111200 / Math.PI) / 10) * 10;
  centros.set(zona, [lat, lon]);
  if (enCaja(lat, lon)) sitios.push([nombre, { m: 'municipio', g: 'comuna', c: 'comuna', b: 'barrio', v: 'barrio' }[t], e5(lat), e5(lon), radio, alias]);
}
const orden = { m: 0, c: 1, g: 2, b: 3, v: 4 };
zonas.sort((a, b) => orden[a[0]] - orden[b[0]] || a[1].localeCompare(b[1], 'es'));
const limites = { version: 1, fuente: '© OpenStreetMap contributors (ODbL)', escala: ESCALA, zonas };
const { zonaDe } = crearBuscador({ claves: [], nombres: {}, lat: [], lon: [], n: [], k: [], sitios: [] }, { ...limites, zonas: zonas.filter((z) => z[0] === 'm') });
const enArea = (lat, lon) => zonaDe(lat, lon).municipio !== null;
limites.zonas = zonas.filter((z) => z[0] === 'm' || enArea(...centros.get(z)));
sitios.splice(0, sitios.length, ...sitios.filter((s) => enArea(s[2] / ESCALA, s[3] / ESCALA)));

// Nombres mal escritos en OpenStreetMap que se ven en la respuesta.
const ERRATAS = { 'Unicentro Medelllín': 'Unicentro Medellín' };

// ---------------- vias y cruces ----------------
const vias = leer('calles.json', 'occidente/calles-1.json', 'occidente/calles-2.json').filter((w) => w.type === 'way' && w.tags.name);
const porNombre = new Map();
const info = vias.map((w) => {
  const claves = new Set();
  const nombres = new Set();
  const textos = ['name', 'alt_name', 'nat_name', 'official_name', 'loc_name', 'old_name']
    .flatMap((k) => (w.tags[k] ?? '').split(/;| - /))
    .map((s) => s.trim())
    .filter(Boolean);
  for (const s of textos) {
    // "Boulevard Carrera 70" es la Carrera 70
    const n = normalizar(s).replace(/^(?:boulevard|bulevar|autopista) (?=(?:calle|carrera|diagonal|transversal|circular)\b)/, '');
    if (/^(salida|entrada|acceso|retorno|rotonda|ciclorruta|servidumbre|serv|puente|sendero|camino|escalas)\b/.test(n)) continue;
    const v = leerVia(n);
    if (v && !v.resto) {
      claves.add(claveVia(v.via));
      continue;
    }
    if (v && /^(?:#|-)/.test(v.resto)) continue;
    const nucleo = nucleoNombre(s);
    if (nucleo.length >= 3 && !/^\d+[a-z]{0,3}( sur| este)?$/.test(nucleo)) nombres.add(nucleo);
  }
  const g = w.geometry[w.geometry.length >> 1];
  const mun = zonaDe(g.lat, g.lon).municipio ?? '';
  const i = { claves, nombres, mun };
  for (const n of nombres) {
    const k = `${mun}|${n}`;
    if (!porNombre.has(k)) porNombre.set(k, []);
    porNombre.get(k).push(i);
  }
  return i;
});
// Una avenida con nombre suele traer su numero solo en algunos tramos: se completa dentro del mismo municipio
// cuando una sola clave aparece en la mayoria de los tramos que si la traen.
let completados = 0;
for (const lista of porNombre.values()) {
  const cuenta = new Map();
  let con = 0;
  for (const i of lista) {
    if (i.claves.size) con++;
    for (const c of i.claves) if (!c.startsWith('a')) cuenta.set(c, (cuenta.get(c) ?? 0) + 1);
  }
  const [mejor, veces] = [...cuenta].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (!mejor || veces < 3 || veces < con * 0.7) continue;
  for (const i of lista) if (!i.claves.size) { i.claves.add(mejor); completados++; }
}

const nodos = new Map();
vias.forEach((w, j) => {
  w.nodes.forEach((id, k) => {
    const g = w.geometry[k];
    if (!g || !enCaja(g.lat, g.lon) || !enArea(g.lat, g.lon)) return;
    let n = nodos.get(id);
    if (!n) nodos.set(id, (n = { lat: g.lat, lon: g.lon, ways: [] }));
    n.ways.push(j);
  });
});

const puntos = [];
const vistos = new Map();
for (const n of nodos.values()) {
  if (n.ways.length < 2) continue;
  const claves = new Set();
  const nombres = new Set();
  for (const j of n.ways) {
    for (const c of info[j].claves) claves.add(c);
    for (const x of info[j].nombres) nombres.add(`n:${x}`);
  }
  const todas = [...claves, ...nombres].sort();
  if (todas.length < 2 || !claves.size && nombres.size < 2) continue;
  // calzadas dobles y glorietas repiten el mismo cruce a pocos metros: uno basta
  const firma = todas.join('|');
  const previos = vistos.get(firma) ?? [];
  if (previos.some((p) => metros(p.lat, p.lon, n.lat, n.lon) < 30)) continue;
  previos.push(n);
  vistos.set(firma, previos);
  puntos.push({ lat: n.lat, lon: n.lon, todas });
}

const claves = [];
const id = new Map();
const nombres = new Map();
puntos.sort((a, b) => (a.todas[0] < b.todas[0] ? -1 : a.todas[0] > b.todas[0] ? 1 : a.lat - b.lat));
for (const p of puntos) {
  p.ids = p.todas.map((c) => {
    if (!id.has(c)) {
      id.set(c, claves.length);
      claves.push(c.startsWith('n:') ? '' : c);
      if (c.startsWith('n:')) nombres.set(c.slice(2), [id.get(c)]);
    }
    return id.get(c);
  });
}

// ---------------- sitios ----------------
const yaHay = new Set(sitios.map((s) => `${s[1]}|${normalizar(s[0])}`));
for (const l of LUGARES) {
  if (l.tipo === 'municipio' || !enArea(l.lat, l.lon)) continue;
  const tipo = l.tipo === 'comuna' || l.tipo === 'corregimiento' ? 'comuna' : l.tipo === 'barrio' ? 'barrio' : 'lugar';
  const igual = (x) => normalizar(x).replace(/-/g, ' ');
  const otro = sitios.find((s) => igual(s[0]) === igual(l.nombre) && s[1] === tipo);
  if (otro) {
    otro[5] = [...new Set([...(otro[5] ?? []), ...(l.alias ?? [])])];
    continue;
  }
  yaHay.add(`${tipo}|${normalizar(l.nombre)}`);
  // el punto de puntos.js es el de un pluviometro dentro del lugar, no su centro
  sitios.push([l.nombre, tipo, e5(l.lat), e5(l.lon), 700, l.alias ?? []]);
}
const SITIO = (t) =>
  /^(hospital|clinic|library|university|college|townhall|theatre|marketplace|police|fire_station|bus_station|courthouse|arts_centre|events_venue)$/.test(t.amenity ?? '') ||
  /^(stadium|sports_centre)$/.test(t.leisure ?? '') || /^(mall)$/.test(t.shop ?? '') || /^(museum|attraction)$/.test(t.tourism ?? '') ||
  t.public_transport === 'station' || /^(station|halt)$/.test(t.railway ?? '') || t.aerialway === 'station' || t.building === 'train_station';
const idos = new Set();
for (const f of [...readdirSync(fuentes).filter((f) => /^edificios-.*\.json$/.test(f)).sort(), 'occidente/edificios.json']) {
  for (const e of leer(f)) {
    const t = e.tags ?? {};
    if (!t.name || !e.geometry || idos.has(e.id) || !SITIO(t)) continue;
    idos.add(e.id);
    const lat = (e.bounds.minlat + e.bounds.maxlat) / 2;
    const lon = (e.bounds.minlon + e.bounds.maxlon) / 2;
    if (!enArea(lat, lon)) continue;
    const k = `lugar|${normalizar(t.name)}`;
    if (yaHay.has(k) && sitios.some((s) => normalizar(s[0]) === normalizar(t.name) && metros(s[2] / ESCALA, s[3] / ESCALA, lat, lon) < 500)) continue;
    yaHay.add(k);
    const radio = Math.max(30, Math.round(metros(e.bounds.minlat, e.bounds.minlon, e.bounds.maxlat, e.bounds.maxlon) / 20) * 10);
    const alias = t.alt_name ? t.alt_name.split(';') : [];
    sitios.push([(ERRATAS[t.name] ?? t.name).slice(0, 80), 'lugar', e5(lat), e5(lon), radio, alias]);
  }
}
sitios.forEach((s) => { if (!s[5]?.length) s.length = 5; });

// ---------------- salida ----------------
const lat = [], lon = [], n = [], k = [];
let pa = 0, po = 0;
for (const p of puntos) {
  lat.push(e5(p.lat) - pa);
  lon.push(e5(p.lon) - po);
  [pa, po] = [e5(p.lat), e5(p.lon)];
  n.push(p.ids.length);
  k.push(...p.ids);
}
const indice = { version: 1, fuente: '© OpenStreetMap contributors (ODbL)', claves, nombres: Object.fromEntries(nombres), lat, lon, n, k, sitios };

mkdirSync(salida, { recursive: true });
let total = 0;
for (const [nom, obj] of [['calles.idx.json', indice], ['limites.json', limites]]) {
  const s = JSON.stringify(obj);
  writeFileSync(path.join(salida, nom), s);
  const gz = gzipSync(s, { level: 9 }).length;
  total += gz;
  console.log(`${nom}: ${Buffer.byteLength(s)} bytes, ${gz} con gzip`);
}
console.log(`puntos ${puntos.length}, claves ${claves.length}, nombres ${nombres.size}, sitios ${sitios.length}, zonas ${zonas.length}, tramos completados ${completados}, total gzip ${total}`);
if (abiertas.length) console.log(`anillos sin cerrar: ${abiertas.join(', ')}`);
