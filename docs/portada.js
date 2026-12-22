// La portada: junta la escena 3D con los datos de la página. Si la escena no se puede usar, queda el mapa plano.
// La escena se carga aparte, para que la respuesta no la espere.
import { elegirMapa, estacionesDelMapa, horaDelModelo, horasConDatos, masLluvia, paradas, rayosVigentes, resumenRayos } from './datos-mapa.js';
import { horarioEspecial } from './metro.js';
import { horaCorta } from './nucleo.js';
import { PUNTOS_MODELO } from './puntos.js';
import { crearHoja } from './hoja.js';
import { conectarNombres, guiaVista, recordarGuia } from './simbolos.js';

const URL_RAYOS = 'https://raw.githubusercontent.com/japp4102/palo-de-agua/datos/rayos.json';
const MODELO_MS = 15 * 60000;
const MODELO_MAX_MS = 2 * 3600000;
const CIELO_MS = 5 * 60000;
/** Con señal lenta la escena espera a la primera respuesta, pero no más que esto. */
const ESPERA_ESCENA_MS = 6000;
/** Dónde el mapa abre a pantalla completa, con la respuesta en una hoja. La misma consulta está en tema.js. */
const APP = '(max-width: 1079px), (pointer: coarse)';
const GIRADO = 8; // grados: con menos que esto el norte ya está arriba
const DESDE_ARRIBA = 62; // la misma de escena.js
const CUADRA_KM = 0.5;
const ICONOS_CAPA = { lluvia: 'cloud-rain', nubes: 'nube', rayos: 'rayo', estaciones: 'estacion', edificios: 'edificios', metro: 'metro', nombres: 'nombres' };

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
  let app = false; // el mapa a pantalla completa, con la respuesta en la hoja
  let volviendo = false; // se pidió la entrada anterior del historial y aún no llega
  let tocado = null; // el último punto elegido sobre el mapa: ya se está mirando
  let manejadoMs = 0;
  let mirada = { giro: 0, incl: 21, dist: 13 };
  let mandos = ''; // lo último que se pintó en los símbolos
  let conBotones = false; // en el panel, mover el mapa con botones
  let guiaPuesta = false;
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
        baseGeo: 'geo/', calidad: 'auto', gestos: modoGestos(), movimiento: !quieto.matches, idioma: pagina.idioma(),
        alTocar: (lat, lon, { estacion } = {}) => { if (simulada) return; tocado = { lat, lon }; pagina.tocar(lat, lon, estacion ?? null); },
        alManejar: () => { manejadoMs = Date.now(); },
        alMirar: (v) => { mirada = v; pintarMandos(); },
        alSimular: pintarSimulada,
        antesDelDetalle: async () => { for (let i = 0; i < 40 && pagina.leyendoLluvia(); i += 1) await new Promise((r) => { setTimeout(r, 250); }); },
        alFallar: (que) => aPlano(que === 'sin_webgl2' ? 'sin_webgl2' : 'falla'),
        alListo: () => { lista = true; $('escena-carga').hidden = true; alimentar(true); irAlPunto(); if (!guiaVista() && !$('buscar').contains(document.activeElement)) abrirGuia(true); },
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
    simulada = false;
    delete html.dataset.simulada;
    modo = '2d';
    motivo = por;
    horaMs = null;
    abrirControles(false);
    abrirGuia(false);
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
  function mostrarModo() { html.dataset.mapa = modo; acomodar(); }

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
    escena.hora(horaMs);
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
    const aqui = app && punto && tocado && Math.abs(punto.lat - tocado.lat) + Math.abs(punto.lon - tocado.lon) < 1e-6;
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
    if (hoja.movida) return; // se mide cuando la hoja llega a su sitio
    const zonas = ['buscar', 'simulacion', 'mandos', 'm-norte', 'otra-hora', 'controles', 'guia', ...(app ? ['hoja'] : ['panel-respuesta', 'tiempo'])].map((id) => $(id).getBoundingClientRect()).concat(creditos).filter((r) => r.width && r.height)
      .map((r) => ({ x: Math.round(r.left - lz.left), y: Math.round(r.top - lz.top), ancho: Math.round(r.width), alto: Math.round(r.height) }));
    const margen = { arriba: Math.round(v.top - lz.top), derecha: Math.round(lz.right - v.right), abajo: Math.round(lz.bottom - Math.min(v.bottom, app && !$('controles').hidden ? $('controles').getBoundingClientRect().top : Infinity)), izquierda: Math.round(v.left - lz.left) };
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
    const vencido = horaMs === null && lista && escena?.estado().datosVisibles === false;
    if (horaMs === null) { titulo = `${x.ahora}, ${horaCorta(ahora)}`; detalle = vencido ? x.datosOcultos : ps.length < 2 ? (C.horas.fallas ? x.horasSin : x.horasCarga) : (hayMedida ? x.ahoraDetalle : x.ahoraSinMedida); }
    else if (q) { titulo = `${cuandoEs(q.iniMs)}, ${rango(q.iniMs)}`; detalle = `${q.tipo === 'pasado' ? x.modeloPasado : x.modeloFuturo} ${resumen}`; }
    else { titulo = `${cuandoEs(horaMs)}, ${horaCorta(horaMs)}`; detalle = enCurso ? x.modeloEnCurso : x.soloCielo; }
    barra.setAttribute('aria-valuetext', titulo);
    // En hora actual basta la hora; lo demás está en la nota que abre el símbolo de información.
    pintar($('tiempo-texto'), h('span', { clase: 'title-4' }, titulo), (horaMs !== null || vencido) && [' ', h('span', { clase: 'body-6 apoyo' }, detalle)], horaMs !== null && h('span', { clase: 'caption-5' }, x.sigueAhora));
    $('volver-ahora').hidden = horaMs === null;
    $('otra-hora').hidden = horaMs === null;
    // En el celular la ficha comparte la fila con los símbolos: cabe la hora; el día y el rango van en la barra
    $('otra-hora-texto').textContent = horaMs === null ? '' : horaCorta(q ? q.iniMs : horaMs);
    $('otra-hora').setAttribute('aria-label', `${titulo}. ${x.volverAhora}`);
    pintar($('cielo-texto'), horaMs === null && !vencido && p('caption-5', detalle), leyendas(ahora));
  }
  /** Qué significa lo que se ve en el mapa y de qué hora es. */
  function leyendas(ahora) {
    const x = t();
    return [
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
    abrirGuia(false);
    escena.hora(null);
    escena.poner({ horaMs: Date.now(), punto: null, estaciones: [], modelo: null, nubes: null, rayos: [], simulada: true });
    escena.verValle();
    pintarSimulada(escena.simular().minuto, !quieto.matches);
    $('sim-correr').hidden = quieto.matches;
    scrollTo({ top: 0 });
    $('salir-simulada').focus({ preventScroll: true });
    medir();
    alDiaHistorial();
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
    alDiaHistorial();
    $('m-capas').focus({ preventScroll: true });
  }

  // ---------- la aplicación del celular: el mapa a pantalla completa y la respuesta en la hoja
  const consulta = matchMedia(APP);
  const hoja = crearHoja({
    hoja: $('hoja'), manija: $('manija'), cuerpo: $('hoja-cuerpo'), quieto: () => quieto.matches,
    medir: () => {
      const arriba = $('hoja').getBoundingClientRect().top;
      const hasta = (q) => q.getBoundingClientRect().bottom - arriba + $('hoja-cuerpo').scrollTop;
      const abajo = parseFloat(getComputedStyle($('hoja-cuerpo')).paddingBottom) || 0;
      return { alto: $('hoja').offsetHeight, titulo: hasta($('titular')) + 10 + abajo, contenido: hasta($('panel-respuesta')) + abajo };
    },
    // Los símbolos suben con la hoja hasta la mitad; de ahí en adelante ella los tapa.
    alMover: (visto, alturas) => html.style.setProperty('--hoja', `${Math.min(visto, alturas.media).toFixed(1)}px`),
    alCambiar: () => { nombrarManija(); alDiaHistorial(); },
    alAsentar: (parada) => {
      medir();
      const { punto } = pagina.estado();
      // La hoja no se come el punto que se estaba mirando.
      if (parada === 'media' && punto && lista && Date.now() - manejadoMs > 600 && escena?.seVe(punto.lat, punto.lon)) escena.asomar(punto.lat, punto.lon);
    },
  });
  function nombrarManija() {
    const { parada } = hoja;
    $('manija').setAttribute('aria-label', t().manija[parada]);
    $('manija').setAttribute('aria-expanded', String(parada !== 'asomada'));
  }
  const modoGestos = () => (!app ? 'pagina' : (window.visualViewport?.scale ?? 1) > 1.02 ? 'libre' : 'completo');
  const lugares = new Map(); // de dónde salió cada parte, para devolverla
  function llevar(id, a) {
    const q = $(id);
    if (!lugares.has(id)) { const marca = document.createComment(id); q.before(marca); lugares.set(id, marca); }
    if (q.parentNode !== a) a.append(q);
  }
  const devolver = (id) => { const m = lugares.get(id); if (m && m.nextSibling !== $(id)) m.after($(id)); };
  /** Pone cada parte donde va en esta pantalla. La página de lectura es el orden original del documento. */
  function acomodar() {
    const en3d = modo === '3d';
    const v = en3d && consulta.matches;
    if (en3d) { llevar('ubicacion', $('mandos')); $('mandos').prepend($('ubicacion')); } else devolver('ubicacion');
    $('ubicacion').classList.toggle('redondo', en3d);
    if (v) {
      for (const id of ['panel-respuesta', 'contenido', 'pie-pagina']) llevar(id, $('hoja-cuerpo'));
      if (!lugares.has('tiempo')) llevar('tiempo', $('hero'));
      $('titular').after($('tiempo'));
      llevar('ajustes', $('controles-ajustes'));
    } else for (const id of ['ajustes', 'tiempo', 'pie-pagina', 'contenido', 'panel-respuesta']) devolver(id);
    if (v) html.dataset.app = 'si'; else delete html.dataset.app;
    if (app === v) return;
    app = v;
    hoja.activar(v);
    if (!v) html.style.removeProperty('--hoja');
    nombrarManija();
    escena?.gestos(modoGestos());
    if (v) scrollTo({ top: 0, behavior: 'instant' }); else abrirGuia(false);
    medidas = null;
    medir();
    alDiaHistorial();
  }

  // El gesto atrás del teléfono baja lo que esté abierto. Hay una sola entrada de más en el historial, y solo mientras algo lo está.
  const elevada = () => app && (hoja.parada !== 'asomada' || !$('controles').hidden || simulada);
  function alDiaHistorial() {
    if (volviendo) return;
    const hay = history.state?.hoja === true;
    if (elevada() && !hay) {
      history.replaceState({ ...history.state, hoja: false }, '');
      history.pushState({ hoja: true }, '');
    } else if (!elevada() && hay) { volviendo = true; history.back(); }
  }
  function alMoverHistorial(ev) {
    const va = ev.state?.hoja;
    if (typeof va !== 'boolean') { volviendo = false; return; } // no es nuestra: la persona abrió otro enlace en esta pestaña
    pagina.reponerURL();
    const propio = volviendo;
    volviendo = false;
    if (!propio && app) {
      if (va) hoja.ir('media');
      else if (!$('controles').hidden) cerrarControles();
      else if (simulada) salirDeSimulada();
      else hoja.ir('asomada');
    }
    alDiaHistorial();
  }

  // ---------- los símbolos del mapa
  function pintarMandos() {
    const x = t();
    const { punto } = pagina.estado();
    const giro = (((mirada.giro % 360) + 540) % 360) - 180;
    // Desde arriba o mirando el cielo, el botón vuelve a la vista de siempre
    const plana = mirada.incl > DESDE_ARRIBA || mirada.incl < 0;
    // El mismo botón: si el punto quedó lejos o fuera del cuadro, vuelve a él; si ya se ve, baja a la cuadra.
    const cuadra = Boolean(punto && lista && mirada.dist > 2 * CUADRA_KM && escena?.seVe(punto.lat, punto.lon));
    const rumbo = Math.round((giro + 360) / 45) % 8;
    const nueva = [pagina.idioma(), Math.round(giro), plana, Boolean(punto), cuadra, capas.metro].join();
    if (nueva === mandos) return;
    mandos = nueva;
    $('credito-metro').hidden = !capas.metro;
    $('m-norte').hidden = Math.abs(giro) < GIRADO;
    $('aguja').style.transform = `rotate(${(-giro).toFixed(1)}deg)`;
    $('m-norte').setAttribute('aria-label', x.norte(rumbo));
    $('m-punto').hidden = !punto;
    ponerSimbolo('m-punto', cuadra ? 'cuadra' : 'map-pin', cuadra ? x.verCuadra : x.volverPunto);
    ponerSimbolo('m-vista', plana ? 'cubo' : 'plano', plana ? x.ver3d : x.verArriba);
  }
  function ponerSimbolo(id, icono, nombre) {
    $(id).dataset.accion = icono;
    $(id).firstElementChild.dataset.icono = icono;
    $(id).setAttribute('aria-label', nombre);
  }
  function alPunto() {
    const { punto } = pagina.estado();
    if (!punto || !escena) return;
    if ($('m-punto').dataset.accion === 'cuadra') escena.irA(punto.lat, punto.lon, CUADRA_KM); else volarAlPunto(punto);
  }
  // Safari agranda la página con dos dedos aunque la página diga que no: sobre el mapa el gesto es del mapa. La hoja y el panel sí se dejan.
  const delMapa = (ev) => { if (app && ev.cancelable && modoGestos() !== 'libre' && ev.target.closest?.('.portada') && !ev.target.closest('.panel, .sugerencias')) ev.preventDefault(); };

  // ---------- la guía: qué hace cada símbolo. Sale sola la primera vez y se abre de nuevo desde el panel
  function abrirGuia(v) {
    if (v === !$('guia').hidden) return;
    $('guia').hidden = !v;
    guiaPuesta = v;
    if (v) { abrirControles(false); pintarGuia(); if (app) hoja.ir('asomada'); } else recordarGuia();
    medir();
  }
  function pintarGuia() {
    const x = t();
    const dedo = matchMedia('(pointer: coarse)').matches;
    const fila = ([icono, texto]) => h('li', { clase: 'guia-fila' }, h('span', { clase: 'icono', 'data-icono': icono, 'aria-hidden': 'true' }), h('span', { clase: 'body-5' }, texto));
    pintar($('guia'), h('h2', { id: 't-guia', clase: 'title-3' }, x.guiaTitulo), h('ul', { clase: 'guia-lista' }, [...x.guiaSimbolos, ...(dedo ? x.guiaDedos : x.guiaRaton)].map(fila)),
      h('button', { type: 'button', id: 'cerrar-guia', clase: 'boton boton-primario button-sm', onclick: () => { abrirGuia(false); $('m-capas').focus({ preventScroll: true }); } }, x.guiaCerrar));
  }

  // ---------- el panel: capas, vistas, ajustes y, para quien no puede o no quiere usar gestos, mover el mapa con botones
  function abrirControles(v) {
    if (v) { abrirGuia(false); pintarControles(); }
    $('controles').hidden = !v;
    $('m-capas').setAttribute('aria-expanded', String(v));
    if (v && app) $('cerrar-controles').focus({ preventScroll: true });
    medir();
    alDiaHistorial();
  }
  function cerrarControles() {
    abrirControles(false);
    $('m-capas').focus({ preventScroll: true });
  }
  function pintarControles() {
    const x = t();
    const ficha = (id, icono, nombre, f, mas = {}) => h('button', { type: 'button', id, clase: 'ficha caption-2', onclick: f, ...mas }, h('span', { clase: 'icono', 'data-icono': icono, 'aria-hidden': 'true' }), h('span', null, nombre));
    const boton = (id, rot, f) => h('button', { type: 'button', id, clase: 'boton boton-secundario button-sm', onclick: f }, rot);
    const cielo = (cual) => () => {
      const va = escena?.verCielo(cual);
      $('controles-aviso').textContent = va ? '' : t().bajoHorizonte[cual];
      if (va && app) cerrarControles(); // en el celular el panel taparía lo que se pidió ver
    };
    const grupo = (rot, ...b) => h('div', { clase: 'fichas', role: 'group', 'aria-label': rot }, b);
    const alternar = (k) => () => { capas[k] = !capas[k]; escena?.capa(k, capas[k]); pintarControles(); pintarTiempo(); pintarMandos(); medir(); };
    pintar($('controles-cuerpo'),
      grupo(x.mostrar, Object.keys(capas).filter((k) => k !== 'rayos' || simulada || pagina.hayRayos()).map((k) => ficha(`capa-${k}`, ICONOS_CAPA[k], x.capas[k], alternar(k), { 'aria-pressed': String(capas[k]) }))),
      grupo(x.irA,
        ficha('c-valle', 'valle', x.vistaTodo, () => escena?.verValle()),
        ficha('c-sol', 'sun', x.verSol, cielo('sol')), ficha('c-luna', 'moon', x.verLuna, cielo('luna')),
        !simulada && ficha('ver-simulada', 'cloud-rain', x.verSimulada, verSimulada, { disabled: !lista })),
      h('p', { clase: 'caption-2', id: 'controles-aviso', role: 'status' }),
      h('div', { clase: 'acciones' },
        h('button', { type: 'button', id: 'con-botones', clase: 'boton boton-terciario button-sm', 'aria-expanded': String(conBotones), onclick: () => { conBotones = !conBotones; pintarControles(); medir(); } }, x.conBotones),
        !simulada && h('button', { type: 'button', id: 'usar-plano', clase: 'boton boton-terciario button-sm', onclick: () => { pagina.ponerURL('mapa', 'plano'); aPlano('elegido'); $('t-mapa').scrollIntoView({ block: 'nearest' }); } }, x.usarPlano)),
      conBotones && h('div', { clase: 'acciones', role: 'group', 'aria-label': x.mover },
        boton('c-acercar', x.acercar, () => escena?.acercar(2)), boton('c-alejar', x.alejar, () => escena?.acercar(1 / 2)),
        boton('c-izq', x.girarIzq, () => escena?.girar(-20)), boton('c-der', x.girarDer, () => escena?.girar(20)),
        boton('c-arriba', x.mirarArriba, () => escena?.inclinar(-8)), boton('c-abajo', x.mirarAbajo, () => escena?.inclinar(8)),
        boton('c-ir-izq', x.irIzq, () => escena?.desplazar(-1, 0)), boton('c-ir-der', x.irDer, () => escena?.desplazar(1, 0)),
        boton('c-ir-ade', x.irAdelante, () => escena?.desplazar(0, 1)), boton('c-ir-atr', x.irAtras, () => escena?.desplazar(0, -1))));
  }

  function pintarPlano() {
    const x = t();
    pintar($('mapa-motivo'), modo === '2d' && x.planoPor[motivo] && p('caption-2 apoyo', x.planoPor[motivo]),
      modo === '2d' && motivo !== 'sin_webgl2' && h('div', { clase: 'acciones' }, h('button', { type: 'button', id: 'usar-3d', clase: 'boton boton-secundario button-sm', onclick: a3D }, x.usar3d)));
  }

  function textos() {
    escena?.idioma(pagina.idioma());
    for (const q of document.querySelectorAll('[data-nombre]')) q.setAttribute('aria-label', t()[q.dataset.nombre]);
    if (!$('ubicacion').disabled) $('ubicacion').setAttribute('aria-label', t().ubicacion);
    $('hora').setAttribute('aria-label', t().tiempoRotulo);
    $('tiempo').setAttribute('aria-label', t().tiempoRotulo);
    $('sim-minuto').setAttribute('aria-label', t().simRotulo);
    $('mandos').setAttribute('aria-label', t().mandosRotulo);
    nombrarManija();
    pintarMandos();
    if (guiaPuesta) pintarGuia();
    if (!$('controles').hidden) pintarControles();
    if (simulada && escena) { const s = escena.simular(); pintarSimulada(s.minuto, s.corre); }
  }

  // ---------- arranque
  mostrarModo();
  conectarNombres();
  consulta.addEventListener('change', acomodar);
  $('hora').addEventListener('input', (ev) => moverHora(Number(ev.target.value)));
  $('volver-ahora').addEventListener('click', () => { volverAhora(); $('hora').focus({ preventScroll: true }); });
  $('otra-hora').addEventListener('click', () => { volverAhora(); $('m-capas').focus({ preventScroll: true }); });
  $('tiempo-info').addEventListener('click', () => { const v = $('cielo-texto').hidden; $('cielo-texto').hidden = !v; $('tiempo-info').setAttribute('aria-expanded', String(v)); medir(); hoja.medir(); });
  $('sim-correr').addEventListener('click', () => escena?.simular({ correr: !escena.simular().corre }));
  $('sim-minuto').addEventListener('input', (ev) => escena?.simular({ minuto: Number(ev.target.value), correr: false }));
  $('salir-simulada').addEventListener('click', salirDeSimulada);
  $('m-acercar').addEventListener('click', () => escena?.acercarAlCentro(2));
  $('m-alejar').addEventListener('click', () => escena?.acercarAlCentro(1 / 2));
  $('m-norte').addEventListener('click', () => escena?.verNorte());
  $('m-punto').addEventListener('click', alPunto);
  $('m-vista').addEventListener('click', () => escena?.desdeArriba($('m-vista').dataset.accion === 'plano'));
  $('m-capas').addEventListener('click', () => { if ($('controles').hidden) abrirControles(true); else cerrarControles(); });
  $('cerrar-controles').addEventListener('click', cerrarControles);
  $('abrir-guia').addEventListener('click', () => { abrirGuia(true); $('cerrar-guia').focus({ preventScroll: true }); });
  // La guía se quita con un toque en cualquier parte.
  // Quien ya está buscando no necesita la guía encima
  $('buscar').addEventListener('focusin', () => { if (guiaPuesta) abrirGuia(false); });
  $('buscar').addEventListener('submit', () => { if (guiaPuesta) abrirGuia(false); }, true);
  document.addEventListener('pointerdown', (ev) => { if (guiaPuesta && !ev.target.closest?.('#cerrar-guia, #abrir-guia')) abrirGuia(false); }, { passive: true });
  addEventListener('popstate', alMoverHistorial);
  for (const tipo of ['touchmove', 'gesturestart', 'gesturechange']) document.addEventListener(tipo, delMapa, { passive: false });
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    if (guiaPuesta) abrirGuia(false); else if (!$('controles').hidden) cerrarControles(); else if (simulada) salirDeSimulada(); else if (app) hoja.ir('asomada');
  });
  // La rueda acerca el mapa. Si la página ya venía bajando y el mapa pasa bajo el cursor, el giro sigue siendo de la página.
  let bajandoMs = 0;
  addEventListener('scroll', () => { bajandoMs = Date.now(); }, { passive: true });
  $('escena').addEventListener('wheel', (ev) => { if (!app && !ev.ctrlKey && !ev.metaKey && Date.now() - bajandoMs < 250) ev.stopPropagation(); }, { capture: true, passive: true });
  quieto.addEventListener('change', () => { if (escena) { if (simulada) salirDeSimulada(); soltarEscena(); puntoVisto = undefined; traerEscena(); } });
  const ojo = new ResizeObserver(() => { medir(); hoja.medir(); });
  for (const s of ['#cabeza', '#portada', '#buscar', '#panel-respuesta', '#titular', '#tiempo', '#simulacion', '#ventana', '#mandos', '#otra-hora', '#credito-mapa', '#controles', '#guia', '#hoja']) ojo.observe(document.querySelector(s));
  window.visualViewport?.addEventListener('resize', () => {
    escena?.gestos(modoGestos());
    // Con el teclado abierto la lista del buscador termina encima de él; dvh no se entera.
    html.style.setProperty('--a-la-vista', `${Math.floor(window.visualViewport.height * window.visualViewport.scale)}px`);
  });

  return {
    es3D: () => modo === '3d',
    ahorro: () => conexion?.saveData === true,
    leer, leerRayos,
    /** rayos.json tal como llegó, o undefined. Qué se puede decir de él lo decide datos-mapa.js. */
    rayos: () => C.rayos.datos,
    textos,
    /** true si la respuesta está en la hoja, siempre a la vista. */
    explorando: () => app,
    /** Abre la hoja entera y sigue con lo que se pidió. En la página de lectura no hay nada que abrir. */
    salirExplorar(luego) { if (app) hoja.ir('completa', { salto: true }); luego?.(); },
    /** Al recargar con la hoja arriba, sigue arriba. */
    retomar() { if (history.state?.hoja === true) { if (app) hoja.ir('media', { salto: true }); else history.replaceState({ ...history.state, hoja: false }, ''); } },
    /** Se llama en cada pintado de la página. */
    pintar() {
      pintarPlano();
      if (modo !== '3d') return;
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
