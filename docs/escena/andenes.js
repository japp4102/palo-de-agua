// Estaciones del sistema Metro en cajas (geo/andenes.json). Posición y largo: medidos en OpenStreetMap, salvo los que no
// había. Forma, techo y color son genéricos: no hubo fotos para compararlos. Alturas en metros dibujados, como los coches
// (su piso queda 1,3 m sobre la vía; el del tranvía, 0,42 m). Todo en unidades de la escena: 1 = 1 km.
import { EXAGERACION, aX, aZ } from './geo.js';

export const PISO = Object.freeze({ tren: 0.0013, tranvia: 0.00042 });
/** Medio ancho del coche y del andén lateral, y holgura entre los dos (supuestos). */
export const ANDEN = Object.freeze({ tren: { coche: 0.0016, medio: 0.00175, holgura: 0.0003 }, tranvia: { coche: 0.0011, medio: 0.00125, holgura: 0.00025 } });
const LOSA = 0.0012 * EXAGERACION; // tablero
const TECHO = [0.72, 0.72, 0.70];
const MURO = [0.55, 0.52, 0.48];
const PLATA = [0.62, 0.62, 0.60];
const CABLE_PISO = 0.0072; // la cabina cuelga 7,2 m bajo el cable

/** Punto y dirección de un camino (puntos con m, x, y, z) a m metros. */
export function sobre(p, m) {
  let a = 0; let b = p.length - 1;
  while (b - a > 1) { const c = (a + b) >> 1; if (p[c].m <= m) a = c; else b = c; }
  const u = Math.max(0, Math.min(1, (m - p[a].m) / Math.max(1e-6, p[b].m - p[a].m)));
  const A = p[a]; const B = p[b]; const h = Math.hypot(B.x - A.x, B.z - A.z) || 1e-9;
  return { x: A.x + (B.x - A.x) * u, y: A.y + (B.y - A.y) * u, z: A.z + (B.z - A.z) * u, ex: (B.x - A.x) / h, ez: (B.z - A.z) / h };
}

/** Puntos de todas las vías de tren y tranvía, cada 2 m. */
export const puntosDeRiel = (caminos) => caminos.flatMap(({ linea, p }) => (linea.modo !== 'tren' && linea.modo !== 'tranvia' ? []
  : Array.from({ length: Math.ceil((p.at(-1).m - p[0].m) / 2) }, (_, k) => sobre(p, p[0].m + k * 2))));

/** Metros del camino en el punto más cercano a (x, z), y la distancia. */
export function cercano(p, x, z) {
  let m = 0; let d = Infinity;
  for (let i = 0; i + 1 < p.length; i += 1) {
    const A = p[i]; const dx = p[i + 1].x - A.x; const dz = p[i + 1].z - A.z; const l2 = dx * dx + dz * dz;
    const u = l2 ? Math.max(0, Math.min(1, ((x - A.x) * dx + (z - A.z) * dz) / l2)) : 0;
    const q = Math.hypot(x - A.x - dx * u, z - A.z - dz * u);
    if (q < d) { d = q; m = A.m + (p[i + 1].m - A.m) * u; }
  }
  return { m, d };
}

/** Ancho dibujado de una estación de cable: la huella medida trae anexos (hasta 90 m), así que se topa (supuesto). */
const anchoCable = (a) => Math.min(a, 24);
/** Baja el cable en sus estaciones: queda plano a lo largo de cada una, con el piso justo sobre el suelo. */
export function bajarCable(p, estaciones, suelo, rieles = []) {
  let r = p.map((q) => ({ ...q }));
  const en = (m) => sobre(p, m);
  for (const [, lat, lon, largo, huella] of estaciones) {
    const ancho = anchoCable(huella);
    const { m: centro, d } = cercano(p, aX(lon), aZ(lat));
    if (d > 0.08) continue;
    const a = Math.max(p[0].m, centro - largo / 2); const b = Math.min(p.at(-1).m, centro + largo / 2);
    const eje = en(centro); const x = aX(lon); const z = aZ(lat);
    let alto = -Infinity;
    for (let u = -3; u <= 3; u += 1) for (let w = -2; w <= 2; w += 1) {
      const [du, dw] = [(u * largo) / 6000, (w * ancho) / 4000];
      alto = Math.max(alto, suelo(x + eje.ex * du - eje.ez * dw, z + eje.ez * du + eje.ex * dw));
    }
    // Si debajo pasan rieles, la estación sube por encima de los trenes.
    for (const r of rieles) {
      const [u, w] = [(r.x - x) * eje.ex + (r.z - z) * eje.ez, -(r.x - x) * eje.ez + (r.z - z) * eje.ex];
      if (Math.abs(u) < largo / 2000 + 0.004 && Math.abs(w) < ancho / 2000 + 0.004) alto = Math.max(alto, r.y + 0.0054);
    }
    const y = alto + CABLE_PISO + 0.0012;
    const nuevo = (m) => { const q = en(m); return { m, x: q.x, z: q.z, y, torre: false, estacion: true }; };
    r = [...r.filter((q) => q.m < a - 1 || q.m > b + 1), nuevo(a), nuevo(b)].sort((u, v) => u.m - v.m);
  }
  // Entre una estación y la torre siguiente la cabina no toca el suelo: si hace falta, va una torre donde más falta.
  for (let k = 0; k + 1 < r.length && r.length < p.length * 6; k += 1) {
    const A = r[k]; const B = r[k + 1];
    if ((!A.estacion && !B.estacion) || (A.estacion && B.estacion)) continue;
    let peor = null;
    for (let u = 0.05; u < 1; u += 0.05) {
      const x = A.x + (B.x - A.x) * u; const z = A.z + (B.z - A.z) * u; const y = suelo(x, z) + 0.0078;
      const falta = y - (A.y + (B.y - A.y) * u);
      if (falta > 0.0004 && !(peor?.falta >= falta)) peor = { falta, m: A.m + (B.m - A.m) * u, x, z, y: y + 0.0014, torre: true };
    }
    if (peor && peor.m - A.m > 4 && B.m - peor.m > 4) { r.splice(k + 1, 0, peor); k -= 1; }
  }
  return r;
}

/**
 * Cajas de todas las estaciones. caminos: los trazos ya armados (2 por línea); lineas: las de metro.json; busEn: puntos
 * por donde pasa algún bus. Devuelve cajas {x, y, z, l, a, h (medios), giro, cab, c, clase, est, fina}.
 */
export function cajasDeEstaciones(datos, { caminos, lineas, suelo, busEn = [] }) {
  const v = [];
  const rieles = puntosDeRiel(caminos);
  const poner = (est, clase, x, y, z, l, a, h, giro, c, fina = false, cab = 0) => v.push({ est, clase, x, y, z, l: l / 2, a: a / 2, h: h / 2, giro, cab, c, fina });
  const linea = (id) => lineas.findIndex((q) => q.id === id);
  const columna = (est, x, z, y0, y1, grueso, c = MURO) => { if (y1 - y0 > 0.0004) poner(est, 'columna', x, (y0 + y1) / 2, z, grueso, grueso, y1 - y0, 0, c, true); };

  for (const [id, tipo, lat, lon, largo, , nombre] of datos.tren) {
    const n = linea(id) * 2; const est = `${id} ${nombre}`;
    const via = [caminos[n].p, caminos[n + 1].p];
    const medio = via.map((p) => cercano(p, aX(lon), aZ(lat)).m);
    const tranvia = tipo === 'T5'; const M = ANDEN[tranvia ? 'tranvia' : 'tren']; const piso = PISO[tranvia ? 'tranvia' : 'tren'];
    const aparte = M.coche + M.holgura + M.medio; // del eje de la vía al del andén
    const tramos = Math.ceil(largo / 8);
    /** Punto de la vía t a f (de -0,5 a 0,5) del largo, y hacia qué lado queda la otra. */
    const en = (t, f) => {
      const p = via[t]; const q = sobre(p, medio[t] + f * largo);
      const o = sobre(via[1 - t], cercano(via[1 - t], q.x, q.z).m);
      const lado = -(o.x - q.x) * q.ez + (o.z - q.z) * q.ex; // hacia la derecha de la marcha
      return { ...q, sep: Math.hypot(o.x - q.x, o.z - q.z), ox: o.x, oz: o.z, fuera: lado > 0.0003 ? -1 : 1 };
    };
    const corrido = (q, d) => [q.x - q.ez * d, q.z + q.ex * d];
    // Isla central solo si cabe a todo lo largo; entonces no hay andenes laterales.
    const hueco = (k) => en(0, (k + 0.5) / tramos - 0.5).sep - M.coche * 2 - M.holgura * 2;
    const isla = tipo === 'T2' && Array.from({ length: tramos }, (_, k) => hueco(k)).every((a) => a >= 0.0012);
    /** Apoyo hasta el suelo bajo un andén en alto, sin atravesar otra vía que pase por debajo. */
    const apoyo = (x, z, y0) => {
      const bajo = suelo(x, z);
      if (y0 - bajo > 0.0003 && !rieles.some((r) => r.y < y0 && Math.hypot(r.x - x, r.z - z) < M.coche + 0.0008)) poner(est, 'apoyo', x, (bajo + y0) / 2, z, 0.0008, 0.0008, y0 - bajo, 0, MURO);
    };
    for (const t of [0, 1]) {
      // Un solo lado por vía y estación, para que el andén no salte donde las vías se juntan.
      const s = en(t, 0).fuera;
      const borde = Array.from({ length: tramos + 1 }, (_, k) => { const q = en(t, k / tramos - 0.5); const [x, z] = corrido(q, s * aparte); return { ...q, x, z }; });
      for (let k = 0; k < tramos; k += 1) {
        const A = borde[k]; const B = borde[k + 1];
        const x = (A.x + B.x) / 2; const z = (A.z + B.z) / 2; const y = (A.y + B.y) / 2;
        const l = Math.hypot(B.x - A.x, B.z - A.z) + 0.0004; const giro = Math.atan2(B.z - A.z, B.x - A.x);
        const y1 = y + piso; const bajo = suelo(x, z);
        const y0 = y - bajo < 0.003 ? Math.min(bajo - 0.0005, y1 - 0.0004) : y1 - 0.0015;
        // La plataforma del tranvía es baja (0,3 m sobre la calle) y sigue la pendiente de la calle.
        if (tranvia) { poner(est, 'anden', x, y + piso - 0.0012, z, l, M.medio * 2, 0.0024, giro, PLATA, false, Math.atan2(B.y - A.y, l)); continue; }
        if (!isla) { poner(est, 'anden', x, (y0 + y1) / 2, z, l, M.medio * 2, y1 - y0, giro, PLATA); if (k % 2 === 0 || k === tramos - 1) apoyo(x, z, y0); }
        if (!isla && !tranvia) poner(est, 'cubierta', x, y + 0.006, z, l, 0.0037, 0.00025, giro, TECHO); // las paradas del tranvía: solo la plataforma
        if (!isla && tipo === 'T1') { const [mx, mz] = corrido(en(t, (k + 0.5) / tramos - 0.5), s * (aparte + M.medio - 0.0001)); poner(est, 'muro', mx, y1 + 0.001, mz, l, 0.0002, 0.002, giro, MURO, true); }
      }
      const columnas = isla || tranvia ? [] : [-0.4, -0.24, -0.08, 0.08, 0.24, 0.4];
      for (const f of columnas) {
        const q = en(t, f); const [x, z] = corrido(q, s * (aparte + (tranvia ? 0.0008 : 0.0014)));
        columna(est, x, z, q.y + piso, q.y + 0.006, 0.0003);
      }
      // Escaleras o accesos, por fuera del andén.
      if (!tranvia) for (const f of tipo === 'T1' ? [t ? 0.3 : -0.3] : [0]) {
        const q = en(t, f); const [x, z] = corrido(q, s * (aparte + M.medio + 0.002)); const y0 = suelo(x, z);
        const y1 = q.y + (tipo === 'T1' ? piso : 0.0094);
        if (y1 - y0 > 0.002) poner(est, 'acceso', x, (y0 + y1) / 2, z, tipo === 'T1' ? 0.008 : 0.004, 0.0038, y1 - y0, Math.atan2(q.ez, q.ex), MURO);
      }
    }
    if (tranvia) continue;
    // Isla central: solo donde entre las dos vías cabe.
    if (isla) for (let k = 0; k < tramos; k += 1) {
      const q = en(0, (k + 0.5) / tramos - 0.5); const ancho = hueco(k);
      const [x, z] = [(q.x + q.ox) / 2, (q.z + q.oz) / 2]; const giro = Math.atan2(q.ez, q.ex); const l = largo / tramos / 1000 + 0.0004;
      const y1 = q.y + piso; const bajo = suelo(x, z); const y0 = q.y - bajo < 0.003 ? Math.min(bajo - 0.0005, y1 - 0.0004) : y1 - 0.0015;
      if (k % 2 === 0 || k === tramos - 1) apoyo(x, z, y0);
      poner(est, 'isla', x, (y0 + y1) / 2, z, l, ancho, y1 - y0, giro, PLATA);
      poner(est, 'cubierta', x, q.y + 0.006, z, l, ancho, 0.00025, giro, TECHO);
      if (k % 3 === 1) columna(est, x, z, y1, q.y + 0.006, 0.00035);
    }
    const q = en(0, 0); const giro = Math.atan2(q.ez, q.ex);
    const [cx, cz] = [(q.x + q.ox) / 2, (q.z + q.oz) / 2]; const ancho = q.sep + (aparte + M.medio) * 2;
    const bajo = suelo(cx, cz);
    if (q.y - bajo < 0.004) {
      poner(est, 'puente', cx, q.y + 0.008, cz, 0.004, ancho + 0.006, 0.0028, giro, MURO);
    } else if (q.y - LOSA - bajo > 0.004) {
      poner(est, 'vestibulo', cx, q.y - LOSA - 0.00125, cz, 0.02, ancho, 0.0025, giro, MURO);
    }
  }

  // Tranvía abajo y metro arriba (San Antonio): se baja de una estación a la otra por una escalera, sin andén compartido.
  for (const [, tipo, lat, lon, , , nombre] of datos.tren) {
    const arriba = tipo === 'T5' && datos.tren.find((e) => e[0] !== 'T' && e[1] === 'T1' && e[6] === nombre);
    if (!arriba) continue;
    const abajo = v.filter((q) => q.clase === 'anden' && q.est === `T ${nombre}`);
    const altos = v.filter((q) => q.clase === 'anden' && q.est === `${arriba[0]} ${nombre}`);
    let par = null;
    for (const p of altos) for (const q of abajo) { const d = Math.hypot(p.x - q.x, p.z - q.z); if (!par || d < par.d) par = { p, q, d }; }
    if (!par || par.d < 0.002) continue;
    const { p, q, d } = par; const y0 = q.y + q.h; const y1 = p.y + p.h; const n = Math.max(8, Math.ceil((y1 - y0) / 0.0007));
    const giro = Math.atan2(p.z - q.z, p.x - q.x);
    for (let k = 0; k < n; k += 1) {
      const u = (k + 0.5) / n; const x = q.x + (p.x - q.x) * u; const z = q.z + (p.z - q.z) * u; const y = y0 + ((y1 - y0) * (k + 1)) / n;
      poner(`T ${nombre}`, 'escalera', x, y - 0.0007, z, d / n + 0.0003, 0.0036, 0.0014, giro, MURO);
    }
  }

  for (const [id, lat, lon, largo, huella, , nombre] of datos.cable) {
    const ancho = anchoCable(huella);
    const n = linea(id) * 2; const est = `${id} ${nombre}`; const p = caminos[n].p;
    const { m, d } = cercano(p, aX(lon), aZ(lat));
    if (d > 0.08) continue;
    const q = sobre(p, m); const giro = Math.atan2(q.ez, q.ex); const [l, a] = [largo / 1000, ancho / 1000];
    const x = aX(lon); const z = aZ(lat); const y = q.y; const piso = y - CABLE_PISO;
    const lado = (u, w) => [x + q.ex * u - q.ez * w, z + q.ez * u + q.ex * w];
    poner(est, 'losa', x, piso - 0.0003, z, l, a, 0.0006, giro, PLATA);
    poner(est, 'cubierta', x, y + 0.0015, z, l, a + 0.002, 0.0005, giro, TECHO);
    poner(est, 'lucernario', x, y + 0.0022, z, l * 0.6, a * 0.4, 0.0009, giro, MURO);
    for (const s of [-1, 1]) {
      const [mx, mz] = lado(0, (s * a) / 2);
      poner(est, 'muro', mx, piso + CABLE_PISO / 2, mz, l * 0.7, 0.0003, CABLE_PISO, giro, MURO);
      for (const u of [-1, 1]) { const [cx, cz] = lado(u * l * 0.4, s * a * 0.4); const y0 = suelo(cx, cz); if (piso - y0 > 0.001 && !rieles.some((r) => Math.hypot(r.x - cx, r.z - cz) < 0.0026)) poner(est, 'columna', cx, (y0 + piso) / 2, cz, 0.0012, 0.0012, piso - y0, giro, MURO); }
    }
  }

  // Metroplús: solo la cubierta, corrida a un lado hasta quedar fuera del recorrido del bus.
  for (const [lat, lon, rumbo, largo, ancho, , nombre] of datos.bus) {
    const x = aX(lon); const z = aZ(lat); const l = largo / 2000; const a = Math.min(ancho, 5) / 2000;
    const c = Math.cos(rumbo); const s = Math.sin(rumbo);
    const cerca = busEn.filter((p) => Math.hypot(p.x - x, p.z - z) < l + 0.03);
    const libre = (d) => cerca.every((p) => {
      const rx = p.x - x + s * d; const rz = p.z - z - c * d;
      return Math.hypot(Math.max(0, Math.abs(rx * c + rz * s) - l), Math.max(0, Math.abs(-rx * s + rz * c) - a)) >= 0.0016;
    });
    let d = null;
    for (let k = 0; k <= 36 && d === null; k += 1) d = libre(k / 2000) ? k / 2000 : libre(-k / 2000) ? -k / 2000 : null;
    if (d === null) continue;
    const cx = x - s * d; const cz = z + c * d; const y = suelo(cx, cz); const est = `Metroplús ${nombre}`;
    poner(est, 'cubierta', cx, y + 0.0052, cz, l * 2, a * 2, 0.00025, rumbo, TECHO);
    for (let k = 0; k < 6; k += 1) { const u = l * (-0.8 + 0.32 * k); columna(est, cx + c * u, cz + s * u, suelo(cx + c * u, cz + s * u), y + 0.0051, 0.0002); }
  }
  return v;
}
