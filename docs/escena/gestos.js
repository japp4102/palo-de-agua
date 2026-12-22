// Ratón, dedos y teclado. En la página (touch-action: pan-y) un dedo en vertical sigue moviendo la página y de lado
// desplaza el mapa. Con el mapa a pantalla completa un dedo lo desplaza hacia donde sea. Dos dedos hacen una sola cosa a la vez.

/** Puntos que deben recorrer los dos dedos, sumados, para saber qué quieren. Si solo se mueve uno se espera el doble. */
const UMBRAL = 14;
const TOQUE = 10; // más allá de esto ya no es un toque
/** Lo que puede tardar el segundo toque en llegar. Mientras tanto se ve dónde quedaría el pin. */
const DOBLE_MS = 240;
const TOQUE_MS = 350;

const mitad = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
const separacion = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) || 1;
const angulo = (p, q) => (Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI;
const corto = (a) => ((((a + 180) % 360) + 360) % 360) - 180;

/**
 * Qué hacen dos dedos que empezaron en p0 y q0 y van en p y q: 'zoom' (pellizcar o llevar), 'giro', 'incl' (los dos, uno
 * al lado del otro, suben o bajan juntos) o null si aún no se sabe. Gana uno solo, y el pellizco gana las dudas.
 */
export function dominante(p0, q0, p, q) {
  const [a, b] = [[p[0] - p0[0], p[1] - p0[1]], [q[0] - q0[0], q[1] - q0[1]]];
  const umbral = Math.min(Math.hypot(...a), Math.hypot(...b)) < 3 ? 2 * UMBRAL : UMBRAL;
  const sep = separacion(p0, q0);
  const dz = Math.abs(separacion(p, q) - sep);
  const grados = Math.abs(corto(angulo(p, q) - angulo(p0, q0)));
  const dg = (grados * Math.PI / 180) * sep;
  const di = a[1] * b[1] > 0 ? 2 * Math.min(Math.abs(a[1]), Math.abs(b[1])) : 0;
  const dm = Math.hypot(a[0] + b[0], a[1] + b[1]);
  const alLado = Math.abs(p0[0] - q0[0]) > 0.6 * Math.abs(p0[1] - q0[1]);
  if (Math.max(dz, dg, dm) < umbral) return null;
  if (alLado && di >= umbral * 0.8 && di > 1.5 * dz && di > 1.5 * dg && di > 1.5 * Math.abs(a[0] + b[0])) return 'incl';
  // Los avisos llegan dedo por dedo y un dedo suele arrancar antes que el otro: mientras parezcan ir juntos se espera un poco más.
  const [av, bv] = [Math.abs(a[1]), Math.abs(b[1])];
  const juntos = Math.abs(a[1] + b[1]);
  if (alLado && a[1] * b[1] >= 0 && juntos > 1.5 * Math.abs(a[0] + b[0]) && juntos > 1.5 * dz && Math.max(av, bv) < 2.5 * UMBRAL) return null;
  if (dg > 1.6 * dz && dg >= umbral) {
    if (grados >= 6) return 'giro';
    // Con los dedos muy separados, el umbral se cumple antes de los 6 grados.
    if (dm < dg && dz < UMBRAL) return null;
  }
  return 'zoom';
}

export function conectarGestos(lienzo, a, { gestos = 'pagina' } = {}) {
  const dedos = new Map();
  const fin = new AbortController();
  const oir = (nodo, tipo, f, op = {}) => nodo?.addEventListener?.(tipo, f, { signal: fin.signal, ...op });
  const PROPIOS = ['touchAction', 'cursor', 'userSelect', 'webkitUserSelect', 'webkitTouchCallout'];
  const antes = Object.fromEntries(PROPIOS.map((k) => [k, lienzo.style[k] ?? '']));
  let modo = gestos;
  const ponerModo = (v) => { modo = v; lienzo.style.touchAction = v === 'completo' ? 'none' : 'pan-y'; };
  ponerModo(gestos);
  Object.assign(lienzo.style, { cursor: 'grab', userSelect: 'none', webkitUserSelect: 'none', webkitTouchCallout: 'none' });

  let inicio = [0, 0];
  let inicioMs = 0;
  let movido = false; // ya no es un toque
  let eje = null; // null mientras no se sabe; 'mapa', 'orbita' o 'pagina'
  let tomado = false; // el mapa va agarrado de un solo puntero
  let astro = null;
  let dos = null; // { ids, p0, q0, ms, que, sep, ang, y, quieto }
  let espera = null; // toque que aguarda por si viene otro: { reloj, p, ms }
  let segundo = false; // el dedo que está abajo llegó a tiempo para ser el segundo toque

  const lugar = (e) => { const r = lienzo.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const olvidarToque = () => { if (!espera) return; clearTimeout(espera.reloj); espera = null; a.marcar(null); };
  /** El toque que aguardaba era uno solo: elige. */
  const cumplirToque = () => { if (!espera) return; const { p, reloj } = espera; clearTimeout(reloj); espera = null; a.tocar(...p); a.marcar(null); };
  /** Mover el mapa cierra el teclado del buscador: en el celular taparía medio mapa, y el toque cancelado no lo cierra solo. */
  const soltarTeclado = () => { const q = globalThis.document?.activeElement; if (q?.matches?.('input')) q.blur(); };
  /** Todo vuelve a cero: el sistema se llevó los dedos, se giró el teléfono o se salió de la pestaña. */
  function reiniciar() {
    dedos.clear();
    olvidarToque();
    if (astro) a.finAstro();
    if (tomado || dos) a.frenar();
    astro = null; dos = null; tomado = false; eje = null; movido = true;
    lienzo.style.cursor = 'grab';
  }

  oir(lienzo, 'pointerdown', (e) => {
    const derecho = e.pointerType === 'mouse' && (e.button === 2 || (e.button === 0 && e.ctrlKey));
    if (e.pointerType === 'mouse' && e.button && !derecho) return;
    const p = lugar(e);
    // Un dedo nuevo sin compañía empieza de cero, aunque se haya perdido el aviso de que el anterior se levantó.
    if (e.isPrimary && dedos.size) reiniciar();
    try { lienzo.setPointerCapture(e.pointerId); } catch { /* el puntero ya se soltó */ }
    dedos.set(e.pointerId, p);
    // En la página, un dedo que solo baja no debe cortar el vuelo hacia el punto.
    if (modo === 'completo' || e.pointerType !== 'touch') a.frenar();
    a.usarTeclado(false);
    if (modo === 'completo') soltarTeclado();
    if (dedos.size === 1) {
      segundo = espera !== null && e.timeStamp - espera.ms < DOBLE_MS && separacion(p, espera.p) < 40;
      if (segundo) clearTimeout(espera.reloj); else cumplirToque();
      Object.assign(lienzo.style, { cursor: 'grabbing' });
      inicio = p;
      inicioMs = e.timeStamp;
      movido = false;
      tomado = false;
      dos = null;
      eje = derecho ? 'orbita' : e.pointerType === 'touch' && modo !== 'completo' ? null : 'mapa';
      const b = derecho ? null : a.buscar(...p);
      astro = b?.tipo === 'cielo' ? b.cual : null;
    } else if (dedos.size === 2) {
      const [[i, p0], [j, q0]] = [...dedos];
      if (astro) a.finAstro();
      dos = { ids: [i, j], p0, q0, ms: movido ? -1e9 : inicioMs, que: null, quieto: !movido };
      movido = true; tomado = false; astro = null; eje = 'mapa';
      olvidarToque();
    } else dos = null; // con tres dedos no se adivina
  });

  function moverDos() {
    const [p, q] = dos.ids.map((i) => dedos.get(i));
    if (Math.max(separacion(p, dos.p0), separacion(q, dos.q0)) > TOQUE) dos.quieto = false;
    const [x, y] = mitad(p, q);
    if (!dos.que) {
      dos.que = dominante(dos.p0, dos.q0, p, q);
      if (!dos.que) return;
      if (dos.que !== 'incl') a.tomar(x, y);
      Object.assign(dos, { sep: separacion(p, q), ang: angulo(p, q), y });
      return;
    }
    const [sep, ang] = [separacion(p, q), angulo(p, q)];
    if (dos.que === 'zoom') a.llevar(x, y, { k: dos.sep / sep });
    else if (dos.que === 'giro') a.llevar(x, y, { giro: -corto(ang - dos.ang) });
    else a.orbitar(0, (y - dos.y) * 0.2);
    Object.assign(dos, { sep, ang, y });
  }

  oir(lienzo, 'pointermove', (e) => {
    const p = lugar(e);
    const previo = dedos.get(e.pointerId);
    if (!previo) {
      if (e.pointerType === 'mouse') { const b = a.buscar(...p); lienzo.style.cursor = !b || b.tipo === 'cielo' ? 'grab' : 'pointer'; }
      return;
    }
    dedos.set(e.pointerId, p);
    if (dedos.size === 2 && dos) { moverDos(); return; }
    if (dedos.size > 1) return;
    if (!movido) {
      const [ax, ay] = [Math.abs(p[0] - inicio[0]), Math.abs(p[1] - inicio[1])];
      if (Math.hypot(ax, ay) < (e.pointerType === 'touch' ? TOQUE : 4)) return;
      movido = true;
      if (dos) dos.quieto = false;
      // Un dedo en vertical es de la página: el mapa no se mueve hasta saber que el gesto va de lado.
      eje ??= ax > ay ? 'mapa' : 'pagina';
      cumplirToque();
      if (eje !== 'pagina') soltarTeclado();
    }
    if (astro) { a.arrastrarAstro(astro, ...p); return; }
    if (eje === 'pagina') return;
    if (eje === 'orbita') { a.orbitar(-(p[0] - previo[0]) * 0.22, (p[1] - previo[1]) * 0.15); return; }
    if (!tomado) { a.tomar(...(dos === null && separacion(previo, inicio) <= 2 * TOQUE ? inicio : previo)); tomado = true; }
    a.llevar(...p, { ms: e.timeStamp });
  });

  function tocar(e, p) {
    if (e.pointerType !== 'touch' || modo !== 'completo') { a.tocar(...p); return; }
    if (segundo && espera) { olvidarToque(); a.acercarA(...p, 0.5); return; }
    // Un solo toque elige, pero hay que esperar por si viene el segundo.
    a.marcar(p);
    espera = { p, ms: e.timeStamp, reloj: setTimeout(cumplirToque, DOBLE_MS) };
  }

  oir(lienzo, 'pointerup', (e) => {
    const p = dedos.get(e.pointerId);
    if (!p) return;
    dedos.delete(e.pointerId);
    if (dedos.size) {
      // Queda un dedo: sigue desplazando desde donde está, sin salto.
      if (dedos.size === 1 && dos) { if (dos.que) a.frenar(); inicio = [...dedos.values()][0]; tomado = false; eje = 'mapa'; movido = !dos.quieto; }
      return;
    }
    lienzo.style.cursor = 'grab';
    if (dos?.quieto) { if (e.timeStamp - dos.ms < TOQUE_MS) a.acercarA(...mitad(dos.p0, dos.q0), 2); } else if (astro && movido) a.finAstro();
    else if (!movido) { if (eje !== 'orbita') tocar(e, p); }
    else if (tomado) a.soltar(e.timeStamp);
    else if (dos) a.frenar();
    astro = null; dos = null; tomado = false;
  });
  oir(lienzo, 'pointercancel', reiniciar);
  oir(lienzo, 'lostpointercapture', (e) => { if (dedos.has(e.pointerId) && !dos) reiniciar(); });
  oir(globalThis.window, 'blur', reiniciar);
  oir(globalThis.window, 'orientationchange', reiniciar);
  oir(globalThis.document, 'visibilitychange', reiniciar);
  oir(lienzo, 'contextmenu', (e) => e.preventDefault());

  // Lo que es del mapa no mueve ni agranda la página. Safari necesita oírlo aquí, además de touch-action.
  const mio = (e) => {
    const cielo = () => e.type === 'touchstart' && a.buscar(...lugar(e.touches[0]))?.tipo === 'cielo';
    if (e.cancelable && (modo === 'completo' || e.touches.length > 1 || astro || (movido && eje === 'mapa') || cielo())) e.preventDefault();
  };
  oir(lienzo, 'touchstart', mio, { passive: false });
  oir(lienzo, 'touchmove', mio, { passive: false });
  for (const g of ['gesturestart', 'gesturechange']) oir(lienzo, g, (e) => e.preventDefault(), { passive: false });

  // La rueda acerca hacia el cursor. En el límite, y tras una pausa, deja pasar el giro para que la página también se pueda recorrer.
  let ruedaMs = -1e9;
  oir(lienzo, 'wheel', (e) => {
    const paso = e.deltaY * (e.deltaMode === 1 ? 18 : 1) * (e.ctrlKey ? 6 : 1);
    if (!paso) return;
    if (a.enElLimite(paso > 0)) { if (e.ctrlKey || e.timeStamp - ruedaMs < 400) { ruedaMs = e.timeStamp; e.preventDefault(); } return; }
    ruedaMs = e.timeStamp;
    e.preventDefault();
    a.acercarA(...lugar(e), Math.exp(Math.max(-240, Math.min(240, paso)) * 0.0012));
  }, { passive: false });

  const TECLAS = {
    ArrowLeft: () => a.desplazar(-1, 0), ArrowRight: () => a.desplazar(1, 0), ArrowUp: () => a.desplazar(0, 1), ArrowDown: () => a.desplazar(0, -1),
    '+': () => a.mover({ zoom: 0.8 }), '=': () => a.mover({ zoom: 0.8 }), '-': () => a.mover({ zoom: 1.25 }), _: () => a.mover({ zoom: 1.25 }),
    Enter: () => a.elegirCentro(), Home: () => a.verValle(), n: () => a.verNorte(), s: () => a.verCielo('sol'), l: () => a.verCielo('luna'),
  };
  const CON_MAYUS = {
    ArrowLeft: () => a.mover({ giro: -10 }), ArrowRight: () => a.mover({ giro: 10 }), ArrowUp: () => a.mover({ incl: -5 }), ArrowDown: () => a.mover({ incl: 5 }),
  };
  oir(lienzo, 'keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const f = (e.shiftKey && CON_MAYUS[e.key]) || TECLAS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!f) return;
    e.preventDefault();
    a.usarTeclado(true);
    f();
  });
  oir(lienzo, 'focus', () => { let v = false; try { v = lienzo.matches(':focus-visible'); } catch { /* navegador viejo */ } if (v) a.usarTeclado(true); });
  oir(lienzo, 'blur', () => a.usarTeclado(false));

  return { modo: (v) => { if (v !== modo) { reiniciar(); ponerModo(v); } }, soltar: () => { olvidarToque(); fin.abort(); Object.assign(lienzo.style, antes); } };
}
