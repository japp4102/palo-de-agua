// Hilo de los árboles: recibe los datos y la cámara, siembra y devuelve las listas listas para la tarjeta.
import { FLOTANTES, crearSiembra } from './siembra.js';

const motor = crearSiembra();
let vista = null;
let turno = 0;

function trabajar() {
  turno = 0;
  if (!vista) return;
  const r = motor.vista(vista, 12);
  const suelta = ({ n, datos }, k) => ({ n, datos: datos.slice(0, n * k) });
  const grupos = r.grupos.map((x) => suelta(x, FLOTANTES)); const pies = suelta(r.pies, 4);
  postMessage({ ...r, grupos, pies, turno: vista.turno }, [...grupos, pies].map((x) => x.datos.buffer));
  if (r.pendientes) turno = setTimeout(trabajar, 0); else if (r.naciendo) turno = setTimeout(trabajar, 25); else if (r.espera) turno = setTimeout(trabajar, 120);
}
addEventListener('message', ({ data }) => {
  if (data.vista) vista = data.vista; else motor.recibir(data);
  clearTimeout(turno); turno = setTimeout(trabajar, 0);
});
postMessage({ listo: true });
