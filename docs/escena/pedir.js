// Pide un archivo de la escena y lo vuelve a intentar si falla la red o el servidor anda ocupado (429 o 5xx).
// Un 404 y los demás rechazos no se repiten: el archivo no va a aparecer por insistir.
export const ESPERAS_MS = [600, 2000];

// Sin throwIfAborted ni signal.reason obligatorios: faltan en iPhones que sí tienen WebGL2.
const cancelado = (aviso) => aviso.reason ?? new DOMException('Aborted', 'AbortError');

const pausa = (ms, aviso) => new Promise((listo, mal) => {
  const cortar = () => { clearTimeout(reloj); mal(cancelado(aviso)); };
  const reloj = setTimeout(() => { aviso?.removeEventListener('abort', cortar); listo(); }, ms);
  aviso?.addEventListener('abort', cortar, { once: true });
});

/**
 * opciones van tal cual a fetch. leer saca el cuerpo de la respuesta: también se reintenta si se corta a la mitad.
 * Si no se puede, lanza el último error; los del servidor traen `status`.
 */
export async function pedir(url, opciones = {}, leer = (r) => r.arrayBuffer(), { traer = (...a) => fetch(...a), dormir = pausa, azar = Math.random } = {}) {
  const aviso = opciones.signal;
  for (let intento = 0; ; intento += 1) {
    if (aviso?.aborted) throw cancelado(aviso);
    try {
      const r = await traer(url, opciones);
      if (!r.ok) throw Object.assign(new Error(`${url}: ${r.status}`), { status: r.status });
      return await leer(r);
    } catch (e) {
      const pasajero = !e.status || e.status === 429 || e.status >= 500;
      if (aviso?.aborted || !pasajero || intento >= ESPERAS_MS.length) throw e;
      await dormir(ESPERAS_MS[intento] * (1 + 0.4 * azar()), aviso);
    }
  }
}
