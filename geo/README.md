# Geografía: programas que generan docs/geo

Fuentes (no van en el repositorio): `_fuentes-osm/` (calles.json, limites.json, edificios-*.json, bajados de la API
Overpass el 22-dic-2026; `descarga.log` guarda la dirección del servicio pero no la consulta), con sus carpetas `agua/`,
`metro/` y `occidente/`; `_fuentes-catastro/` (forma y pisos, portalidem.metropol.gov.co, CC BY 4.0); `_fuentes-microsoft/`
(huellas, ODbL); `_fuentes-metro/gtfs-2025.zip` (datos abiertos del Metro) y `_fuentes-relieve/` (Terrain Tiles);
`_fuentes-worldcover/` (cobertura del suelo ESA WorldCover 2021 v200, CC BY 4.0: solo el recorte, menos de 9 MB). Por defecto se buscan en la carpeta que contiene al repositorio.

```
python geo/escena_datos.py [carpeta]   # relieve.png, calles.png, vias/, edificios/  (numpy, scipy y Pillow; unos 3 minutos)
python geo/vias3d.py [carpeta]         # vias3d/: rasante, peralte, taludes, puentes y túneles (numpy y scipy; unos 3 minutos)
python geo/metro_datos.py [carpeta]    # metro.json: líneas, estaciones y salidas programadas
python geo/estaciones.py [carpeta]     # andenes.json: estaciones (posición y largo)
python geo/worldcover.py [carpeta]     # baja de ESA WorldCover solo los bloques de la zona (tope de 15 MB) y arma el recorte
python geo/adornos.py [carpeta]        # verde.png, verde_valle.png, canchas.bin y texturas.jpg
python geo/relieve_ligero.py           # relieve_ligero.png y calles_ligera.png, para la primera imagen
node geo/centro.mjs                    # edificios/centro.bin, los de mayor volumen, a partir de los cuadros
node geo/indice.mjs [carpeta]          # calles.idx.json y limites.json
node geo/muestra.mjs [carpeta]         # geo/muestra.json (direcciones de OSM para medir)
node geo/evaluar.mjs medida            # error de la búsqueda (ajuste | medida, --fallos)
node --test pruebas/direcciones.test.mjs
```

`metro_datos.py` ajusta los buses (Metroplús 1 y 2 y línea O) a las calles de OpenStreetMap, y donde no hay calle dibujada conserva el trazo del
GTFS y la escena pinta debajo una calzada angosta. Lo que se ve del Metro sigue siendo el horario programado, no la posición en vivo.

**Altura de los trenes (calculada, no es un dato del Metro).** `rasante.py`, que llama `metro_datos.py`, arma para A y B un
perfil por cada una de las tres mallas del relieve: andenes horizontales, entre dos estaciones solo sube o solo baja, pendiente máxima de
3,5 %, nunca bajo el suelo dibujado y, en los puentes que trae OpenStreetMap, 5 m libres sobre calle, quebrada y río. El tranvía no es
elevado: va 0,1 m sobre el suelo, sin columnas, y sus paradas son plataformas bajas. Para eso `corredor.py` (después de
`escena_datos.py`, dos o tres veces, con `metro_datos.py` entre una y otra) amolda el relieve: deja el corredor del tranvía en 12 % o menos
y sube el suelo donde el tren a ras quedaba colgado. Son cambios propios al relieve, no un levantamiento; `relieve_base.png` guarda el
suelo sin amoldar. El mismo `corredor.py` baja el suelo donde una malla gruesa subía el tren a ras contra un puente vial (`BAJO_PUENTE` en `rasante.py`), para que en las tres queden 5 m entre el riel y la calzada. Junto al tren a ras, la orilla del río se dibuja corrida hasta 7 m del eje de la vía (deducido).
Son supuestos propios el espesor del tablero (1,2 m), el largo de los andenes (130 m; tranvía 40) y las columnas cada 30 m, corridas
para que no caigan en la calzada ni en el agua. Cada sentido va por su vía de OpenStreetMap. 

**Estaciones.** `estaciones.py` pasa `_fuentes-metro/estaciones-modelo.json` a `andenes.json` y la página las arma en cajas
(`docs/escena/andenes.js`). Medido en OpenStreetMap: posición, y largo en 31 de 37 de tren y tranvía, 17 de 20 de cable y 25 de 45 de
Metroplús. Supuesto: los demás largos, forma, techo y color (no hubo fotos), ancho de los andenes (3,5 m; tranvía 2,5), ancho de las
estaciones de cable (tope de 24 m), que la línea B cruce en San Antonio 6,2 m sobre la A y que el cable baje hasta su estación. Hay isla
central solo donde entre las dos vías cabe. De Metroplús solo se dibuja la cubierta, corrida a un lado del recorrido del bus.
`escena_datos.py` quita las construcciones que eran estaciones (por centro y medidas) y `centro.mjs` rehace `centro.bin`.

Los datos derivados de OpenStreetMap se publican con ODbL: © OpenStreetMap contributors.
Los de ESA WorldCover piden este crédito: © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021)
processed by ESA WorldCover consortium. Licencia CC BY 4.0, https://doi.org/10.5281/zenodo.7254221.

## Relieve limpio, río y quebradas (`python geo/rio.py [carpeta]`)

`rio.py` escribe `docs/geo/rio.bin` (secciones del Río Medellín cada 15 m, 6 bytes: x, z en u16 sobre la caja, semiancho en
cuartos de metro, marca 1 empieza cadena y 2 canal) y `rio.json` (cifras y bocas `[x, z, rumbo, deducida]`, en metros desde la
esquina noroccidental). `escena_datos.py` lo llama solo: corre primero los edificios, que hacen falta para las quebradas, y
necesita el recorte de `_fuentes-worldcover/` (worldcover.py).

- **Relieve**: en la rejilla de origen (38 m) se resta lo que sobresale de una apertura de 650 m, solo donde WorldCover marca
  construcción y el suelo abierto no pasa de un 14 % de pendiente; si pasa de 35 m se toma como cerro y se deja. Junto al río canalizado las orillas se llevan al perfil
  suavizado del eje (hasta 10 m, desvanecido a 150 m). Es un cálculo sobre un relieve de superficie, no un levantamiento.
- **Río**: ancho `width` de OpenStreetMap (30 m; 35 en `waterway=canal`). Deducido: sin `width`, 30 m, y 12 m al sur de 6,1134
  ensanchando hasta 6,1327; canalizado donde dice `canal` y entre las latitudes 6,135 y 6,345; hondura 4 m (1,6 natural) y
  talud de 5 m en planta. El agua es plana de lado a lado y queda bajo las dos orillas.
- **Quebradas**: las de `tunnel` o `covered` no llevan agua; boca de concreto en las corridas de 30 m o más. Deducidas, contadas
  aparte: 100 m o más seguidos bajo huellas de construcciones (al menos 40 % de los puntos).
- **Construcciones**: se quitan las que tienen el centro dentro del cauce (Medellín con su ancho, Cauca con 120 m).

`calles.png` y `vias/` no pintan los túneles de más de 200 m: van por dentro del cerro.

`vias/*.bin` lo escribe `calles_pintadas.py` (registros de 12 bytes: puntas, clase con marcas, ancho y parte fina). `vias3d.py` lo
vuelve a escribir al final, porque ahí se sabe qué tramos van también en 3D y con qué planta: hay que correrlo después de
`escena_datos.py`. El ancho sale de `width` o de los carriles de OpenStreetMap, con las mismas reglas de la vía en 3D.

## De dónde salen los árboles

`verde.png` cubre toda la caja, con un punto cada 74 m; `verde_valle.png` cubre el Valle de Aburrá, con uno cada 18,5 m. Las dos
traen cuatro grados: 0 nada (agua, canchas, calles, construido), 85 pasto o arbusto, 170 árboles sueltos o urbanos y 255 bosque
cerrado. Salen de contar los cuadros de 10 m de WorldCover alrededor de cada punto y de sumar los parques y bosques de
OpenStreetMap. Al sur de la latitud 6,00 solo hay OpenStreetMap, porque el recorte de WorldCover llega hasta ahí.
`canchas.bin` trae las canchas de OpenStreetMap y la franja de pista de los dos aeropuertos (trazada a ojo sobre WorldCover) con el mismo registro de los edificios, para que ahí no nazcan árboles.

La posición de cada árbol es aproximada y sale de esa cobertura satelital de 2021: `docs/escena/siembra.js` los siembra en sitios
fijos donde el grado lo permite, y quita los que caen en un techo, una calzada, la vía del metro, una cancha o el agua. La
especie y el tamaño no son datos. Al lado de las calles pone unos pocos aunque el satélite solo vea construcción.

## Vías en 3D (`docs/geo/vias3d/`)

`python geo/vias3d.py [carpeta] [--graficas carpeta_de_capturas]` y `node --test pruebas/vias3d.test.mjs`. Usa además
`_fuentes-osm/puentes/` (puentes.json, tuneles.json, troncales.json) y `_fuentes-relieve/`.

**Ninguna altura ni peralte es dato oficial.** La rasante se calcula sobre el relieve limpio (la misma limpieza de
`relieve.png`) con un tope de pendiente por clase (troncal 8 %, enlace y primaria 10 %, secundaria 12 %, terciaria 16 %, sin
clasificar 20 %, residencial 22 %, servicio 18 %), curvas verticales, la misma cota en los empalmes, gálibo buscado de 6 m en
los cruces a desnivel y recta entre bocas en los túneles. Orden de decisión: primero menos sube y baja; donde quedaría un
relleno o corte de más de 12 m, el tope de pendiente se deja pasar hasta vez y media (solo hasta secundaria); donde el
relleno pasaría de 15 m, viaducto. Las vías `cutting` bajan 5 m (supuesto).

Peralte: según el radio y las tablas 3.4 (máximo 8 %) y 3.5 (máximo 6 %, terciarias y menores) del manual de diseño
geométrico del INVIAS (2008), copiadas en `geo/criterios-invias.json`, con velocidad supuesta (troncal 70 km/h, primaria 50,
secundaria 40, las demás 30 y 20 en servicio; enlaces 40), promediado en unos 50 m; las glorietas llevan solo bombeo. La
escena lo estira 1,75 veces, como el relieve; tablero, baranda, cuneta y defensa van en metros reales. No es un diseño.

Ancho: `width`; si no, carriles por 3,65 a 3,0 m; si no, el típico de la clase.

Entran las troncales completas; las primarias, secundarias y menores de montaña, puentes de 20 m o más y túneles. En la ciudad
(25 % o más construido) solo van en 3D las troncales, los puentes y los túneles: lo demás queda como calle
pintada. Túnel y boca solo con 5 m o más de tierra encima (o bajo otra vía); dos tubos paralelos llevan un frontal. Pilas
separadas según la altura (2 veces, entre 30 y 90 m; supuesto de dibujo), fuera de agua, calles y otras vías: donde no hay
sitio libre el vano queda largo. El metro no entra; no se ha comprobado el gálibo entre los puentes viales y su viaducto.

`indice.json`: `nx`, `nz` (24 x 24 sobre la caja), `bytes` (14), `margen` (250 m), `clases`, `berma` (metros por lado y
por clase), `talud`, `cuadros` (`"fila_columna": bytes`; la fila 0 es la del norte), `bocas`
(`[x, z, y, rumbo, ancho, largo, separación, desnivel]`, rumbo hacia adentro en grados desde el norte; los dos
últimos son de los túneles gemelos y valen 0 en los demás) y `obras`
(`[tipo, nombre, largo_m, alto_m, lat, lon]`; en puentes `alto_m` es la mayor altura sobre el suelo dibujado y en
túneles la mayor cobertura). `x` y `z` de las bocas van en metros desde la esquina noroccidental de la caja
(`x = (lon + 75,92) * 110600`, `z = (6,62 - lat) * 111200`).

Cada `fila_columna.bin` es una seguidilla de puntos de 14 bytes, en orden LE. Los puntos seguidos forman una tira; los
tramos van de un punto al siguiente.

| Byte | Tipo | Contenido |
|---|---|---|
| 0 | u16 | x: `v / 65535 * (cx + 2 * margen) - margen + columna * cx`, con `cx` = ancho de la caja / 24 |
| 2 | u16 | z: igual con la fila |
| 4 | u16 | cota de la rasante en el eje, metros sobre el mar por 16 (sin la exageración de 1,75) |
| 6 | u8 | ancho de calzada en cuartos de metro (sin berma) |
| 7 | i8 | pendiente de la media calzada izquierda, en milésimas: cuánto sube del eje hacia el borde |
| 8 | i8 | igual para la derecha |
| 9 | u8 | 1 primer punto de una tira; 2 puente; 4 túnel; 8 aquí va una pila; 16 un solo sentido; bits 5 a 7: clase |
| 10 | u8, i8 | talud izquierdo: distancia desde el borde de la berma en cuartos de metro; altura del pie respecto al borde en medios metros |
| 12 | u8, i8 | talud derecho |

Izquierda y derecha se miran en el sentido de los puntos. En metros de la escena (x al oriente, z al sur), la derecha de
un rumbo `(dx, dz)` es `(-dz, dx)`. La cota de un borde es `y + pendiente * (ancho / 2)`; la berma sigue la misma
pendiente. Altura del pie positiva es corte y negativa terraplén (1 a 1 y 1,5 a 1). Si la distancia es el tope (24 m) el
talud no alcanzó el suelo y ahí va un muro. Las banderas de puente y túnel valen para el tramo que sale del punto; en
puentes y túneles los taludes no se usan. Los cortes van contra el suelo de calidad alta (`relieve.png` completo).

`lejos.png` (lo escribe `geo/vias3d_lejos.py`, que `vias3d.py` llama al final) cubre toda la caja: rojo troncales y primarias,
verde túneles. La escena (`docs/escena/vias3d.js`) no usa los taludes guardados: los vuelve a calcular contra la malla que
esté dibujando. El suelo se amolda a la vía: donde va la calzada o un corte el relieve no se pinta (textura vista desde
arriba) y ese hueco lo llenan calzada, cuneta, taludes y muros.

## Cómo se ubica una dirección

"Carrera 70 #44-50": se busca el cruce de la Carrera 70 con la Calle 44 y se avanzan 50 m hacia el cruce siguiente
que tenga la vía (44A, 44B, 45). Si las dos vías no se cruzan en el mapa, se aproxima y se dice.
`precisionM`: 70 m (cruce exacto y placa), 210 (no se sabe hacia dónde avanzar o la placa pasa la cuadra),
270 o más (aproximado): percentil 90 de la mitad de ajuste sin los casos de sector equivocado (más de 1 km).
30 m en esquinas, sin medir. No incluye el riesgo de escoger el municipio equivocado.
Si hay varias opciones, la página debe preguntar cuál y no tomar la primera.

## Precisión medida (22-dic-2026)

Objetos de OSM con `addr:street` y `addr:housenumber` (1.293; 920 usables; 188 sin placa, 59 sin calle y 126 con
la calle mal escrita quedan fuera). El índice no usa esas etiquetas. Se ordenan por sha1 del id y se alternan:
quedan 446 para ajustar el programa y 446 para medir, sin contar las 28 de municipios de afuera (esos solo se
encuentran si se escribe el nombre del municipio). El error se toma al centro del edificio, así que incluye el
retiro desde la calle.

| Mitad de medida, 446 casos | Primera opción | Mejor de hasta 6 |
|---|---|---|
| Error mediano | 31 m | 28 m |
| Percentil 90 | 9.060 m | 182 m |
| A menos de 150 m (de 446) | 76,7 % | 84,5 % |
| A más de 1 km | 54 (12 %) | 14 (3 %) |
| No encontradas | 18 | 18 |

La mediana y el percentil 90 cuentan solo las 428 encontradas. Con el municipio escrito en la consulta: mediana 28 m,
p90 166 m, 84,3 % a menos de 150 m, 9 a más de 1 km y 23 no encontradas.

De las 54 primeras opciones a más de 1 km, 46 quedaron en otro municipio y 34 decían un margen de 70 m o menos. Por eso la
página solo da metros cuando hay una única opción con el cruce exacto (8 de 326 quedaron a más de 1 km) y siempre muestra el
sitio en el mapa para confirmarlo. Con varias opciones, la primera falla por más de 1 km en 46 de 102.

**La meta de 90 % a menos de 150 m no se cumple.** El percentil 90 de la primera opción es de kilómetros porque la
numeración se repite entre municipios y la muestra no dice cuál quiso la persona. Los edificios con dirección
están concentrados en pocos sectores, así que no representan por igual todo el valle.

## Límites conocidos

- `zonaDe().barrio` casi siempre es `null`: OpenStreetMap trae muy pocos barrios como límite.
- Los lugares (hospitales, bibliotecas, estadios) solo salen si OSM tiene el edificio con nombre.
- Límites simplificados a 10 m: cerca de un borde puede salir el municipio vecino.
- Edificios: manda el catastro (pisos por altura de piso, o 2,8 m si no la trae); donde no hay, OpenStreetMap y después Microsoft.
  `edificios/indice.json` dice cuántos de cada cuadro tienen ese dato; el resto es estimado. Un piso comercial suele ser más alto
  que 2,8 m, así que las torres de oficinas quedan bajas. Las piezas de menos de 15 m² (patios, voladizos) no se dibujan.
- Cada `.bin` trae registros de 10 bytes, ordenados por área por altura, con x y z sobre toda la caja.
