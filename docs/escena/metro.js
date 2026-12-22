// El sistema Metro en la escena: vías, viaductos, torres y cables quietos, y los vehículos según el horario.
// Los modelos son cajas propias a escala, sin logos: en el mapa se agrandan un poco de lejos para que se vean.
import { pedir } from './pedir.js';
import { BUS, carril, crearMetro } from '../metro.js';
import { FORMACION, MALLAS } from './coches.js';
import { RELIEVE, aX, aZ } from './geo.js';

const FLOTANTES = 12; // x y z, medio largo, medio ancho, medio alto, giro, cabeceo, r g b, tipo
export const TIPO = Object.freeze({ concreto: 0, linea: 1, vehiculo: 2, cable: 3 });
const rgb = (h) => [1, 3, 5].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255) ** 1.6);
// Altura del eje sobre la vía o el cable, en km, y largo medio de cada coche en metros (para ubicar la punta).
const MODO = { tren: 0, tranvia: 1, bus: 2, cable: 3 };
const LARGO = { trenPunta: 11.15, trenMedio: 11.15, tranviaPunta: 3.8, tranviaMedio: 3.8, busFrente: 4.9, busCola: 3.8, cabina: 1.25 };
const TOPES = 900; // coches de cada malla
const E = 1.75;

/** Todo el recorrido de trenes y tranvía, también en viaducto, con el mismo registro de las calles: ahí no nacen árboles. */
export const rielesDe = (lista) => {
  const t = lista.flatMap(({ linea, p }, i) => ((linea.modo === 'tren' || linea.modo === 'tranvia') && i % 2 === 0 ? p.slice(1).map((q, k) => [p[k], q]) : []));
  const d = new DataView(new ArrayBuffer(t.length * 10));
  t.forEach(([a, q], k) => {
    [(a.x - RELIEVE.x0) / RELIEVE.ancho, (a.z - RELIEVE.z0) / RELIEVE.alto, (q.x - RELIEVE.x0) / RELIEVE.ancho, (q.z - RELIEVE.z0) / RELIEVE.alto].forEach((w, j) => d.setUint16(k * 10 + j * 2, Math.round(Math.max(0, Math.min(1, w)) * 65535), true));
    d.setUint8(k * 10 + 8, 3);
  });
  return new Uint8Array(d.buffer);
};

export function crearCapaMetro(g, base, cancelar, terreno) {
  const { gl } = g;
  let metro = null;
  let falla = false;
  let quietas = null;
  let moviles = null;
  let caminos = null;
  let relieveDe = null;
  const cubo = g.buffer(new Float32Array([[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]].flatMap(([eje, s]) => [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].flatMap(([u, v]) => {
    const p = [0, 0, 0]; p[eje] = s; p[(eje + 1) % 3] = u; p[(eje + 2) % 3] = v * s; return p;
  }))));
  const malla = (b) => g.malla([[0, cubo, 3], [1, b, 4, gl.FLOAT, false, FLOTANTES * 4, 0, 1], [2, b, 4, gl.FLOAT, false, FLOTANTES * 4, 16, 1], [3, b, 4, gl.FLOAT, false, FLOTANTES * 4, 32, 1]]);

  (async () => {
    try {
      metro = crearMetro(await pedir(`${base}metro.json`, { signal: cancelar }, (r) => r.json()));
    } catch { falla = true; }
  })();

  let corredor = null;
  let tira = null;
  let saltoDe = 0;
  /** Cada trazo pasa a puntos de la escena con su altura: el riel suavizado, el cable recto entre torres. */
  function trazar() {
    const modoDe = new Map(metro.trazos.map((_, i) => [i, metro.lineas[Math.floor(i / 2)]]));
    caminos = metro.trazos.map((t, i) => {
      const linea = modoDe.get(i);
      const suelo = (q) => terreno.altura(q.lat, q.lon);
      if (linea.modo === 'cable') {
        const p = t.map((q) => ({ m: q.m, x: aX(q.lon), z: aZ(q.lat), y: suelo(q) + 0.019 * E, torre: true }));
        // Si el terreno sube entre dos torres, el cable no lo atraviesa: suben las dos.
        for (let k = 0; k + 1 < p.length; k += 1) for (let u = 0.1; u < 1; u += 0.1) {
          const q = { lat: t[k].lat + (t[k + 1].lat - t[k].lat) * u, lon: t[k].lon + (t[k + 1].lon - t[k].lon) * u };
          const falta = suelo(q) + 0.011 * E - (p[k].y + (p[k + 1].y - p[k].y) * u);
          if (falta > 0) { p[k].y += falta; p[k + 1].y += falta; }
        }
        return { linea, p };
      }
      const fin = t.at(-1).m; const n = Math.ceil(fin / 45);
      // El bus sigue cada vértice de su calle; repartir puntos parejos le cortaría las esquinas.
      const metros = linea.modo !== 'bus' ? Array.from({ length: n + 1 }, (_, k) => (fin * k) / n)
        : [...t.slice(1).flatMap((b, j) => { const c = Math.ceil((b.m - t[j].m) / 15); return Array.from({ length: c }, (_, k) => t[j].m + ((b.m - t[j].m) * k) / c); }), fin];
      const p = metros.map((m) => {
        const q = metro.en(i, m);
        const alto = t[q.i].alto && t[Math.min(q.i + 1, t.length - 1)].alto;
        return { m, x: aX(q.lon), z: aZ(q.lat), y0: suelo(q), alza: alto ? 0.0085 * E : 0, calle: t[q.i].calle };
      });
      const ancho = linea.modo === 'tren' ? 5 : 2;
      p.forEach((q, k) => {
        let s = 0; let a = 0; let c = 0;
        for (let j = Math.max(0, k - ancho); j <= Math.min(p.length - 1, k + ancho); j += 1) { s += p[j].y0; a += p[j].alza; c += 1; }
        q.liso = s / c; q.sube = a / c;
      });
      return { linea, p };
    });
    // Ida y vuelta comparten eje: el punto medio entre los dos trazos. Cada vehículo se corre a su derecha al dibujarse.
    for (let i = 0; i + 1 < caminos.length; i += 2) {
      if (caminos[i].linea.modo === 'bus') continue;
      const [a, b] = [caminos[i].p.map((q) => [q.x, q.z]), caminos[i + 1].p.map((q) => [q.x, q.z])];
      const alEje = (p, otro) => p.forEach((q) => {
        let mejor = [0.04, q.x, q.z];
        for (let k = 0; k + 1 < otro.length; k += 1) {
          const [ax, az] = otro[k]; const [bx, bz] = otro[k + 1]; const l2 = (bx - ax) ** 2 + (bz - az) ** 2;
          const u = l2 ? Math.max(0, Math.min(1, ((q.x - ax) * (bx - ax) + (q.z - az) * (bz - az)) / l2)) : 0;
          const [x, z] = [ax + (bx - ax) * u, az + (bz - az) * u]; const d = Math.hypot(q.x - x, q.z - z);
          if (d < mejor[0]) mejor = [d, x, z];
        }
        q.x = (q.x + mejor[1]) / 2; q.z = (q.z + mejor[2]) / 2;
      });
      alEje(caminos[i].p, b); alEje(caminos[i + 1].p, a);
    }
    // La altura sale de la malla que se dibuja y ya sobre el eje: si no, el suelo tapa la vía por tramos.
    for (const { linea, p } of caminos) {
      if (linea.modo === 'cable') continue;
      const lado = linea.modo === 'tren' ? 0.0045 : 0.0032;
      p.forEach((q, k) => {
        const a = p[Math.max(0, k - 1)]; const b = p[Math.min(p.length - 1, k + 1)]; const h = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const [nx, nz] = [(-(b.z - a.z) / h) * lado, ((b.x - a.x) / h) * lado];
        let suelo = q.y0;
        for (const [o, u] of [[q, 0], [a, 0.25], [a, 0.5], [b, 0.25], [b, 0.5]]) for (const s of [-1, 0, 1]) suelo = Math.max(suelo, terreno.enMalla(q.x + (o.x - q.x) * u + nx * s, q.z + (o.z - q.z) * u + nz * s));
        // El bus rueda sobre la calzada pintada en el suelo: sin la altura de la vía, que de lado lo mostraba corrido.
        q.y = linea.modo === 'bus' ? [-1, 0, 1].reduce((y, s) => Math.max(y, terreno.enMalla(q.x + nx * s, q.z + nz * s)), q.y0) + 0.0003 : Math.max(q.liso + q.sube, suelo + q.sube) + 0.002;
      });
    }
    const v = [];
    const caja = (x, y, z, l, a, h, giro, cab, c, tipo) => v.push(x, y, z, l, a, h, giro, cab, ...c, tipo);
    const tramo = (a, b, ancho, alto, baja, c, tipo) => {
      const dx = b.x - a.x; const dz = b.z - a.z; const dy = b.y - a.y; const h = Math.hypot(dx, dz);
      caja((a.x + b.x) / 2, (a.y + b.y) / 2 - baja, (a.z + b.z) / 2, Math.hypot(h, dy) / 2 + 0.0004, ancho, alto, Math.atan2(dz, dx), Math.atan2(dy, h), c, tipo);
    };
    caminos.forEach(({ linea, p }, i) => {
      const c = rgb(linea.color);
      if (linea.modo === 'bus') return;
      if (linea.modo === 'cable') {
        if (i % 2) return;
        for (let k = 0; k + 1 < p.length; k += 1) tramo(p[k], p[k + 1], 0.00006, 0.00006, 0, c, TIPO.cable);
        for (const q of p.slice(1, -1)) { const y0 = terreno.enXZ(q.x, q.z); caja(q.x, (q.y + y0) / 2, q.z, 0.0009, 0.0009, Math.max(0.002, (q.y - y0) / 2), 0, 0, [0.5, 0.52, 0.55], TIPO.concreto); }
        return;
      }
      const ancho = linea.modo === 'tren' ? 0.0045 : 0.0032;
      for (let k = 0; k + 1 < p.length; k += 1) {
        tramo(p[k], p[k + 1], ancho, 0.0006 * E, 0.0006 * E, [0.42, 0.42, 0.42], TIPO.concreto);
        tramo(p[k], p[k + 1], ancho * 0.16, 0.0003, -0.0001, c, TIPO.linea);
        if (p[k].alza && k % 1 === 0) caja(p[k].x, (p[k].y + p[k].y0) / 2 - 0.001, p[k].z, 0.0011, 0.0011, Math.max(0.0005, (p[k].y - p[k].y0) / 2 - 0.0006), 0, 0, [0.46, 0.45, 0.43], TIPO.concreto);
      }
    });
    // Estaciones de tren y cable: un andén cubierto.
    const vistas = new Set();
    for (const e of metro.estaciones) {
      const l = [...e.lineas].map((k) => metro.lineas[k]).find((q) => q.modo === 'tren' || q.modo === 'cable');
      if (!l || vistas.has(`${e.nombre}${l.id}`)) continue;
      vistas.add(`${e.nombre}${l.id}`);
      const cam = caminos[metro.lineas.indexOf(l) * 2].p;
      const x = aX(e.lon); const z = aZ(e.lat);
      let k = 0; cam.forEach((q, j) => { if (Math.hypot(q.x - x, q.z - z) < Math.hypot(cam[k].x - x, cam[k].z - z)) k = j; });
      const a = cam[Math.max(0, k - 1)]; const b = cam[Math.min(cam.length - 1, k + 1)];
      const tren = l.modo === 'tren'; const y = cam[k].y + (tren ? 0.0075 * E : 0.004 * E);
      caja(cam[k].x, y, cam[k].z, tren ? 0.034 : 0.012, tren ? 0.0085 : 0.007, 0.0006 * E, Math.atan2(b.z - a.z, b.x - a.x), 0, [0.72, 0.72, 0.70], TIPO.concreto);
      const y0 = terreno.enXZ(cam[k].x, cam[k].z);
      caja(cam[k].x, (y0 + cam[k].y) / 2 - 0.001, cam[k].z, tren ? 0.030 : 0.010, tren ? 0.0068 : 0.006, Math.max(0.0008, (cam[k].y - y0) / 2), Math.atan2(b.z - a.z, b.x - a.x), 0, [0.55, 0.52, 0.48], TIPO.concreto);
    }
    // El balasto del tren a ras de suelo se pinta en la textura de las calles, para que la vía no quede sobre el agua del río.
    const bajos = caminos.flatMap(({ linea, p }, i) => (linea.modo === 'tren' && i % 2 === 0 ? p.slice(1).map((q, k) => [p[k], q]).filter(([a, q]) => a.sube < 0.002 * E && q.sube < 0.002 * E) : []));
    // Donde el bus va por un tramo sin calle dibujada se le pinta debajo una calzada angosta (clase 0, el mismo asfalto).
    const sueltos = caminos.flatMap(({ linea, p }) => (linea.modo === 'bus' ? p.slice(1).map((q, k) => [p[k], q, 0]).filter(([a]) => !a.calle) : []));
    const pintar = [...bajos.map(([a, q]) => [a, q, 3]), ...sueltos];
    const franja = new DataView(new ArrayBuffer(Math.max(1, pintar.length) * 10));
    pintar.forEach(([a, q, clase], k) => {
      [(a.x - RELIEVE.x0) / RELIEVE.ancho, (a.z - RELIEVE.z0) / RELIEVE.alto, (q.x - RELIEVE.x0) / RELIEVE.ancho, (q.z - RELIEVE.z0) / RELIEVE.alto].forEach((w, j) => franja.setUint16(k * 10 + j * 2, Math.round(Math.max(0, Math.min(1, w)) * 65535), true));
      franja.setUint8(k * 10 + 8, clase);
    });
    if (corredor) { g.soltar('VertexArray', corredor.v); g.soltar('Buffer', corredor.b); }
    tira ??= g.buffer(new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]));
    const bf = g.buffer(new Uint8Array(franja.buffer));
    corredor = { b: bf, n: pintar.length, datos: rielesDe(caminos), v: g.malla([[0, tira, 2], [1, bf, 4, gl.UNSIGNED_SHORT, true, 10, 0, 1], [2, bf, 1, gl.UNSIGNED_BYTE, false, 10, 8, 1]]) };
    if (quietas) { g.soltar('VertexArray', quietas.v); g.soltar('Buffer', quietas.b); }
    const b = g.buffer(new Float32Array(v));
    quietas = { b, v: malla(b), n: v.length / FLOTANTES };
    if (!moviles) {
      moviles = Object.fromEntries(Object.entries(MALLAS).map(([nombre, hacer]) => {
        const forma = new Float32Array(hacer()); const datos = new Float32Array(TOPES * FLOTANTES);
        const f = g.buffer(forma); const b2 = g.nuevo('Buffer');
        gl.bindBuffer(gl.ARRAY_BUFFER, b2);
        gl.bufferData(gl.ARRAY_BUFFER, datos.byteLength, gl.DYNAMIC_DRAW);
        const v2 = g.malla([[0, f, 3, gl.FLOAT, false, 28, 0], [4, f, 4, gl.FLOAT, false, 28, 12], [1, b2, 4, gl.FLOAT, false, FLOTANTES * 4, 0, 1], [2, b2, 4, gl.FLOAT, false, FLOTANTES * 4, 16, 1], [3, b2, 4, gl.FLOAT, false, FLOTANTES * 4, 32, 1]]);
        return [nombre, { v: v2, b: b2, datos, puntas: forma.length / 7, n: 0 }];
      }));
    }
  }

  const punto = (cam, m) => {
    const { p } = cam;
    let a = 0; let b = p.length - 1;
    while (b - a > 1) { const c = (a + b) >> 1; if (p[c].m <= m) a = c; else b = c; }
    const u = Math.max(0, Math.min(1, (m - p[a].m) / Math.max(1e-6, p[b].m - p[a].m)));
    const A = p[a]; const B = p[b];
    return { x: A.x + (B.x - A.x) * u, y: A.y + (B.y - A.y) * u, z: A.z + (B.z - A.z) * u, dx: B.x - A.x, dy: B.y - A.y, dz: B.z - A.z };
  };
  const calleEn = (cam, m) => { const { p } = cam; let a = 0; let b = p.length - 1; while (b - a > 1) { const c = (a + b) >> 1; if (p[c].m <= m) a = c; else b = c; } return p[a].calle; };
  /** Corrimiento del bus suavizado en unos 40 m, sin pasar nunca del que cabe donde está. */
  const carrilEn = (cam, m, s) => {
    let suma = 0;
    for (let u = -2; u <= 2; u += 1) suma += Math.min(...[-2, -1, 0, 1, 2].map((v) => carril(calleEn(cam, m + (u + v) * 5), s)));
    return suma / 5;
  };

  return {
    get falla() { return falla; },
    get pendientes() { return !metro && !falla ? 1 : 0; },
    get metro() { return metro; },
    /** Prepara el cuadro. Devuelve lo que dibuja (dibujo.js) o null si aún no hay datos o relieve. */
    cuadro({ ms, dist, foco, ojo }) {
      if (!metro || !terreno.mapa) return null;
      if (relieveDe !== terreno.mapa || saltoDe !== terreno.salto) { relieveDe = terreno.mapa; saltoDe = terreno.salto; trazar(); }
      for (const m of Object.values(moviles)) m.n = 0;
      const alcance = Math.max(4, dist * 2.4);
      for (const v of metro.vehiculos(ms)) {
        const cam = caminos[v.trazo]; const { modo } = cam.linea; const color = rgb(cam.linea.color);
        const c = punto(cam, v.m);
        if (Math.hypot(c.x - foco[0], c.z - foco[2]) > alcance) continue;
        // De lejos crecen para que se vean; de cerca van a su tamaño.
        const d = Math.hypot(c.x - ojo[0], c.y - ojo[1], c.z - ojo[2]);
        const s = modo === 'cable' ? Math.max(1.1, Math.min(8, d * 2.2)) : Math.max(1, Math.min(modo === 'bus' ? BUS.escala : 5.5, d * 1.1));
        for (const [malla2, corre, atras] of FORMACION[modo]) {
          const m = moviles[malla2];
          if (m.n >= TOPES) continue;
          const en = Math.max(0, v.m + corre * Math.max(1, s * 0.4));
          const q = punto(cam, en);
          const h = Math.hypot(q.dx, q.dz) || 1e-6;
          if (modo === 'bus') {
            q.y = terreno.alturaVia?.(q.x, q.z, q.y) ?? q.y; // sigue la calzada en 3D donde la haya
            // El sombreador de los coches corre todo bus s * 0,00195 km a la derecha: aquí se compensa para dejarlo en su carril.
            const corrido = carrilEn(cam, en, s) / 1000 - s * 0.00195;
            q.x -= (q.dz / h) * corrido; q.z += (q.dx / h) * corrido;
          }
          m.datos.set([q.x, q.y, q.z, atras ? -1 : 1, s, Math.atan2(q.dz, q.dx), modo === 'cable' ? 0 : Math.atan2(q.dy, h), MODO[modo], ...color, LARGO[malla2]], m.n * FLOTANTES);
          m.n += 1;
        }
      }
      for (const m of Object.values(moviles)) {
        if (!m.n) continue;
        gl.bindBuffer(gl.ARRAY_BUFFER, m.b);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, m.datos, 0, m.n * FLOTANTES);
      }
      return { quietas, moviles, corredor };
    },
    /** Estaciones cercanas con sus próximas salidas programadas, para rotularlas. */
    rotulos(foco, dist, ms) {
      if (!metro || dist > 7) return [];
      const r = new Map();
      for (const e of metro.estaciones) {
        const lineas = [...e.lineas].filter((k) => metro.lineas[k].modo !== 'bus');
        if (!lineas.length) continue;
        const x = aX(e.lon); const z = aZ(e.lat); const d = Math.hypot(x - foco[0], z - foco[2]);
        if (d < dist * 1.2 && !(r.get(e.sitio)?.d <= d)) r.set(e.sitio, { nombre: e.nombre, clave: metro.sitios.indexOf(e.sitio), sitio: e.sitio, lat: e.lat, lon: e.lon, x, z, d, color: metro.lineas[lineas[0]].color, lineas });
      }
      return [...r.values()].sort((a, b) => a.d - b.d).slice(0, 7).map((e, i) => ({ ...e, proximos: i < 2 && dist < 4 ? metro.proximos(e.sitio, ms, e.lineas).filter((q) => q.ms - ms < 2 * 36e5).slice(0, 2) : [] }));
    },
  };
}
