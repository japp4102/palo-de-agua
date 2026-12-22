// Cámara en órbita alrededor de un punto del mapa. Los botones y las teclas cambian el objetivo y la cámara lo sigue con
// suavidad; el dedo y el ratón la llevan sin retraso, para que el lugar que se agarra no se suelte.
// Al inclinar por encima del horizonte la cámara se queda en su sitio y mira al cielo.
import { CAJA, ORILLA, aLat, aLon, aX, aZ, dentro, limitar } from './geo.js';

const R = Math.PI / 180;
export const LIMITES = Object.freeze({ dist: [0.09, 58], incl: [-84, 85] });
const ORBITA_MINIMA = 14; // grados: por debajo de esto ya no baja la cámara, solo sube la mirada
export const VALLE = Object.freeze({ lat: 6.232, lon: -75.578, dist: 13, incl: 21, giro: 7 });

const cruz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const punto = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unidad = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
/** Lo que se mira no llega hasta el borde del relieve, donde el suelo se acaba. */
const AIRE = (a, b) => ((b - a) / 2) * (1 - ORILLA[0]);
export const BORDE = Object.freeze({ lat: [CAJA.lat0 + AIRE(CAJA.lat0, CAJA.lat1), CAJA.lat1 - AIRE(CAJA.lat0, CAJA.lat1)], lon: [CAJA.lon0 + AIRE(CAJA.lon0, CAJA.lon1), CAJA.lon1 - AIRE(CAJA.lon0, CAJA.lon1)] });
/** Lo que esté más lejos que esto (en veces la distancia al centro) o casi en el horizonte no se agarra: un pixel ahí son kilómetros. */
const ALCANCE = 5;
const RASANTE = 0.06;
/** Cuánto puede crecer la distancia al soltar. Más allá, el centro se queda en el aire. */
const LEJOS_AL_SOLTAR = 2;
/** Contra una ladera, cuánto puede acercarse o alejarse el ojo de lo agarrado (en veces la distancia) para no soltarlo. */
const RODEO = [0.3, 1.6];
const TREPA = 0.06; // y si no hay por dónde, lo que avanza cuesta arriba con cada aviso del dedo
const FRENO = 6; // por segundo: la inercia dura cerca de medio segundo
const ejeDe = (giro, e) => [Math.sin(giro * R) * Math.cos(e * R), -Math.sin(e * R), -Math.cos(giro * R) * Math.cos(e * R)];

const PASO_MINIMO = { lat: 1e-6, lon: 1e-6, sobre: 1e-4, roce: 1e-4 }; // lo que falte por debajo de esto ya no se nota; en los ángulos, 0,004 grados
const vuelta = (a) => ((a % 360) + 360) % 360;

export function crearCamara(altura) {
  // Al soltar el mapa contra una ladera, el centro puede quedar en el aire (sobre) y el ojo más arrimado al suelo de lo
  // normal (roce). Los dos vuelven a cero con el siguiente vuelo o acercamiento de los botones.
  const actual = { ...VALLE, sobre: 0, roce: 0 };
  const meta = { ...VALLE, sobre: 0, roce: 0 };
  const aterrizar = () => { meta.sobre = 0; meta.roce = 0; };
  let rapidez = 14;
  // Mientras se lleva el mapa con la mano, el centro queda a una altura fija y la cámara se mueve pareja aunque el
  // terreno suba y baje. Al terminar, posar() lo devuelve al suelo sin cambiar la imagen.
  let flota = null;
  let ancla = null; // el lugar agarrado: { g: [x, y, z], t } o, si está muy lejos, { px, py }
  let iman = null; // acercamiento en curso hacia un punto: { px, py, queda }
  let impulso = null; // km por segundo, [x, z]
  let rastro = [];
  const vista = { ojo: [0, 10, 0], M: null, m: new Float32Array(16), F: [0, 0, -1], X: [1, 0, 0], Y: [0, 1, 0], W: 1, H: 1, margen: { arriba: 0, derecha: 0, abajo: 0, izquierda: 0 } };

  const acotar = () => {
    meta.dist = limitar(meta.dist, ...LIMITES.dist);
    meta.incl = limitar(meta.incl, ...LIMITES.incl);
    meta.lat = limitar(meta.lat, ...BORDE.lat);
    meta.lon = limitar(meta.lon, ...BORDE.lon);
  };
  const esAlto = () => vista.W / vista.H < 0.8;
  const factor = () => (esAlto() ? 1.15 : 1);
  const aire = (dist) => 0.05 * Math.min(1, dist / 7);
  const holgura = (dist) => 0.022 + 0.118 * Math.min(1, dist / 1.3) + 0.8 * Math.min(1, dist / 26);
  /** Con el mapa en la mano el ojo se arrima más a la ladera, para no soltar lo que lleva el dedo. */
  const justa = (dist) => Math.max(holgura(LIMITES.dist[0]), holgura(dist) / 2);
  const pisoEn = (x, z, dist) => altura(aLat(z), aLon(x)) + (flota === null ? holgura(dist) - actual.roce : justa(dist));
  const refrescar = () => camara.calcular(vista.W, vista.H, vista.margen);
  const enCurso = () => iman !== null || impulso !== null || flota !== null;

  /** Hacia dónde y con qué lente se mira. No depende de dónde está la cámara. */
  function orientar(giro, incl, mirada) {
    const { W, H, margen } = vista;
    const f = ejeDe(giro, mirada);
    const alto = esAlto();
    // Al mirar arriba el lente se abre, para que quepan a la vez el astro y las montañas.
    const abre = limitar((ORBITA_MINIMA - incl) / 34, 0, 1);
    // En una pantalla angosta el lente se abre lo justo para que quepan 30 grados a lo ancho.
    const lente = alto ? limitar(Math.atan(Math.tan(15 * R) * (H / W)) / R, 27, 38) : 23;
    const medio = lente + 15 * abre * abre * (3 - 2 * abre);
    const r = unidad(cruz(f, [0, 1, 0]));
    const u = cruz(r, f);
    const a = W / H;
    const q = Math.tan(medio * R);
    // Deja ver más cielo sobre el punto. En una pantalla angosta se mide sobre la franja libre: si no, el punto se sale de ella.
    const bajar = 0.16 * limitar((34 - incl) / 20, 0, 1) * (1 - abre) * (alto ? limitar((H - margen.arriba - margen.abajo) / H, 0, 1) : 1);
    const sx = (margen.izquierda - margen.derecha) / W;
    const sy = (margen.abajo - margen.arriba) / H - bajar;
    return { f, r, u, a, q, sx, sy, medio, F: f.map((v, k) => v - r[k] * sx * q * a - u[k] * sy * q), X: r.map((v) => v * q * a), Y: u.map((v) => v * q) };
  }
  const rayo = ({ F, X, Y }, px, py) => { const a = (px / vista.W) * 2 - 1; const b = 1 - (py / vista.H) * 2; return unidad(F.map((v, k) => v + X[k] * a + Y[k] * b)); };

  /** Pone el ojo en x, y, z sin cambiar hacia dónde mira. Si el centro se sale de la caja, el ojo se queda con él. */
  function ponerOjo(x, y, z) {
    const lejos = actual.dist * factor();
    const o = ejeDe(actual.giro, Math.max(actual.incl, ORBITA_MINIMA));
    actual.lat = limitar(aLat(z + o[2] * lejos), ...BORDE.lat);
    actual.lon = limitar(aLon(x + o[0] * lejos), ...BORDE.lon);
    flota = y + o[1] * lejos;
    return [aX(actual.lon) - o[0] * lejos, y, aZ(actual.lat) - o[2] * lejos];
  }
  /** Lleva la cámara a x, y, z. Si ahí hay una montaña, sube lo que haga falta. */
  function sobreElSuelo(x, y, z) {
    const ojo = ponerOjo(x, y, z);
    const piso = pisoEn(ojo[0], ojo[2], actual.dist);
    if (piso > y) ponerOjo(x, piso, z);
    Object.assign(meta, actual);
    refrescar();
  }
  /**
   * Devuelve el centro al suelo: el mismo ojo y la misma mirada, con la distancia medida hasta el terreno. Si el terreno
   * se cae y el suelo quedó mucho más lejos, el centro se queda en el aire. Soltar no cambia la imagen.
   */
  function posar() {
    if (flota === null) return;
    refrescar();
    const { ojo } = vista;
    const f = factor();
    const o = ejeDe(actual.giro, Math.max(actual.incl, ORBITA_MINIMA));
    const en = (t) => [aLat(ojo[2] + o[2] * t), aLon(ojo[0] + o[0] * t)];
    const bajo = (t) => ojo[1] + o[1] * t < altura(...en(t)) + aire(t / f);
    const enCaja = (t) => { const [lat, lon] = en(t); return lat >= BORDE.lat[0] && lat <= BORDE.lat[1] && lon >= BORDE.lon[0] && lon <= BORDE.lon[1]; };
    /** Entre a, donde la condición no se cumple, y b, donde sí: el límite, del lado que la cumple. */
    const partir = (a, b, si) => { for (let i = 0; i < 24; i += 1) { const m = (a + b) / 2; if (si(m)) b = m; else a = m; } return b; };
    let a = 0;
    let b = 0.01;
    while (b < 400 && !bajo(b)) { a = b; b += Math.max(0.004, b * 0.012); }
    const suelo = partir(a, b, bajo);
    const libre = ojo[1] - altura(aLat(ojo[2]), aLon(ojo[0]));
    const crece = Math.min(LIMITES.dist[1], actual.dist * LEJOS_AL_SOLTAR);
    const tope = justa(crece) <= libre ? crece : partir(crece, actual.dist, (d) => justa(d) <= libre);
    let t = limitar(suelo, LIMITES.dist[0] * f, tope * f);
    if (!enCaja(t)) t = partir(t, actual.dist * f, enCaja);
    [actual.lat, actual.lon] = en(t);
    actual.dist = t / f;
    actual.sobre = t === suelo ? 0 : ojo[1] + o[1] * t - altura(actual.lat, actual.lon) - aire(actual.dist);
    actual.roce = Math.max(0, holgura(actual.dist) - libre);
    flota = null;
    Object.assign(meta, actual);
    acotar();
    refrescar();
  }
  function agarrar(px, py) {
    const q = camara.sueloEn(px, py);
    const cerca = q && q.t <= ALCANCE * actual.dist * factor() && (q.y - vista.ojo[1]) / q.t < -RASANTE;
    return { g: cerca ? [q.x, q.y, q.z] : null, t: q?.t, px, py };
  }
  const asentar = () => { if (enCurso()) camara.frenar(); };

  const camara = {
    actual, meta, vista,
    /** Con suavidad, alrededor del centro: lo usan los botones y las teclas. */
    mover({ giro = 0, incl = 0, zoom = 1 }) {
      asentar();
      rapidez = 14;
      meta.giro += giro;
      meta.incl += incl;
      meta.dist *= zoom;
      if (zoom !== 1) aterrizar();
      acotar();
    },
    /** Desplaza con suavidad una parte de la vista: derecha y adelante, según hacia dónde se mira. */
    desplazar(derecha, adelante) {
      asentar();
      rapidez = 14;
      const [s, c] = [Math.sin(meta.giro * R), Math.cos(meta.giro * R)];
      const paso = meta.dist * factor() * 0.3;
      meta.lon = aLon(aX(meta.lon) + (c * derecha + s * adelante) * paso);
      meta.lat = aLat(aZ(meta.lat) + (s * derecha - c * adelante) * paso);
      aterrizar();
      acotar();
    },
    /** Detiene todo donde está. Un dedo sobre el mapa interrumpe la inercia y los vuelos. */
    frenar() {
      iman = null; impulso = null; ancla = null; rastro = [];
      Object.assign(meta, actual);
      posar();
    },
    /** Gira e inclina ya mismo alrededor del centro. */
    /** conSuelo: no sube la mirada más allá del horizonte. Es para los dedos: dos que suben de más dejaban solo cielo. */
    orbitar(giro, incl, conSuelo = false) {
      asentar();
      actual.giro += giro;
      actual.incl = limitar(actual.incl + incl, conSuelo ? Math.min(actual.incl, ORBITA_MINIMA) : LIMITES.incl[0], LIMITES.incl[1]);
      Object.assign(meta, actual);
      refrescar();
    },
    /** Agarra el lugar que está en ese punto del lienzo. Devuelve false si ahí no hay suelo al alcance. */
    tomar(px, py) {
      camara.frenar();
      refrescar();
      const lejos = actual.dist * factor();
      const { ojo, mirada } = vista;
      ancla = agarrar(px, py);
      // Si el suelo tenía levantada la cámara, desde aquí esa es su inclinación.
      actual.incl = limitar(mirada, ...LIMITES.incl);
      const o = ejeDe(actual.giro, Math.max(actual.incl, ORBITA_MINIMA));
      flota = ojo[1] + o[1] * lejos;
      camara.llevar(px, py);
      return ancla.g !== null;
    },
    /** Deja lo agarrado bajo ese punto del lienzo; k acerca o aleja y giro rota alrededor de él. Devuelve false si k llegó al límite. */
    llevar(px, py, { k = 1, giro = 0, ms = null } = {}) {
      if (!ancla) return false;
      const dist = limitar(actual.dist * k, ...LIMITES.dist);
      const real = dist / actual.dist;
      const o0 = ejeDe(actual.giro, Math.max(actual.incl, ORBITA_MINIMA));
      const lejos0 = actual.dist * factor();
      const foco = [aX(actual.lon), flota, aZ(actual.lat)];
      const ojo = foco.map((v, i) => v - o0[i] * lejos0);
      actual.dist = dist;
      actual.giro += giro;
      const mira = orientar(actual.giro, actual.incl, actual.incl);
      const { g } = ancla;
      if (g) {
        const d = rayo(mira, px, py);
        ancla.t *= real;
        const tope = Math.max(ALCANCE * dist * factor(), ancla.t);
        const y = g[1] + (ojo[1] - g[1]) * real;
        const t = d[1] < -1e-4 ? Math.min((g[1] - y) / d[1], tope) : tope;
        const en = (q) => g.map((v, i) => v - d[i] * q);
        const cabe = (q) => { const [x, h, z] = en(q); return h >= pisoEn(x, z, dist); };
        // Si ahí hay una montaña, el ojo se corre por la misma línea de vista: lo agarrado sigue bajo el dedo.
        let va = cabe(t) ? t : null;
        for (let i = 1; va === null && i <= 40; i += 1) va = [1 - (1 - RODEO[0]) * (i / 40), 1 + (RODEO[1] - 1) * (i / 40)].map((q) => q * t).find((q) => q <= tope && cabe(q)) ?? null;
        if (va !== null) sobreElSuelo(...en(va));
        else {
          // No hay por dónde: el ojo trepa de a poco por la ladera y se agarra lo que quedó bajo el dedo.
          const e = en(t);
          const parte = Math.min(1, (TREPA * dist * factor()) / Math.hypot(e[0] - ojo[0], e[2] - ojo[2]));
          sobreElSuelo(ojo[0] + (e[0] - ojo[0]) * parte, y, ojo[2] + (e[2] - ojo[2]) * parte);
          ancla = agarrar(px, py);
        }
      } else {
        // Sin suelo al alcance (el cielo, el horizonte) se mueve lo que se movería el centro.
        const o = ejeDe(actual.giro, Math.max(actual.incl, ORBITA_MINIMA));
        const lejos = dist * factor();
        const km = (2 * lejos * mira.q) / vista.H;
        const [s, c] = [Math.sin(actual.giro * R), Math.cos(actual.giro * R)];
        const der = -(px - ancla.px) * km;
        const ade = ((py - ancla.py) * km) / Math.max(0.35, -o[1]);
        sobreElSuelo(foco[0] - o[0] * lejos + c * der + s * ade, foco[1] - o[1] * lejos, foco[2] - o[2] * lejos + s * der - c * ade);
      }
      Object.assign(ancla, { px, py });
      if (ms !== null) { rastro.push([ms, vista.ojo[0], vista.ojo[2]]); if (rastro.length > 24) rastro.shift(); }
      return Math.abs(real / k - 1) < 1e-6;
    },
    /** Suelta el mapa. Si venía moviéndose sigue un poco; si no, se queda donde está. */
    soltar(ms = null) {
      const pasos = rastro.filter(([q]) => ms !== null && ms - q <= 150);
      const [a, b] = [pasos[0], pasos.at(-1)];
      if (!a || ms - b[0] > 80 || b[0] - a[0] < 16) { camara.frenar(); return; }
      const v = [(b[1] - a[1]) / (b[0] - a[0]), (b[2] - a[2]) / (b[0] - a[0])].map((q) => q * 1000);
      const lejos = actual.dist * factor();
      const rapida = Math.hypot(...v);
      if (rapida < 0.15 * lejos) { camara.frenar(); return; }
      const tope = Math.min(1, (4 * lejos) / rapida);
      ancla = null;
      rastro = [];
      impulso = v.map((q) => q * tope);
    },
    /** Acerca (menos de 1) o aleja con suavidad, sin mover lo que está en ese punto del lienzo. */
    acercarA(px, py, cuanto) {
      rapidez = 14;
      if (!iman || Math.hypot(iman.px - px, iman.py - py) > 1) { const queda = iman?.queda ?? 0; camara.tomar(px, py); iman = { px, py, queda }; }
      iman.queda += Math.log(cuanto);
    },
    enElLimite: (lejos) => { const d = meta.dist * Math.exp(iman?.queda ?? 0); return lejos ? d >= LIMITES.dist[1] - 0.01 : d <= LIMITES.dist[0] + 0.001; },
    volar(destino, lento = 2.8) {
      asentar();
      rapidez = lento;
      Object.assign(meta, destino);
      if ('lat' in destino || 'dist' in destino) aterrizar();
      acotar();
      // El giro toma el camino corto.
      actual.giro = meta.giro + (((actual.giro - meta.giro + 540) % 360 + 360) % 360) - 180;
    },
    saltar() {
      if (iman) { camara.llevar(iman.px, iman.py, { k: Math.exp(iman.queda) }); camara.frenar(); return; }
      if (impulso) { camara.frenar(); return; }
      Object.assign(actual, meta);
    },
    /** Avanza dt segundos. Devuelve true si la imagen cambió. */
    paso(dt) {
      const k = 1 - Math.exp(-dt * rapidez);
      if (iman) {
        const ya = Math.abs(iman.queda) < 0.003;
        const z = ya ? iman.queda : iman.queda * k;
        const pudo = camara.llevar(iman.px, iman.py, { k: Math.exp(z) });
        iman.queda -= z;
        if (ya || !pudo) camara.frenar();
        return true;
      }
      if (impulso) {
        const { ojo } = vista;
        sobreElSuelo(ojo[0] + impulso[0] * dt, ojo[1], ojo[2] + impulso[1] * dt);
        impulso = impulso.map((v) => v * Math.exp(-FRENO * dt));
        if (Math.hypot(...impulso) < 0.04 * actual.dist) camara.frenar();
        return true;
      }
      let cambio = false;
      for (const c of ['giro', 'incl', 'lat', 'lon', 'sobre', 'roce']) {
        const d = meta[c] - actual[c];
        if (Math.abs(d) > (PASO_MINIMO[c] ?? 0.004)) { actual[c] += d * k; cambio = true; } else actual[c] = meta[c];
      }
      const z = Math.log(meta.dist / actual.dist);
      if (Math.abs(z) > 4e-4) { actual.dist *= Math.exp(z * k); cambio = true; } else actual.dist = meta.dist;
      return cambio;
    },
    /** Matrices para un lienzo de W x H puntos con zonas ocupadas por la página (en puntos). */
    calcular(W, H, margen) {
      Object.assign(vista, { W, H, margen });
      const { giro, incl, dist } = actual;
      const orbita = Math.max(incl, ORBITA_MINIMA);
      const foco = [aX(actual.lon), flota ?? altura(actual.lat, actual.lon) + aire(dist) + actual.sobre, aZ(actual.lat)];
      const lejos = dist * factor();
      const o = ejeDe(giro, orbita);
      const ojo = foco.map((v, k) => v - o[k] * lejos);
      ojo[1] = Math.max(ojo[1], pisoEn(ojo[0], ojo[2], dist));
      const real = Math.asin(limitar((ojo[1] - foco[1]) / Math.hypot(...foco.map((v, k) => v - ojo[k])), -1, 1)) / R;
      const mirada = real + (incl - orbita);
      const { f, r, u, a, q, sx, sy, medio, F, X, Y } = orientar(giro, incl, mirada);
      const n = Math.min(0.06, dist * 0.02);
      const l = 190;
      const V = [
        [r[0] / (q * a), r[1] / (q * a), r[2] / (q * a), -punto(r, ojo) / (q * a)],
        [u[0] / q, u[1] / q, u[2] / q, -punto(u, ojo) / q],
        [-f[0], -f[1], -f[2], punto(f, ojo)],
        [f[0], f[1], f[2], -punto(f, ojo)],
      ];
      const M = [
        V[0].map((v, k) => v + sx * V[3][k]), V[1].map((v, k) => v + sy * V[3][k]),
        V[2].map((v, k) => (v * -(l + n)) / (l - n) - (k === 3 ? (2 * l * n) / (l - n) : 0)), V[3],
      ];
      for (let c = 0; c < 4; c += 1) for (let i = 0; i < 4; i += 1) vista.m[c * 4 + i] = M[i][c];
      Object.assign(vista, { ojo, M, foco, medio, sx, sy, mirada, F, X, Y });
      return vista;
    },
    /** Punto del espacio a puntos del lienzo: [x, y, profundidad]. */
    proyectar(x, y, z) {
      const p = vista.M.map((l) => l[0] * x + l[1] * y + l[2] * z + l[3]);
      return [((p[0] / p[3]) * 0.5 + 0.5) * vista.W, (0.5 - (p[1] / p[3]) * 0.5) * vista.H, p[3]];
    },
    /** Dirección del cielo a puntos del lienzo; el tercer valor es negativo si queda atrás. */
    proyectarDir(d) {
      const p = vista.M.map((l) => l[0] * d[0] + l[1] * d[1] + l[2] * d[2]);
      return [((p[0] / p[3]) * 0.5 + 0.5) * vista.W, (0.5 - (p[1] / p[3]) * 0.5) * vista.H, p[3]];
    },
    rayoDe: (px, py) => rayo(vista, px, py),
    /** El suelo que se ve en ese punto del lienzo: { lat, lon, x, y, z, t } o null si ahí no hay. */
    sueloEn(px, py) {
      const d = rayo(vista, px, py);
      const { ojo } = vista;
      const en = (t) => { const [x, y, z] = ojo.map((v, k) => v + d[k] * t); const [lat, lon] = [aLat(z), aLon(x)]; return { lat, lon, x, y, z, t, bajo: y < altura(lat, lon) }; };
      for (let a = 0, b = 0.01; b < 130; a = b, b += Math.max(0.004, b * 0.012)) {
        const q = en(b);
        if (!q.bajo || !dentro(q.lat, q.lon)) continue;
        for (let i = 0; i < 22; i += 1) { const m = (a + b) / 2; if (en(m).bajo) b = m; else a = m; }
        return en(b);
      }
      return null;
    },
    /**
     * Encuadre para mirar un astro: queda en el tercio de arriba de lo que la página deja libre, con el horizonte abajo si
     * cabe. Se busca la inclinación con la misma cuenta que dibuja, porque en el celular lo libre es una franja.
     */
    haciaElCielo(astro, W = vista.W, H = vista.H, margen = { arriba: 0, derecha: 0, abajo: 0, izquierda: 0 }) {
      asentar();
      const antes = { ...actual };
      Object.assign(actual, { sobre: 0, roce: 0 });
      const libre = Math.max(60, H - margen.arriba - margen.abajo);
      const quiero = margen.arriba + libre * (libre < H * 0.5 ? 0.5 : 0.36);
      actual.giro = vuelta(astro.azimut);
      actual.dist = Math.max(meta.dist, 9);
      let [a, b] = [LIMITES.incl[0], 13];
      for (let i = 0; i < 16; i += 1) {
        actual.incl = (a + b) / 2;
        camara.calcular(W, H, margen);
        const [, y, z] = camara.proyectarDir(astro.dir);
        // Muy arriba, o por fuera de la vista: hay que levantar más la mirada.
        if (z <= 0 || y < quiero) b = actual.incl; else a = actual.incl;
      }
      const incl = (a + b) / 2;
      Object.assign(actual, antes);
      camara.calcular(W, H, margen);
      return { giro: vuelta(astro.azimut), incl };
    },
    /** Encuadre con un punto adelante y otro detrás: se mira del primero hacia el segundo y los dos caben. */
    entre(p, q) {
      const [dx, dz] = [aX(q.lon) - aX(p.lon), aZ(q.lat) - aZ(p.lat)];
      const km = Math.hypot(dx, dz);
      const k = 0.35;
      return { lat: aLat(aZ(p.lat) + dz * k), lon: aLon(aX(p.lon) + dx * k), giro: vuelta(Math.atan2(dx, -dz) / R), dist: limitar(4 + km * 1.3, 5, 19), incl: 32 };
    },
  };
  return camara;
}
