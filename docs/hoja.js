// La hoja inferior del celular: tres posiciones y un resorte. Se arrastra desde la manija o desde su contenido; en la posición
// completa el texto se desplaza normal y, estando arriba del todo, jalar hacia abajo la baja.
export const PARADAS = Object.freeze(['asomada', 'media', 'completa']);

const UMBRAL = 8; // puntos: antes de esto no se sabe si es un toque
const PROYECTA_MS = 180; // al soltar, la hoja va a la posición más cercana a donde la llevaría su impulso
const EMPUJON = 0.5; // puntos por milisegundo: un gesto rápido siempre cambia de posición
const RESPUESTA = 0.32; // segundos
const MAPA_A_LA_VISTA = 290; // puntos

const limitar = (v, a, b) => Math.min(b, Math.max(a, v));

/** Cuánto se ve en cada posición. alto: lo que mide la hoja entera; titulo y contenido: hasta dónde llegan el titular y la respuesta. */
export function alturasDe({ alto, titulo, contenido }) {
  const asomada = Math.round(Math.min(titulo, alto * 0.4));
  // En la posición media siempre queda mapa para ver el punto entre el buscador y los símbolos
  const piso = Math.max(asomada + 80, alto * 0.4);
  const media = Math.round(limitar(contenido, piso, Math.max(piso, alto * 0.46, Math.min(alto * 0.62, alto - MAPA_A_LA_VISTA))));
  return { asomada, media: Math.min(media, alto), completa: alto };
}

/** A qué posición va la hoja al soltarla. rapidez en puntos por milisegundo, positiva hacia arriba. */
export function elegirParada(visto, rapidez, alturas) {
  const meta = visto + rapidez * PROYECTA_MS;
  if (Math.abs(rapidez) >= EMPUJON) {
    const sigue = rapidez > 0 ? PARADAS.filter((p) => alturas[p] > visto + 1) : PARADAS.filter((p) => alturas[p] < visto - 1);
    if (sigue.length) return sigue.reduce((a, b) => (Math.abs(alturas[b] - meta) < Math.abs(alturas[a] - meta) ? b : a));
  }
  return PARADAS.reduce((a, b) => (Math.abs(alturas[b] - meta) < Math.abs(alturas[a] - meta) ? b : a));
}

/** Más allá del tope la hoja cede cada vez menos. */
export function goma(visto, alturas) {
  const ceder = (d) => (d * 0.55 * 120) / (120 + 0.55 * d);
  if (visto > alturas.completa) return alturas.completa;
  if (visto < alturas.asomada) return Math.max(0, alturas.asomada - ceder(alturas.asomada - visto));
  return visto;
}

/** Un paso del resorte, sin rebote. Devuelve [posición, velocidad por segundo]. */
export function resorte(x, v, meta, dt) {
  const w = (2 * Math.PI) / RESPUESTA;
  const d = x - meta;
  const e = Math.exp(-w * dt);
  const b = v + w * d;
  return [meta + (d + b * dt) * e, (v - w * b * dt) * e];
}

/**
 * op: { hoja, manija, cuerpo, medir() -> { alto, titulo, contenido }, alMover(visto), alAsentar(parada), quieto() }
 */
export function crearHoja(op) {
  const { hoja, manija, cuerpo } = op;
  let activa = false;
  let parada = 'asomada';
  let alturas = { asomada: 0, media: 0, completa: 0 };
  let visto = 0;
  let rapidez = 0;
  let animacion = 0;
  let previo = 0;
  let dedo = null; // { x0, y0, desde, manija, eje, rastro }
  let raton = false;

  function poner(v) {
    visto = v;
    hoja.style.transform = `translate3d(0, ${(alturas.completa - v).toFixed(1)}px, 0)`;
    op.alMover?.(v, alturas);
  }
  function asentar() {
    animacion = 0;
    rapidez = 0;
    poner(alturas[parada]);
    op.alAsentar?.(parada);
  }
  function cuadro(ms) {
    const dt = Math.min(0.032, previo ? (ms - previo) / 1000 : 0.016);
    previo = ms;
    const [x, v] = resorte(visto, rapidez, alturas[parada], dt);
    rapidez = v;
    if (Math.abs(x - alturas[parada]) < 0.4 && Math.abs(v) < 12) { asentar(); return; }
    poner(x);
    animacion = requestAnimationFrame(cuadro);
  }
  function detener() { cancelAnimationFrame(animacion); animacion = 0; }
  function marcar(p) {
    parada = p;
    hoja.dataset.parada = p;
    if (p !== 'completa') cuerpo.scrollTop = 0;
    op.alCambiar?.(p);
  }
  function ir(p, { salto = false, v = 0 } = {}) {
    if (!activa) return;
    detener();
    if (p !== parada) marcar(p);
    rapidez = v * 1000;
    if (salto || op.quieto?.()) { asentar(); return; }
    previo = 0;
    animacion = requestAnimationFrame(cuadro);
  }
  /** El contenido o la pantalla cambiaron de tamaño. */
  function medir() {
    if (!activa) return;
    const nuevas = alturasDe(op.medir());
    if (PARADAS.every((p) => nuevas[p] === alturas[p])) return;
    alturas = nuevas;
    if (dedo?.eje === 'hoja') return;
    if (!animacion) asentar();
  }

  // ---------- el dedo
  function empezar(x, y, enManija) {
    detener();
    dedo = { x0: x, y0: y, desde: visto, manija: enManija, eje: null, rastro: [] };
  }
  /** Devuelve true si el gesto es de la hoja y no del texto. */
  function mover(x, y, ms) {
    if (!dedo) return false;
    const [dx, dy] = [x - dedo.x0, dedo.y0 - y];
    const puede = parada !== 'completa' || dedo.manija || (cuerpo.scrollTop <= 0 && dy < 0);
    if (dedo.eje === null) {
      if (Math.hypot(dx, dy) < UMBRAL) return puede && Math.abs(dy) >= Math.abs(dx);
      dedo.eje = puede && Math.abs(dy) > Math.abs(dx) ? 'hoja' : 'texto';
      Object.assign(dedo, { y0: y, desde: visto });
    }
    if (dedo.eje !== 'hoja') return false;
    dedo.rastro.push([ms, y]);
    while (ms - dedo.rastro[0][0] > 100) dedo.rastro.shift();
    poner(goma(dedo.desde + (dedo.y0 - y), alturas));
    return true;
  }
  function soltar(ms) {
    if (!dedo) return;
    const { eje, rastro } = dedo;
    dedo = null;
    if (eje === 'hoja') {
      const [[t0, y0] = [0, 0], [t1, y1] = [0, 0]] = [rastro[0], rastro.at(-1)];
      const v = t1 - t0 >= 12 && ms - t1 < 60 ? (y0 - y1) / (t1 - t0) : 0;
      ir(elegirParada(visto, v, alturas), { v });
    } else if (Math.abs(visto - alturas[parada]) > 0.5) ir(parada);
  }

  hoja.addEventListener('touchstart', (e) => {
    if (e.touches.length > 1 || e.target.closest?.('input')) { soltar(e.timeStamp); return; }
    empezar(e.touches[0].clientX, e.touches[0].clientY, manija.contains(e.target));
  }, { passive: true });
  hoja.addEventListener('touchmove', (e) => { if (dedo && mover(e.touches[0].clientX, e.touches[0].clientY, e.timeStamp) && e.cancelable) e.preventDefault(); }, { passive: false });
  for (const fin of ['touchend', 'touchcancel']) hoja.addEventListener(fin, (e) => { if (!e.touches.length) soltar(e.timeStamp); });
  // Con ratón se arrastra desde la manija.
  manija.addEventListener('pointerdown', (e) => {
    raton = false;
    if (e.pointerType !== 'mouse' || e.button) return;
    manija.setPointerCapture(e.pointerId);
    empezar(e.clientX, e.clientY, true);
  });
  manija.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && dedo && mover(e.clientX, e.clientY, e.timeStamp)) raton = dedo.eje === 'hoja'; });
  for (const fin of ['pointerup', 'pointercancel']) manija.addEventListener(fin, (e) => { if (e.pointerType === 'mouse') soltar(e.timeStamp); });

  // Un toque en la manija sube una posición; desde la completa la baja. Un toque en el titular asomado la sube.
  manija.addEventListener('click', () => { if (raton) { raton = false; return; } ir({ asomada: 'media', media: 'completa', completa: 'asomada' }[parada]); });
  cuerpo.addEventListener('click', (e) => { if (parada === 'asomada' && !e.target.closest('a, button, input, summary')) ir('media'); });
  // Con teclado o lector de pantalla: lo que recibe el foco debajo del borde sube la hoja.
  cuerpo.addEventListener('focusin', (e) => {
    if (!activa || parada === 'completa' || e.target.id === 'titular') return;
    if (e.target.getBoundingClientRect().bottom > innerHeight - 4) { const q = e.target; ir('completa', { salto: true }); q.scrollIntoView({ block: 'nearest' }); }
  });
  // Si algo que no es el dedo baja por el texto (un lector de pantalla, buscar en la página), la hoja sube entera para que se lea.
  cuerpo.addEventListener('scroll', () => {
    if (!activa || parada === 'completa' || !cuerpo.scrollTop) return;
    if (dedo) cuerpo.scrollTop = 0; else ir('completa', { salto: true });
  }, { passive: true });

  return {
    ir, medir,
    get parada() { return parada; },
    get visto() { return visto; },
    get alturas() { return alturas; },
    get movida() { return animacion !== 0 || dedo?.eje === 'hoja'; },
    activar(v) {
      if (activa === v) return;
      activa = v;
      hoja.hidden = !v;
      detener();
      dedo = null;
      if (!v) { hoja.style.transform = ''; return; }
      alturas = { asomada: 0, media: 0, completa: 0 };
      marcar('asomada');
      medir();
    },
  };
}
