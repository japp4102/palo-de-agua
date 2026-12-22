// Nubes sobre el Valle de Aburra a partir del infrarrojo de GOES-East, servido por NASA GIBS
// (capa GOES-East_ABI_Band13_Clean_Infrared, 10,3 micrometros, unos 2 km por pixel, cada
// 10 minutos). Modulo sin estado: pide la imagen, traduce cada color a temperatura de
// brillo con la tabla oficial de GIBS y de ahi saca cobertura y temperatura del tope.
//
// Tabla de colores: https://gibs.earthdata.nasa.gov/colormaps/v1.3/Clean_Longwave_Infrared_Window_Band.xml
// (copiada el 22-dic-2026: 238 colores, de -92,1 a mas de 56,9 grados C).
//
// Como se convierte (medido el 22-dic-2026 sobre imagenes reales):
//  - El servidor no entrega solo los 238 colores: tambien pinta los intermedios. Un color se
//    ubica sobre la linea que une dos colores seguidos de la tabla y la temperatura se
//    interpola. Se acepta una distancia de hasta 8 unidades RGB.
//  - Un gris es ambiguo: la tabla usa grises para lo tibio (-19 a 57 grados) y otra vez para
//    el nucleo mas frio de una tormenta (-80 a -70). Se decide por mancha de grises vecinos:
//    es nucleo frio si la mayoria de los colores que la rodean son de -60 grados o menos (o
//    si no la rodea ningun color y tiene grises mas claros que todos los tibios).
//  - En los bordes bruscos la imagen mezcla colores que no son de la tabla. Esos pixeles se
//    completan con el promedio de sus vecinos (campo interpolados dice que fraccion fue).
//    Si pasan del 30 por ciento, la imagen no se usa.
//  - Se pide alineada a la rejilla de 2 km de GIBS y con un margen de una caja a cada lado,
//    para ver el borde de los nucleos frios; se devuelve solo la caja del valle.
//
// Hora: GIBS responde 200 con una imagen totalmente transparente cuando no tiene la hora
// pedida, y sin TIME puede entregar una vieja de cache. Por eso se piden horas exactas de
// 10 minutos, de la mas nueva a la mas vieja, y solo vale una imagen completa de maximo
// 90 minutos. tMs es la hora pedida (inicio del barrido del satelite).
//
// Limites, para decirlos en la pagina:
//  - Una nube baja y tibia (tope a mas de 5 grados C) casi no se distingue del suelo en
//    infrarrojo: aqui no aparece. "Sin nubes" significa "sin nubes altas o frias".
//  - Un cirro delgado se ve mas tibio de lo que es: su altura sale por debajo de la real y
//    su cobertura tambien.
//  - De noche y en los altos, un suelo muy frio despejado podria leerse como nube tenue.
//  - La nube fria no es lluvia: estas imagenes nunca se usan para dibujar lluvia.

export const CAPA = 'GOES-East_ABI_Band13_Clean_Infrared';
/** Resolucion de la rejilla de 2 km de GIBS en EPSG:4326, en grados por pixel. */
const R = 0.017578125;
const [COL, FILA] = [5930, 4749]; // esquina noroeste de la caja en esa rejilla
export const ANCHO = 32;
export const ALTO = 31;
/** Caja que cubre el valle, alineada a la rejilla (un poco mayor que lon -75,75 a -75,20 y lat 5,99 a 6,52). */
export const CAJA = Object.freeze({ lonMin: -180 + COL * R, lonMax: -180 + (COL + ANCHO) * R, latMin: 90 - (FILA + ALTO) * R, latMax: 90 - FILA * R });
/** La imagen que se pide tiene una caja de margen a cada lado. */
export const ANCHO_PEDIDO = ANCHO * 3;
export const ALTO_PEDIDO = ALTO * 3;
export const EDAD_MAX_MS = 90 * 60000;
/** Desde esta temperatura hacia arriba la cobertura es 0; de la otra hacia abajo es 1. */
export const SIN_NUBE_C = 5;
export const NUBE_PLENA_C = -20;
const PASO_MS = 10 * 60000;

const HEX =
  'ffffff7f007f8c0d8799198ea52696b2339dbf40a5cc4cadd959b4e566bcf272c3ff7fcbe6e6e6ccccccb1b1b19b9b9b' +
  '8181816666664c4c4c3636361b1b1b0505051a00003300004d0000660000800000990000b30000cc0000e60000ff0000' +
  'ff1a00ff3300ff4d00ff6600ff8000ff9900ffb300ffcc00ffe600ffff00e6ff00ccff00b3ff0099ff0080ff0066ff00' +
  '4dff0033ff001aff0000ff0000ea0a00d41300bf1d00aa2600953000803a006a4300554d004056002a60001569000073' +
  '00007d000d7a001a8100268800338f004096004c9d0059a40066ab0073b20080b9008cc00099c700a6ce00b2d500bfdc' +
  '00cce300d9ea00e6f100f2f800ffffc5c5c5c4c4c4c2c2c2c1c1c1c0c0c0bfbfbfbdbdbdbcbcbcbbbbbbb9b9b9b8b8b8' +
  'b7b7b7b5b5b5b4b4b4b3b3b3b2b2b2b0b0b0afafafaeaeaeacacacabababaaaaaaa9a9a9a7a7a7a6a6a6a5a5a5a3a3a3' +
  'a2a2a2a1a1a19f9f9f9e9e9e9d9d9d9c9c9c9a9a9a9999999898989696969595959494949393939191919090908f8f8f' +
  '8d8d8d8c8c8c8b8b8b8a8a8a8888888787878686868484848383838282828080807f7f7f7e7e7e7d7d7d7b7b7b7a7a7a' +
  '7979797777777676767575757474747272727171717070706e6e6e6d6d6d6c6c6c6a6a6a696969686868676767656565' +
  '6464646363636161616060605f5f5f5e5e5e5c5c5c5b5b5b5a5a5a585858575757565656545454535353525252515151' +
  '4f4f4f4e4e4e4d4d4d4b4b4b4a4a4a4949494848484646464545454444444242424141414040403e3e3e3d3d3d3c3c3c' +
  '3b3b3b3939393838383737373535353434343333333232323030302f2f2f2e2e2e2c2c2c2b2b2b2a2a2a292929272727' +
  '2626262525252323232222222121211f1f1f1e1e1e1d1d1d1c1c1c1a1a1a191919181818161616151515141414131313' +
  '1111111010100f0f0f0d0d0d0c0c0c0b0b0b090909080808070707060606040404030303020202010101';
const COLORES = [];
const TEMPS = [];
for (let i = 0; i < HEX.length / 6; i += 1) {
  const n = parseInt(HEX.slice(i * 6, i * 6 + 6), 16);
  COLORES.push([n >> 16, (n >> 8) & 255, n & 255]);
  // Punto medio del intervalo: 61 colores de 1 grado desde -92,1; 176 de medio grado desde -31,1; el ultimo es "56,9 o mas".
  TEMPS.push(i < 61 ? -91.6 + i : i < 237 ? -30.85 + (i - 61) * 0.5 : 57);
}
// Grises tibios: del indice 85 al final, de 197 (-18,85) a 1 (57).
const GRISES = COLORES.map((c, i) => [c[0], TEMPS[i]]).slice(85).reverse();
const GRIS_MAX = GRISES.at(-1)[0];

const memoria = new Map();
/** Grados C de un color (no gris) de la capa; null si no esta sobre la escala. */
export function colorATemperatura(r, g, b) {
  const llave = (r << 16) | (g << 8) | b;
  if (memoria.has(llave)) return memoria.get(llave);
  let mejor = null;
  let dMejor = 8;
  for (let i = 0; i + 1 < COLORES.length; i += 1) {
    const [a0, a1, a2] = COLORES[i];
    const [b0, b1, b2] = COLORES[i + 1];
    // Los tramos entre dos grises no sirven para un color: un casi gris mezclado caeria en el nucleo frio.
    if (a0 === a1 && a1 === a2 && b0 === b1 && b1 === b2) continue;
    const [d0, d1, d2] = [b0 - a0, b1 - a1, b2 - a2];
    const u = Math.max(0, Math.min(1, ((r - a0) * d0 + (g - a1) * d1 + (b - a2) * d2) / (d0 * d0 + d1 * d1 + d2 * d2 || 1)));
    const d = Math.hypot(r - a0 - u * d0, g - a1 - u * d1, b - a2 - u * d2);
    if (d <= dMejor) {
      dMejor = d;
      mejor = TEMPS[i] + u * (TEMPS[i + 1] - TEMPS[i]);
    }
  }
  memoria.set(llave, mejor);
  return mejor;
}

/** Grados C de un gris tibio (lineal entre los puntos de la tabla). */
export function grisTibio(v) {
  if (v <= GRISES[0][0]) return GRISES[0][1];
  for (let i = 1; i < GRISES.length; i += 1) {
    const [v0, c0] = GRISES[i - 1];
    const [v1, c1] = GRISES[i];
    if (v <= v1) return c0 + ((v - v0) / (v1 - v0 || 1)) * (c1 - c0);
  }
  return GRISES.at(-1)[1];
}
// Nucleo frio: gris 5 = -70,6 y gris 230 = -79,6.
const grisFrio = (v) => -70.6 - (v - 5) / 25;

/** De pixeles RGBA a grados C por pixel (NaN = color que no es de la escala). */
export function temperaturasDesdeRGBA(rgba, ancho, alto) {
  const n = ancho * alto;
  const temp = new Float32Array(n).fill(NaN);
  const gris = new Int16Array(n).fill(-1);
  for (let i = 0; i < n; i += 1) {
    if (rgba[i * 4 + 3] !== 255) continue;
    const [r, g, b] = [rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]];
    if (Math.max(r, g, b) - Math.min(r, g, b) <= 1) gris[i] = g;
    else {
      const c = colorATemperatura(r, g, b);
      if (c !== null) temp[i] = c;
    }
  }
  const visto = new Uint8Array(n);
  for (let inicio = 0; inicio < n; inicio += 1) {
    if (gris[inicio] < 0 || visto[inicio]) continue;
    const mancha = [inicio];
    visto[inicio] = 1;
    let [muyFrios, colores, claro] = [0, 0, false];
    for (let k = 0; k < mancha.length; k += 1) {
      const i = mancha[k];
      const x = i % ancho;
      const y = (i - x) / ancho;
      if (gris[i] > GRIS_MAX + 1) claro = true;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          if (x + dx < 0 || x + dx >= ancho || y + dy < 0 || y + dy >= alto) continue;
          const j = i + dy * ancho + dx;
          if (gris[j] >= 0) {
            if (!visto[j] && Math.abs(gris[j] - gris[i]) <= 60) {
              visto[j] = 1;
              mancha.push(j);
            }
          } else if (!Number.isNaN(temp[j])) {
            colores += 1;
            if (temp[j] <= -60) muyFrios += 1;
          }
        }
      }
    }
    const nucleo = colores ? muyFrios > colores / 2 : claro;
    for (const i of mancha) temp[i] = nucleo ? grisFrio(gris[i]) : grisTibio(gris[i]);
  }
  return temp;
}

/**
 * De la imagen pedida (fila 0 al norte, con su margen) a { cobertura, topeC, interpolados } de
 * la caja central de anchoSal x altoSal. topeC es NaN donde no hay nube. Devuelve null si hay
 * pixeles vacios en la caja o si mas del 30 por ciento habria que completarlo.
 */
export function nubesDesdeRGBA(rgba, ancho, alto, anchoSal = ancho, altoSal = alto) {
  if (!ancho || !alto || rgba?.length !== ancho * alto * 4) return null;
  const [x0, y0] = [Math.floor((ancho - anchoSal) / 2), Math.floor((alto - altoSal) / 2)];
  const n = anchoSal * altoSal;
  let temp = temperaturasDesdeRGBA(rgba, ancho, alto);
  let sinDato = 0;
  for (let y = 0; y < altoSal; y += 1) {
    for (let x = 0; x < anchoSal; x += 1) {
      const i = (y + y0) * ancho + x + x0;
      if (rgba[i * 4 + 3] !== 255) return null;
      if (Number.isNaN(temp[i])) sinDato += 1;
    }
  }
  if (sinDato > 0.3 * n) return null;
  for (let vuelta = 0, faltan = sinDato; faltan > 0; vuelta += 1) {
    if (vuelta > 16) return null;
    const sig = temp.slice();
    faltan = 0;
    for (let y = 0; y < altoSal; y += 1) {
      for (let x = 0; x < anchoSal; x += 1) {
        const i = (y + y0) * ancho + x + x0;
        if (!Number.isNaN(temp[i])) continue;
        let suma = 0;
        let cuantos = 0;
        for (let dy = -1; dy <= 1; dy += 1) {
          for (let dx = -1; dx <= 1; dx += 1) {
            const v = temp[(y + y0 + dy) * ancho + x + x0 + dx];
            if (Number.isFinite(v)) {
              suma += v;
              cuantos += 1;
            }
          }
        }
        if (cuantos) sig[i] = suma / cuantos;
        else faltan += 1;
      }
    }
    temp = sig;
  }
  const cobertura = new Float32Array(n);
  const topeC = new Float32Array(n).fill(NaN);
  for (let i = 0; i < n; i += 1) {
    const c = temp[(Math.floor(i / anchoSal) + y0) * ancho + (i % anchoSal) + x0];
    const v = Math.min(1, Math.max(0, (SIN_NUBE_C - c) / (SIN_NUBE_C - NUBE_PLENA_C)));
    cobertura[i] = v;
    if (v > 0) topeC[i] = c;
  }
  return { cobertura, topeC, interpolados: sinDato / n };
}

// Perfil tropical de temperatura (atmosfera AFGL tropical): [grados C, metros sobre el mar].
const PERFIL = [
  [26.6, 0], [20.6, 1000], [14.6, 2000], [10.6, 3000], [3.9, 4000], [-2.9, 5000], [-9.6, 6000], [-16.2, 7000], [-22.9, 8000],
  [-29.6, 9000], [-36.2, 10000], [-43.1, 11000], [-49.6, 12000], [-56.2, 13000], [-62.9, 14000], [-69.5, 15000], [-76.2, 16000], [-78.4, 17000],
];
/** Altura aproximada (metros sobre el nivel del mar) del tope de una nube segun su temperatura. Puede errar por 1 km o mas. */
export function alturaAproxM(topeC) {
  if (!Number.isFinite(topeC)) return null;
  if (topeC >= PERFIL[0][0]) return 0;
  for (let i = 1; i < PERFIL.length; i += 1) {
    const [c0, h0] = PERFIL[i - 1];
    const [c1, h1] = PERFIL[i];
    if (topeC >= c1) return Math.round(h0 + ((c0 - topeC) / (c0 - c1)) * (h1 - h0));
  }
  return PERFIL.at(-1)[1];
}

/** Horas a pedir, de la mas nueva a la mas vieja, todas de maximo 90 minutos. */
export function horasCandidatas(ahoraMs) {
  const sal = [];
  for (let t = Math.floor(ahoraMs / PASO_MS) * PASO_MS; ahoraMs - t <= EDAD_MAX_MS; t -= PASO_MS) sal.push(t);
  return sal;
}

export function urlNubes(tMs) {
  // WMS 1.3.0 con EPSG:4326 pide la caja en orden latitud, longitud.
  const [w, h] = [ANCHO * R, ALTO * R];
  const caja = `${CAJA.latMin - h},${CAJA.lonMin - w},${CAJA.latMax + h},${CAJA.lonMax + w}`;
  const hora = new Date(tMs).toISOString().replace('.000Z', 'Z');
  return `https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${CAPA}&STYLES=&CRS=EPSG:4326&BBOX=${caja}&WIDTH=${ANCHO_PEDIDO}&HEIGHT=${ALTO_PEDIDO}&FORMAT=image/png&TRANSPARENT=TRUE&TIME=${hora}`;
}

async function decodificarEnNavegador(blob) {
  const img = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const lienzo = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(img.width, img.height) : Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
  const g = lienzo.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  return { ancho: img.width, alto: img.height, rgba: g.getImageData(0, 0, img.width, img.height).data };
}

/**
 * La imagen vigente mas reciente, o null si no hay (sin red, atrasada mas de 90 minutos o
 * incompleta). opciones.fetchFn y opciones.decodificar existen para las pruebas.
 * @returns {Promise<null | {tMs:number, caja:object, ancho:number, alto:number, cobertura:Float32Array, topeC:Float32Array, interpolados:number}>}
 */
export async function leerNubes(ahoraMs = Date.now(), { fetchFn = (...a) => fetch(...a), decodificar = decodificarEnNavegador } = {}) {
  let fallasDeRed = 0;
  for (const tMs of horasCandidatas(ahoraMs)) {
    try {
      const res = await fetchFn(urlNubes(tMs), { signal: AbortSignal.timeout(8000) });
      if (!res.ok || !String(res.headers?.get?.('content-type') ?? '').startsWith('image/png')) throw new Error('respuesta');
      const { rgba, ancho, alto } = await decodificar(await res.blob());
      if (ancho !== ANCHO_PEDIDO || alto !== ALTO_PEDIDO) continue;
      const nubes = nubesDesdeRGBA(rgba, ancho, alto, ANCHO, ALTO);
      if (nubes) return { tMs, caja: { ...CAJA }, ancho: ANCHO, alto: ALTO, ...nubes };
    } catch {
      fallasDeRed += 1;
      if (fallasDeRed >= 2) return null;
    }
  }
  return null;
}
