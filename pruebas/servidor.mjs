// Servidor local para ver la página: node pruebas/servidor.mjs [puerto]
// http://127.0.0.1:8123/                 datos en vivo
// http://127.0.0.1:8123/?prueba=lluvia   escenario inventado (lista en escenarios.mjs)
// El parámetro solo existe aquí: el servidor agrega un guion a la copia que entrega y docs/ no lo conoce.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { NOMBRES, responder } from './escenarios.mjs';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.bin': 'application/octet-stream', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };

const gancho = (nombre) => `(() => {
  // Lo inventado no se guarda ni se mezcla con lecturas reales de esta misma pestaña.
  sessionStorage.removeItem('lecturas');
  Storage.prototype.setItem = () => {};
  const real = window.fetch;
  window.fetch = async (url, op) => {
    if (new URL(url, location.href).origin === location.origin && !String(url).endsWith('estaciones.json')) return real(url, op);
    const r = await real('/__prueba?nombre=${nombre}&url=' + encodeURIComponent(new URL(url, location.href).href), { signal: op?.signal });
    if (r.headers.get('x-real')) return real(url, op);
    if (r.headers.get('x-nunca')) return new Promise(() => {});
    return r;
  };
  addEventListener('DOMContentLoaded', () => {
    const p = document.createElement('p');
    p.className = 'ancho body-4';
    p.id = 'rotulo-prueba';
    p.textContent = 'DATOS DE PRUEBA, INVENTADOS: ${nombre}';
    document.body.prepend(p);
  });
})();`;

export function crearServidor() {
  return createServer(async (req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const enviar = (estado, tipo, cuerpo, extra = {}) => res.writeHead(estado, { 'content-type': tipo, 'cache-control': 'no-store', ...extra }).end(cuerpo);
    const prueba = u.searchParams.get('prueba');
    if (u.pathname === '/__prueba') {
      const r = responder(u.searchParams.get('nombre'), u.searchParams.get('url'), Date.now());
      if (!r) return enviar(200, 'text/plain', '', { 'x-real': '1' });
      if (r.nunca) return enviar(200, 'text/plain', '', { 'x-nunca': '1' });
      if (r.archivo) return enviar(200, TIPOS[extname(r.archivo)], await readFile(r.archivo));
      return r.json ? enviar(200, 'application/json', JSON.stringify(r.json)) : enviar(r.estado, 'text/html', '<html>falla de prueba</html>');
    }
    if (u.pathname === '/__gancho.js' && NOMBRES.includes(u.searchParams.get('nombre'))) return enviar(200, TIPOS['.js'], gancho(u.searchParams.get('nombre')));
    const ruta = normalize(join(raiz, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname)));
    if (!ruta.startsWith(raiz + sep)) return enviar(403, 'text/plain', '');
    try {
      let cuerpo = await readFile(ruta);
      if (prueba && NOMBRES.includes(prueba) && ruta.endsWith('index.html')) {
        cuerpo = String(cuerpo).replace('<script src="tema.js">', `<script src="/__gancho.js?nombre=${prueba}"></script><script src="tema.js">`);
      }
      // Texto comprimido, como lo entrega GitHub Pages: así las medidas con red lenta se parecen a la realidad.
      const gz = /text|json|svg/.test(TIPOS[extname(ruta)] ?? '') && /gzip/.test(req.headers['accept-encoding'] ?? '');
      return enviar(200, TIPOS[extname(ruta)] ?? 'application/octet-stream', gz ? gzipSync(cuerpo) : cuerpo, gz ? { 'content-encoding': 'gzip' } : {});
    } catch {
      return enviar(404, 'text/plain', 'no existe');
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === normalize(process.argv[1])) {
  const puerto = Number(process.argv[2] ?? 8123);
  crearServidor().listen(puerto, '127.0.0.1', () => console.log(`http://127.0.0.1:${puerto}/  escenarios: ${NOMBRES.join(', ')}`));
}
