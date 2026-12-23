# Palo de Agua

Mapa 3D de la lluvia en vivo en Medellín y el Valle de Aburrá.

[English](README.en.md) | [Abrir el mapa](https://japp4102.github.io/palo-de-agua/)

Con datos públicos en vivo, esta página responde para tu dirección o tu zona del Valle de Aburrá:

- si las estaciones cercanas miden lluvia ahora, a qué hora y a qué distancia;
- cuánto ha llovido en la última hora, 24 horas, 3 y 15 días;
- qué espera el modelo en las próximas 6 horas y los próximos 3 días;
- qué recomiendan las entidades de la ciudad cuando esos datos lo ameritan.

No es un sistema oficial y no reemplaza los avisos del SIATA, el DAGRD, el IDEAM ni la UNGRD. En una emergencia, llama al 123.

[![La respuesta sobre el mapa 3D del valle](docs/captura.png)](https://japp4102.github.io/palo-de-agua/)

Primero ves el valle en 3D, con la luz de la hora, y encima la respuesta: qué pasa ahora, qué viene y qué hacer. Si el navegador no puede con el 3D, si tu conexión ahorra datos o si algo falla, queda un mapa plano con la misma información.

La página es HTML, CSS y JavaScript sin dependencias. Un recolector en Node guarda cada 15 minutos lo que la página no puede pedir en vivo.

## De dónde sale cada dato

| Dato | Fuente | Tipo |
|---|---|---|
| Lluvia, temperatura y humedad de ahora | Estaciones meteorológicas del SIATA | Medido |
| Lluvia de 1 hora a 15 días | Open-Meteo, 15 puntos fijos que caen en 12 celdas del modelo | Estimado por modelo |
| Próximas horas y próximos 3 días | Open-Meteo | Pronóstico |
| Lluvia de ayer en 4 estaciones | IDEAM, por datos.gov.co | Medido, llega con casi un día de retraso |
| Nubes | Satélite GOES-19 de NOAA, en imágenes de NASA GIBS | Observado, con 30 a 80 minutos de atraso en lo que hemos visto |
| Rayos | Sensor GLM de GOES-19, leído por el recolector. Apagado por ahora | Observado, con varios kilómetros de margen |
| Calles, ríos, parques y límites | OpenStreetMap | Mapa |
| Edificios | Catastros municipales, OpenStreetMap y Microsoft | Mapa. La altura sale de los pisos registrados o es estimada |
| Metro, tranvía, cables y buses | Horario de 2025 en los datos abiertos del Metro de Medellín | Programado. No es la posición real |
| Bosques, árboles y pasto | ESA WorldCover 2021 y OpenStreetMap | Cobertura satelital de 2021. La posición de cada árbol es aproximada |
| Relieve | Terrain Tiles | Mapa |

Los rayos están apagados en esta versión: el mapa no los muestra y la leyenda lo dice. Se encienden con la variable `RAYOS` del repositorio en `si`.

Un dato medido cuenta como actual hasta los 30 minutos. Después se marca como viejo, con su hora, y sale de las cuentas. El pronóstico dice a qué hora se leyó, se marca como viejo pasada 1 hora y se quita a las 2.

Si la lista de estaciones del SIATA no responde, la página arranca con una copia que viaja con ella (`docs/estaciones.json`, solo nombres y ubicación). La actualiza `node recolector/copiar_lista.mjs`.

Cuando eliges un punto, la página pide primero las estaciones a menos de 6 km. El mapa 3D lee después las demás; en el mapa plano se leen cuando abres el valle. Cada una se pide como mucho cada 5 minutos, y nada se pide con la pestaña oculta.

## Qué es real en el mapa 3D

- El azul lleno es lluvia medida y llega hasta 3 km de su estación. Las rayas son lluvia estimada por el modelo. Donde una estación cercana mide cero, manda la medición y no se dibuja el modelo. Sin ninguna de las dos no se dibuja lluvia.
- La barra de horas ofrece solo las que trae el modelo, hasta 6 atrás y 12 adelante, y las rotula como modelo. En esas horas no hay nubes ni rayos.
- Una imagen de nubes de más de 90 minutos no se usa. Una nube baja y tibia no aparece, un velo alto y delgado sale más bajo de lo que está, y una nube no siempre es lluvia. Los umbrales los elegimos nosotros y no están validados contra mediciones.
- El sol, la luna y su fase salen de la hora. El disco de la luna está unas 7 veces más grande de lo que se ve y el relieve está estirado 1,75 veces. Las estrellas, los colores y el movimiento de las nubes son ilustrativos.
- Las vías principales y las de montaña se dibujan en 3D con puentes, túneles, cortes, rellenos y peralte. La altura, el peralte y los taludes son calculados a partir del relieve y de OpenStreetMap, con criterios del manual de diseño geométrico del INVIAS (2008): no son medidas, ni un diseño, ni datos oficiales, y un corte o un puente del mapa puede no existir así en la calle. El peralte se dibuja estirado 1,75 veces, como el relieve. En la ciudad, fuera de las troncales, los puentes y los túneles, queda la calle pintada.
- El Río Medellín se dibuja de cerca con el ancho que trae OpenStreetMap (30 a 35 metros) y, donde no hay dato, con un ancho deducido. Que vaya canalizado entre La Estrella y Bello, la forma de los taludes y la hondura del canal son deducidos, y el agua muestra hacia dónde corre, no su nivel. Las quebradas que van bajo tierra según OpenStreetMap no llevan agua en la superficie; unas pocas que cruzan bajo manzanas construidas sin esa marca también se tratan como tapadas (deducido). El relieve se limpió de bultos que eran edificios: es un cálculo, no un levantamiento del terreno.
- De los 871.669 edificios, 522.090 tienen la altura calculada con los pisos del catastro o con el dato de OpenStreetMap: son pisos por la altura de cada piso, no una medición. La de los demás es estimada. De lejos se dibujan solo los de mayor volumen (45.000 en la calidad alta); al acercarte aparecen los demás, hasta donde alcance tu equipo.
- Dónde hay bosque, árboles sueltos o pasto sale de la cobertura satelital de 2021 (ESA WorldCover, cuadros de 10 metros) y de los parques y bosques de OpenStreetMap. La posición de cada árbol es aproximada: el mapa no es un inventario. La especie, el tamaño y las flores son ilustrativos, y unos pocos árboles al lado de las calles los pone el dibujo donde el satélite solo ve construcción. Ninguno nace sobre un techo, una calzada, la vía del metro, una cancha o el agua que el mapa conoce.
- El color, el tipo de techo y los balcones son ilustrativos. El ancho de las calles es aproximado, según el tipo de vía, y solo están las que tienen nombre.
- El agua se mueve hacia donde corre el río. No muestra nivel, caudal ni velocidad.
- Las estaciones usan la posición y el largo medidos en OpenStreetMap donde estaban; el resto es supuesto. Su forma, techo y color son genéricos, sin fotos para compararlos.
- La altura de los viaductos y las vías del Metro es un cálculo propio sobre el relieve, no un diseño ni un dato del Metro. Las columnas y los andenes también son dibujados. El tranvía va pegado a la calle: el suelo se ajustó en su corredor y junto al tren a ras, y la orilla del río se corrió donde caía bajo la vía.
- Los vehículos del Metro siguen el horario de 2025, el último publicado, y de lejos se dibujan más grandes. Ese archivo cuenta 3 segundos por parada, así que ajustamos el tiempo de recorrido; en las horas que comparamos con el sitio del Metro la diferencia llegó a 3,5 minutos. No están los horarios especiales. El Cable Arví suele cerrar los martes por mantenimiento y el archivo no lo marca: esos días, si no son festivos, no mostramos sus cabinas ni sus salidas. Los modelos son propios, sin logos.
- "Ver una tormenta simulada" muestra datos inventados, con su rótulo fijo y sin los datos reales al lado.

## Lo que probamos y no salió

Quisimos decir "llega en tantos minutos". Lo medimos con 11 estaciones del IDEAM: ajuste con noviembre de 2026 y prueba del 1 al 20 de diciembre, con 83 comienzos de lluvia.

- El mejor método avisó con 30 minutos en 36 de los 83 comienzos (43 %; entre 22 y 60 % según los días que se tomen). El 72 % de sus avisos no se cumplió (CSI 0,21, contado por momentos de 10 minutos).
- La muestra es pequeña: 18 días de diciembre y 4 estaciones. De los 83 comienzos, 51 sumaron menos de 1 mm en la primera hora y 11 llegaron a 10 mm/h.
- En minutos empató con decir siempre "25 minutos".
- La dirección de las nubes acertó el 39 % de las veces. Al azar sería cerca del 33 %.

Con un pluviómetro mojado a 15 km o menos, en la hora siguiente llovió en el punto el 19 % de las veces (162 de 841; entre 9 y 31 % según los días), contra el 4 % sin él. Ninguna pareja de estaciones del estudio está a menos de 7,4 km. Por eso la página dice dónde llueve y no promete minutos ni dirección.

## Las señales

| Señal | Regla | De dónde sale |
|---|---|---|
| Intensidad de ahora | Atención desde 10 mm/h, alta desde 50 | [OMM, guía n.º 8](https://old.wmo.int/extranet/pages/prog/www/IMOP/publications/CIMO-Guide/Prelim_2018_ed/8_I_14_en_MR_clean.pdf) |
| Lluvia medida de 3 y 15 días | Atención sobre la curva o desde 70 mm en 15 días, alta desde 150 | [Aristizábal y otros, 2010](https://dialnet.unirioja.es/descarga/articulo/3274762.pdf) |

En el estudio, el 25 % de los eventos ocurrió con poca lluvia acumulada, el 20 % entre 70 y 150 mm en 15 días y el 55 % por encima de 150. Por eso "sin señal" no quiere decir que no pueda pasar.

La segunda pide tener medida al menos la mitad del tiempo. Hoy no se calcula, porque el proyecto no guarda lecturas del SIATA. El modelo nunca enciende una señal: su lluvia se compara con el estudio y se rotula como estimada.

Las reglas están en `docs/nucleo.js`, el mismo archivo que usan la página, el recolector y las pruebas.

## Cómo correrlo

Hace falta Node 22 o superior, sin instalar paquetes:

```
node pruebas/servidor.mjs
```

Abre `http://127.0.0.1:8123/`. Con doble clic en el archivo no funciona, porque el navegador no carga módulos desde el disco.

Para ver la página con otro clima hay escenarios inventados, por ejemplo `http://127.0.0.1:8123/?prueba=lluvia`. La lista está en `pruebas/escenarios.mjs`. Ese parámetro solo existe en el servidor local.

El recolector se corre así:

```
node recolector/recolectar.mjs --salida salida
```

La dirección de la página guarda el idioma, el tema, el periodo y el orden de la tabla: `?idioma=en&tema=oscuro&periodo=d15`. Con `mapa=plano` o `mapa=3d` se escoge el mapa. El punto que miras solo entra si tocas Compartir, después del signo `#`, que el navegador no manda al servidor.

## Cómo reutilizar los datos

El botón Descargar CSV entrega las estaciones con su última lectura, la hora y el estado.

El recolector publica un resumen en la rama `datos`, que aparece después de su primera corrida:

```
https://raw.githubusercontent.com/japp4102/palo-de-agua/datos/reciente.json
```

```js
const r = await fetch('https://raw.githubusercontent.com/japp4102/palo-de-agua/datos/reciente.json');
const { generado, puntos } = await r.json();
const modelo = puntos.filter((p) => p.fuente === 'modelo');
console.table(modelo.map((p) => ({ lugar: p.nombre, mm_3_dias: p.acum.d3.mm })));
```

| Campo | Qué trae |
|---|---|
| `generado`, `generadoMs` | Cuándo corrió el recolector. Revísalo antes de usar lo demás |
| `reglas` | Versión de las reglas de señales |
| `fuentes.modelo.leidoMs` | Cuándo contestó el modelo por última vez. Si falla, el archivo sigue saliendo con datos de antes: mira esta hora y no solo `generadoMs` |
| `fuentes.ideam.ayer` | Lluvia medida ayer: `dia`, `nombre`, `lat`, `lon`, `mm`, `n` (registros de 144) y `calidad`: `firme`, `parcial` si faltan registros o `dudoso` si pasa de 100 mm sin respaldo en otra estación |
| `fuentes.rayos` | Solo aparece con los rayos encendidos. Sin él no hay `rayos.json` y la página no lo pide |
| `puntos[].fuente` | `modelo` si es estimado, `medida` si viene de una estación |
| `puntos[].acum` | Milímetros en `h1`, `h6`, `h24`, `d3`, `d7` y `d15`, cada uno con `cobertura` de 0 a 1 y `hastaMs`, la hora hasta la que va |
| `puntos[].pron` | Próximas horas, hasta 12: `hora` de Colombia, `mm` y `temp` |
| `puntos[].celda` | Centro de la celda del modelo. Los puntos con la misma celda tienen la misma lluvia |
| `puntos[].senal` | `nivel`, y `incompleta` cuando falta información para una de las reglas |

`rayos.json`, en la misma rama, trae los rayos de la última hora en la región: `rayos` es una lista de `[longitud, latitud, segundos, energía relativa]`. Solo se puede decir que no hubo rayos si `cobertura_completa` es `true` y `generado` es reciente. `rayos_estado.json` le sirve al recolector para bajar solo lo nuevo.

`estado.json` dice si cada fuente respondió en la última corrida.

Si los usas, conserva la palabra "estimado" en lo que viene del modelo y cita las fuentes con sus licencias. Para leer el SIATA directamente, consulta sus condiciones con ellos.

## Límites

- Que ninguna estación mida lluvia no quiere decir que no llueva en tu cuadra. Un aguacero puede caber entre dos estaciones.
- No todas las estaciones transmiten. La página lee los 56 equipos del valle que publican datos meteorológicos, repartidos en 46 sitios. El 22 de diciembre de 2026 a la 1:10 a. m. transmitían 41 sitios y 36 traían dato de lluvia. La cuenta del momento sale en la vista del valle.
- Los 4 pluviómetros de deprimidos no transmitían ese día. Tampoco hay una fuente abierta en vivo de cierres, tráfico o nivel de quebradas, y la página lo dice.
- La lluvia por hora sale de multiplicar por 6 la de los últimos 10 minutos. El SIATA no documenta ese campo: su significado se dedujo del nombre.
- El modelo tiene una malla de 9 a 13 km. En un valle angosto puede no ver un aguacero local, o ponerlo en el lugar equivocado. El 19 de diciembre de 2026 el IDEAM midió 56,6 mm en Olaya Herrera y el modelo daba 2,8 mm en su punto de Medellín.
- La curva de 3 y 15 días es para todo Antioquia, con eventos de 1929 a 1999. Se copió de la tabla del artículo y falta cotejarla con la figura original. No predice deslizamientos.
- Sin municipio escrito, la búsqueda solo cubre los diez del Área Metropolitana del Valle de Aburrá. Con el nombre al final también busca en 18 cercanos, entre ellos Rionegro, Guarne, La Ceja, Amagá y Santa Fe de Antioquia. Allá hay menos calles registradas y casi no hay estaciones: la respuesta sale del modelo, en el centro del municipio. La búsqueda se midió con 446 direcciones de OpenStreetMap que no se usaron para armarla. La primera opción quedó a menos de 150 m en el 76,7 % y la mejor de hasta seis, en el 84,5 %. El error mediano fue de 31 m y 18 direcciones no aparecieron. La primera opción quedó a más de 1 km en 54 (12 %), en 46 de ellas en otro municipio, y en 14 ninguna opción quedó a menos de 1 km. Con el municipio escrito, los errores de más de 1 km bajaron a 9 (2 %). Por eso la página muestra el sitio en el mapa y pregunta si es ahí, y solo da el margen en metros cuando hay una única opción con el cruce exacto. La muestra no representa por igual todo el valle.
- No están todos los barrios. Cada comuna es un punto de referencia, no su centro exacto. Los puntos de varios barrios salen del listado de pluviómetros del SIATA.
- El mapa plano muestra estaciones y nombres, sin río, vías ni límites.
- El mapa 3D se probó en Chrome de escritorio y con un celular emulado. Falta probarlo en celulares reales, en Safari y en Firefox.
- El radio de 3 km que define "cerca" y los 15 km para la lluvia de alrededor y los rayos son decisiones de este proyecto.

## Privacidad

Tu dirección se busca en tu dispositivo. Ni ella ni tus coordenadas se envían o se guardan en un servidor. Lo que sí se puede notar es la zona: la página le pide al SIATA primero las estaciones cercanas al punto, a Open-Meteo el más cercano de los 15 puntos fijos (o el centro del municipio cercano) y a este mismo sitio, en GitHub Pages, los edificios de la zona que miras. Quien opera esos servicios puede deducir por dónde miras. El punto exacto llega a Google Maps si abres la ruta. La página no usa cookies ni mide visitas.

## Pruebas

```
npm run pruebas
```

Usan datos inventados, salvo una muestra de Open-Meteo, un recorte del sensor de rayos, una imagen del satélite y las direcciones de OpenStreetMap: huecos, valores imposibles, fuentes caídas, respuestas dañadas y 20 días simulados. `pruebas/diseno.mjs` revisa además el contraste en los dos temas, la escala de textos y las palabras que la página no puede usar. `docs/fundamentos.html` muestra las paletas, los roles en claro y oscuro, los textos y los estados.

## Cómo publicar tu copia

1. Sube el repositorio a GitHub con la rama `main`. Si usas otro usuario u otro nombre, cambia la dirección de `reciente.json` en `docs/app.js`, la de `rayos.json` en `docs/portada.js` y las direcciones de `docs/index.html`.
2. En Settings, Actions, General, deja permitidas las acciones. El permiso de escritura ya viene pedido en `recolector.yml`, solo para el trabajo que publica.
3. En Actions, abre `recolector` y toca Run workflow. Esa primera corrida crea la rama `datos`. Después corre solo cada 15 minutos.
4. En Settings, Pages, elige Deploy from a branch, rama `main`, carpeta `/docs`.
5. En Settings, Rules, protege `main`: pide pull request y bloquea el push forzado, sin excepciones para las acciones. No protejas `datos`, porque el recolector la reemplaza en cada corrida.
6. Deja sin crear la variable `SIATA_GUARDAR`. Solo se pone en `si` con autorización escrita del SIATA.

GitHub apaga las tareas programadas de un repositorio público que lleva 60 días sin actividad. Si pasa, se vuelven a prender desde Actions.

## Fuentes y licencias

- [SIATA](https://siata.gov.co/), del Área Metropolitana del Valle de Aburrá. Su [repositorio de datos](https://datos.siata.gov.co) publicó un borrador de términos y condiciones ([doi:10.83041/1CJGDM](https://doi.org/10.83041/1CJGDM), abril de 2026) con la licencia todavía sin definir. Ese borrador no menciona los archivos en vivo que usa esta página. Los mm/h, las distancias y las señales los calcula este proyecto, no el SIATA. La página lee sus estaciones en vivo desde tu navegador y el proyecto no guarda copias de sus lecturas. Guardarlas queda apagado hasta tener su autorización escrita.
- [Weather data by Open-Meteo.com](https://open-meteo.com/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.es).
- [IDEAM, datos.gov.co](https://www.datos.gov.co/d/s54a-sgyg), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.es). Lo derivado de estos datos conserva esa licencia.
- [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [ODbL](https://opendatacommons.org/licenses/odbl/). Lo de `docs/geo`, menos el relieve, las texturas y las horas del Metro, es una base derivada de OpenStreetMap y se publica con la misma licencia. Cómo se armó está en [geo/README.md](geo/README.md).
- Edificios: construcciones de los catastros de Medellín, Envigado, Itagüí, Sabaneta, La Estrella, Caldas, Girardota y Barbosa, publicadas por el [portal del Área Metropolitana](https://portalidem.metropol.gov.co/) con [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.es). Se usaron solo la forma y los pisos, simplificados a cajas. Donde no hay catastro: OpenStreetMap y [Microsoft Building Footprints](https://github.com/microsoft/GlobalMLBuildingFootprints), ODbL.
- Metro: horario GTFS 2025 del [portal de datos abiertos del Metro de Medellín](https://datosabiertos-metrodemedellin.opendata.arcgis.com/). Su ficha no declara licencia. Este proyecto no es del Metro ni tiene su aval.
- Texturas de teja, ladrillo, asfalto y pasto: [Poly Haven](https://polyhaven.com/), CC0.
- Árboles y zonas verdes: © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium. [ESA WorldCover 10 m 2021 v200](https://doi.org/10.5281/zenodo.7254221) (Zanaga et al., 2022), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.es). Se recortó, se resumió en cuatro grados de verde y se combinó con OpenStreetMap; el resultado, `docs/geo/verde.png` y `docs/geo/verde_valle.png`, se publica con ODbL.
- Relieve: [Terrain Tiles](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). Global ETOPO1 terrain data U.S. National Oceanic and Atmospheric Administration. United States 3DEP (formerly NED) and global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey.
- Nubes: imágenes de [NASA GIBS](https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api), del satélite NOAA GOES-19. Rayos: sensor GLM de NOAA GOES-19, del [archivo público de NOAA](https://registry.opendata.aws/noaa-goes/).
- Letra [Geist](https://github.com/vercel/geist-font), con licencia OFL, e íconos [Phosphor](https://phosphoricons.com/), con licencia MIT.

El código tiene licencia MIT. Los datos conservan la de cada fuente.

Autor: [John Alejandro Pérez Pérez](https://linkedin.com/in/japp4102).
