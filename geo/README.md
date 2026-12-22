# Geografía: programas que generan docs/geo

Fuentes (no van en el repositorio): `_fuentes-osm/` (calles.json, limites.json, edificios-*.json, bajados de la API
Overpass el 22-dic-2026; `descarga.log` guarda la dirección del servicio pero no la consulta), con sus carpetas `agua/`,
`metro/` y `occidente/`; `_fuentes-catastro/` (forma y pisos, portalidem.metropol.gov.co, CC BY 4.0); `_fuentes-microsoft/`
(huellas, ODbL); `_fuentes-metro/gtfs-2025.zip` (datos abiertos del Metro) y `_fuentes-relieve/` (Terrain Tiles). Por defecto se buscan en la carpeta que contiene al repositorio.

```
python geo/escena_datos.py [carpeta]   # relieve.png, calles.png, vias/, edificios/  (numpy, scipy y Pillow; unos 3 minutos)
python geo/metro_datos.py [carpeta]    # metro.json: líneas, estaciones y salidas programadas
python geo/adornos.py [carpeta]       # verde.png y texturas.jpg
python geo/relieve_ligero.py           # relieve_ligero.png y calles_ligera.png, para la primera imagen
node geo/centro.mjs                    # edificios/centro.bin, los de mayor volumen, a partir de los cuadros
node geo/indice.mjs [carpeta]          # calles.idx.json y limites.json
node geo/muestra.mjs [carpeta]         # geo/muestra.json (direcciones de OSM para medir)
node geo/evaluar.mjs medida            # error de la búsqueda (ajuste | medida, --fallos)
node --test pruebas/direcciones.test.mjs
```

`metro_datos.py` ajusta los buses (Metroplús 1 y 2 y línea O) a las calles de OpenStreetMap, y donde no hay calle dibujada conserva el trazo del
GTFS y la escena pinta debajo una calzada angosta. Lo que se ve del Metro sigue siendo el horario programado, no la posición en vivo.

Los datos derivados de OpenStreetMap se publican con ODbL: © OpenStreetMap contributors.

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
