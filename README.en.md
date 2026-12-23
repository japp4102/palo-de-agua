# Palo de Agua

Live 3D rain map of Medellín and the Aburrá Valley. In Colombia, a "palo de agua" is a heavy downpour.

[Español](README.md) | [Open the map](https://japp4102.github.io/palo-de-agua/?idioma=en)

Using live public data, this page answers for your address or area in the Aburrá Valley:

- whether nearby stations measure rain now, at what time and how far away;
- how much it has rained in the last hour, 24 hours, 3 and 15 days;
- what the model expects for the next 6 hours and the next 3 days;
- what the city's agencies recommend when that data calls for it.

It is not an official system and does not replace notices from SIATA, DAGRD, IDEAM or UNGRD. In an emergency in Colombia, call 123.

[![The answer over the 3D map of the valley](docs/captura.png)](https://japp4102.github.io/palo-de-agua/?idioma=en)

You first see the valley in 3D, lit for the time of day, with the answer on top: what is happening now, what is next and what to do. If the browser cannot handle 3D, if your connection is saving data or if something fails, a flat map stays with the same information.

The page is HTML, CSS and JavaScript with no dependencies. A Node collector saves, every 15 minutes, what the page cannot request live.

## Where each figure comes from

| Data | Source | Type |
|---|---|---|
| Current rain, temperature and humidity | SIATA weather stations | Measured |
| Rain from 1 hour to 15 days | Open-Meteo, 15 fixed points that fall in 12 model cells | Model estimate |
| Next hours and next 3 days | Open-Meteo | Forecast |
| Yesterday's rain at 4 stations | IDEAM, through datos.gov.co | Measured, arrives almost a day late |
| Clouds | NOAA GOES-19 satellite, in NASA GIBS images | Observed, 30 to 80 minutes late in what we have seen |
| Lightning | GLM sensor on GOES-19, read by the collector. Off for now | Observed, within several kilometres |
| Streets, rivers, parks and boundaries | OpenStreetMap | Map |
| Buildings | Municipal land registries, OpenStreetMap and Microsoft | Map. Height comes from registered floors or is estimated |
| Metro, tram, cable cars and buses | 2025 timetable in Metro de Medellín's open data | Scheduled. Not the real position |
| Forest, trees and grass | ESA WorldCover 2021 and OpenStreetMap | 2021 satellite land cover. The position of each tree is approximate |
| Relief | Terrain Tiles | Map |

Lightning is off in this version: the map does not show it and the legend says so. Set the repository variable `RAYOS` to `si` to turn it on.

A measured reading counts as current for 30 minutes. After that it is marked as old, with its time, and left out of every count. The forecast says when it was read, is marked as old after 1 hour and removed after 2.

If SIATA's station list does not respond, the page starts with a copy that ships with it (`docs/estaciones.json`, names and locations only). `node recolector/copiar_lista.mjs` updates it.

When you pick a point, the page requests the stations within 6 km first. The 3D map then reads the rest; on the flat map they are read when you open the valley. Each one is requested at most every 5 minutes, and nothing is requested while the tab is hidden.

## What is real on the 3D map

- Solid blue is measured rain and reaches up to 3 km from its station. Stripes are rain estimated by the model. Where a nearby station measures zero, the measurement wins and the model is not drawn. With neither, no rain is drawn.
- The time bar only offers hours the model provides, up to 6 back and 12 ahead, labelled as model. Those hours show no clouds or lightning.
- A cloud image older than 90 minutes is not used. A low, warm cloud does not show up, a thin high veil appears lower than it is, and a cloud does not always mean rain. We chose the thresholds ourselves and have not validated them against measurements.
- The sun, the moon and its phase come from the time. The moon's disc is about 7 times larger than it looks and the relief is stretched 1.75 times. Stars, colours and cloud movement are illustrative.
- Main and mountain roads are drawn in 3D with bridges, tunnels, cuttings, embankments and banking. Heights, banking and slopes are calculated from the relief and OpenStreetMap, using criteria from the INVIAS geometric design manual (2008): they are not measurements, a design or official figures, and a cutting or bridge on the map may not look like that on the ground. Banking is drawn stretched 1.75 times, like the relief. In the city, apart from trunk roads, bridges and tunnels, the painted street remains.
- Of the 871,669 buildings, 522,090 have a height worked out from the land registry's floors or from OpenStreetMap: floors times floor height, not a measurement. The rest are estimated. From far away only the largest by volume are drawn (45,000 at high quality); the others appear as you zoom in, as far as your device allows.
- Where there is forest, scattered trees or grass comes from 2021 satellite land cover (ESA WorldCover, 10-metre squares) and from the parks and woods in OpenStreetMap. The position of each tree is approximate: the map is not an inventory. Species, size and flowers are illustrative, and a few trees beside the streets are added by the drawing where the satellite only sees buildings. None grows on a roof, a roadway, the metro track, a sports pitch or water that the map knows about.
- Up close, the Medellín River is drawn with the width given by OpenStreetMap (30 to 35 metres) and, where there is none, with an inferred width. That it runs in a channel between La Estrella and Bello, the shape of its slopes and its depth are inferred, and the water shows which way it flows, not its level. Streams that OpenStreetMap marks as underground carry no surface water; a few that cross built-up blocks without that mark are also treated as covered (inferred). The terrain was cleaned of bumps that were really buildings: it is a calculation, not a ground survey.
- Colours, roof types and balconies are illustrative. Street widths are approximate, by road type, and only named streets are there.
- The water moves the way the river runs. It does not show level, flow or speed.
- Stations use the position and length measured in OpenStreetMap where it had them; the rest is assumed. Their shape, roof and colour are generic, with no photos to compare them with.
- The height of the Metro viaducts and tracks is our own calculation over the relief, not a design or Metro data. Columns and platforms are drawn too. The tram runs at street level: the ground was adjusted along its corridor and beside the surface metro track, and the river bank was moved where it fell under the track.
- Metro vehicles follow the 2025 timetable, the latest published, and are drawn larger from afar. That file counts 3 seconds per stop, so we adjusted travel times; at the times we compared with the Metro's site the difference reached 3.5 minutes. Special timetables are missing. The Arví cable car is usually closed on Tuesdays for maintenance and the file does not mark it: on those days, unless they are public holidays, we show no cabins or departures for it. The models are our own, with no logos.
- "See a simulated storm" shows made-up data, with a fixed label and no real data next to it.

## What we tried and did not work

We wanted to say "it gets here in so many minutes". We measured it with 11 IDEAM stations, fitting on November 2026 and testing from 1 to 20 December, with 83 rain onsets.

- The best method gave 30 minutes of notice in 36 of the 83 onsets (43%; between 22 and 60% depending on the days taken). 72% of its warnings did not come true (CSI 0.21, counted over 10-minute moments).
- The sample is small: 18 days in December and 4 stations. Of the 83 onsets, 51 added up to less than 1 mm in the first hour and 11 reached 10 mm/h.
- On minutes it tied with always saying "25 minutes".
- Cloud direction was right 39% of the time. Chance would be about 33%.

With a wet rain gauge within 15 km, it rained at the point in the next hour 19% of the time (162 of 841; between 9 and 31% depending on the days), against 4% without one. No two stations in the study are closer than 7.4 km. So the page says where it is raining and promises no minutes or direction.

## The signals

| Signal | Rule | Source |
|---|---|---|
| Intensity now | Attention from 10 mm/h, high from 50 | [WMO guide no. 8](https://old.wmo.int/extranet/pages/prog/www/IMOP/publications/CIMO-Guide/Prelim_2018_ed/8_I_14_en_MR_clean.pdf) |
| Measured rain over 3 and 15 days | Attention above the curve or from 70 mm in 15 days, high from 150 | [Aristizábal et al., 2010](https://dialnet.unirioja.es/descarga/articulo/3274762.pdf) (in Spanish) |

In the study, 25% of the events happened with little accumulated rain, 20% between 70 and 150 mm in 15 days and 55% above 150. So "no signal" does not mean it cannot happen.

The second one needs at least half of the period measured. Today it is not worked out, because the project does not store SIATA readings. The model never triggers a signal: its rain is compared with the study and labelled as an estimate.

The rules are in `docs/nucleo.js`, the same file used by the page, the collector and the tests.

## How to run it

You need Node 22 or later, with no packages to install:

```
node pruebas/servidor.mjs
```

Open `http://127.0.0.1:8123/`. Double-clicking the file does not work, because browsers do not load modules from disk.

To see the page under other weather there are made-up scenarios, for example `http://127.0.0.1:8123/?prueba=lluvia`. The list is in `pruebas/escenarios.mjs`. That parameter only exists on the local server.

To run the collector:

```
node recolector/recolectar.mjs --salida salida
```

The page address keeps the language, theme, period and table order: `?idioma=en&tema=oscuro&periodo=d15`. Use `mapa=plano` (flat) or `mapa=3d` to choose the map. The point you are checking is added only if you tap Share, after the `#` sign, which browsers do not send to the server.

## Reusing the data

The Download CSV button gives you the stations with their latest reading, its time and its status. Column names are in Spanish.

The collector publishes a summary in the `datos` branch, which appears after its first run:

```
https://raw.githubusercontent.com/japp4102/palo-de-agua/datos/reciente.json
```

```js
const r = await fetch('https://raw.githubusercontent.com/japp4102/palo-de-agua/datos/reciente.json');
const { generado, puntos } = await r.json();
const model = puntos.filter((p) => p.fuente === 'modelo');
console.table(model.map((p) => ({ place: p.nombre, mm_3_days: p.acum.d3.mm })));
```

| Field | Contents |
|---|---|
| `generado`, `generadoMs` | When the collector ran. Check it before using the rest |
| `reglas` | Version of the signal rules |
| `fuentes.modelo.leidoMs` | When the model last answered. If it fails, the file still comes out with earlier data: check this time and not only `generadoMs` |
| `fuentes.ideam.ayer` | Rain measured yesterday: `dia` (day), `nombre` (name), `lat`, `lon`, `mm`, `n` (records out of 144) and `calidad` (quality): `firme` (solid), `parcial` if records are missing or `dudoso` (doubtful) if it is over 100 mm with no other station backing it |
| `fuentes.rayos` | Only there when lightning is on. Without it there is no `rayos.json` and the page does not request it |
| `puntos[].fuente` | `modelo` if estimated, `medida` if it comes from a station |
| `puntos[].acum` | Millimetres in `h1`, `h6`, `h24`, `d3`, `d7` and `d15`, each with a `cobertura` (coverage) from 0 to 1 and `hastaMs`, the time it runs up to |
| `puntos[].pron` | Next hours, up to 12: `hora` in Colombian time, `mm` and `temp` |
| `puntos[].celda` | Centre of the model cell. Points in the same cell have the same rain |
| `puntos[].senal` | `nivel` (level), and `incompleta` when one of the rules lacks information |

`rayos.json`, in the same branch, holds the lightning of the last hour in the region: `rayos` is a list of `[longitude, latitude, seconds, relative energy]`. You can only say there was no lightning if `cobertura_completa` is `true` and `generado` is recent. `rayos_estado.json` lets the collector download only what is new.

`estado.json` says whether each source responded in the latest run.

If you use them, keep the word "estimate" on anything that comes from the model and credit the sources with their licences. To read SIATA directly, ask them about their terms.

## Limits

- No rain at the stations does not mean it is not raining on your block. A downpour can fit between two stations.
- Not every station transmits. The page reads the 56 devices in the valley that publish weather data, spread over 46 sites. At 1:10 a.m. on 22 December 2026, 41 sites were transmitting and 36 carried a rain reading. The valley view shows the current count.
- The 4 underpass rain gauges were not transmitting that day. There is also no open live source for closures, traffic or stream levels, and the page says so.
- Hourly rain is the rain of the last 10 minutes times 6. SIATA does not document that field: its meaning was inferred from the name.
- The model works on a 9 to 13 km grid. In a narrow valley it can miss a local downpour or put it in the wrong place. On 19 December 2026 IDEAM measured 56.6 mm at Olaya Herrera and the model gave 2.8 mm at its Medellín point.
- The 3 and 15 day curve is for all of Antioquia, with events from 1929 to 1999. It was copied from the paper's table and still has to be checked against the original figure. It does not predict landslides.
- With no municipality written, address search only covers the ten of the Aburrá Valley metropolitan area. With the name at the end it also searches 18 nearby towns, among them Rionegro, Guarne, La Ceja, Amagá and Santa Fe de Antioquia. Fewer streets are mapped there and there are almost no stations: the answer comes from the model, at the town centre. The search was measured with 446 OpenStreetMap addresses that were not used to build it. The first option was within 150 m in 76.7% of cases, and the best of up to six in 84.5%. The median error was 31 m and 18 addresses were not found. The first option was more than 1 km away in 54 (12%), 46 of them in another municipality, and in 14 no option was within 1 km. With the municipality written, errors of more than 1 km dropped to 9 (2%). So the page shows the place on the map and asks if that is it, and it only gives a margin in metres when there is a single option with the exact crossing. The sample does not represent the whole valley evenly.
- Not every neighbourhood is there. Each district is a reference point, not its exact centre. The points of several neighbourhoods come from SIATA's rain gauge list.
- The flat map shows stations and names, with no river, roads or boundaries.
- The 3D map was tested in desktop Chrome and on an emulated phone. It still has to be tested on real phones, Safari and Firefox.
- The 3 km radius that defines "near" and the 15 km used for surrounding rain and lightning are this project's own choices.

## Privacy

Your address is looked up on your device. Neither it nor your coordinates are sent to or stored on any server. What can show is the area: the page asks SIATA first for the stations near the point, Open-Meteo for the closest of the 15 fixed points (or the centre of the nearby town), and this same site, on GitHub Pages, for the buildings of the area you look at. Whoever runs those services can infer roughly where you are looking. The exact point reaches Google Maps if you open the route. The page uses no cookies and does not track visits.

## Tests

```
npm run pruebas
```

They use made-up data, except for one Open-Meteo sample, a clip from the lightning sensor, one satellite image and the OpenStreetMap addresses: gaps, impossible values, failed sources, damaged responses and 20 simulated days. `pruebas/diseno.mjs` also checks contrast in both themes, the text scale and the words the page cannot use. `docs/fundamentos.html` shows the palettes, the roles in light and dark, the text styles and the states.

## Publishing your own copy

1. Push the repository to GitHub on the `main` branch. If you use another account or name, change the `reciente.json` address in `docs/app.js`, the `rayos.json` one in `docs/portada.js` and the addresses in `docs/index.html`.
2. In Settings, Actions, General, allow actions. Write permission is already requested in `recolector.yml`, only for the job that publishes.
3. In Actions, open `recolector` and click Run workflow. That first run creates the `datos` branch. After that it runs on its own every 15 minutes.
4. In Settings, Pages, choose Deploy from a branch, `main`, `/docs`.
5. In Settings, Rules, protect `main`: require a pull request and block force pushes, with no exception for actions. Leave `datos` unprotected, because the collector replaces it on every run.
6. Do not create the `SIATA_GUARDAR` variable. It is only set to `si` with SIATA's written authorisation.

GitHub turns off scheduled workflows in a public repository after 60 days without activity. They can be turned back on from Actions.

## Sources and licences

- [SIATA](https://siata.gov.co/), from the Aburrá Valley Metropolitan Area. Its [data repository](https://datos.siata.gov.co) published draft terms and conditions ([doi:10.83041/1CJGDM](https://doi.org/10.83041/1CJGDM), April 2026) with the licence still undefined. That draft does not mention the live files this page uses. The mm/h, distances and signals are worked out by this project, not by SIATA. The page reads its stations live from your browser and the project keeps no copies of its readings. Storing them stays off until they authorise it in writing.
- [Weather data by Open-Meteo.com](https://open-meteo.com/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- [IDEAM, datos.gov.co](https://www.datos.gov.co/d/s54a-sgyg), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Anything derived from this data keeps that licence.
- [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [ODbL](https://opendatacommons.org/licenses/odbl/). Everything in `docs/geo` except the relief, the textures and the Metro times is a database derived from OpenStreetMap and is published under the same licence. [geo/README.md](geo/README.md) explains how it was built (in Spanish).
- Buildings: constructions from the land registries of Medellín, Envigado, Itagüí, Sabaneta, La Estrella, Caldas, Girardota and Barbosa, published by the [metropolitan area portal](https://portalidem.metropol.gov.co/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Only shape and floors were used, simplified to boxes. Where there is no registry: OpenStreetMap and [Microsoft Building Footprints](https://github.com/microsoft/GlobalMLBuildingFootprints), ODbL.
- Metro: 2025 GTFS timetable from [Metro de Medellín's open data portal](https://datosabiertos-metrodemedellin.opendata.arcgis.com/). Its record states no licence. This project is not run or endorsed by the Metro.
- Tile, brick, asphalt and grass textures: [Poly Haven](https://polyhaven.com/), CC0.
- Trees and green areas: © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium. [ESA WorldCover 10 m 2021 v200](https://doi.org/10.5281/zenodo.7254221) (Zanaga et al., 2022), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). It was cropped, reduced to four levels of green and combined with OpenStreetMap; the result, `docs/geo/verde.png` and `docs/geo/verde_valle.png`, is published under ODbL.
- Relief: [Terrain Tiles](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). Global ETOPO1 terrain data U.S. National Oceanic and Atmospheric Administration. United States 3DEP (formerly NED) and global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey.
- Clouds: images from [NASA GIBS](https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api), from the NOAA GOES-19 satellite. Lightning: GLM sensor on NOAA GOES-19, from [NOAA's public archive](https://registry.opendata.aws/noaa-goes/).
- [Geist](https://github.com/vercel/geist-font) typeface, OFL licence, and [Phosphor](https://phosphoricons.com/) icons, MIT licence.

The code is under the MIT licence. The data keeps the licence of each source.

Author: [John Alejandro Pérez Pérez](https://linkedin.com/in/japp4102).
