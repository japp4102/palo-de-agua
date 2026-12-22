import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { ErrorHdf5, desempacar, leerGLM, lookup3 } from '../recolector/hdf5.mjs';
import { CAJA_RAYOS, energiaRelativa, inicioDeClave, prefijos, recogerRayos } from '../recolector/rayos.mjs';
import { ejecutar } from '../recolector/recolectar.mjs';
import { resumenRayos } from '../docs/datos-mapa.js';

// Recorte de un archivo real (5-nov-2026 20:26:40 UTC): solo conserva los bytes que el lector
// toca; el resto quedo en ceros.
const glm = gunzipSync(readFileSync(new URL('./fixtures/glm_recorte.nc.gz', import.meta.url)));
const AHORA = Date.parse('2026-11-05T20:30:00Z');

const clave = (ms) => {
  const d = new Date(ms);
  const doy = String(Math.floor((ms - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000) + 1).padStart(3, '0');
  const s = `${d.getUTCFullYear()}${doy}${d.toISOString().slice(11, 19).replaceAll(':', '')}0`;
  return `GLM-L2-LCFA/${d.getUTCFullYear()}/${doy}/${String(d.getUTCHours()).padStart(2, '0')}/OR_GLM-L2-LCFA_G19_s${s}_e${s}_c${s}.nc`;
};
const REAL = clave(Date.parse('2026-11-05T20:26:40Z'));

/** S3 de mentira: lista las claves dadas y entrega el contenido que diga cada una. */
function s3(archivos, registro = []) {
  return async (url) => {
    registro.push(url);
    const u = new URL(url);
    if (!u.hostname.startsWith('noaa-goes19')) throw new TypeError('sin red');
    if (u.searchParams.has('list-type')) {
      const p = u.searchParams.get('prefix');
      const xml = `<ListBucketResult>${Object.keys(archivos).filter((k) => k.startsWith(p)).map((k) => `<Contents><Key>${k}</Key></Contents>`).join('')}</ListBucketResult>`;
      return new Response(xml);
    }
    const cuerpo = archivos[u.pathname.slice(1)];
    return cuerpo ? new Response(cuerpo) : new Response('', { status: 404 });
  };
}

const carpeta = (t) => {
  const d = mkdtempSync(join(tmpdir(), 'rayos-'));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
};
const json = (d, f) => JSON.parse(readFileSync(join(d, f), 'utf8'));
const rapido = { esperaReintentoMs: 0 };

test('lookup3: vector publicado por su autor', () => {
  assert.equal(lookup3(Buffer.from('Four score and seven years ago')), 0x17770551);
});

test('leerGLM: destellos, hora y limites de un archivo real', () => {
  const g = leerGLM(glm);
  assert.equal(g.declarados, 1169);
  assert.equal(g.destellos.length, 1169);
  assert.equal(new Date(g.tMs).toISOString(), '2026-11-05T20:26:40.000Z');
  assert.ok(Math.abs(g.destellos[0].lat - 8.338018) < 1e-5);
  assert.ok(Math.abs(g.destellos[0].lon - -81.458236) < 1e-5);
  assert.ok(Math.abs(g.destellos[0].energiaJ / 5.932828e-13 - 1) < 1e-5);
  for (const d of g.destellos) assert.ok(d.energiaJ === null || (d.energiaJ >= g.rangoEnergiaJ[0] && d.energiaJ <= g.rangoEnergiaJ[1]));
});

test('leerGLM: un archivo que no es lo esperado falla con error claro', () => {
  assert.throws(() => leerGLM(Buffer.from('<html>no</html>'.repeat(20))), ErrorHdf5);
  assert.throws(() => leerGLM(glm.subarray(0, glm.length >> 1)), ErrorHdf5);
  const danado = Buffer.from(glm);
  danado[60] ^= 0xff; // dentro de la cabecera del grupo raiz
  assert.throws(() => leerGLM(danado), /suma de control/);
});

test('desempacar: _Unsigned, _FillValue, escala y desplazamiento', () => {
  const a = (valor) => ({ valor });
  const v = {
    tipo: { clase: 0, tam: 2, conSigno: true },
    crudo: [-1, -6, 0, 3],
    atributos: { _Unsigned: a('true'), _FillValue: a([-1]), scale_factor: a([0.5]), add_offset: a([10]), valid_range: a([0, -6]) },
  };
  const d = desempacar(v);
  assert.deepEqual(d.valores, [null, 32775, 10, 11.5]);
  assert.deepEqual(d.rango, [0, 65530]);
});

test('energia relativa: entre 0 y 1, y 0 si no hay', () => {
  assert.equal(energiaRelativa(null), 0);
  assert.equal(energiaRelativa(3e-16), 0);
  assert.equal(energiaRelativa(1), 1);
  assert.ok(energiaRelativa(1e-13) > energiaRelativa(1e-14));
});

test('prefijos: cruza de dia y de anio', () => {
  assert.deepEqual(prefijos(Date.parse('2026-12-31T23:30:00Z'), Date.parse('2027-01-01T00:30:00Z')), ['GLM-L2-LCFA/2026/365/23/', 'GLM-L2-LCFA/2027/001/00/']);
  assert.equal(new Date(inicioDeClave(REAL)).toISOString(), '2026-11-05T20:26:40.000Z');
  assert.equal(inicioDeClave('otra/cosa.nc'), null);
});

test('rayos: filtra la caja, cuenta fallidos y en la corrida siguiente solo lee lo nuevo', async (t) => {
  const salida = carpeta(t);
  const mala = clave(AHORA - 60000);
  const vieja = clave(AHORA - 2 * 3600000);
  const archivos = { [REAL]: glm, [mala]: Buffer.from('basura'.repeat(20)), [vieja]: glm };
  const pedidas = [];
  const r = await recogerRayos({ fetchFn: s3(archivos, pedidas), ahoraMs: AHORA, salida, cfg: rapido });
  assert.equal(r.ok, true);
  const j = json(salida, 'rayos.json');
  assert.equal(j.version, 1);
  assert.equal(j.fuente, 'NOAA GOES-19 GLM L2 LCFA');
  assert.deepEqual([j.archivos_leidos, j.archivos_fallidos, j.cobertura_completa], [1, 1, false]);
  assert.equal(j.rayos.length, 2);
  // La página lee este mismo archivo: orden, segundos y nombres de los campos.
  const r2 = resumenRayos(j, AHORA);
  assert.deepEqual([r2.caso, r2.n, r2.ultimoMs], ['hay', 2, inicioDeClave(REAL)]);
  assert.equal(resumenRayos({ ...j, rayos: [] }, AHORA).caso, 'incompleta');
  assert.equal(resumenRayos({ ...j, rayos: [], cobertura_completa: true }, AHORA).caso, 'ninguno');
  for (const [lon, lat, s, e] of j.rayos) {
    assert.ok(lon >= CAJA_RAYOS.lonMin && lon <= CAJA_RAYOS.lonMax && lat >= CAJA_RAYOS.latMin && lat <= CAJA_RAYOS.latMax);
    assert.equal(s, inicioDeClave(REAL) / 1000);
    assert.ok(e >= 0 && e <= 1);
  }
  assert.ok(!pedidas.some((u) => u.endsWith(vieja)), 'lo de hace dos horas no se baja');

  pedidas.length = 0;
  await recogerRayos({ fetchFn: s3(archivos, pedidas), ahoraMs: AHORA + 60000, salida, cfg: rapido });
  assert.deepEqual(pedidas.filter((u) => u.endsWith('.nc')).map((u) => u.split('.com/')[1]), [mala]);
  assert.equal(json(salida, 'rayos.json').rayos.length, 2, 'lo leido se conserva');

  await recogerRayos({ fetchFn: s3({}, []), ahoraMs: AHORA + 2 * 3600000, salida, cfg: rapido });
  const vacio = json(salida, 'rayos.json');
  assert.deepEqual([vacio.rayos.length, vacio.archivos_leidos, vacio.cobertura_completa], [0, 0, false]);
});

test('rayos: un archivo cuyo contenido es de otra hora no se da por leido', async (t) => {
  const salida = carpeta(t);
  const archivos = {};
  for (let i = 1; i <= 180; i += 1) archivos[clave(AHORA - i * 20000)] = glm;
  // El contenido no es de esa hora: se rechaza, nada se da por leido.
  const r = await recogerRayos({ fetchFn: s3(archivos), ahoraMs: AHORA, salida, cfg: rapido });
  assert.deepEqual([r.leidos, r.fallidos], [1, 179]);
  assert.equal(json(salida, 'rayos.json').cobertura_completa, false);
});

test('rayos: si no se puede listar no se toca el rayos.json anterior', async (t) => {
  const salida = carpeta(t);
  await recogerRayos({ fetchFn: s3({ [REAL]: glm }), ahoraMs: AHORA, salida, cfg: rapido });
  const antes = readFileSync(join(salida, 'rayos.json'), 'utf8');
  const r = await recogerRayos({ fetchFn: async () => new Response('', { status: 503 }), ahoraMs: AHORA + 900000, salida, cfg: rapido });
  assert.equal(r.ok, false);
  assert.match(r.motivo, /^listado_http_503/);
  assert.equal(readFileSync(join(salida, 'rayos.json'), 'utf8'), antes);
});

test('rayos: el tope de tiempo deja lo no leido como fallido', async (t) => {
  const salida = carpeta(t);
  const base = s3({ [REAL]: glm });
  const lento = async (url, o) => (url.endsWith('.nc') ? new Promise((_, no) => o.signal.addEventListener('abort', () => no(o.signal.reason))) : base(url));
  const vigia = setTimeout(() => {}, 5000); // AbortSignal.timeout no sostiene el proceso
  const r = await recogerRayos({ fetchFn: lento, ahoraMs: AHORA, salida, cfg: { ...rapido, topeMs: 200 } });
  clearTimeout(vigia);
  assert.deepEqual([r.ok, r.fallidos], [false, 1]);
});

test('recolector: si falla el armado de lluvia, los rayos ya leidos quedan y se dice', async (t) => {
  const salida = carpeta(t);
  mkdirSync(join(salida, 'reciente.json')); // una carpeta con ese nombre hace fallar la escritura
  const r = await ejecutar({ salida, ahoraMs: AHORA, fetchFn: s3({ [REAL]: glm }), cfg: { rayos: true, esperaMs: 0 }, cfgRayos: rapido });
  assert.equal(r.ok, true);
  assert.ok(r.errorResto);
  assert.equal(json(salida, 'rayos.json').rayos.length, 2);
  // Sin rayos, la falla sigue deteniendo la corrida como antes.
  const otra = carpeta(t);
  mkdirSync(join(otra, 'reciente.json'));
  await assert.rejects(ejecutar({ salida: otra, ahoraMs: AHORA, fetchFn: s3({}), cfg: { esperaMs: 0 } }));
});

test('recolector: caida de todo lo demas no tumba los rayos, y al reves', async (t) => {
  const uno = carpeta(t);
  const a = await ejecutar({ salida: uno, ahoraMs: AHORA, fetchFn: s3({ [REAL]: glm }), cfg: { rayos: true, esperaMs: 0 }, cfgRayos: rapido });
  assert.equal(a.ok, true);
  assert.equal(a.estado.modelo.ok, false);
  assert.equal(a.estado.rayos.ok, true);
  assert.equal(json(uno, 'rayos.json').rayos.length, 2);

  const dos = carpeta(t);
  const b = await ejecutar({ salida: dos, ahoraMs: AHORA, fetchFn: async () => { throw new TypeError('sin red'); }, cfg: { rayos: true, esperaMs: 0 }, cfgRayos: rapido });
  assert.equal(b.ok, true);
  assert.equal(b.estado.rayos.ok, false);
  assert.ok(existsSync(join(dos, 'reciente.json')));
  assert.ok(!existsSync(join(dos, 'rayos.json')));
});

test('rayos apagados: el recolector no los anuncia, la página no los pide ni los promete, y un solo interruptor los enciende', async () => {
  const leer = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const { construirReciente } = await import('../recolector/recolectar.mjs');
  const { T } = await import('../docs/textos.js');
  const salida = mkdtempSync(join(tmpdir(), 'rayos-'));
  const con = (rayos) => construirReciente({ salida, ahoraMs: Date.UTC(2026, 11, 22, 15), cfg: { guardarSiata: false, rayos }, puntos: [], pron: null }, {}).fuentes;
  assert.equal(con(false).rayos, undefined);
  assert.equal(con(true).rayos.archivo, 'rayos.json');
  assert.match(leer('.github/workflows/recolector.yml'), /RAYOS: \$\{\{ vars\.RAYOS \|\| 'no' \}\}/);
  assert.match(leer('docs/app.js'), /hayRayos: \(\) => \(E\.archivo\.datos \? Boolean\(E\.archivo\.datos\.fuentes\?\.rayos\) : E\.archivo\.fallas \? false : null\)/);
  assert.match(leer('docs/portada.js'), /if \(pagina\.hayRayos\(\)\) pagina\.alDia\(C\.rayos/);
  for (const l of ['es', 'en']) assert.ok(T[l].rayosNo && T[l].rayosNo !== T[l].rayosSin);
});
