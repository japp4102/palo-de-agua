// Niveles de detalle y el gobernador que baja o sube según los cuadros por segundo medidos.
export const NIVELES = Object.freeze({
  alta: { densidad: 2, pixeles: 2.6e6, malla: 1, edificios: 110000, centro: 45000, radio: 19, vias: 2048, arboles: { alcance: 0.62, detalle: 0.16, medio: 0.6, sombra: 2 }, gotas: 5200, cortinas: 14, nubes: 0.5, pasos: 48, luces: 4, sombraEdificios: true, etiquetas: 18 },
  media: { densidad: 1.5, pixeles: 1.15e6, malla: 2, edificios: 42000, centro: 20000, radio: 14, vias: 1024, arboles: { alcance: 0.32, detalle: 0.08, medio: 0.36, sombra: 1 }, gotas: 2600, cortinas: 11, nubes: 0.4, pasos: 26, luces: 3, sombraEdificios: false, etiquetas: 14 },
  liviana: { densidad: 1, pixeles: 4.6e5, malla: 3, edificios: 13000, centro: 6000, radio: 9, vias: 768, arboles: { alcance: 0.17, detalle: 0, medio: 0.36, sombra: 0, quieta: true }, gotas: 1100, cortinas: 8, nubes: 0.34, pasos: 16, luces: 2, sombraEdificios: false, etiquetas: 11 },
});
const ORDEN = ['liviana', 'media', 'alta'];

export function nivelInicial({ tactil, nucleos = 4, memoria = 4, dibujante = '' }) {
  if (/swiftshader|llvmpipe|software|basic render/i.test(dibujante)) return 'liviana';
  if (tactil) return nucleos >= 6 && memoria >= 4 ? 'media' : 'liviana';
  return nucleos >= 6 ? 'alta' : 'media';
}

/** Escala del dibujo: nunca más densidad que la del nivel ni más puntos que su tope. */
export function escala(nivel, ancho, alto, densidad, ajuste = 1) {
  const n = NIVELES[nivel];
  const d = Math.min(densidad, n.densidad);
  return Math.min(d, Math.sqrt(n.pixeles / Math.max(1, ancho * alto))) * ajuste;
}

/**
 * Recibe el tiempo entre cuadros. Por debajo de 27 cuadros por segundo durante 3 s baja un nivel (y en la liviana
 * reduce la resolución hasta la mitad). Solo sube una vez, tras 12 s a más de 55, y no vuelve a un nivel que ya falló.
 */
export function crearGobernador(nivel, alCambiar) {
  let suma = 0;
  let cuadros = 0;
  let malas = 0;
  let buenas = 0;
  let ajuste = 1;
  let techo = ORDEN.length - 1;
  let subio = false;
  let fps = null;
  return {
    get nivel() { return nivel; },
    get ajuste() { return ajuste; },
    get fps() { return fps; },
    limpiar() { suma = cuadros = 0; },
    medir(dt, automatico) {
      if (dt > 1) return; // la pestaña estuvo detenida
      suma += dt;
      cuadros += 1;
      if (suma < 1.5) return;
      fps = cuadros / suma;
      suma = cuadros = 0;
      if (!automatico) return;
      malas = fps < 27 ? malas + 1 : 0;
      buenas = fps > 55 ? buenas + 1 : 0;
      const i = ORDEN.indexOf(nivel);
      if (malas >= 2) {
        malas = 0;
        if (i > 0) { techo = i - 1; nivel = ORDEN[techo]; } else if (ajuste > 0.5) ajuste = Math.max(0.5, ajuste * 0.8); else return;
        alCambiar(nivel);
      } else if (buenas >= 8 && !subio && i < techo) {
        buenas = 0;
        subio = true;
        nivel = ORDEN[i + 1];
        alCambiar(nivel);
      }
    },
  };
}
