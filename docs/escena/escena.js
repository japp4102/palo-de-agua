// Escena 3D del Valle de Aburrá. Solo dibuja lo que recibe en poner(); sin dato no hay lluvia, nubes ni rayos.
//
//   const e = crearEscena(lienzo, { baseGeo: 'geo/', calidad: 'auto', movimiento: true, alTocar, alFallar, idioma });
//   e.poner({ horaMs, punto, estaciones, modelo, nubes, rayos, simulada });
//
// Además de lo acordado ofrece: ocupado(), girar(), inclinar(), acercar(), verCielo(), desplazar(), irA(), seVe(), asomar(),
// verNorte(), gestos(modo), idioma(), y las opciones
// margenes, gestos ('pagina' | 'completo'), alElegirEstacion(id), alSimular(minuto, corre), alManejar() cuando alguien
// mueve el mapa y alMirar({ giro, incl, dist }) cuando cambia lo que se mira.
// La tormenta simulada se maneja con simular({ minuto, correr }).
import { astros, posiciones } from './astros.js';
import { NIVELES, crearGobernador, escala, nivelInicial } from './calidad.js';
import { LIMITES, VALLE, crearCamara } from './camara.js';
import { LADO, campoReal, mide, nubesVigentes } from './campo.js';
import { crearDibujo, luzDe } from './dibujo.js';
import { crearEdificios } from './edificios.js';
import { crearVias } from './vias.js';
import { crearVias3d } from './vias3d.js';
import { crearCapaMetro } from './metro.js';
import { crearRio } from './rio.js';
import { aX, aZ, limitar } from './geo.js';
import { conectarGestos } from './gestos.js';
import { abrirGL } from './gl.js';
import { horaDe, textosDe } from './idioma.js';
import { crearMarcas } from './marcas.js';
import { crearTerreno, leerImagen, visor } from './relieve.js';
import { MINUTOS, MINUTOS_POR_SEGUNDO, VISTA_TORMENTA, brillo, campoSimulado, crearTormenta } from './simulada.js';

export { astros };
/** Los datos de lluvia, nubes y rayos valen para su hora. Si el cielo se mueve más que esto, se ocultan. */
export const TOLERANCIA_MS = 15 * 6e4;
/** Desde esta inclinación, en grados, ya se está mirando desde arriba. */
export const MIRANDO_ARRIBA = 0;
export const DESDE_ARRIBA = 62;
/** Si la página deja de llamar a poner() por este tiempo, los datos ya no se muestran como actuales. */
export const CADUCAN_MS = 30 * 6e4;

const leerRayos = (r) => (Array.isArray(r) ? r : r?.rayos ?? [])
  .map(([lon, lat, s, energia = 0]) => ({ lon, lat, ms: s * 1000, energia }))
  .filter((k) => Number.isFinite(k.lon) && Number.isFinite(k.lat) && Number.isFinite(k.ms));

export function crearEscena(lienzo, opciones = {}) {
  const op = { baseGeo: 'geo/', calidad: 'auto', movimiento: true, idioma: 'es', gestos: 'pagina', margenes: {}, ...opciones };
  const base = op.baseGeo.endsWith('/') ? op.baseGeo : `${op.baseGeo}/`;
  const quieto = !op.movimiento;
  const fin = new AbortController();
  const vivo = () => !fin.signal.aborted;
  const oir = (nodo, tipo, f) => nodo.addEventListener(tipo, f, { signal: fin.signal });
  let textos = textosDe(op.idioma);

  // --- capa 2D encima del lienzo, sin tocar el HTML de la página ---
  const capa2d = document.createElement('canvas');
  capa2d.setAttribute('aria-hidden', 'true');
  Object.assign(capa2d.style, { position: 'absolute', pointerEvents: 'none', left: '0', top: '0' });
  lienzo.after(capa2d);
  const atributos = ['role', 'tabindex', 'aria-label', 'aria-roledescription', 'aria-keyshortcuts'];
  const originales = atributos.map((a) => [a, lienzo.getAttribute(a)]);

  const terreno = crearTerreno();
  const camara = crearCamara(terreno.altura);
  const marcas = crearMarcas({ lienzo: capa2d, camara, terreno, textos: () => textos });
  const tormenta = crearTormenta();
  const capas = { nubes: true, lluvia: true, rayos: true, edificios: true, estaciones: true, nombres: true, metro: true, calles: true };

  let datos = { horaMs: Date.now(), punto: null, estaciones: [], modelo: null, nubes: null, rayos: [], simulada: false };
  let recibidoEn = Date.now(); // el reloj de la pared sigue aunque el celular se duerma
  let horaFija = null;
  let margen = { arriba: 0, derecha: 0, abajo: 0, izquierda: 0, ...op.margenes };
  let margenPedido = margen;
  let zonas = [];
  let campo = new Uint8Array(LADO * LADO * 4);
  let campoSucio = true;
  let minutoSim = null;
  let conDetalle = false;
  const sim = { minuto: 0, corre: !quieto };
  let huboNubes = false;
  let resumen = { llueve: false, hayNubes: false };

  let g = null;
  let dibujo = null;
  let casas = null;
  let vias = null;
  let metro = null;
  let vias3d = null;
  let rio = null;
  let gobernador = null;
  let W = 0;
  let H = 0;
  let enPantalla = true;
  let pausada = false;
  let animacion = 0;
  let previo = 0;
  let reloj = 0; // segundos de animación; se detiene con la escena
  let velo = 1;
  let sucio = true;
  let mira = false;
  let listo = false;
  let msCuadro = 0;
  let activoHasta = 0;
  let avisada = null; // la última mirada que se le contó a la página
  let tentativo = null; // dónde quedaría el pin mientras se sabe si el toque era uno solo

  const ahora = () => datos.horaMs + (Date.now() - recibidoEn);
  const horaCielo = () => horaFija ?? ahora();
  const datosVigentes = () => datos.simulada || (Date.now() - recibidoEn <= CADUCAN_MS && Math.abs(horaCielo() - ahora()) <= TOLERANCIA_MS);
  const tocarCuadro = () => { sucio = true; arrancar(); };

  function fallar(motivo) {
    if (!vivo()) return;
    destruir();
    op.alFallar?.(motivo);
  }

  // --- datos ---
  function describir() {
    const e = datos.estaciones.filter((x) => mide(x) && !x.otraVertiente); // la misma cuenta del titular
    const texto = datos.simulada ? textos.lienzoSimulado : textos.lienzo({
      hora: horaDe(datos.horaMs, op.idioma), miden: e.length, llueve: e.filter((x) => x.mmh >= 0.1).length,
      modelo: (datos.modelo?.puntos ?? []).filter((p) => p.mmh >= 0.1).length, nubes: nubesVigentes(datos.nubes, ahora()),
      rayos: datos.rayos.filter((r) => ahora() - r.ms <= 36e5 && r.ms <= ahora()).length,
    });
    lienzo.setAttribute('aria-label', `${texto.replace(/\s+/g, ' ').trim()} ${textos.teclas}`);
    lienzo.setAttribute('aria-roledescription', textos.rol);
  }
  function resumir() {
    let llueve = false;
    let hayNubes = false;
    for (let k = 0; k < campo.length; k += 4) { if (campo[k] || campo[k + 1]) llueve = true; if (campo[k + 2] > 3) hayNubes = true; if (llueve && hayNubes) break; }
    resumen = { llueve, hayNubes };
  }
  function actualizarCampo() {
    if (datos.simulada) {
      const min = sim.minuto;
      if (!campoSucio && minutoSim !== null && Math.abs(min - minutoSim) < 0.4) return;
      minutoSim = min;
      campo = campoSimulado(min, campo);
    } else {
      const conNubes = nubesVigentes(datos.nubes, ahora());
      if (!campoSucio && conNubes === huboNubes) return;
      huboNubes = conNubes;
      campo = campoReal(conNubes ? datos : { ...datos, nubes: null }, campo);
    }
    campoSucio = false;
    resumir();
    dibujo.campo(campo);
  }

  // --- tamaño y calidad ---
  const nivel = () => gobernador.detalle;
  let nitido = false; // cámara detenida y lienzo a toda resolución
  let asentado = false; // terminó de cargar: desde aquí se juzga la velocidad
  let listoEn = 0;
  let movidaEn = 0;
  let mirada = '';
  function medir() { redimensionar(); tocarCuadro(); }
  function redimensionar() {
    const r = lienzo.getBoundingClientRect();
    W = Math.max(1, Math.round(r.width));
    H = Math.max(1, Math.round(r.height));
    Object.assign(capa2d.style, { left: `${lienzo.offsetLeft}px`, top: `${lienzo.offsetTop}px`, width: `${W}px`, height: `${H}px` });
    if (gobernador) {
      const d = gobernador.escala(W, H, window.devicePixelRatio || 1, nitido, g.gl.getParameter(g.gl.SAMPLES));
      const [w, h] = [Math.round(W * d), Math.round(H * d)];
      if (lienzo.width !== w || lienzo.height !== h) { lienzo.width = w; lienzo.height = h; }
      const d2 = gobernador.escalaNombres(W, H, window.devicePixelRatio || 1);
      const [w2, h2] = [Math.round(W * d2), Math.round(H * d2)];
      if (capa2d.width !== w2 || capa2d.height !== h2) { capa2d.width = w2; capa2d.height = h2; }
    }
  }
  /** La inclinación de un vuelo: si se mira desde arriba, así se queda. */
  const ladeada = (incl) => (camara.meta.incl > DESDE_ARRIBA ? camara.meta.incl : incl);
  const libre = () => ({ x: margen.izquierda + 6, y: margen.arriba + 6, ancho: Math.max(60, W - margen.izquierda - margen.derecha - 12), alto: Math.max(60, H - margen.arriba - margen.abajo - 12) });

  // --- cuadro ---
  function arrancar() {
    if (!animacion && vivo() && dibujo && !pausada && enPantalla && !document.hidden) {
      previo = 0;
      gobernador.limpiar();
      animacion = requestAnimationFrame(cuadro);
    }
  }
  function detener() { cancelAnimationFrame(animacion); animacion = 0; }

  function cuadro(ms) {
    animacion = 0;
    if (!vivo() || pausada || !enPantalla || document.hidden) return;
    const dt = previo ? (ms - previo) / 1000 : 0.016;
    // Tope de 60 por segundo en pantallas rápidas. Si hace rato nadie toca la escena, 30 con lluvia y 10 sin ella.
    const tope = ms < activoHasta || !listo ? 0.0112 : resumen.llueve ? 0.0285 : 0.095;
    if (previo && dt < tope && !op.sinTope) { animacion = requestAnimationFrame(cuadro); return; }
    previo = ms;
    const paso = Math.min(dt, 0.1);
    if (!quieto) reloj += paso;
    if (datos.simulada && sim.corre && listo) {
      sim.minuto += paso * MINUTOS_POR_SEGUNDO;
      if (sim.minuto > MINUTOS) { sim.minuto = 0; tormenta.reiniciar(reloj); }
      op.alSimular?.(sim.minuto, true);
    }
    const movio = quieto ? (camara.saltar(), false) : camara.paso(paso);
    const cede = seguirMargen(paso);
    if (movio || cede) activoHasta = Math.max(activoHasta, ms + 1500);
    nitidez(ms, dt, tope, cede);

    const meta = datosVigentes() ? 1 : 0;
    velo = quieto ? meta : velo + limitar(meta - velo, -paso * 2.5, paso * 2.5);
    actualizarCampo();
    if (!quieto || sucio) {
      const t0 = performance.now();
      pintar(paso);
      msCuadro = msCuadro * 0.9 + (performance.now() - t0) * 0.1;
    }
    sucio = false;
    // Con la escena quieta solo se vuelve a pintar si algo cambia o faltan edificios por llegar.
    const faltan = casas.pendientes || vias.pendientes || vias3d.pendientes || vias3d.faltaArmar || rio.pendientes || metro.pendientes || dibujo.arboles.pendientes;
    if (!quieto || faltan || (!nitido && !gobernador.sinNitidez && (asentado || (listo && conDetalle)))) { if (quieto && faltan) sucio = true; animacion = requestAnimationFrame(cuadro); }
  }

  /** Mide la velocidad y, con la cámara detenida, sube la resolución del lienzo (solo cambia al parar y al moverse). */
  function nitidez(ms, dt, tope, cede) {
    const c = camara.actual;
    const ahoraMira = `${c.lat} ${c.lon} ${c.dist} ${c.giro} ${c.incl}`;
    if (cede || ahoraMira !== mirada) { mirada = ahoraMira; movidaEn = ms; }
    if (listo && !asentado) {
      listoEn ||= ms;
      // Con señal mala pueden quedar pedidos colgados: a los 30 s se juzga de todos modos.
      asentado = (conDetalle && !casas.pendientes && !vias.pendientes && !vias3d.pendientes && !vias3d.faltaArmar && !rio.pendientes && !metro.pendientes && !dibujo.arboles.pendientes) || ms - listoEn > 30000;
    }
    gobernador.descansar(dt);
    const antes = nitido;
    nitido = asentado && !gobernador.sinNitidez && ms - movidaEn > 350;
    if (nitido !== antes) { redimensionar(); sucio = true; return; } // el cuadro del cambio no se mide
    if (quieto) return;
    if (nitido) gobernador.medirQuieto(dt, Math.max(tope, 1 / 30));
    else if (ms < activoHasta) gobernador.medir(dt, op.calidad === 'auto', !asentado);
  }

  /** Cuando la hoja sube o baja, la vista se corre con ella y no de un salto. */
  function seguirMargen(dt) {
    if (margen === margenPedido) return false;
    const k = quieto || !listo ? 1 : 1 - Math.exp(-dt * 14);
    const lados = Object.keys(margenPedido);
    margen = lados.every((l) => Math.abs(margenPedido[l] - margen[l]) * (1 - k) < 0.5) ? margenPedido
      : Object.fromEntries(lados.map((l) => [l, margen[l] + (margenPedido[l] - margen[l]) * k]));
    return true;
  }
  /** Avisa a la página cuando lo que se mira cambió lo suficiente para cambiar un botón. */
  function avisarMirada() {
    const { giro, incl, dist, lat, lon } = camara.actual;
    const v = avisada;
    if (v && Math.abs(giro - v.giro) < 0.4 && Math.abs(incl - v.incl) < 0.5 && Math.abs(Math.log(dist / v.dist)) < 0.02 && (Math.abs(lat - v.lat) + Math.abs(lon - v.lon)) * 111 < dist * 0.04) return;
    avisada = { giro, incl, dist, lat, lon };
    op.alMirar?.({ giro, incl, dist });
  }

  function pintar(dt) {
    const cielo = posiciones(horaCielo());
    const vista = camara.calcular(W, H, margen);
    const { dist } = camara.actual;
    avisarMirada();
    const rayos = new Float32Array(12);
    if (datos.simulada && sim.corre) {
      tormenta.paso(reloj, sim.minuto);
      if (capas.rayos) tormenta.rayos.slice(-3).forEach((r, i) => rayos.set([r.x, r.z, 0, brillo(reloj - r.t) * 0.9], i * 4));
    }
    dibujo.cuadro({
      w: lienzo.width, h: lienzo.height, t: quieto ? 40 : reloj, quieto, vista, cielo, luz: luzDe(cielo), nivel: nivel(), capas, velo, rayos, dist,
      ...resumen, vias, vias3d, rio, metro: capas.metro ? metro.cuadro({ ms: horaCielo(), dist, foco: vista.foco, ojo: vista.ojo }) : null, casas: capas.edificios ? casas.elegir({ dist, conCentro: conDetalle, ojo: vista.ojo, foco: vista.foco, ve: visor(vista.M), nivel: nivel(), t: () => reloj, quieto }) : [],
    });
    const z = libre();
    marcas.pintar({
      W, H, densidad: capa2d.width / W, t: reloj, dt, quieto, libre: z, ocupadas: zonas, nivel: nivel(), calles: capas.nombres ? [...vias3d.nombres(vista.foco, dist), ...vias.nombres(vista.foco, dist)] : [], paradas: capas.metro && capas.nombres ? metro.rotulos(vista.foco, dist, horaCielo()) : [], punto: datos.punto, tentativo,
      estaciones: datos.estaciones, rayos: datos.rayos, tormenta: datos.simulada ? tormenta.rayos : null, verDatos: velo > 0.5, capas, dist,
      ahoraMs: ahora(), idioma: op.idioma, mira: mira ? centro() : null,
    });
  }

  // --- manejo ---
  const centro = () => { const v = camara.vista; return [W * (0.5 + v.sx / 2), H * (0.5 - v.sy / 2)]; };
  const sueloEn = camara.sueloEn;
  const despertar = () => { activoHasta = performance.now() + 4000; tocarCuadro(); };
  function ponerHora(ms) { horaFija = ms; marcas.olvidar(); despertar(); }
  const manejar = () => { op.alManejar?.(); despertar(); };
  const acciones = {
    mover(m) { camara.mover(m); manejar(); },
    desplazar(derecha, adelante) { camara.desplazar(derecha, adelante); manejar(); },
    orbitar(giro, incl, conSuelo) { camara.orbitar(giro, incl, conSuelo); manejar(); },
    /** true si la mirada está por encima del horizonte y casi no hay suelo en el cuadro. */
    sinMapa: () => camara.actual.incl < MIRANDO_ARRIBA,
    tomar(x, y) { camara.tomar(x, y); manejar(); },
    llevar(x, y, m) { camara.llevar(x, y, m); manejar(); },
    acercarA(x, y, cuanto) { camara.acercarA(x, y, cuanto); manejar(); },
    soltar(ms) { if (quieto) camara.frenar(); else camara.soltar(ms); despertar(); },
    frenar() { camara.frenar(); tocarCuadro(); },
    enElLimite: (lejos) => camara.enElLimite(lejos),
    buscar: (x, y) => marcas.buscar(x, y),
    /** Señala de una vez lo que se tocó; con null quita la señal. */
    marcar(p) {
      const q = p && marcas.buscar(...p);
      tentativo = !p ? null : q ?? sueloEn(...p);
      despertar();
    },
    tocar(x, y) {
      const q = marcas.buscar(x, y);
      if (q?.tipo === 'estacion') { op.alElegirEstacion?.(q.id); op.alTocar?.(q.lat, q.lon, { estacion: q.id }); return; }
      const p = sueloEn(x, y);
      if (p) op.alTocar?.(p.lat, p.lon, { estacion: null });
    },
    elegirCentro() { const p = sueloEn(...centro()); if (p) op.alTocar?.(p.lat, p.lon, { estacion: null }); },
    usarTeclado(v) { if (mira !== v) { mira = v; tocarCuadro(); } },
    verValle: () => escena.verValle(),
    verNorte: () => escena.verNorte(),
    verCielo: (cual) => escena.verCielo(cual),
  };

  const escena = {
    poner(nuevo) {
      const antes = datos.simulada;
      datos = { ...datos, ...nuevo, simulada: Boolean(nuevo.simulada ?? datos.simulada) };
      // Solo una hora nueva renueva la vigencia: cambiar el punto o la capa no vuelve actuales los datos viejos.
      if (Number.isFinite(nuevo.horaMs)) { datos.horaMs = nuevo.horaMs; recibidoEn = Date.now(); }
      datos.estaciones = datos.estaciones ?? [];
      if ('rayos' in nuevo) datos.rayos = leerRayos(nuevo.rayos);
      if (antes !== datos.simulada) { tormenta.reiniciar(reloj); minutoSim = null; Object.assign(sim, { minuto: quieto ? 30 : 0, corre: !quieto }); marcas.olvidar(); }
      campoSucio = true;
      describir();
      despertar();
    },
    hora(ms) { ponerHora(ms ?? null); },
    /** Lleva la vista a un punto. Con hacia (otro punto, por ejemplo la estación donde llueve) caben los dos. */
    volarA(lat, lon, dist = 5, hacia = null) {
      if (hacia) { const v = camara.entre({ lat, lon }, hacia); camara.volar({ ...v, incl: ladeada(v.incl) }); despertar(); return; }
      camara.volar({ lat, lon, dist: Math.min(camara.actual.dist, dist), incl: ladeada(limitar(camara.actual.incl, 20, 40)) });
      despertar();
    },
    /** Va al punto a esa distancia exacta, se esté más cerca o más lejos. */
    irA(lat, lon, dist = 1.6) { camara.volar({ lat, lon, dist, incl: ladeada(limitar(camara.actual.incl, 24, 45)) }); despertar(); },
    /** true si el punto cae dentro del cuadro, aunque algo de la página lo tape. */
    seVe(lat, lon) {
      const [x, y, w] = camara.proyectar(aX(lon), terreno.altura(lat, lon), aZ(lat));
      return w > 0 && x > 0 && x < W && y > 0 && y < H;
    },
    /** Si el punto no se ve en lo que la página deja libre, lo trae sin cambiar la distancia ni el rumbo. */
    asomar(lat, lon) {
      const [x, y, w] = camara.proyectar(aX(lon), terreno.altura(lat, lon), aZ(lat));
      const z = libre();
      const aire = 28;
      // El pin sube unos 40 puntos desde el suelo: tampoco queda bajo el crédito ni bajo un botón.
      const bajoAlgo = zonas.some((o) => x + 16 > o.x && x - 16 < o.x + o.ancho && y + 8 > o.y && y - 48 < o.y + o.alto);
      if (w > 0 && !bajoAlgo && x > z.x + aire && x < z.x + z.ancho - aire && y > z.y + aire && y < z.y + z.alto - aire) return;
      camara.volar({ lat, lon });
      despertar();
    },
    /** El norte arriba. */
    verNorte() { camara.volar({ giro: 0 }, 7); despertar(); },
    verValle() { const v = datos.simulada ? VISTA_TORMENTA : VALLE; camara.volar({ ...v, incl: ladeada(v.incl) }); despertar(); },
    /** Desde arriba, como un plano, o inclinada, para ver el relieve y los edificios. Los vuelos conservan la que esté puesta. */
    desdeArriba(v) { camara.volar({ incl: v ? LIMITES.incl[1] : 34 }, 7); despertar(); },
    simular({ minuto, correr } = {}) {
      if (Number.isFinite(minuto)) sim.minuto = limitar(minuto, 0, MINUTOS);
      if (correr !== undefined) sim.corre = Boolean(correr) && !quieto;
      op.alSimular?.(sim.minuto, sim.corre);
      despertar();
      return { ...sim };
    },
    /** Gira la mirada hacia 'sol' o 'luna'. Devuelve false si está bajo el horizonte. */
    verCielo(cual) {
      const a = posiciones(horaCielo())[cual];
      if (!a || a.altura < -2) return false;
      camara.volar({ ...camara.haciaElCielo(a, W, H, margen), dist: Math.max(camara.meta.dist, 9) });
      despertar();
      return true;
    },
    girar(grados) { acciones.mover({ giro: grados }); },
    inclinar(grados) { acciones.mover({ incl: grados }); },
    desplazar(derecha, adelante) { acciones.desplazar(derecha, adelante); },
    /** Acerca hacia el centro de lo que queda libre. */
    acercarAlCentro(factor = 1.5) { acciones.acercarA(...centro(), 1 / factor); },
    /** 'pagina': un dedo en vertical es de la página. 'completo': todos los dedos son del mapa. 'libre': la persona agrandó la página. */
    gestos(modo) { op.gestos = modo; mano.modo(modo); },
    /** Con un punto elegido a la vista, al acercar el punto va hacia el centro de lo que queda libre y no hacia un borde. */
    acercar(factor = 1.35) {
      const { meta } = camara; const antes = meta.dist; const q = datos.punto;
      acciones.mover({ zoom: 1 / factor });
      if (!q) return;
      const [x, y, w] = camara.proyectar(aX(q.lon), terreno.altura(q.lat, q.lon), aZ(q.lat));
      if (w <= 0 || x < 0 || y < 0 || x > W || y > H) return;
      const k = Math.min(1, meta.dist / antes) ** 2;
      meta.lat = q.lat + (meta.lat - q.lat) * k; meta.lon = q.lon + (meta.lon - q.lon) * k;
    },
    capa(nombre, v) { if (nombre in capas) { capas[nombre] = Boolean(v); despertar(); } },
    /** margenes: puntos ocupados en cada borde (la vista se centra en lo que queda). rectangulos: [{x, y, ancho, alto}] sobre el lienzo. */
    ocupado(margenes = {}, rectangulos = []) {
      margenPedido = { arriba: 0, derecha: 0, abajo: 0, izquierda: 0, ...margenes };
      zonas = rectangulos;
      tocarCuadro();
    },
    idioma(i) { op.idioma = i; textos = textosDe(i); marcas.olvidar(); describir(); tocarCuadro(); },
    pausar() { pausada = true; detener(); },
    seguir() { pausada = false; tocarCuadro(); },
    destruir,
    estado: () => ({
      fps: gobernador?.fps ? Math.round(gobernador.fps) : null, calidad: gobernador?.nivel ?? null, triangulos: Math.round(dibujo?.triangulos ?? 0), listo,
      horaMs: horaCielo(), datosVisibles: datosVigentes(), nubes: resumen.hayNubes, llueve: resumen.llueve, simulada: datos.simulada,
      edificios: casas ? { cuadros: casas.cargados, falla: casas.falla } : null, msCuadro: Math.round(msCuadro * 100) / 100,
      resolucion: [lienzo.width, lienzo.height], dibujante: vivo() ? g?.dibujante() ?? null : null, recursos: vivo() ? g?.cuenta() ?? null : null,
      camara: { ...camara.actual, ojo: camara.vista.ojo },
    }),
  };

  function destruir() {
    if (!vivo()) return;
    fin.abort();
    detener();
    mano.soltar();
    vigia.disconnect();
    observador.disconnect();
    g?.destruir();
    capa2d.width = 0;
    capa2d.remove();
    for (const [a, v] of originales) { if (v === null) lienzo.removeAttribute(a); else lienzo.setAttribute(a, v); }
    campo = null;
    dibujo = null;
    casas = null;
    vias = null;
    metro = null;
    rio = null;
    terreno.poner(null);
  }

  // --- arranque por etapas ---
  lienzo.setAttribute('role', 'application');
  lienzo.setAttribute('tabindex', lienzo.getAttribute('tabindex') ?? '0');
  describir();
  camara.saltar();
  const mano = conectarGestos(lienzo, acciones, { gestos: op.gestos });
  const vigia = new IntersectionObserver(([e]) => { enPantalla = e.isIntersecting; if (enPantalla) tocarCuadro(); else detener(); });
  vigia.observe(lienzo);
  const observador = new ResizeObserver(medir);
  observador.observe(lienzo);
  oir(document, 'visibilitychange', () => (document.hidden ? detener() : tocarCuadro()));
  oir(window, 'resize', medir);

  (async () => {
    // Primero un relieve ligero, para que la primera imagen no espere al completo (716 KB) con mala señal.
    const pedirRelieve = leerImagen(`${base}relieve_ligero.png`, fin.signal).catch(() => leerImagen(`${base}relieve.png`, fin.signal));
    const pedirCalles = leerImagen(`${base}calles_ligera.png`, fin.signal).catch(() => leerImagen(`${base}calles.png`, fin.signal));
    pedirRelieve.catch(() => {});
    pedirCalles.catch(() => {});
    g = await abrirGL(lienzo, op.calidad !== 'liviana');
    if (!vivo()) return;
    if (!g) { fallar('sin_webgl2'); return; }
    oir(lienzo, 'webglcontextlost', () => fallar('contexto_perdido'));
    try {
      await g.compilar(vivo);
      if (!vivo()) return;
      const inicial = NIVELES[op.calidad] ? op.calidad : nivelInicial({
        tactil: matchMedia('(pointer: coarse)').matches, nucleos: navigator.hardwareConcurrency, memoria: navigator.deviceMemory, dibujante: g.dibujante(),
      });
      gobernador = crearGobernador(inicial, medir, g.dibujante());
      dibujo = crearDibujo(g, terreno);
      casas = crearEdificios(g, base, fin.signal);
      vias = crearVias(g, base, fin.signal);
      vias3d = crearVias3d(g, base, fin.signal, terreno);
      rio = crearRio(g, base, fin.signal, terreno);
      metro = crearCapaMetro(g, base, fin.signal, terreno);
      dibujo.sembrar(casas, base, fin.signal);
      dibujo.vapor();
      medir(); // primero el cielo, mientras llega el relieve
    } catch (e) { console.error('escena:', e.message); fallar('sombreadores'); return; }
    try {
      const r = await pedirRelieve;
      if (!vivo()) { r.close(); return; }
      dibujo.relieve(r);
      r.close();
      tocarCuadro();
    } catch (e) { if (vivo()) { console.error('escena:', e.message); fallar('relieve'); } return; }
    try {
      const c = await pedirCalles;
      if (vivo()) dibujo.calles(c);
      c.close();
    } catch { /* sin calles el mapa sigue sirviendo */ }
    if (!vivo()) return;
    listo = true;
    despertar();
    op.alListo?.();
    const afinar = (archivo, usar, siFalla = () => {}) => leerImagen(`${base}${archivo}`, fin.signal).then((x) => { if (vivo()) { usar(x); tocarCuadro(); } x.close(); }).catch(siFalla);
    // El verde va en todas las calidades y se pide ya: sin él no nace ningún árbol, y detrás del relieve completo (1,1 MB) llegaba tarde.
    const verde = (archivo, cual, veces = 4) => afinar(archivo, (x) => dibujo.verde(x, cual), () => { if (veces > 1 && vivo()) setTimeout(() => { if (vivo()) verde(archivo, cual, veces - 1); }, 8000); });
    verde('verde.png', 'region');
    verde('verde_valle.png', 'valle');
    // El detalle (relieve completo y edificios de lejos) no compite con las lecturas de lluvia por la misma señal.
    await op.antesDelDetalle?.();
    if (!vivo()) return;
    conDetalle = true;
    tocarCuadro();
    try {
      const r = await leerImagen(`${base}relieve.png`, fin.signal);
      if (vivo()) { dibujo.relieve(r); medir(); }
      r.close();
    } catch { /* queda el ligero */ }
    // Lo que sigue solo afina la vista. En la calidad liviana, la de un celular sencillo, ni se pide.
    if (!vivo() || gobernador.nivel === 'liviana') return;
    if (gobernador.nivel === 'alta') afinar('calles.png', (x) => dibujo.calles(x));
    afinar('texturas.jpg', (x) => dibujo.fotos(x));
  })();

  return escena;
}
