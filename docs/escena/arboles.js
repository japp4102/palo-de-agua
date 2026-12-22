// Árboles: sus mallas y su paso a la tarjeta. Dónde va cada uno lo decide siembra.js, en un hilo aparte para no trabar la escena.
import { CUADROS, ESPECIES, FLOTANTES, crearSiembra } from './siembra.js';
import { RELIEVE, limitar } from './geo.js';
import { pedir } from './pedir.js';

// --- mallas ---
// Vértice: posición (alto 1, copa de ancho 1), normal y parte: 0 tronco; de 1 a 2 hoja, según la luz que le llega.
export function mallas() {
  const O = (1 + Math.sqrt(5)) / 2; const n0 = Math.hypot(1, O);
  const PUNTAS = [[-1, O, 0], [1, O, 0], [-1, -O, 0], [1, -O, 0], [0, -1, O], [0, 1, O], [0, -1, -O], [0, 1, -O], [O, 0, -1], [O, 0, 1], [-O, 0, -1], [-O, 0, 1]].map((p) => p.map((v) => v / n0));
  const CARAS = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]].map((c) => c.map((i) => PUNTAS[i]));
  const partir = (c) => c.flatMap(([a, b, d]) => { const m = (p, q) => { const r = p.map((v, i) => v + q[i]); const l = Math.hypot(...r); return r.map((v) => v / l); }; const [ab, bd, da] = [m(a, b), m(b, d), m(d, a)]; return [[a, ab, da], [ab, b, bd], [da, bd, d], [ab, bd, da]]; });
  const BOLA = [CARAS, partir(CARAS)];
  const bola = (v, c, r, ry, nivel, centro) => {
    for (const cara of BOLA[nivel]) for (const p of cara) {
      const rugoso = 1 + 0.16 * Math.sin(p[0] * 7 + c[0] * 31) * Math.sin(p[2] * 6.1 + c[2] * 23 + p[1] * 5);
      const q = [c[0] + p[0] * r * rugoso, c[1] + p[1] * ry * rugoso, c[2] + p[2] * r * rugoso];
      // La normal mezcla la de su racimo con la de la copa entera, para que se lea una sola masa.
      const m = [p[0] * 0.62 + ((q[0] - centro[0]) / 0.5) * 0.5, p[1] * 0.62 + ((q[1] - centro[1]) / 0.32) * 0.42, p[2] * 0.62 + ((q[2] - centro[2]) / 0.5) * 0.5]; const l = Math.hypot(...m) || 1;
      const luz = limitar(0.42 + 0.34 * p[1] + 0.5 * ((q[1] - centro[1]) / 0.3), 0, 1);
      v.push(...q, ...m.map((w) => w / l), 1 + luz);
    }
  };
  const tubo = (v, a, b, ra, rb, lados) => {
    for (let i = 0; i < lados; i += 1) {
      const P = (k, abajo) => { const t = (k / lados) * Math.PI * 2; const [c, s] = [Math.cos(t), Math.sin(t)]; const [p, r] = abajo ? [a, ra] : [b, rb]; return [p[0] + c * r, p[1], p[2] + s * r, c, 0.15, s, 0]; };
      v.push(...P(i, 1), ...P(i + 1, 1), ...P(i + 1, 0), ...P(i, 1), ...P(i + 1, 0), ...P(i, 0));
    }
  };
  const corona = (n, r, y, w, wy, giro = 0) => Array.from({ length: n }, (_, i) => { const t = (i / n) * 6.2832 + giro; const u = 1 + 0.16 * Math.sin(i * 2.4); return [[Math.cos(t) * r, y + 0.03 * Math.sin(i * 3.7), Math.sin(t) * r], w * u, wy * u]; });
  // [altura del centro de la copa, racimos de cerca, a media distancia, de lejos, tronco: [hasta, radio abajo, radio arriba], ramas]
  const FORMAS = {
    ancha: [0.74, [[[0, 0.83, 0], 0.27, 0.15], ...corona(6, 0.3, 0.72, 0.2, 0.125)], [[[0, 0.81, 0], 0.3, 0.17], ...corona(3, 0.24, 0.72, 0.27, 0.14)], [[[0, 0.72, 0], 0.47, 0.29]], [0.5, 0.032, 0.022], 5],
    redonda: [0.62, [[[0, 0.74, 0], 0.32, 0.25], ...corona(4, 0.22, 0.56, 0.28, 0.21)], [[[0, 0.7, 0], 0.38, 0.28], ...corona(2, 0.17, 0.5, 0.34, 0.22, 0.6)], [[[0, 0.62, 0], 0.48, 0.37]], [0.45, 0.04, 0.028], 0],
    alta: [0.55, [[[0, 0.3, 0], 0.46, 0.2], [[0.04, 0.5, 0.03], 0.42, 0.2], [[-0.04, 0.68, 0], 0.33, 0.18], [[0, 0.85, 0], 0.2, 0.15]], [[[0, 0.38, 0], 0.46, 0.27], [[0, 0.72, 0], 0.3, 0.28]], [[[0, 0.55, 0], 0.42, 0.45]], [0.3, 0.06, 0.05], 0],
    florida: [0.66, [[[0, 0.79, 0], 0.27, 0.19], ...corona(5, 0.27, 0.63, 0.23, 0.15, 0.4)], [[[0, 0.76, 0], 0.32, 0.22], ...corona(3, 0.23, 0.58, 0.27, 0.17, 0.4)], [[[0, 0.67, 0], 0.48, 0.3]], [0.5, 0.032, 0.022], 3],
  };
  const s = {};
  for (const [nombre, [medio, cerca, media, lejos, tronco, ramas]] of Object.entries(FORMAS)) {
    s[nombre] = [cerca, media, lejos].map((racimos, nivel) => {
      const v = [];
      racimos.forEach(([c, r, ry]) => bola(v, c, r, ry, nivel === 0 ? 1 : 0, [0, medio, 0]));
      const [hasta, ra, rb] = tronco; const w = nombre === 'ancha' ? 0.7 : 1;
      tubo(v, [0, -0.12, 0], [0, hasta, 0], ra * w * (nivel === 2 ? 1.5 : 1), rb * w * (nivel === 2 ? 1.5 : 1), nivel === 0 ? 6 : 3);
      if (nivel === 0) for (let i = 0; i < ramas; i += 1) { const t = (i / ramas) * 6.2832 + 0.3; tubo(v, [0, hasta * 0.72, 0], [Math.cos(t) * 0.24, 0.68, Math.sin(t) * 0.24], 0.016, 0.007, 3); }
      return new Float32Array(v);
    });
  }
  // Palma: tronco delgado y hojas largas que caen.
  s.palma = [[11, 4, 5], [8, 2, 3], [6, 1, 3]].map(([hojas, tramos, lados]) => {
    const v = []; const y0 = 0.8;
    tubo(v, [0, -0.1, 0], [0, y0, 0], 0.034 * (lados > 3 ? 1 : 1.2), 0.022, lados);
    for (let i = 0; i < hojas; i += 1) {
      const t = (i / hojas) * 6.2832 + 0.35 * Math.sin(i * 5.1); const sube = 0.1 + 0.07 * Math.sin(i * 2.9); const [c, z] = [Math.cos(t), Math.sin(t)];
      const P = (u, lado) => { const r = 0.52 * Math.sin(u * 1.45); const y = y0 + sube * Math.sin(u * 2.4) * 1.5 - 0.26 * u * u; const w = lado * 0.075 * Math.sin(Math.min(1, u * 1.15 + 0.12) * Math.PI) ** 0.7; return [c * r - z * w, y - Math.abs(w) * 0.55, z * r + c * w, c * 0.35 * u - z * lado * 0.45, 0.85, z * 0.35 * u + c * lado * 0.45, 1.35 + 0.5 * (1 - u)]; };
      for (let k = 0; k < tramos; k += 1) { const [a, b] = [k / tramos, (k + 1) / tramos]; for (const l of tramos > 1 ? [-1, 1] : [1]) { const l0 = tramos > 1 ? 0 : -1; v.push(...P(a, l0), ...P(a, l), ...P(b, l), ...P(a, l0), ...P(b, l), ...P(b, l0)); } }
    }
    return new Float32Array(v);
  });
  return s;
}

/** Textura que se repite con copas vistas desde arriba: inclinación (x, z), altura y tono. Es la masa de bosque de lejos. */
export function dosel(lado = 256, copas = 760) {
  const alto = new Float32Array(lado * lado); const tono = new Uint8Array(lado * lado).fill(90);
  let s = 5; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let c = 0; c < copas; c += 1) {
    const [cx, cz, radio, cima, t] = [r() * lado, r() * lado, lado * (0.02 + 0.022 * r()), 0.5 + 0.5 * r(), 255 * r()]; const R = Math.ceil(radio);
    for (let j = -R; j <= R; j += 1) for (let i = -R; i <= R; i += 1) {
      const d = (i * i + j * j) / (radio * radio); if (d >= 1) continue;
      const k = (((Math.floor(cz) + j) % lado + lado) % lado) * lado + (((Math.floor(cx) + i) % lado) + lado) % lado;
      const h = cima * (0.35 + 0.65 * Math.sqrt(1 - d)); if (h > alto[k]) { alto[k] = h; tono[k] = t; }
    }
  }
  const o = new Uint8Array(lado * lado * 4); const en = (i, j) => alto[((j + lado) % lado) * lado + ((i + lado) % lado)];
  for (let j = 0; j < lado; j += 1) for (let i = 0; i < lado; i += 1) {
    const k = j * lado + i;
    o[k * 4] = limitar(128 + (en(i - 1, j) - en(i + 1, j)) * 210, 0, 255); o[k * 4 + 1] = limitar(128 + (en(i, j - 1) - en(i, j + 1)) * 210, 0, 255);
    o[k * 4 + 2] = alto[k] * 255; o[k * 4 + 3] = tono[k];
  }
  return o;
}

/** Junta los vértices repetidos: la tarjeta calcula cada uno una sola vez. */
export function indexar(puntas, paso = 7) {
  const vistos = new Map(); const v = []; const indices = new Uint16Array(puntas.length / paso);
  for (let i = 0; i < indices.length; i += 1) {
    const p = puntas.subarray(i * paso, (i + 1) * paso); const clave = Array.from(p, (x) => Math.round(x * 2e4)).join();
    let n = vistos.get(clave); if (n === undefined) { n = vistos.size; vistos.set(clave, n); v.push(...p); }
    indices[i] = n;
  }
  return { vertices: new Float32Array(v), indices };
}

/**
 * Pasa los mensajes al hilo de la siembra. Si el navegador no puede abrirlo, la siembra corre aquí mismo, por tajadas.
 */
function crearObrero(alLlegar, cancelar) {
  let hilo = null; let motor = null; let cola = []; let vista = null; let sucia = true; let roto = false;
  const aqui = () => { hilo?.terminate(); hilo = null; if (motor || cancelar?.aborted) return; motor = crearSiembra(); cola.forEach((m) => motor.recibir(m)); cola = []; };
  try {
    hilo = new Worker(new URL('./obrero-arboles.js', import.meta.url), { type: 'module' });
    hilo.onerror = () => { if (cola) aqui(); else roto = true; };
    setTimeout(() => { if (cola) aqui(); }, 8000); // ni abre ni avisa
    hilo.onmessage = ({ data }) => { if (data.listo) { cola.forEach((m) => hilo.postMessage(m)); cola = null; } else alLlegar(data); };
    cancelar?.addEventListener('abort', () => hilo?.terminate(), { once: true });
  } catch { aqui(); }
  return {
    get roto() { return roto; },
    /** Con el hilo aparte hay que esperar la respuesta; aquí mismo sale en la misma llamada. */
    enviar(m) {
      if (m.vista) { vista = m.vista; sucia = true; }
      if (motor) { if (!m.vista) { motor.recibir(m); sucia = true; } } else if (cola) cola.push(m); else hilo.postMessage(m);
    },
    paso() {
      if (!motor || !vista || !sucia) return;
      const r = motor.vista(vista, vista.quieto ? 40 : vista.mueve ? 1.5 : 3.5);
      sucia = r.pendientes || r.espera || r.naciendo; alLlegar({ ...r, turno: vista.turno });
    },
  };
}

export function crearArboles(g, terreno, cancelar, base = 'geo/') {
  const { gl } = g;
  let grupos = null;
  let pies = null;
  let llego = null; // lo último que respondió la siembra, sin subir a la tarjeta
  let [ocupado, faltan, lleno, meta] = [false, true, 0, 0];
  const obrero = crearObrero((r) => { llego = r; faltan = r.pendientes || r.espera || r.naciendo; if (r.turno === turno) ocupado = false; }, cancelar);
  let [turno, enviada, vieja, movida, enviadaEn] = [0, null, null, 0, 0];
  const mandados = new Map(); // cuadros que ya tiene la siembra
  let [mapa, salto, riel, firma, repasa, antes] = [null, 0, null, '', 0, 0];
  pedir(`${base}canchas.bin`, { signal: cancelar }).then((b) => obrero.enviar({ canchas: new Uint8Array(b) })).catch(() => {}); // sin canchas los árboles nacen igual

  function preparar() {
    const formas = mallas();
    const disco = g.buffer(new Float32Array(Array.from({ length: 8 }, (_, i) => [0, 1, 2].flatMap((k) => (k ? [Math.cos(((i + k - 1) / 8) * 6.2832), Math.sin(((i + k - 1) / 8) * 6.2832)] : [0, 0]))).flat()));
    grupos = [0, 1, 2].flatMap((detalle) => ESPECIES.map((nombre, especie) => {
      const { vertices, indices } = indexar(formas[nombre][detalle]); const f = g.buffer(vertices); const b = g.nuevo('Buffer');
      const v = { detalle, especie, puntas: indices.length, n: 0, datos: null, b };
      const porArbol = [[1, b, 4, gl.FLOAT, false, FLOTANTES * 4, 0, 1], [2, b, 4, gl.FLOAT, false, FLOTANTES * 4, 16, 1]];
      v.v = g.malla([[0, f, 3, gl.FLOAT, false, 28, 0], [4, f, 4, gl.FLOAT, false, 28, 12], ...porArbol], g.buffer(indices, gl.ELEMENT_ARRAY_BUFFER));
      v.sombra = g.malla([[0, disco, 2], ...porArbol]);
      return v;
    }));
    const b = g.nuevo('Buffer');
    pies = { n: 0, b, v: g.malla([[0, disco, 2], [1, b, 4, gl.FLOAT, false, 16, 0, 1]]) };
  }
  const subir = (x, { n, datos }, flotantes) => {
    x.n = n; x.datos = datos; if (!n) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, x.b);
    gl.bufferData(gl.ARRAY_BUFFER, datos, gl.DYNAMIC_DRAW, 0, n * flotantes); // memoria nueva: no espera al cuadro anterior
  };

  /** Le pasa a la siembra lo que haya llegado: relieve, riel y los cuadros de edificios y calles que rodean la cámara. */
  function surtir(e, ahora) {
    if (terreno.mapa !== mapa || terreno.salto !== salto) { obrero.enviar({ mapa: terreno.mapa === mapa ? null : terreno.mapa, salto: terreno.salto }); mapa = terreno.mapa; salto = terreno.salto; }
    if (e.riel?.datos && e.riel.datos !== riel) { riel = e.riel.datos; obrero.enviar({ riel }); }
    const { ojo } = e.vista; const [cx, cz] = [Math.floor(((ojo[0] - RELIEVE.x0) / RELIEVE.ancho) * CUADROS), Math.floor(((ojo[2] - RELIEVE.z0) / RELIEVE.alto) * CUADROS)];
    const nueva = `${cx} ${cz} ${e.cuadrosCasas?.version} ${e.vias?.version} ${e.conCasas} ${e.nivel.arboles.alcance}`;
    if (nueva === firma && !(repasa && ahora > repasa)) return;
    firma = nueva; repasa = 0;
    const m = { casas: [], vias: [], piden: [], porPedir: [] };
    const ver = (cual, x, z, id) => {
      const c = e[cual === 'casas' ? 'cuadrosCasas' : 'vias']?.cuadro(x, z); if (!c) return;
      if (c.datos) { if (mandados.get(cual + id) !== c.datos) { mandados.set(cual + id, c.datos); m[cual].push([id, c.datos]); } return; }
      if (c.estado === 'pidiendo') { m.piden.push(cual === 'vias' ? id + 1e4 : id); repasa = ahora + 200; }
      if (cual === 'casas' && c.estado === 'pendiente' && e.conCasas) { m.porPedir.push(id); repasa = ahora + 200; }
    };
    const r = Math.ceil((e.nivel.arboles.alcance * 17.6) / 1.45) + 1; // hasta donde se ve la parcela más grande
    for (let z = Math.max(0, cz - r); z <= Math.min(CUADROS - 1, cz + r); z += 1) for (let x = Math.max(0, cx - r); x <= Math.min(CUADROS - 1, cx + r); x += 1) {
      ver('casas', x, z, z * CUADROS + x);
      if (!((x | z) & 1)) ver('vias', x >> 1, z >> 1, (z >> 1) * CUADROS + (x >> 1));
    }
    for (const k of ['casas', 'vias']) if (!m[k].length) delete m[k];
    obrero.enviar(m);
  }

  return {
    verdor: { poner: (verdor, datos, ancho, alto) => obrero.enviar({ verdor, datos, ancho, alto }) },
    get cuantos() { return grupos?.reduce((s, x) => s + x.n, 0) ?? 0; },
    /** En la calidad con movimiento reducido la escena sigue pintando hasta que esto sea falso. */
    get pendientes() { return !obrero.roto && (ocupado || faltan || !!llego); },
    /** Qué parte de los árboles cercanos ya está puesta, de 0 a 1: mientras falten, el suelo conserva sus copas pintadas. */
    get lleno() { return lleno; },
    get pies() { return pies; },
    /** Un canal con el agua tal como se pinta (textura de calles). */
    agua(datos, ancho, alto) { obrero.enviar({ agua: datos, ancho, alto }); },
    /**
     * Pide los árboles que se ven desde esta cámara y devuelve los grupos con n > 0 de la última respuesta.
     * e: { vista, nivel, quieto, casas, vias, riel, conCasas }.
     */
    elegir(e) {
      if (!grupos) preparar();
      const ahora = performance.now(); const { ojo, F, M } = e.vista; const { arboles } = e.nivel;
      surtir(e, ahora);
      const difiere = (a) => !a || a.arboles !== arboles || ojo.some((v, i) => v !== a.ojo[i]) || F.some((v, i) => v !== a.F[i]) || M?.some((f, i) => i < 2 && f[i] !== a.M[i][i]);
      if (difiere(vieja)) { vieja = { ojo, F, M, arboles }; movida = ahora; }
      const mueve = !e.quieto && !!enviada && ahora - movida < 160;
      if (!ocupado) {
        // La lista trae un margen a los lados: mientras la cámara se mueve basta con pedir otra cada dos grados o cada pocos metros.
        const mucho = !enviada || enviada.arboles !== arboles || F[0] * enviada.F[0] + F[1] * enviada.F[1] + F[2] * enviada.F[2] < 0.9991
          || Math.hypot(...ojo.map((v, i) => v - enviada.ojo[i])) > 0.004 + 0.03 * Math.max(0, ojo[1] - terreno.enMalla(ojo[0], ojo[2]));
        if (mucho || (enviada.mueve && !mueve) || (ahora - enviadaEn > 120 && difiere(enviada))) {
          turno += 1; enviada = { ojo: [...ojo], F: [...F], M, arboles, mueve }; enviadaEn = ahora; ocupado = true;
          obrero.enviar({ vista: { ojo: enviada.ojo, F: enviada.F, M: M?.map((f) => [...f]), nivel: arboles, quieto: !!e.quieto, mueve, turno } });
        }
      }
      obrero.paso();
      if (llego) {
        llego.grupos.forEach((x, i) => { if (x.n || grupos[i].n) subir(grupos[i], x, FLOTANTES); });
        subir(pies, llego.pies, 4); meta = llego.lleno; llego = null;
      }
      const paso = e.quieto ? 1 : Math.min(1, (ahora - antes) / 700); antes = ahora;
      lleno += limitar(meta - lleno, -paso, paso);
      return grupos.filter((x) => x.n);
    },
  };
}
