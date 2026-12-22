// Nombres del mapa y su acomodo: ninguna etiqueta tapa a otra, al pin ni a las zonas ocupadas por la página.
export const LUGARES = Object.freeze([
  // [nombre, lat, lon, distancia máxima de cámara a la que se ve]
  ['Medellín', 6.2505, -75.568, 60, 14], ['Bello', 6.335, -75.555, 60], ['Itagüí', 6.175, -75.61, 60], ['Envigado', 6.17, -75.585, 60],
  ['Sabaneta', 6.15, -75.616, 60], ['Copacabana', 6.346, -75.508, 60], ['Caldas', 6.09, -75.634, 60], ['La Estrella', 6.157, -75.643, 60],
  ['Girardota', 6.377, -75.446, 60], ['Barbosa', 6.439, -75.331, 60],
  ['El Centro', 6.25, -75.568, 14], ['El Poblado', 6.205, -75.568, 30], ['Laureles', 6.245, -75.595, 30], ['Belén', 6.225, -75.605, 30],
  ['Robledo', 6.28, -75.59, 30], ['Aranjuez', 6.283, -75.557, 30], ['Santa Elena', 6.21, -75.497, 40], ['San Cristóbal', 6.278, -75.636, 40],
  ['Santa Fe de Antioquia', 6.556, -75.828, 60], ['Sopetrán', 6.501, -75.742, 60], ['San Jerónimo', 6.443, -75.728, 60], ['San Pedro de los Milagros', 6.462, -75.556, 60],
  ['Rionegro', 6.154, -75.374, 60], ['Guarne', 6.28, -75.443, 60], ['Marinilla', 6.174, -75.335, 60], ['La Ceja', 6.031, -75.432, 60], ['El Retiro', 6.057, -75.503, 60],
  ['Amagá', 6.041, -75.703, 60], ['Heliconia', 6.208, -75.734, 60], ['Donmatías', 6.486, -75.395, 60],
].map(([nombre, lat, lon, hasta, desde = 0]) => ({ nombre, lat, lon, hasta, desde })));

export const cruza = (a, b, aire = 4) => a.x < b.x + b.ancho + aire && b.x < a.x + a.ancho + aire && a.y < b.y + b.alto + aire && b.y < a.y + a.alto + aire;

/**
 * Elige qué etiquetas caben. candidatas: [{id, x, y, ancho, alto, otras, dato}] en orden de importancia.
 * otras: posiciones alternas [[x, y]] si la primera está ocupada. dato: lleva una medida y va antes que los nombres.
 * evitar: marcas pequeñas que conviene no tapar; si no hay otro lugar, la etiqueta se pone igual.
 * previas: Map de id a la posición que ya tenía (se prefiere, para que no titile ni salte al girar).
 */
export function acomodar(candidatas, { libre, ocupadas = [], evitar = [], previas = new Map() }) {
  const puestas = [];
  const puntos = (c) => (c.dato ? 2 : 0) + (previas.has(c.id) ? 1 : 0);
  const orden = [...candidatas].sort((a, b) => puntos(b) - puntos(a));
  for (const c of orden) {
    const lugares = [[c.x, c.y], ...(c.otras ?? [])].map(([x, y], lugar) => ({ ...c, x, y, lugar }));
    const antes = lugares[previas.get(c.id)];
    const caben = (antes ? [antes, ...lugares] : lugares).filter((p) => p.x >= libre.x && p.y >= libre.y && p.x + p.ancho <= libre.x + libre.ancho && p.y + p.alto <= libre.y + libre.alto
      && !ocupadas.some((o) => cruza(p, o, 2)) && !puestas.some((o) => cruza(p, o)));
    const cabe = caben.find((p) => !evitar.some((o) => cruza(p, o, 1))) ?? caben[0];
    if (cabe) puestas.push(cabe);
  }
  return puestas;
}
