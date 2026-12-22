// Ratón, dedos y teclado. En celular un dedo en vertical sigue moviendo la página (touch-action: pan-y);
// en horizontal gira el mapa, y dos dedos acercan o inclinan.
export function conectarGestos(lienzo, a, { gestos = 'pagina' } = {}) {
  const dedos = new Map();
  const fin = new AbortController();
  const oir = (nodo, tipo, f, op = {}) => nodo.addEventListener(tipo, f, { signal: fin.signal, ...op });
  const antes = { touchAction: lienzo.style.touchAction, cursor: lienzo.style.cursor };
  lienzo.style.touchAction = gestos === 'completo' ? 'none' : 'pan-y';
  lienzo.style.cursor = 'grab';

  let recorrido = 0;
  let pellizco = null;
  let astro = null;
  let velocidad = 0;
  let inicio = [0, 0];
  let eje = null; // con el dedo: null mientras no se sabe, 'mapa' o 'pagina'
  let ultimo = 0;

  const lugar = (e) => { const r = lienzo.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const medirPellizco = () => { const [p, q] = [...dedos.values()]; return { sep: Math.hypot(p[0] - q[0], p[1] - q[1]) || 1, y: (p[1] + q[1]) / 2, x: (p[0] + q[0]) / 2 }; };

  oir(lienzo, 'pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button) return;
    const p = lugar(e);
    try { lienzo.setPointerCapture(e.pointerId); } catch { /* el puntero ya se soltó */ }
    dedos.set(e.pointerId, p);
    a.frenar();
    a.usarTeclado(false);
    velocidad = 0;
    if (dedos.size === 1) {
      recorrido = 0;
      inicio = p;
      eje = e.pointerType === 'touch' && gestos !== 'completo' ? null : 'mapa';
      astro = a.buscar(...p)?.tipo === 'cielo' ? a.buscar(...p).cual : null;
      ultimo = e.timeStamp;
    } else { recorrido = 99; eje = 'mapa'; astro = null; pellizco = medirPellizco(); }
    lienzo.style.cursor = 'grabbing';
  });

  oir(lienzo, 'pointermove', (e) => {
    const p = lugar(e);
    const previo = dedos.get(e.pointerId);
    if (!previo) {
      if (e.pointerType === 'mouse') { const b = a.buscar(...p); lienzo.style.cursor = !b || b.tipo === 'cielo' ? 'grab' : 'pointer'; }
      return;
    }
    const [dx, dy] = [p[0] - previo[0], p[1] - previo[1]];
    dedos.set(e.pointerId, p);
    recorrido += Math.abs(dx) + Math.abs(dy);
    if (dedos.size === 2) {
      const n = medirPellizco();
      if (pellizco) a.mover({ zoom: pellizco.sep / n.sep, incl: (n.y - pellizco.y) * 0.16, giro: -(n.x - pellizco.x) * 0.16 });
      pellizco = n;
      return;
    }
    if (dedos.size > 2 || recorrido < 5) return;
    if (astro) { a.arrastrarAstro(astro, ...p); return; }
    // Un dedo en vertical es de la página: el mapa no se mueve hasta saber que el gesto va de lado.
    if (!eje) {
      const [ax, ay] = [Math.abs(p[0] - inicio[0]), Math.abs(p[1] - inicio[1])];
      if (ax + ay < 10) return;
      eje = ax > ay ? 'mapa' : 'pagina';
    }
    if (eje === 'pagina') return;
    const giro = -dx * 0.22;
    a.mover({ giro, incl: dy * 0.15 });
    const dt = Math.max(8, e.timeStamp - ultimo) / 1000;
    ultimo = e.timeStamp;
    velocidad = velocidad * 0.6 + (giro / dt) * 0.4;
  });

  const soltar = (e) => {
    const p = dedos.get(e.pointerId);
    if (!p) return;
    dedos.delete(e.pointerId);
    pellizco = dedos.size === 2 ? medirPellizco() : null;
    if (dedos.size) return;
    lienzo.style.cursor = 'grab';
    if (e.type === 'pointerup' && recorrido < 7) a.tocar(...p);
    else if (e.type === 'pointerup' && !astro && recorrido < 1e4 && e.timeStamp - ultimo < 60) a.soltar(velocidad);
    if (astro) a.finAstro();
    astro = null;
  };
  oir(lienzo, 'pointerup', soltar);
  oir(lienzo, 'pointercancel', soltar);

  // Dos dedos, o un dedo sobre el sol o la luna, son del mapa: ahí la página no se mueve.
  const mio = (e) => { if ((e.touches.length > 1 || astro || (e.type === 'touchstart' && a.buscar(...lugar(e.touches[0]))?.tipo === 'cielo')) && e.cancelable) e.preventDefault(); };
  oir(lienzo, 'touchstart', mio, { passive: false });
  oir(lienzo, 'touchmove', mio, { passive: false });

  // La rueda acerca. En el límite deja pasar el giro para que la página también se pueda recorrer.
  oir(lienzo, 'wheel', (e) => {
    const paso = e.deltaY * (e.deltaMode === 1 ? 18 : 1) * (e.ctrlKey ? 6 : 1);
    if (a.enElLimite(paso > 0)) return;
    e.preventDefault();
    a.mover({ zoom: Math.exp(Math.max(-240, Math.min(240, paso)) * 0.0012) });
  }, { passive: false });

  const TECLAS = {
    ArrowLeft: () => a.mover({ giro: -10 }), ArrowRight: () => a.mover({ giro: 10 }),
    ArrowUp: () => a.mover({ incl: -5 }), ArrowDown: () => a.mover({ incl: 5 }),
    '+': () => a.mover({ zoom: 0.8 }), '=': () => a.mover({ zoom: 0.8 }), '-': () => a.mover({ zoom: 1.25 }), _: () => a.mover({ zoom: 1.25 }),
    Enter: () => a.elegirCentro(), Home: () => a.verValle(), s: () => a.verCielo('sol'), l: () => a.verCielo('luna'),
  };
  oir(lienzo, 'keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const f = TECLAS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!f) return;
    e.preventDefault();
    a.usarTeclado(true);
    f();
  });
  oir(lienzo, 'focus', () => { let v = false; try { v = lienzo.matches(':focus-visible'); } catch { /* navegador viejo */ } if (v) a.usarTeclado(true); });
  oir(lienzo, 'blur', () => a.usarTeclado(false));

  return () => { fin.abort(); Object.assign(lienzo.style, antes); };
}
