// Dos cosas aparte: el detalle (qué tanto se dibuja) y la nitidez (cuántos puntos tiene el lienzo).
// El gobernador, si falta velocidad, quita primero detalle y solo después resolución, y la devuelve cuando hay margen.
export const NIVELES = Object.freeze({
  alta: { densidad: 2, pixeles: 2.6e6, nube: 2, malla: 1, edificios: 110000, centro: 45000, radio: 19, vias: 2048, arboles: { alcance: 0.62, detalle: 0.16, medio: 0.6, sombra: 2 }, gotas: 5200, cortinas: 14, nubes: 0.5, pasos: 48, luces: 4, sombraEdificios: true, etiquetas: 18 },
  media: { densidad: 2, pixeles: 1.7e6, nube: 1.5, malla: 2, edificios: 42000, centro: 20000, radio: 14, vias: 1024, arboles: { alcance: 0.32, detalle: 0.08, medio: 0.36, sombra: 1 }, gotas: 2600, cortinas: 11, nubes: 0.4, pasos: 26, luces: 3, sombraEdificios: false, etiquetas: 14 },
  liviana: { densidad: 2, pixeles: 1.7e6, nube: 1, malla: 3, edificios: 13000, centro: 6000, radio: 9, vias: 1024, arboles: { alcance: 0.17, detalle: 0, medio: 0.36, sombra: 0, quieta: true }, gotas: 1100, cortinas: 8, nubes: 0.34, pasos: 16, luces: 2, sombraEdificios: false, etiquetas: 11 },
});
/** El último recorte de detalle antes de tocar la resolución en la calidad liviana. */
export const MINIMO = Object.freeze({ ...NIVELES.liviana, edificios: 8000, centro: 3500, radio: 7, vias: 768, arboles: { alcance: 0.12, detalle: 0, medio: 0.36, sombra: 0, quieta: true }, gotas: 650, cortinas: 6, nubes: 0.26, pasos: 11, etiquetas: 9 });
const ORDEN = ['liviana', 'media', 'alta'];
const PASOS = [1, 0.875, 0.75, 0.625, 0.5]; // en un celular de 390 puntos: 2, 1,75, 1,5, 1,25
const PISO = 1.25; // ni el equipo más lento baja de aquí en una pantalla densa
const PISO_PUNTOS = 7e5; // en pantallas grandes manda este tope, para no ahogar un computador lento
/** Pantallas de menos de 2 puntos por punto (computadores) y dibujo por software: [densidad, puntos] de siempre, sin piso ni cuadro quieto ampliado. */
const NORMAL = { alta: [2, 2.6e6], media: [1.5, 1.15e6], liviana: [1, 4.6e5] };
const SOFTWARE = /swiftshader|llvmpipe|software|basic render/i;
/** Puntos del cuadro quieto. Con antialias cada punto pesa cerca de 36 bytes (unos 80 MB); sin él, mucho menos. */
export const TOPE_QUIETO = Object.freeze({ suave: 2.2e6, liso: 3e6 });
const TOPE_NOMBRES = 3e6;
const ESPERA_MAXIMA = 240; // ventanas de 1,5 s: tras varios fallos se reintenta cada 6 minutos de uso, nunca se deja

export function nivelInicial({ tactil, nucleos = 4, memoria = 4, dibujante = '' }) {
  if (SOFTWARE.test(dibujante)) return 'liviana';
  if (tactil) return nucleos >= 6 && memoria >= 4 ? 'media' : 'liviana';
  return nucleos >= 6 ? 'alta' : 'media';
}

/** Escala del dibujo en movimiento: nunca más densidad que la del nivel ni más puntos que su tope. */
export function escala(nivel, ancho, alto, densidad, ajuste = 1) {
  const area = Math.max(1, ancho * alto);
  const [tope, pixeles] = densidad < 2 ? NORMAL[nivel] : [NIVELES[nivel].densidad, NIVELES[nivel].pixeles];
  const maximo = Math.min(densidad, tope, Math.sqrt(pixeles / area));
  if (densidad < 2) return maximo * ajuste;
  return Math.max(maximo * ajuste, Math.min(maximo, PISO, Math.sqrt(PISO_PUNTOS / area)));
}

/** Escala con la cámara detenida: la densidad de la pantalla hasta 3, sin pasar del tope de memoria. */
export function escalaQuieta(nivel, ancho, alto, densidad, ajuste = 1, muestras = 0) {
  if (densidad < 2) return escala(nivel, ancho, alto, densidad, ajuste);
  const tope = muestras > 1 ? TOPE_QUIETO.suave : TOPE_QUIETO.liso;
  return Math.max(escala(nivel, ancho, alto, densidad, ajuste), Math.min(densidad, 3, Math.sqrt(tope / Math.max(1, ancho * alto))));
}

/**
 * Recibe el tiempo entre cuadros. Por debajo de 27 cuadros por segundo durante 3 s quita un escalón: nivel de
 * detalle, recorte y por último resolución. Con margen devuelve la resolución y el recorte de a uno; el nivel de detalle que falló no. 30 parejos
 * (ahorro de batería del iPhone) no es lentitud. Lo que se devuelve y no aguanta (baja de 27 o pierde un 30 % de
 * cuadros, como caer de 60 a 30) se quita y espera cada vez más para reintentar. Mientras la escena carga no juzga.
 */
export function crearGobernador(nivel, alCambiar, dibujante = '') {
  const software = SOFTWARE.test(dibujante);
  const maxima = software ? 1 : Infinity;
  let suma = 0;
  let cuadros = 0;
  let malas = 0;
  let buenas = 0;
  let rapidas = 0;
  // Por software se empieza en el piso: cada cuadro tarda tanto que bajar midiendo toma demasiado.
  let paso = software ? PASOS.length - 1 : 0;
  let recorte = software;
  let techo = ORDEN.length - 1;
  let subio = false;
  let fps = null;
  let colchon = 0; // segundos que aún no se juzgan después de cargar
  let enfria = 0; // ventana que se descarta después de un cambio
  let prueba = null; // lo que se acaba de devolver y aún no demuestra que aguanta
  let aguanta = 0;
  let antesDeProbar = 0; // cuadros por segundo antes de devolver algo
  let fallos = 0;
  let espera = 0;
  let quietoSuma = 0;
  let quietoCuadros = 0;
  let descanso = 0; // segundos sin intentar el cuadro quieto a toda resolución
  let tropiezos = 0;
  let limpias = 0;
  let quietoEsperado = 0;

  const cambiar = () => { malas = buenas = rapidas = 0; enfria = 1; alCambiar(nivel); };
  function bajar() {
    const i = ORDEN.indexOf(nivel);
    if (prueba) {
      // Lo recién devuelto no aguantó: se deshace justo eso.
      if (prueba === 'paso') paso += 1; else if (prueba === 'recorte') recorte = true; else { techo = i - 1; nivel = ORDEN[techo]; }
      prueba = null;
      fallos += 1;
      espera = Math.min(ESPERA_MAXIMA, 8 * 2 ** fallos);
    } else if (i > 0) { techo = i - 1; nivel = ORDEN[techo]; } // un nivel de detalle que falló no se vuelve a probar en la sesión
    else if (!recorte) recorte = true;
    else if (paso < PASOS.length - 1) paso += 1;
    else return;
    cambiar();
  }
  function subir() {
    const i = ORDEN.indexOf(nivel);
    if (paso > 0 && buenas >= 4) { paso -= 1; prueba = 'paso'; }
    else if (paso === 0 && recorte && buenas >= 4) { recorte = false; prueba = 'recorte'; }
    else if (paso === 0 && !recorte && rapidas >= 8 && !subio && i < techo) { subio = true; nivel = ORDEN[i + 1]; prueba = 'nivel'; }
    else return;
    aguanta = 0;
    antesDeProbar = fps;
    cambiar();
  }

  return {
    get nivel() { return nivel; },
    /** Lo que se dibuja ahora. */
    get detalle() { return recorte ? MINIMO : NIVELES[nivel]; },
    get ajuste() { return PASOS[paso]; },
    get fps() { return fps; },
    /** true cuando el equipo no sostiene el cuadro quieto a toda resolución. */
    get sinNitidez() { return descanso > 0; },
    /** Corre el reloj del descanso; después se vuelve a intentar. */
    descansar(dt) { if (descanso > 0 && dt <= 1) descanso -= dt; },
    escala(ancho, alto, densidad, quieto = false, muestras = 0) {
      return (quieto ? escalaQuieta : escala)(nivel, ancho, alto, Math.min(densidad, maxima), PASOS[paso], muestras);
    },
    /** El lienzo de los nombres es liviano: la densidad real hasta 3. */
    escalaNombres(ancho, alto, densidad) {
      return Math.min(densidad, paso ? 2 : 3, Math.sqrt(TOPE_NOMBRES / Math.max(1, ancho * alto)));
    },
    limpiar() { suma = cuadros = quietoSuma = quietoCuadros = 0; },
    medir(dt, automatico, cargando = false) {
      if (dt > 1) return; // la pestaña estuvo detenida
      if (cargando) { suma = cuadros = malas = buenas = rapidas = 0; colchon = 2; return; }
      if (colchon > 0) { colchon -= dt; return; }
      quietoSuma = quietoCuadros = 0; // se está moviendo: lo medido quieto no se mezcla
      suma += dt;
      cuadros += 1;
      if (suma < 1.5) return;
      fps = cuadros / suma;
      suma = cuadros = 0;
      if (!automatico) return;
      if (enfria) { enfria -= 1; return; }
      if (espera) espera -= 1;
      if (fps < 27 || (prueba && fps < antesDeProbar * 0.7)) {
        buenas = rapidas = 0;
        malas += 1;
        if (malas >= 2) { malas = 0; bajar(); }
        return;
      }
      malas = 0;
      if (prueba && (aguanta += 1) >= 3) prueba = null;
      rapidas = fps > 55 ? rapidas + 1 : 0;
      buenas = fps > 28.5 ? buenas + 1 : 0; // si lo devuelto no aguanta, la prueba lo deshace
      if (!espera) subir();
    },
    /** Cuadros con la cámara detenida y a toda resolución. Si llegan muy tarde, se deja de intentar. */
    medirQuieto(dt, esperado) {
      if (descanso > 0 || dt > 1) return;
      // Del reposo (10 por segundo) a la interacción cambia el ritmo: se empieza de nuevo y el cuadro del cambio no cuenta.
      if (esperado !== quietoEsperado) { quietoEsperado = esperado; quietoSuma = quietoCuadros = 0; return; }
      quietoSuma += dt;
      quietoCuadros += 1;
      if (quietoSuma < 1.5) return;
      if (quietoSuma / quietoCuadros > esperado * 1.6) { tropiezos += 1; limpias = 0; descanso = Math.min(300, 30 * 2 ** tropiezos); }
      else if ((limpias += 1) >= 4) tropiezos = 0;
      quietoSuma = quietoCuadros = 0;
    },
  };
}
