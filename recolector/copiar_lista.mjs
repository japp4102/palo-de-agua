// Guarda la copia de la lista de estaciones del SIATA que viaja con la página: node recolector/copiar_lista.mjs
// La página la usa mientras llega la lista en vivo, o si esa lista no responde. Trae nombre y ubicación, ninguna lectura.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const URL_LISTA = 'https://siata.gov.co/data/siata_app/PluviometricaMeteo.json';
const r = await fetch(URL_LISTA, { signal: AbortSignal.timeout(20000) });
if (!r.ok) throw new Error(`La lista respondió ${r.status}`);
const { estaciones } = await r.json();
if (!Array.isArray(estaciones) || estaciones.length < 30) throw new Error('La lista llegó corta: no se cambia la copia');
const campos = ({ codigo, nombre, ciudad, comuna, latitud, longitud }) => ({ codigo, nombre, ciudad, comuna, latitud, longitud });
const leida = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
const lineas = estaciones.map((e) => JSON.stringify(campos(e))).join(',\n');
writeFileSync(fileURLToPath(new URL('../docs/estaciones.json', import.meta.url)), `{"fuente":"SIATA, PluviometricaMeteo.json","leida":"${leida}","estaciones":[\n${lineas}\n]}\n`);
console.log(`${estaciones.length} estaciones, ${leida}`);
