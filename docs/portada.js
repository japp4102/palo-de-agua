// La portada: junta la escena 3D con los datos de la página. Si la escena no se puede usar, queda el mapa plano.
// La escena se carga aparte, para que la respuesta no la espere.
import { elegirMapa, estacionesDelMapa, horaDelModelo, horasConDatos, masLluvia, paradas, rayosVigentes, resumenRayos } from './datos-mapa.js';
import { horarioEspecial } from './metro.js';
import { horaCorta } from './nucleo.js';
import { PUNTOS_MODELO } from './puntos.js';

const URL_RAYOS = 'https://raw.githubusercontent.com/japp4102/palo-de-agua/datos/rayos.json';
const MODELO_MS = 15 * 60000;
const MODELO_MAX_MS = 2 * 3600000;
const CIELO_MS = 5 * 60000;
/** Con señal lenta la escena espera a la primera respuesta, pero no más que esto. */
const ESPERA_ESCENA_MS = 6000;

const $ = (id) => document.getElementById(id);
const html = document.documentElement;

/**
 * pagina: { t, idioma, h, p, pintar, num, pedir, alDia, estado, tocar, cambio, irAlMapa, ponerURL, reponerURL }
 * estado() -> { punto, sitios, leyendo }; tocar(lat, lon, codigo) elige un punto; cambio() vuelve a pintar.
 */
export function crearPortada(pagina) {
  const { h, p, pintar, num } = pagina;
  const t = () => pagina.t();
  const conexion = navigator.connection;
  const quieto = matchMedia('(prefers-reduced-motion: reduce)');
  const C = { nubes: {}, rayos: {}, horas: {} };
  let { modo, motivo } = elegirMapa({
    webgl2: 'WebGL2RenderingContext' in window, ahorro: conexion?.saveData === true, red: conexion?.effectiveType,
    elegido: { plano: '2d', '3d': '3d' }[new URLSearchParams(location.search).get('mapa')],
  });
  let escena = null;
  let cargando = false;
  let lista = false;
  let simulada = false;
  let horaMs = null; // null: ahora
  let huella = '';
  let puestoMs = 0;
  let horaPuesta = 0;
  let medidas = null;
  let puntoVisto = null;
  let acompanada = false; // la vista del punto ya incluye la lluvia cercana
  let elegidoMs = 0;
  let hayLluvia = false;
  let hayMedida = true;
  let enAstro = false;
  let explorando = false; // el mapa a pantalla completa
  let volviendo = false; // se pidió la entrada anterior del historial y aún no llega
  let alVolver = null;
  let bajada = 0;
  let tocado = null; // el último punto elegido sobre el mapa: ya se está mirando
  let manejadoMs = 0;
  let rumbo = 0;
  const naci = Date.now();
  const capas = { lluvia: true, nubes: true, rayos: true, estaciones: true, edificios: true, metro: true, nombres: true };

  // ---------- datos del cielo y del modelo por horas
  const horas = () => (C.horas.respuestas && Date.now() - C.horas.ms <= MODELO_MAX_MS ? horasConDatos(C.horas.respuestas, PUNTOS_MODELO, Date.now()) : []);
  /** Los rayos cambian qué hacer, así que se leen también con el mapa plano y con ahorro de datos: el archivo es pequeño. Solo se piden si el recolector los publica. */
  function leerRayos() {
    if (pagina.hayRayos()) pagina.alDia(C.rayos, CIELO_MS, async () => ({ datos: (await pagina.pedir(URL_RAYOS)).datos }));
  }
  function leer() {
    leerRayos();
    if (modo !== '3d') return;
    pagina.alDia(C.nubes, C.nubes.datos ? 2 * CIELO_MS : CIELO_MS, async () => ({ datos: await (await import('./nubes.js')).leerNubes(Date.now()), visto: true }));
    pagina.alDia(C.horas, MODELO_MS, async () => {
      const eje = (k) => PUNTOS_MODELO.map((x) => x[k]).join(',');
      const { datos } = await pagina.pedir(`https://api.open-meteo.com/v1/forecast?latitude=${eje('lat')}&longitude=${eje('lon')}&hourly=precipitation&past_hours=8&forecast_hours=15&cell_selection=nearest&timezone=America%2FBogota`, 20000);
      if (!Array.isArray(datos) || datos.length !== PUNTOS_MODELO.length) throw new Error('puntos');
      return { respuestas: datos };
    });
  }

  // ---------- escena
  async function traerEscena() {
    if (escena || cargando || modo !== '3d') return;
    const lenta = conexion?.effectiveType && conexion.effectiveType !== '4g';
    if (lenta && pagina.estado().leyendo && Date.now() - naci < ESPERA_ESCENA_MS) return;
    cargando = true;
    try {
      const { crearEscena } = await import('./escena/escena.js');
      if (modo !== '3d') return;
      escena = crearEscena($('lienzo'), {
        baseGeo: 'geo/', calidad: 'auto', gestos: explorando ? 'completo' : 'pagina', movimiento: !quieto.matches, idioma: pagina.idioma(),
        alTocar: (lat, lon, { estacion } = {}) => { if (simulada) return; tocado = { lat, lon }; pagina.tocar(lat, lon, estacion ?? null); },
        alManejar: () => { manejadoMs = Date.now(); },
        alGirar: pintarNorte,
        alMoverHora: (ms) => {
          if (simulada) { escena.poner({ horaMs: ms, simulada: true }); return; }
          // Arrastrar el sol llega muchas veces por segundo: los datos solo se cambian al pasar de hora o de 10 minutos.
          const misma = horaMs !== null && horaDelModelo(horas(), ms)?.iniMs === horaDelModelo(horas(), horaPuesta)?.iniMs && Math.abs(ms - horaPuesta) < 10 * 60000;
          horaMs = ms;
          enAstro = true;
          if (misma) pintarTiempo(); else alimentar(true);
          enAstro = false;
        },
        alSimular: pintarSimulada,
        antesDelDetalle: async () => { for (let i = 0; i < 40 && pagina.leyendoLluvia(); i += 1) await new Promise((r) => { setTimeout(r, 250); }); },
        alFallar: (que) => aPlano(que === 'sin_webgl2' ? 'sin_webgl2' : 'falla'),
        alListo: () => { lista = true; $('escena-carga').hidden = true; alimentar(true); irAlPunto(); },
      });
      if (modo !== '3d') { escena = null; return; } // falló al crearse y ya se pasó al mapa plano
      for (const [k, v] of Object.entries(capas)) if (!v) escena.capa(k, false);
      medidas = null;
      medir();
      alimentar(true);
    } catch (e) {
      console.error('mapa 3D:', e?.message);
      aPlano('falla');
    } finally {
      cargando = false;
    }
  }
  function soltarEscena() {
    escena?.destruir();
    escena = null;
    lista = false;
    // Un lienzo que perdió su contexto no se puede volver a usar.
    const viejo = $('lienzo');
    const nuevo = viejo.cloneNode(false);
    nuevo.removeAttribute('style');
    viejo.replaceWith(nuevo);
    $('escena-carga').hidden = false;
  }
  function aPlano(por) {
    salirExplorar();
    simulada = false;
    delete html.dataset.simulada;
    modo = '2d';
    motivo = por;
    horaMs = null;
    soltarEscena();
    mostrarModo();
    pagina.cambio();
  }
  function a3D() {
    modo = '3d';
    motivo = 'elegido';
    mostrarModo();
    pagina.ponerURL('mapa', '3d');
    traerEscena();
    leer();
    pagina.cambio();
    scrollTo({ top: 0 });
  }
  function mostrarModo() { html.dataset.mapa = modo; }

  /** Lleva a la escena lo que hay ahora. Lo de otra hora va solo con el modelo: ni estaciones, ni nubes, ni rayos. */
  function alimentar(forzar = false) {
    if (!escena || simulada) return;
    const ahora = Date.now();
    const { punto, sitios } = pagina.estado();
    const pin = punto && { lat: punto.lat, lon: punto.lon };
    const hs = horas();
    const delModelo = (ms) => { const q = horaDelModelo(hs, ms); return q && { puntos: q.puntos }; };
    const datos = horaMs === null
      ? { punto: pin, estaciones: estacionesDelMapa(sitios, ahora), modelo: delModelo(ahora), nubes: C.nubes.datos ?? null, rayos: rayosVigentes(C.rayos.datos, ahora), simulada: false }
      : { punto: pin, estaciones: [], modelo: delModelo(horaMs), nubes: null, rayos: [], simulada: false };
    const nueva = JSON.stringify([horaMs, pin, datos.estaciones.map((e) => [e.id, e.mmh, e.estado]), datos.modelo, datos.nubes?.tMs, C.rayos.ms, datos.rayos.length]);
    // Se renueva cada minuto aunque nada cambie: la escena oculta lo que nadie confirma en media hora.
    if (!forzar && nueva === huella && ahora - puestoMs < 50000) return;
    if (!enAstro) escena.hora(horaMs);
    escena.poner({ horaMs: horaMs ?? ahora, ...datos });
    huella = nueva;
    hayMedida = horaMs !== null || !datos.estaciones.length || datos.estaciones.some((q) => q.estado === 'vigente');
    hayLluvia = [...datos.estaciones, ...(datos.modelo?.puntos ?? [])].some((q) => q.mmh >= 0.1);
    // Las lecturas llegan después del punto: si una trae lluvia cerca en los primeros segundos, se abre el encuadre.
    if (punto && !acompanada && horaMs === null && ahora - elegidoMs < 12000 && puntoVisto && lista && manejadoMs < elegidoMs && pagina.lluviaCerca()) volarAlPunto(punto);
    puestoMs = ahora;
    horaPuesta = horaMs ?? ahora;
    pintarTiempo();
  }
  function irAlPunto() {
    const { punto } = pagina.estado();
    const clave = punto ? `${punto.lat},${punto.lon}` : null;
    if (!escena || !lista || clave === puntoVisto) return;
    puntoVisto = clave;
    elegidoMs = Date.now();
    const aqui = explorando && punto && tocado && Math.abs(punto.lat - tocado.lat) + Math.abs(punto.lon - tocado.lon) < 1e-6;
    tocado = null;
    // Quien explora y toca el mapa ya está mirando ese lugar: la vista no se le mueve.
    if (aqui) { acompanada = true; medir(); escena.asomar(punto.lat, punto.lon); } else if (punto) volarAlPunto(punto); else escena.verValle();
  }
  /** Si donde está la persona no llueve pero sí cerca, el mapa muestra los dos sitios: su punto y la estación que llueve. */
  function volarAlPunto(punto) {
    const lejos = horaMs === null ? pagina.lluviaCerca() : null;
    // Una dirección se mira de cerca, con sus edificios; un barrio o un municipio, con más aire alrededor.
    escena.volarA(punto.lat, punto.lon, !lejos && ['direccion', 'gps', 'mapa', 'compartido'].includes(punto.origen) ? 1.6 : 5, lejos && { lat: lejos.lat, lon: lejos.lon });
    acompanada = Boolean(lejos);
  }

  /** Le dice a la escena qué partes del lienzo tapa la página, para que centre el valle en lo que queda libre. */
  function medir() {
    html.style.setProperty('--cabeza', `${Math.ceil($('cabeza').offsetHeight)}px`);
    const creditos = [...$('credito-mapa').querySelectorAll('span')].map((q) => q.getBoundingClientRect()).filter((r) => r.height);
    // La lista del buscador deja libre esta franja: el crédito se ve siempre.
    if (creditos.length) html.style.setProperty('--credito', `${Math.ceil(Math.max(...creditos.map((r) => r.bottom)) - $('credito-mapa').getBoundingClientRect().top)}px`);
    if (!escena) return;
    const lz = $('lienzo').getBoundingClientRect();
    const v = $('ventana').getBoundingClientRect();
    if (!lz.width || !v.width) return;
    const zonas = ['buscar', 'panel-respuesta', 'simulacion', 'tiempo', 'botones-mapa', 'abrir-controles', 'explorar', 'controles', 'mandos', 'viajes'].map((id) => $(id).getBoundingClientRect()).concat(creditos).filter((r) => r.width && r.height)
      .map((r) => ({ x: Math.round(r.left - lz.left), y: Math.round(r.top - lz.top), ancho: Math.round(r.width), alto: Math.round(r.height) }));
    const margen = { arriba: Math.round(v.top - lz.top), derecha: Math.round(lz.right - v.right), abajo: Math.round(lz.bottom - Math.min(v.bottom, explorando && !$('controles').hidden ? $('controles').getBoundingClientRect().top : Infinity)), izquierda: Math.round(v.left - lz.left) };
    const nueva = JSON.stringify([margen, zonas]);
    if (nueva === medidas) return;
    medidas = nueva;
    escena.ocupado(margen, zonas);
  }

  // ---------- línea de tiempo
  const rango = (ini) => t().rangoHoras(horaCorta(ini), horaCorta(ini + 3600000));
  const diaDe = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
  function cuandoEs(ini) {
    const d = diaDe(ini);
    return d === diaDe(Date.now()) ? t().hoy : d > diaDe(Date.now()) ? t().manana : t().ayerDia;
  }
  function pintarTiempo() {
    html.toggleAttribute('data-otra-hora', horaMs !== null);
    if (modo !== '3d') return;
    const x = t();
    const ahora = Date.now();
    const hs = horas();
    const ps = paradas(hs, ahora);
    const iAhora = ps.findIndex((q) => q.tipo === 'ahora');
    const barra = $('hora');
    const i = horaMs === null ? iAhora : ps.findIndex((q) => q.iniMs !== null && horaMs >= q.iniMs && horaMs < q.iniMs + 3600000);
    const enCurso = horaMs !== null && i < 0 && horaDelModelo(hs, horaMs) !== null;
    barra.max = String(ps.length - 1);
    barra.disabled = ps.length < 2;
    if (document.activeElement !== barra || i >= 0) barra.value = String(i < 0 ? iAhora : i);
    const q = ps[i];
    const mas = q?.hora && masLluvia(q.hora);
    const resumen = q?.hora ? (mas ? x.modeloDonde(mas.nombre, num(mas.mmh)) : x.modeloSeco) : '';
    let titulo;
    let detalle;
    if (horaMs === null) { titulo = `${x.ahora}, ${horaCorta(ahora)}`; detalle = ps.length < 2 ? (C.horas.fallas ? x.horasSin : x.horasCarga) : (hayMedida ? x.ahoraDetalle : x.ahoraSinMedida); }
    else if (q) { titulo = `${cuandoEs(q.iniMs)}, ${rango(q.iniMs)}`; detalle = `${q.tipo === 'pasado' ? x.modeloPasado : x.modeloFuturo} ${resumen}`; }
    else { titulo = `${cuandoEs(horaMs)}, ${horaCorta(horaMs)}`; detalle = enCurso ? x.modeloEnCurso : x.soloCielo; }
    barra.setAttribute('aria-valuetext', titulo);
    pintar($('tiempo-texto'), h('span', { clase: 'title-4' }, titulo), ' ', h('span', { clase: 'body-6 apoyo' }, horaMs === null ? detalle : `${detalle} ${x.sigueAhora}`));
    $('volver-ahora').hidden = horaMs === null;
    const punta = (z) => h('span', null, z.iniMs === null ? x.ahora : `${cuandoEs(z.iniMs)}, ${horaCorta(z.iniMs)}`);
    pintar($('tiempo-extremos'), ps.length > 1 && [punta(ps[0]), punta(ps.at(-1))]);
    pintar($('cielo-texto'), leyendas(ahora));
    if (explorando && !$('controles').hidden) pintarControles();
  }
  /** Qué significa lo que se ve en el mapa y de qué hora es. */
  function leyendas(ahora) {
    const x = t();
    const vencido = horaMs === null && lista && escena?.estado().datosVisibles === false;
    return [
      vencido && p('caption-5', x.datosOcultos),
      hayLluvia && p('caption-5', horaMs === null ? x.leyendaLluvia : x.leyendaModelo),
      horaMs === null && hayMedida && p('caption-5', x.leyendaPuntos),
      capas.metro && p('caption-5', x.leyendaMetro, horarioEspecial(horaMs ?? ahora) && ` ${x.metroEspecial}`),
      p('caption-5 apoyo', horaMs === null ? `${textoNubes()} ${textoRayos(ahora)}` : x.cieloOtraHora),
    ];
  }
  function textoNubes() {
    const x = t();
    if (!C.nubes.visto) return C.nubes.fallas ? x.nubesSin : x.nubesCarga;
    const n = C.nubes.datos;
    return n && Date.now() - n.tMs <= 90 * 60000 ? x.nubesDe(horaCorta(n.tMs)) : x.nubesSin;
  }
  function textoRayos(ahora) {
    const r = resumenRayos(C.rayos.datos, ahora);
    const x = t();
    if (pagina.hayRayos() === false) return x.rayosNo;
    if (r.caso === 'hay') return x.rayosHay(r.n, horaCorta(r.ultimoMs));
    if (r.caso === 'ninguno') return x.rayosNinguno(horaCorta(r.hastaMs));
    if (r.caso === 'incompleta') return x.rayosIncompleta;
    return C.rayos.ms || C.rayos.fallas ? x.rayosSin : x.rayosCarga;
  }
  function moverHora(i) {
    const q = paradas(horas(), Date.now())[i];
    if (!q) return;
    horaMs = q.ms;
    alimentar(true);
  }
  function volverAhora() { horaMs = null; alimentar(true); }

  // ---------- tormenta simulada: aparte de los datos reales, con su rótulo y una sola salida
  function verSimulada() {
    if (!escena || !lista) return;
    simulada = true;
    horaMs = null;
    html.dataset.simulada = 'si';
    abrirControles(false);
    escena.hora(null);
    escena.poner({ horaMs: Date.now(), punto: null, estaciones: [], modelo: null, nubes: null, rayos: [], simulada: true });
    escena.verValle();
    pintarSimulada(escena.simular().minuto, !quieto.matches);
    $('sim-correr').hidden = quieto.matches;
    scrollTo({ top: 0 });
    $('salir-simulada').focus({ preventScroll: true });
    medir();
  }
  function pintarSimulada(minuto, corre) {
    const m = String(Math.floor(minuto));
    const barra = $('sim-minuto');
    if (barra.value !== m) { barra.value = m; barra.setAttribute('aria-valuetext', t().simMinuto(m)); }
    const rot = corre ? t().simPausar : t().simSeguir;
    if ($('sim-correr').textContent !== rot) $('sim-correr').textContent = rot;
  }
  function salirDeSimulada() {
    simulada = false;
    delete html.dataset.simulada;
    puntoVisto = undefined;
    if (!escena) return;
    alimentar(true);
    irAlPunto();
    medir();
    $('ver-simulada').focus({ preventScroll: true });
  }

  // ---------- explorar: el mapa a pantalla completa, con todos los dedos para él
  function abrirExplorar(nueva = true) {
    if (explorando || modo !== '3d' || simulada) return;
    explorando = true;
    bajada = scrollY;
    if (nueva) {
      // El gesto atrás del teléfono cierra el mapa: para eso hay una entrada más en el historial, con la misma dirección.
      history.scrollRestoration = 'manual';
      history.replaceState({ ...history.state, explorar: false }, '');
      history.pushState({ explorar: true }, '');
    }
    abrirControles(false);
    html.dataset.explorar = 'si';
    escena?.gestos('completo');
    plegar(true);
    pintarMandos();
    medir();
    $('salir-explorar').focus({ preventScroll: true });
  }
  /** luego: lo que sigue cuando la página ya está de vuelta. */
  function salirExplorar(luego = null) {
    if (!explorando) { luego?.(); return; }
    explorando = false;
    abrirControles(false);
    delete html.dataset.explorar;
    escena?.gestos('pagina');
    medir();
    scrollTo({ top: bajada, behavior: 'instant' });
    $('explorar').focus({ preventScroll: true });
    if (history.state?.explorar === true) { volviendo = true; alVolver = luego; history.back(); } else luego?.();
  }
  function alMoverHistorial(ev) {
    const va = ev.state?.explorar;
    if (typeof va !== 'boolean') return; // no es nuestra: la persona abrió otro enlace en esta pestaña
    pagina.reponerURL();
    if (va) abrirExplorar(false); else salirExplorar();
    if (!va && volviendo) { alVolver?.(); alVolver = null; }
    volviendo = false;
    if (!va) setTimeout(() => { history.scrollRestoration = 'auto'; }, 100);
  }
  function plegar(v) {
    $('panel-respuesta').toggleAttribute('data-plegada', v);
    $('plegar').setAttribute('aria-expanded', String(!v));
    $('plegar-texto').textContent = v ? t().desplegar : t().plegar;
    const { punto } = pagina.estado();
    const seVeia = explorando && !v && punto && escena?.seVe(punto.lat, punto.lon);
    medir();
    // La tarjeta abierta no se come el punto que se estaba mirando.
    if (seVeia) setTimeout(() => { if (explorando && !$('panel-respuesta').hasAttribute('data-plegada')) escena?.asomar(punto.lat, punto.lon); }, 350);
  }
  function pintarMandos() {
    $('credito-metro').hidden = !capas.metro;
    $('m-cuadra').hidden = !pagina.estado().punto;
    $('aguja').style.transform = `rotate(${(-rumbo).toFixed(1)}deg)`;
    $('m-norte-texto').textContent = t().norte(Math.round((((rumbo % 360) + 360) % 360) / 45) % 8);
  }
  function pintarNorte(grados) {
    rumbo = grados;
    if (!explorando) return;
    pintarMandos();
  }
  // Safari agranda la página con dos dedos aunque la página diga que no: aquí el gesto es del mapa. La tarjeta y las capas sí se deslizan.
  const delMapa = (ev) => { if (explorando && ev.cancelable && (ev.type !== 'touchmove' || ev.touches.length > 1 || !ev.target.closest?.('.panel, .sugerencias'))) ev.preventDefault(); };

  // ---------- controles, para quien no puede o no quiere usar gestos
  function abrirControles(v) {
    $('controles').hidden = !v;
    for (const id of ['abrir-controles', 'm-capas']) $(id).setAttribute('aria-expanded', String(v));
    // En el celular el panel sale abajo: se sube al mapa para ver qué cambia.
    if (v && !explorando && !ancha.matches && $('ventana').getBoundingClientRect().top < 0) scrollTo({ top: 0 });
    medir();
  }
  function cerrarControles() {
    abrirControles(false);
    $(explorando ? 'm-capas' : 'abrir-controles').focus({ preventScroll: true });
  }
  function pintarControles() {
    const x = t();
    const { punto } = pagina.estado();
    const boton = (id, rot, f, apagado) => h('button', { type: 'button', id, clase: 'boton boton-secundario button-sm', disabled: apagado, onclick: f }, rot);
    const cielo = (cual) => () => { $('controles-aviso').textContent = escena?.verCielo(cual) ? '' : t().bajoHorizonte[cual]; };
    const grupo = (rot, ...b) => h('div', { clase: 'parte-texto', role: 'group', 'aria-label': rot }, h('p', { clase: 'title-4' }, rot), h('div', { clase: 'acciones' }, b));
    const mostrar = grupo(x.mostrar, Object.keys(capas).filter((k) => k !== 'rayos' || simulada || pagina.hayRayos()).map((k) => h('button', { type: 'button', id: `capa-${k}`, clase: 'opcion button-sm', 'aria-pressed': String(capas[k]), onclick: () => { capas[k] = !capas[k]; escena?.capa(k, capas[k]); pintarControles(); pintarTiempo(); pintarMandos(); medir(); } }, x.capas[k])));
    if (explorando) {
      pintar($('controles'),
        h('div', { clase: 'controles-cabeza' }, h('p', { clase: 'title-3' }, x.capasBoton), boton('cerrar-controles', x.cerrarControles, cerrarControles)),
        mostrar, h('div', { clase: 'cielo-texto' }, leyendas(Date.now())), p('caption-2 apoyo', matchMedia('(pointer: coarse)').matches ? x.gestosExplorar : x.gestosRaton));
      return;
    }
    pintar($('controles'),
      // En el celular el panel puede tapar el botón que lo abrió: lleva su propio cierre, siempre a la vista.
      h('div', { clase: 'controles-cabeza' }, h('p', { clase: 'title-3' }, x.controles), boton('cerrar-controles', x.cerrarControles, cerrarControles)),
      grupo(x.desplazar,
        boton('c-ir-izq', x.irIzq, () => escena?.desplazar(-1, 0)), boton('c-ir-der', x.irDer, () => escena?.desplazar(1, 0)),
        boton('c-ir-ade', x.irAdelante, () => escena?.desplazar(0, 1)), boton('c-ir-atr', x.irAtras, () => escena?.desplazar(0, -1))),
      grupo(x.mover,
        boton('c-acercar', x.acercar, () => escena?.acercar(1.5)), boton('c-alejar', x.alejar, () => escena?.acercar(1 / 1.5)),
        boton('c-izq', x.girarIzq, () => escena?.girar(-20)), boton('c-der', x.girarDer, () => escena?.girar(20)),
        boton('c-arriba', x.mirarArriba, () => escena?.inclinar(-8)), boton('c-abajo', x.mirarAbajo, () => escena?.inclinar(8))),
      mostrar,
      grupo(x.irA,
        boton('c-valle', x.vistaTodo, () => escena?.verValle()), !simulada && punto && boton('c-punto', x.miPunto, () => volarAlPunto(punto)),
        boton('c-sol', x.sol, cielo('sol')), boton('c-luna', x.luna, cielo('luna'))),
      h('p', { clase: 'caption-2', id: 'controles-aviso', role: 'status' }),
      p('caption-2 apoyo', matchMedia('(pointer: coarse)').matches ? x.gestosDedo : x.gestosRaton),
      !simulada && h('div', { clase: 'acciones' }, boton('usar-plano', x.usarPlano, () => { pagina.ponerURL('mapa', 'plano'); abrirControles(false); aPlano('elegido'); $('t-mapa').scrollIntoView({ block: 'nearest' }); })));
  }

  function pintarPlano() {
    const x = t();
    pintar($('mapa-motivo'), modo === '2d' && x.planoPor[motivo] && p('caption-2 apoyo', x.planoPor[motivo]),
      modo === '2d' && motivo !== 'sin_webgl2' && h('div', { clase: 'acciones' }, h('button', { type: 'button', id: 'usar-3d', clase: 'boton boton-secundario button-sm', onclick: a3D }, x.usar3d)));
  }

  function textos() {
    escena?.idioma(pagina.idioma());
    $('hora').setAttribute('aria-label', t().tiempoRotulo);
    $('tiempo').setAttribute('aria-label', t().tiempoRotulo);
    $('abrir-controles').textContent = t().controles;
    $('sim-minuto').setAttribute('aria-label', t().simRotulo);
    $('mandos').setAttribute('aria-label', t().mover);
    plegar($('panel-respuesta').hasAttribute('data-plegada'));
    pintarMandos();
    if (simulada && escena) { const s = escena.simular(); pintarSimulada(s.minuto, s.corre); }
  }

  // En pantallas angostas la barra va pegada al mapa y lo demás (leyenda, nubes y rayos) baja debajo de la respuesta.
  const ancha = matchMedia('(min-width: 1080px)');
  const acomodar = () => $(ancha.matches ? 'tiempo' : 'cielo').append($('cielo-texto'));

  // ---------- arranque
  mostrarModo();
  acomodar();
  ancha.addEventListener('change', acomodar);
  $('hora').addEventListener('input', (ev) => moverHora(Number(ev.target.value)));
  $('volver-ahora').addEventListener('click', () => { volverAhora(); $('hora').focus({ preventScroll: true }); });
  $('ver-simulada').addEventListener('click', verSimulada);
  $('sim-correr').addEventListener('click', () => escena?.simular({ correr: !escena.simular().corre }));
  $('sim-minuto').addEventListener('input', (ev) => escena?.simular({ minuto: Number(ev.target.value), correr: false }));
  $('salir-simulada').addEventListener('click', salirDeSimulada);
  $('abrir-controles').addEventListener('click', () => { pintarControles(); abrirControles($('controles').hidden); });
  $('explorar').addEventListener('click', () => abrirExplorar());
  $('salir-explorar').addEventListener('click', () => salirExplorar());
  $('plegar').addEventListener('click', () => plegar(!$('panel-respuesta').hasAttribute('data-plegada')));
  $('m-acercar').addEventListener('click', () => escena?.acercarAlCentro(1.7));
  $('m-alejar').addEventListener('click', () => escena?.acercarAlCentro(1 / 1.7));
  $('m-norte').addEventListener('click', () => escena?.verNorte());
  $('m-valle').addEventListener('click', () => escena?.verValle());
  $('m-cuadra').addEventListener('click', () => { const { punto } = pagina.estado(); if (punto) escena?.irA(punto.lat, punto.lon); });
  $('m-capas').addEventListener('click', () => { pintarControles(); abrirControles($('controles').hidden); });
  addEventListener('popstate', alMoverHistorial);
  for (const tipo of ['touchmove', 'gesturestart', 'gesturechange']) document.addEventListener(tipo, delMapa, { passive: false });
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    if (!$('controles').hidden) cerrarControles(); else if (explorando) salirExplorar(); else if (simulada) salirDeSimulada();
  });
  // La rueda acerca el mapa. Si la página ya venía bajando y el mapa pasa bajo el cursor, el giro sigue siendo de la página.
  let bajandoMs = 0;
  addEventListener('scroll', () => { bajandoMs = Date.now(); }, { passive: true });
  $('escena').addEventListener('wheel', (ev) => { if (!explorando && !ev.ctrlKey && !ev.metaKey && Date.now() - bajandoMs < 250) ev.stopPropagation(); }, { capture: true, passive: true });
  quieto.addEventListener('change', () => { if (escena) { if (simulada) salirDeSimulada(); soltarEscena(); puntoVisto = undefined; traerEscena(); } });
  const ojo = new ResizeObserver(medir);
  for (const s of ['#cabeza', '#portada', '#buscar', '#panel-respuesta', '#tiempo', '#simulacion', '#ventana', '#mandos', '#viajes', '#credito-mapa']) ojo.observe(document.querySelector(s));

  return {
    es3D: () => modo === '3d',
    ahorro: () => conexion?.saveData === true,
    leer, leerRayos,
    /** rayos.json tal como llegó, o undefined. Qué se puede decir de él lo decide datos-mapa.js. */
    rayos: () => C.rayos.datos,
    textos,
    explorando: () => explorando,
    salirExplorar,
    /** Al recargar con el mapa a pantalla completa, sigue ahí. */
    retomar() { if (history.state?.explorar === true) { if (modo === '3d') abrirExplorar(false); else history.replaceState({ explorar: false }, ''); } },
    /** Se llama en cada pintado de la página. */
    pintar() {
      pintarPlano();
      if (modo !== '3d') return;
      $('ver-simulada').disabled = !lista;
      $('explorar').disabled = !lista;
      pintarMandos();
      if (!$('controles').hidden) pintarControles();
      traerEscena();
      alimentar();
      irAlPunto();
      pintarTiempo();
      medir();
    },
  };
}
