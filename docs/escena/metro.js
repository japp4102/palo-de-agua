// El sistema Metro en la escena: vías, viaductos, torres y cables quietos, y los vehículos según el horario.
// Los modelos son cajas propias a escala, sin logos: en el mapa se agrandan un poco de lejos para que se vean.
import { bajarCable, cajasDeEstaciones, puntosDeRiel } from './andenes.js';
import { pedir } from './pedir.js';
import { BUS, carril, crearMetro } from '../metro.js';
import { FORMACION, MALLAS } from './coches.js';
import { EXAGERACION, RELIEVE, aX, aZ } from './geo.js';

const FLOTANTES = 12; // x y z, medio largo, medio ancho, medio alto, giro, cabeceo, r g b, tipo
export const TIPO = Object.freeze({ concreto: 0, linea: 1, vehiculo: 2, cable: 3 });
const rgb = (h) => [1, 3, 5].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255) ** 1.6);
// Altura del eje sobre la vía o el cable, en km, y largo medio de cada coche en metros (para ubicar la punta).
const MODO = { tren: 0, tranvia: 1, bus: 2, cable: 3 };
const LARGO = { trenPunta: 11.15, trenMedio: 11.15, tranviaPunta: 3.8, tranviaMedio: 3.8, busFrente: 4.9, busCola: 3.8, cabina: 1.25 };
const TOPES = 900; // coches de cada malla
const CERCA = 2.5; // km de la cámara al foco: más lejos no se dibujan columnas ni paredes de estación
const LEJOS = 8; // km: más lejos no se dibuja ninguna pieza de estación
const E = EXAGERACION;
const M = E / 1000; // un metro de altura, en unidades de la escena
const TABLERO = 1.2; // m de espesor (supuesto)
export const RIEL_TRAM = 0.1; // m del riel sobre el suelo: el tranvía va pegado a la calle
/** Medio ancho del tablero de cada vía, en km: juntas cubren la separación que traen en OpenStreetMap. */
const VIA = { tren: 0.0024, tranvia: 0.0018 };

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

/** Metros donde se muestrea un trazo: todos sus vértices y, entre ellos, cada `cada` metros. Así no se cortan las esquinas. */
export const muestras = (t, cada) => [...t.slice(1).flatMap((b, j) => { const c = Math.ceil((b.m - t[j].m) / cada); return Array.from({ length: c }, (_, k) => t[j].m + ((b.m - t[j].m) * k) / c); }), t.at(-1).m];

/** Cota del tablero en la escena: la calculada y, mientras solo está el relieve ligero, nunca metida en el suelo. */
export const cotaTablero = (rasante, suelo) => Math.max((rasante * EXAGERACION) / 1000, suelo + (0.3 * EXAGERACION) / 1000);

/** Menos cajas de tablero: salta los puntos que no se apartan más de `holgura` de la recta entre los que quedan. */
export function rectos(p, holgura) {
  const r = [p[0]];
  let a = 0;
  for (let b = 2; b < p.length; b += 1) {
    const d = ['x', 'y', 'z'].map((k) => p[b][k] - p[a][k]); const l2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2 || 1;
    for (let i = a + 1; i < b; i += 1) {
      const v = ['x', 'y', 'z'].map((k) => p[i][k] - p[a][k]); const u = (v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / l2;
      if (Math.hypot(v[0] - u * d[0], v[1] - u * d[1], v[2] - u * d[2]) > holgura || Math.hypot(...d) > 0.2) { a = b - 1; r.push(p[a]); break; }
    }
  }
  r.push(p.at(-1));
  return r;
}

export function crearCapaMetro(g, base, cancelar, terreno) {
  const { gl } = g;
  let metro = null;
  let falla = false;
  let quietas = null;
  let grupos = []; // piezas de cada estación visibles de lejos: { x, z, datos }
  let cercanas = null; // las de las estaciones cerca de donde se mira
  let cuales = '';
  let finas = null; // columnas y paredes de estación: solo de cerca
  let andenes = null;
  let moviles = null;
  let caminos = null;
  let relieveDe = null;
  const cubo = g.buffer(new Float32Array([[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]].flatMap(([eje, s]) => [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].flatMap(([u, v]) => {
    const p = [0, 0, 0]; p[eje] = s; p[(eje + 1) % 3] = u; p[(eje + 2) % 3] = v * s; return p;
  }))));
  const malla = (b) => g.malla([[0, cubo, 3], [1, b, 4, gl.FLOAT, false, FLOTANTES * 4, 0, 1], [2, b, 4, gl.FLOAT, false, FLOTANTES * 4, 16, 1], [3, b, 4, gl.FLOAT, false, FLOTANTES * 4, 32, 1]]);

  (async () => {
    try {
      const [d, e] = await Promise.all(['metro', 'andenes'].map((n) => pedir(`${base}${n}.json`, { signal: cancelar }, (r) => r.json())));
      andenes = e;
      metro = crearMetro(d);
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
      const metros = muestras(t, linea.modo === 'bus' ? 15 : linea.modo === 'tren' ? 25 : 5);
      const p = metros.map((m) => {
        const q = metro.en(i, m);
        return { m, x: aX(q.lon), z: aZ(q.lat), y0: suelo(q), calle: t[q.i].calle };
      });
      return { linea, p };
    });
    let rieles = null;
    // Los trenes van a su rasante, con cada sentido por su vía. El bus rueda sobre la calzada pintada en el suelo.
    caminos.forEach(({ linea, p }, i) => {
      // Los cables van después de los trenes en la lista: aquí los rieles ya tienen su altura.
      if (linea.modo === 'cable') { caminos[i].p = bajarCable(p, andenes.cable.filter((e) => e[0] === linea.id), (x, z) => terreno.enMalla(x, z), rieles ??= puntosDeRiel(caminos)); return; }
      p.forEach((q, k) => {
        if (linea.modo === 'tranvia') { q.y = terreno.enMalla(q.x, q.z) + RIEL_TRAM * M; q.alto = RIEL_TRAM * M; return; }
        if (linea.modo !== 'bus') { q.y = cotaTablero(metro.altura(i, q.m, terreno.salto), terreno.enMalla(q.x, q.z)); q.alto = q.y - terreno.enMalla(q.x, q.z); return; }
        const a = p[Math.max(0, k - 1)]; const b = p[Math.min(p.length - 1, k + 1)]; const h = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        const [nx, nz] = [(-(b.z - a.z) / h) * 0.0032, ((b.x - a.x) / h) * 0.0032];
        q.y = [-1, 0, 1].reduce((y, s) => Math.max(y, terreno.enMalla(q.x + nx * s, q.z + nz * s)), q.y0) + 0.0003;
      });
    });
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
        for (const q of p.slice(1, -1).filter((q) => q.torre)) { const y0 = terreno.enXZ(q.x, q.z); caja(q.x, (q.y + y0) / 2, q.z, 0.0009, 0.0009, Math.max(0.002, (q.y - y0) / 2), 0, 0, [0.5, 0.52, 0.55], TIPO.concreto); }
        return;
      }
      const ancho = VIA[linea.modo];
      const tranvia = linea.modo === 'tranvia';
      const s = rectos(p, (tranvia ? 0.08 : 0.25) * M);
      for (let k = 0; k + 1 < s.length; k += 1) {
        // A poca altura el tablero baja hasta el suelo, como terraplén; el tranvía siempre, porque va en la calle.
        // El terraplén baja hasta el punto más alto sobre el suelo de todos los que junta el tramo: no deja huecos debajo.
        const h = p.slice(p.indexOf(s[k]), p.indexOf(s[k + 1]) + 1).reduce((m, q) => Math.max(m, q.alto), 0);
        const lleno = h > TABLERO * M && h < 2.5 * M;
        const medio = (tranvia ? 0.25 * M : lleno ? h : TABLERO * M) / 2; // el tranvía no lleva tablero, solo la franja del riel
        tramo(s[k], s[k + 1], ancho, medio, medio, [0.42, 0.42, 0.42], TIPO.concreto);
        tramo(s[k], s[k + 1], ancho * 0.16, 0.0003, -0.0001, c, TIPO.linea);
      }
    });
    for (const q of metro.pilas) {
      const x = aX(q.lon); const z = aZ(q.lat); const y0 = terreno.enMalla(x, z); const y1 = (metro.altura(q.linea * 2, q.m, terreno.salto) - TABLERO) * M;
      // Una columna no atraviesa el tablero de otra línea (en San Antonio la B pasa sobre la A).
      const choca = caminos.some(({ linea, p }, i) => linea.modo === 'tren' && Math.floor(i / 2) !== q.linea && p.some((r) => r.y < y1 && Math.hypot(r.x - x, r.z - z) < 0.006));
      if (y1 > y0 && !choca) caja(x, (y0 + y1) / 2, z, 0.0011, 0.0011, (y1 - y0) / 2, 0, 0, [0.46, 0.45, 0.43], TIPO.concreto);
    }
    // Estaciones: andenes, cubiertas y accesos (andenes.js). Lo fino va aparte para no dibujarlo de lejos.
    const busEn = caminos.flatMap((cam) => (cam.linea.modo !== 'bus' ? [] : muestras(cam.p, 6).map((m) => {
      const q = punto(cam, m); const h = Math.hypot(q.dx, q.dz) || 1e-9; const c = carril(calleEn(cam, m), 1) / 1000;
      return { x: q.x - (q.dz / h) * c, z: q.z + (q.dx / h) * c };
    })));
    const detalle = [];
    const porEstacion = new Map();
    for (const e of cajasDeEstaciones(andenes, { caminos, lineas: metro.lineas, suelo: (x, z) => terreno.enMalla(x, z), busEn })) {
      let destino = detalle;
      if (!e.fina) {
        if (!porEstacion.has(e.est)) porEstacion.set(e.est, { x: e.x, z: e.z, datos: [] });
        destino = porEstacion.get(e.est).datos;
      }
      destino.push(e.x, e.y, e.z, e.l, e.a, e.h, e.giro, e.cab, ...e.c, TIPO.concreto);
    }
    grupos = [...porEstacion.values()]; cuales = null;
    // El balasto del tren a ras de suelo se pinta en la textura de las calles, para que la vía no quede sobre el agua del río.
    const bajos = caminos.flatMap(({ linea, p }) => (linea.modo === 'tren' ? p.slice(1).map((q, k) => [p[k], q]).filter(([a, q]) => a.alto < 2.5 * M && q.alto < 2.5 * M) : []));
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
    if (finas) { g.soltar('VertexArray', finas.v); g.soltar('Buffer', finas.b); }
    const b3 = g.buffer(new Float32Array(detalle));
    finas = { b: b3, v: malla(b3), n: detalle.length / FLOTANTES };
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
      // Estaciones: solo las de alrededor de donde se mira, y de muy lejos ninguna. El búfer se rehace solo si cambian.
      const radio = dist < LEJOS ? Math.max(2.5, dist * 2) : 0;
      const van = grupos.filter((q) => Math.hypot(q.x - foco[0], q.z - foco[2]) < radio);
      const clave = van.map((q) => grupos.indexOf(q)).join();
      if (clave !== cuales) {
        cuales = clave;
        if (cercanas) { g.soltar('VertexArray', cercanas.v); g.soltar('Buffer', cercanas.b); }
        const datos = van.flatMap((q) => q.datos);
        const b = g.buffer(new Float32Array(datos.length ? datos : FLOTANTES));
        cercanas = { b, v: malla(b), n: datos.length / FLOTANTES };
      }
      return { quietas, cercanas, finas: dist < CERCA ? finas : null, moviles, corredor };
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
