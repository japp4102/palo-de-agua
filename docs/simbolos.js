// Los símbolos explicados: el nombre que sale al pasar el ratón, con el foco del teclado o al dejar el dedo puesto, y la memoria
// de que la guía ya se vio. El nombre es siempre el aria-label del botón, así que lo escrito y lo que lee la pantalla no se separan.
const CON_RATON_MS = 350;
const CON_DEDO_MS = 450;
const SE_QUEDA_MS = 900;
const AIRE = 8;
const LLAVE = 'palo-de-agua:guia';

/** Dónde va el nombre: encima del botón; a su izquierda si está contra el borde derecho y es de ratón; debajo si arriba no cabe. */
export function lugarDelNombre(b, n, { ancho, alto }, alLado = false) {
  if (alLado && b.left - n.ancho - AIRE >= AIRE) return { x: b.left - n.ancho - AIRE, y: b.top + (b.height - n.alto) / 2 };
  const x = Math.min(ancho - n.ancho - AIRE, Math.max(AIRE, b.left + b.width / 2 - n.ancho / 2));
  const arriba = b.top - n.alto - AIRE;
  return { x, y: arriba >= AIRE ? arriba : Math.min(alto - n.alto - AIRE, b.top + b.height + AIRE) };
}

export function guiaVista() { try { return localStorage.getItem(LLAVE) === '1'; } catch { return false; } }
export function recordarGuia() { try { localStorage.setItem(LLAVE, '1'); } catch { /* sin memoria del navegador, la guía vuelve a salir */ } }

export function conectarNombres(doc = document) {
  const cartel = doc.createElement('span');
  cartel.className = 'nombre caption-2';
  cartel.setAttribute('aria-hidden', 'true');
  cartel.hidden = true;
  doc.body.append(cartel);
  let reloj = 0;
  let callar = 0; // hasta cuándo se ignora el clic que sigue a un dedo sostenido
  let visto = null;
  const deQuien = (e) => { const b = e.target.closest?.('button[aria-label]'); return b && !b.classList.contains('manija') ? b : null; };

  function mostrar(b, alLado) {
    if (!b.isConnected || !b.getAttribute('aria-label')) return;
    visto = b;
    cartel.textContent = b.getAttribute('aria-label');
    cartel.hidden = false;
    const { x, y } = lugarDelNombre(b.getBoundingClientRect(), { ancho: cartel.offsetWidth, alto: cartel.offsetHeight }, { ancho: innerWidth, alto: innerHeight }, alLado);
    cartel.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }
  function quitar() { clearTimeout(reloj); cartel.hidden = true; visto = null; }

  doc.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const b = deQuien(e);
    if (b === visto) return;
    quitar();
    if (b) reloj = setTimeout(() => mostrar(b, b.closest('.mandos') !== null), CON_RATON_MS);
  });
  doc.addEventListener('focusin', (e) => { const b = deQuien(e); if (b?.matches(':focus-visible')) mostrar(b, false); });
  doc.addEventListener('focusout', quitar);
  doc.addEventListener('pointerdown', (e) => {
    quitar();
    callar = 0;
    const b = e.pointerType === 'mouse' ? null : deQuien(e);
    if (b) reloj = setTimeout(() => { mostrar(b, false); callar = Infinity; }, CON_DEDO_MS);
  });
  for (const fin of ['pointerup', 'pointercancel']) doc.addEventListener(fin, (e) => {
    if (e.pointerType === 'mouse') return;
    clearTimeout(reloj);
    if (visto) { callar = e.timeStamp + 400; reloj = setTimeout(quitar, SE_QUEDA_MS); }
  });
  // Quien dejó el dedo puesto quería leer el nombre, no usar el botón.
  doc.addEventListener('click', (e) => { if (e.detail && e.timeStamp < callar && deQuien(e)) { e.preventDefault(); e.stopPropagation(); } callar = 0; }, true);
  doc.addEventListener('keydown', (e) => { if (e.key === 'Escape') quitar(); });
  return { quitar };
}
