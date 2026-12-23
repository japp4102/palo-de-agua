// Dibuja un cuadro completo: cielo, relieve, edificios, lluvia y nubes. No decide nada sobre los datos.
import { LADO } from './campo.js';
import { DISTANCIA_EDIFICIOS, VERTICES } from './edificios.js';
import { AMPLIA, ladoFino } from './vias.js';
import { alturasDe, mallaRelieve, visor } from './relieve.js';
import { crearArboles, dosel } from './arboles.js';
import { limitar, suave } from './geo.js';

const U = { alto: 0, calles: 1, ruido: 2, campo: 3, formas: 4, sombra: 5, vapor: 6, nube: 7, fina: 8, amplia: 9, fotos: 10, verde: 11, valle: 12, dosel: 13, linea: 14 };
const LADO_VAPOR = 64;
const mezcla = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** Luz del momento a partir de la posición del sol y la luna. */
export function luzDe({ sol, luna }) {
  const y = sol.dir[1];
  const dia = suave(-0.1, 0.3, y);
  const ocaso = Math.exp((-y * y) / 0.03);
  const deSol = suave(-0.06, 0.03, y);
  const deLuna = suave(-0.05, -0.14, y) * Math.max(0, luna.dir[1]) * luna.iluminada * 0.75;
  const usaSol = y > -0.055;
  const d = usaSol ? [sol.dir[0], y + 0.07, sol.dir[2]] : luna.dir;
  const l = Math.hypot(...d);
  const color = usaSol ? mezcla([1.42, 0.62, 0.27], [1.5, 1.4, 1.2], suave(0.02, 0.4, y)).map((v) => v * deSol) : [0.42, 0.52, 0.8].map((v) => v * deLuna);
  const ambiente = mezcla([0.05, 0.066, 0.13], [0.42, 0.5, 0.58], dia).map((v, i) => v + ocaso * [0.27, 0.22, 0.24][i]);
  return { dir: d.map((v) => v / l), color, ambiente, dia, ocaso, noche: 1 - suave(-0.05, 0.1, y) };
}

/** Un canal de la imagen, un byte por punto. */
function unCanal(imagen, canal) {
  const { width: w, height: h } = imagen;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(imagen, 0, 0);
  const o = new Uint8Array(w * h);
  // Por franjas, para no pedir de una vez cuatro bytes por punto de una imagen grande.
  for (let y = 0; y < h; y += 256) { const d = x.getImageData(0, y, w, Math.min(256, h - y)).data; for (let i = canal, k = y * w; i < d.length; i += 4, k += 1) o[k] = d[i]; }
  c.width = 0;
  return o;
}

export function crearDibujo(g, terreno) {
  const { gl } = g;
  const cuadro = g.malla([[0, g.buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])), 2]]);
  const vacia = (r8) => () => gl.texImage2D(gl.TEXTURE_2D, 0, r8 ? gl.R8 : gl.RGBA8, 1, 1, 0, r8 ? gl.RED : gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(r8 ? [0] : [128, 128, 255, 0]));
  let malla = null;
  let salto = 0;
  let hayRelieve = false;
  let sombraDe = [0, 0, 0];
  let nube = null;
  let nivelPuesto = null;
  let gotas = null;
  let cortinas = null;
  let triangulos = 0;
  let dSombra = null;
  const LS = [352, 340];

  // Ruido 2D repetible para el grano del terreno y el movimiento de las nubes sobre el suelo.
  g.textura(U.ruido, () => {
    const n = 512;
    const o = new Uint8Array(n * n);
    let s = 7;
    const r = Array.from({ length: 4096 }, () => (s = (s * 16807) % 2147483647) / 2147483647);
    for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) {
      const i = x >> 3; const j = y >> 3;
      let a = (x & 7) / 8; let b = (y & 7) / 8;
      a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
      const q = (p, w) => r[((j + w) & 63) * 64 + ((i + p) & 63)];
      o[y * n + x] = 255 * ((q(0, 0) * (1 - a) + q(1, 0) * a) * (1 - b) + (q(0, 1) * (1 - a) + q(1, 1) * a) * b);
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, n, n, 0, gl.RED, gl.UNSIGNED_BYTE, o);
  }, { repetir: true, mip: true });
  const tCampo = g.textura(U.campo, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, LADO, LADO, 0, gl.RGBA, gl.UNSIGNED_BYTE, null));
  g.textura(U.alto, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, 2, 2, 0, gl.RED, gl.FLOAT, new Float32Array(4).fill(2.7)));
  g.textura(U.calles, vacia(true));
  g.textura(U.formas, vacia(false));
  const tSombra = g.textura(U.sombra, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, ...LS, 0, gl.RGBA, gl.UNSIGNED_BYTE, null));
  g.textura(U.nube, vacia(false));
  g.textura(U.fina, vacia(false));
  g.textura(U.amplia, vacia(false));
  g.textura(U.linea, vacia(false));
  g.textura(U.verde, vacia(true));
  g.textura(U.valle, vacia(true));
  g.textura(U.dosel, vacia(false));
  g.textura(U.fotos, () => gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, 1, 1, 4, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(16)), { tipo: gl.TEXTURE_2D_ARRAY });
  let hayFotos = 0;
  let aguaVista = null;
  let bosque = null; // siembra de árboles: escena.js la conecta con los edificios y las calles
  let cuadrosCasas = null;
  let grados = 0;
  let ventanas = null; // [{x0, z0, lado, t, d}] fina y amplia
  let trazo = null; // el trazo exacto de la ventana fina: {t, z, d}

  const azar = (n, k) => { let s = 11; return new Float32Array(Array.from({ length: n * k }, () => (s = (s * 16807) % 2147483647) / 2147483647)); };

  function programa(nombre, e) {
    const { p, u } = g.programas[nombre];
    gl.useProgram(p);
    for (const [k, v] of Object.entries(U)) { const l = u[`t${k[0].toUpperCase()}${k.slice(1)}`]; if (l) gl.uniform1i(l, v); }
    if (!e) return u;
    e.vias3d?.uniformes(u);
    const { vista: v, luz, cielo } = e;
    const f3 = (k, x) => u[k] && gl.uniform3fv(u[k], x);
    const f1 = (k, x) => u[k] && gl.uniform1f(u[k], x);
    if (u.uV) gl.uniformMatrix4fv(u.uV, false, v.m);
    f3('uOjo', v.ojo); f3('uF', v.F); f3('uD', v.X); f3('uA', v.Y); f3('uSol', cielo.sol.dir); f3('uLuna', cielo.luna.dir);
    f3('uLuz', luz.dir); f3('uLuzColor', luz.color); f3('uAmbiente', luz.ambiente);
    if (u.uPx) gl.uniform2f(u.uPx, e.w, e.h);
    if (u.uFotos) gl.uniform1f(u.uFotos, hayFotos);
    f1('uT', e.t); f1('uIlum', cielo.luna.iluminada); f1('uDia', luz.dia); f1('uOcaso', luz.ocaso); f1('uNoche', luz.noche);
    if (u.uRayo) gl.uniform4fv(u.uRayo, e.rayos);
    if (u.uCapa) gl.uniform2f(u.uCapa, e.capas.nubes ? e.velo : 0, e.capas.lluvia ? e.velo : 0);
    return u;
  }
  const aTextura = (nombre, destino, w, h, extra) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, destino);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    const u = programa(nombre);
    extra?.(u);
    gl.bindVertexArray(cuadro);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  /** Pinta las calles de alrededor. Solo cuando la vista cambia de sitio o llegan calles nuevas. */
  function pintarVias(e) {
    const px = e.nivel.vias;
    if (ventanas?.[0].px !== px) {
      ventanas?.forEach((v) => { g.soltar('Framebuffer', v.d); g.soltar('Texture', v.t); });
      if (trazo) { g.soltar('Framebuffer', trazo.d); g.soltar('Texture', trazo.t); g.soltar('Texture', trazo.z); }
      ventanas = [U.fina, U.amplia].map((unidad) => {
        const t = g.textura(unidad, () => gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(px)) + 1, gl.RGBA8, px, px));
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        const an = gl.getExtension('EXT_texture_filter_anisotropic');
        if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8);
        return { unidad, px, t, d: g.destino(t), clave: '' };
      });
      const z = g.nuevo('Texture'); gl.bindTexture(gl.TEXTURE_2D, z); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT16, px, px); // decide cuál calle manda donde dos se pisan
      const t = g.textura(U.linea, () => gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGB10_A2, px, px)); const d = g.destino(t);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, z, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      trazo = { t, z, d, hay: false };
    }
    const { foco, ojo } = e.vista;
    const dx = foco[0] - ojo[0]; const dz = foco[2] - ojo[2]; const l = Math.hypot(dx, dz) || 1;
    ventanas.forEach((v, i) => {
      const lado = ladoFino(e.dist) * (i ? AMPLIA : 1);
      // La ventana se adelanta hacia donde mira la cámara y salta en pasos de 1/16 del lado.
      const paso = lado / 16;
      const x0 = Math.round((foco[0] + (dx / l) * lado * 0.2 - lado / 2) / paso) * paso;
      const z0 = Math.round((foco[2] + (dz / l) * lado * 0.2 - lado / 2) / paso) * paso;
      const lista = e.vias.en({ x0, z0, lado });
      const riel = e.metro?.corredor;
      const clave = `${x0.toFixed(3)} ${z0.toFixed(3)} ${lado} ${lista.length} ${riel?.n ?? 0} ${i ? '' : e.vias3d?.activa}`;
      if (v.clave === clave) return;
      Object.assign(v, { clave, x0, z0, lado });
      gl.activeTexture(gl.TEXTURE0 + v.unidad);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, v.d);
      gl.viewport(0, 0, px, px);
      gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND);
      gl.blendEquation(gl.MAX);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const u = programa('via');
      gl.uniform4f(u.uVentana, x0, z0, lado, px);
      const calles = () => { for (const c of riel?.n ? [...lista, riel] : lista) { gl.bindVertexArray(c.v); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, c.n); } };
      calles();
      if (!i) {
        // El trazo exacto solo de cerca: con puntos de más de 1,5 m las líneas no se leerían.
        trazo.hay = lado / px < 0.0016;
        if (trazo.hay) {
          gl.activeTexture(gl.TEXTURE0 + U.linea); gl.bindTexture(gl.TEXTURE_2D, null); gl.bindFramebuffer(gl.FRAMEBUFFER, trazo.d);
          gl.clearDepth(1); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
          const ut = programa('trazo'); gl.uniform4f(ut.uVentana, x0, z0, lado, px); gl.uniform1f(ut.uTodas, e.vias3d?.activa ? 0 : 1);
          gl.colorMask(true, false, false, false); calles(); // el borde: la unión de todas
          gl.colorMask(false, true, true, true); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); calles();
          gl.colorMask(true, true, true, true); gl.disable(gl.DEPTH_TEST);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindTexture(gl.TEXTURE_2D, trazo.t); gl.activeTexture(gl.TEXTURE0 + v.unidad);
        }
      }
      gl.blendEquation(gl.FUNC_ADD);
      gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, v.t);
      gl.generateMipmap(gl.TEXTURE_2D);
    });
  }

  return {
    get triangulos() { return triangulos; },
    get hayRelieve() { return hayRelieve; },
    get arboles() { return { cuantos: bosque?.cuantos ?? 0, pendientes: bosque?.pendientes ?? false }; },
    /** Ruido en 3D de las nubes, calculado por la tarjeta en 64 capas. */
    vapor() {
      const t = g.textura(U.vapor, () => gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RGBA8, LADO_VAPOR, LADO_VAPOR, LADO_VAPOR), { repetir: true, tipo: gl.TEXTURE_3D });
      const d = g.nuevo('Framebuffer');
      gl.bindFramebuffer(gl.FRAMEBUFFER, d);
      for (let i = 0; i < LADO_VAPOR; i += 1) {
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, t, 0, i);
        aTextura('vapor', d, LADO_VAPOR, LADO_VAPOR, (u) => gl.uniform1f(u.uCapa3, (i + 0.5) / LADO_VAPOR));
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      g.soltar('Framebuffer', d);
    },
    relieve(imagen) {
      const mapa = alturasDe(imagen);
      terreno.poner(mapa);
      g.textura(U.alto, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, mapa.ancho, mapa.alto, 0, gl.RED, gl.FLOAT, mapa.datos));
      hayRelieve = true;
      // El relieve llega dos veces, primero el ligero: la malla se vuelve a armar con los puntos del nuevo.
      malla?.soltar();
      malla = null;
      nivelPuesto = null;
      this.formas();
    },
    calles(imagen) {
      aguaVista = [unCanal(imagen, 1), imagen.width, imagen.height];
      bosque?.agua(...aguaVista);
      g.textura(U.calles, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, imagen), { mip: true });
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      const an = gl.getExtension('EXT_texture_filter_anisotropic');
      if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      if (hayRelieve) this.formas();
    },
    /** Fotos de teja, ladrillo, asfalto y pasto: una tira de cuatro cuadros. Solo dan grano; el color lo pone la escena. */
    fotos(imagen) {
      const l = imagen.width;
      const c = document.createElement('canvas'); c.width = l; c.height = l * 4;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(imagen, 0, 0);
      const datos = new Uint8Array(x.getImageData(0, 0, l, l * 4).data.buffer);
      g.textura(U.fotos, () => gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, l, l, 4, 0, gl.RGBA, gl.UNSIGNED_BYTE, datos), { tipo: gl.TEXTURE_2D_ARRAY, repetir: true, mip: true });
      const an = gl.getExtension('EXT_texture_filter_anisotropic');
      if (an) gl.texParameterf(gl.TEXTURE_2D_ARRAY, an.TEXTURE_MAX_ANISOTROPY_EXT, 6);
      hayFotos = 1;
    },
    /** Conecta los árboles con los edificios (para no nacer sobre un techo). */
    sembrar(casas, base, cancelar) { cuadrosCasas = casas; bosque = crearArboles(g, terreno, cancelar, base); if (aguaVista) bosque.agua(...aguaVista); },
    /** cual: 'region' o 'valle'. Grados de verde: el suelo los pinta y los árboles nacen donde los hay. */
    verde(imagen, cual = 'region') {
      const datos = unCanal(imagen, 0);
      const unidad = cual === 'valle' ? U.valle : U.verde;
      g.textura(unidad, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, imagen.width, imagen.height, 0, gl.RED, gl.UNSIGNED_BYTE, datos), { mip: true });
      if (!grados) { g.textura(U.dosel, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, dosel(256)), { repetir: true, mip: true }); const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 4); }
      grados |= cual === 'valle' ? 2 : 1;
      bosque?.verdor.poner(cual, datos, imagen.width, imagen.height);
    },
    /** Normales, rincones y densidad de ciudad: se calculan una vez. */
    formas() {
      const { ancho, alto } = terreno.mapa;
      const t = g.textura(U.formas, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, ancho, alto, 0, gl.RGBA, gl.UNSIGNED_BYTE, null));
      // Mientras se escribe, la textura no puede estar puesta en su unidad de lectura.
      gl.bindTexture(gl.TEXTURE_2D, null);
      const d = g.destino(t);
      aTextura('formas', d, ancho, alto);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      g.soltar('Framebuffer', d);
      gl.activeTexture(gl.TEXTURE0 + U.formas);
      gl.bindTexture(gl.TEXTURE_2D, t);
      sombraDe = [0, 0, 0];
    },
    campo(datos) {
      gl.activeTexture(gl.TEXTURE0 + U.campo);
      gl.bindTexture(gl.TEXTURE_2D, tCampo);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, LADO, LADO, gl.RGBA, gl.UNSIGNED_BYTE, datos);
    },
    nivel(n) {
      if (nivelPuesto === n) return;
      nivelPuesto = n;
      if (hayRelieve && salto !== n.malla) { malla?.soltar(); malla = mallaRelieve(g, terreno.mapa, n.malla); salto = n.malla; } else if (hayRelieve && !malla) { malla = mallaRelieve(g, terreno.mapa, n.malla); salto = n.malla; }
      terreno.salto = n.malla;
      for (const x of [gotas, cortinas]) if (x) { g.soltar('VertexArray', x.v); x.b.forEach((b) => g.soltar('Buffer', b)); }
      const tira = (k) => g.buffer(new Float32Array(k));
      const a = tira([-1, 0, 1, 0, -1, 1, 1, 1]);
      const b = g.buffer(azar(n.gotas, 4));
      gotas = { v: g.malla([[0, a, 2], [1, b, 4, gl.FLOAT, false, 0, 0, 1]]), b: [a, b], n: n.gotas };
      const al = azar(n.cortinas ** 2, 2);
      const c = new Float32Array(n.cortinas ** 2 * 4);
      for (let i = 0; i < n.cortinas ** 2; i += 1) c.set([i % n.cortinas, Math.floor(i / n.cortinas), al[i * 2], al[i * 2 + 1]], i * 4);
      const a2 = tira([-1, 0, 1, 0, -1, 1, 1, 1]);
      const b2 = g.buffer(c);
      cortinas = { v: g.malla([[0, a2, 2], [1, b2, 4, gl.FLOAT, false, 0, 0, 1]]), b: [a2, b2], n: n.cortinas ** 2, lado: n.cortinas };
    },
    /**
     * e: {w, h, t, vista, luz, cielo, nivel, capas, velo, rayos, dist, casas, llueve, hayNubes}
     */
    cuadro(e) {
      const { nivel: n, vista } = e;
      this.nivel(n);
      triangulos = 0;

      // Sombra de las montañas: solo si la luz se movió.
      if (hayRelieve && Math.hypot(...e.luz.dir.map((v, i) => v - sombraDe[i])) > 0.004) {
        sombraDe = e.luz.dir;
        dSombra ??= g.destino(tSombra);
        gl.activeTexture(gl.TEXTURE0 + U.sombra);
        gl.bindTexture(gl.TEXTURE_2D, null);
        aTextura('sombra', dSombra, ...LS, (u) => gl.uniform3fv(u.uLuz, e.luz.dir));
        gl.activeTexture(gl.TEXTURE0 + U.sombra);
        gl.bindTexture(gl.TEXTURE_2D, tSombra);
      }

      const conVias = e.vias && e.dist < 26;
      if (conVias) pintarVias(e);
      e.vias3d?.preparar(e);
      if (malla && e.vias3d) { const finas = e.vias3d.afinadas; if (malla.finas !== finas) { malla.finas = finas; malla.reemplazar(finas); } }

      const conNubes = e.capas.nubes && e.hayNubes && e.velo > 0.01;
      if (conNubes) {
        // Las nubes son suaves: no crecen con la nitidez del lienzo, y así su textura no cambia al parar la cámara.
        const k = Math.min(1, (n.nube * vista.W) / e.w) * n.nubes;
        const [nw, nh] = [Math.max(2, Math.round(e.w * k)), Math.max(2, Math.round(e.h * k))];
        if (!nube || nube.w !== nw || nube.h !== nh) {
          if (nube) { g.soltar('Framebuffer', nube.d); g.soltar('Texture', nube.t); }
          const t = g.textura(U.nube, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, nw, nh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null));
          nube = { w: nw, h: nh, t, d: g.destino(t) };
        }
        gl.activeTexture(gl.TEXTURE0 + U.nube);
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, nube.d);
        gl.viewport(0, 0, nw, nh);
        gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
        const u = programa('nube', e);
        gl.uniform1i(u.uPasos, n.pasos);
        gl.uniform1i(u.uLuces, n.luces);
        gl.bindVertexArray(cuadro);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.bindTexture(gl.TEXTURE_2D, nube.t);
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, e.w, e.h);
      gl.depthMask(true);
      gl.clear(gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
      programa('cielo', e);
      gl.bindVertexArray(cuadro);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      triangulos += 2;
      if (!malla) return;

      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      const arboles = bosque?.elegir({ vista, nivel: n, quieto: e.quieto, vias: e.vias, cuadrosCasas, riel: e.metro?.corredor ?? null, conCasas: e.capas.edificios && e.dist < DISTANCIA_EDIFICIOS }) ?? [];
      const conCasas = e.capas.edificios && e.casas.length > 0;
      const casas = (sombra) => {
        const u = programa('edificio', e);
        gl.uniform1f(u.uSombra, sombra);
        for (const c of e.casas) {
          if (sombra && !c.cerca) continue; // de lejos la sombra no se distingue
          gl.uniform1f(u.uAlza, c.alza);
          gl.bindVertexArray(c.v);
          gl.drawArraysInstanced(gl.TRIANGLES, 0, VERTICES, c.n);
          triangulos += (c.n * VERTICES) / 3;
        }
      };
      const copas = (nombre, sirve, sombra = false) => {
        const lista = arboles.filter(sirve); if (!lista.length) return;
        const u = programa(nombre, e);
        for (const x of lista) {
          gl.uniform1f(u.uEspecie, x.especie);
          gl.bindVertexArray(sombra ? x.sombra : x.v);
          if (sombra) gl.drawArraysInstanced(gl.TRIANGLES, 0, 24, x.n); else gl.drawElementsInstanced(gl.TRIANGLES, x.puntas, gl.UNSIGNED_SHORT, 0, x.n);
          triangulos += (x.n * (sombra ? 24 : x.puntas)) / 3;
        }
      };

      const suelo = programa('relieve', e);
      gl.uniform3f(suelo.uVerde, grados & 1, grados & 2 ? 1 : 0, Math.max(0.001, n.arboles.alcance * (bosque?.lleno ?? 0)));
      ventanas?.forEach((v, i) => gl.uniform4f(suelo[i ? 'uAmplia' : 'uFina'], v.x0 ?? 0, v.z0 ?? 0, v.lado || 1, conVias && v.clave ? 1 : 0));
      gl.uniform1f(suelo.uLinea, trazo?.hay ? 1 : 0);
      const fina = ventanas?.[0]; e.calleFina = conVias && fina?.clave ? { x0: fina.x0, z0: fina.z0, lado: fina.lado, trazo: trazo?.hay } : null; // la vía en 3D une su borde con la calle pintada
      // La malla gruesa no trae estos dos datos: altura de la textura (-1) y nada movido.
      gl.vertexAttrib4f(1, -1, 0, 0, 0); gl.vertexAttrib4f(2, 0, 0, 0, 0);
      gl.bindVertexArray(malla.v);
      const ve = visor(vista.M);
      for (const b of malla.bloques) {
        if (!ve(b.centro, b.radio)) continue;
        gl.drawElements(gl.TRIANGLES, b.cuenta, gl.UNSIGNED_INT, b.inicio * 4);
        triangulos += b.cuenta / 3;
      }
      for (const f of malla.finas ?? []) {
        if (!ve(f.centro, f.radio)) continue;
        gl.bindVertexArray(f.suelo.v);
        gl.drawElements(gl.TRIANGLES, f.suelo.n, gl.UNSIGNED_INT, 0);
        triangulos += f.suelo.n / 3;
      }

      e.rio?.dibujar(e, programa); // antes de las vías 3D: los puentes van encima
      e.vias3d?.dibujar(e, programa);

      if (e.luz.color[1] > 0.1) {
        // Sombras proyectadas al suelo; la plantilla evita que dos sombras se oscurezcan entre sí.
        gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.EQUAL, 0, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
        gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-2, -6);
        gl.depthMask(false);
        if (conCasas && n.sombraEdificios && e.dist < 9) casas(1);
        copas('arbolSombra', (x) => x.detalle < n.arboles.sombra, true);
        if (arboles.length && bosque.pies.n) {
          programa('arbolMancha', e); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
          gl.bindVertexArray(bosque.pies.v); gl.drawArraysInstanced(gl.TRIANGLES, 0, 24, bosque.pies.n);
          triangulos += bosque.pies.n * 8;
        }
        gl.depthMask(true);
        gl.disable(gl.POLYGON_OFFSET_FILL); gl.disable(gl.STENCIL_TEST); gl.disable(gl.BLEND);
      }
      if (conCasas) casas(0);
      copas('arbolCerca', (x) => x.detalle === 0);
      copas('arbol', (x) => x.detalle === 1);
      copas('arbolLejos', (x) => x.detalle === 2);

      if (e.metro) {
        programa('caja', e);
        gl.bindVertexArray(e.metro.quietas.v);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, e.metro.quietas.n);
        triangulos += e.metro.quietas.n * 12;
        if (e.metro.cercanas?.n) {
          gl.bindVertexArray(e.metro.cercanas.v);
          gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, e.metro.cercanas.n);
          triangulos += e.metro.cercanas.n * 12;
        }
        if (e.metro.finas?.n) {
          gl.bindVertexArray(e.metro.finas.v);
          gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, e.metro.finas.n);
          triangulos += e.metro.finas.n * 12;
        }
        programa('coche', e);
        for (const m of Object.values(e.metro.moviles)) {
          if (!m.n) continue;
          gl.bindVertexArray(m.v);
          gl.drawArraysInstanced(gl.TRIANGLES, 0, m.puntas, m.n);
          triangulos += (m.n * m.puntas) / 3;
        }
      }

      gl.enable(gl.BLEND);
      gl.depthMask(false);
      if (e.capas.lluvia && e.llueve && e.velo > 0.01) {
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        const c = programa('cortina', e);
        gl.uniform3fv(c.uFoco, vista.foco);
        gl.uniform1f(c.uAncho, limitar(e.dist * 1.7, 9, 44));
        gl.uniform1f(c.uCeldas, cortinas.lado);
        gl.bindVertexArray(cortinas.v);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, cortinas.n);
        const u = programa('gota', e);
        gl.uniform3fv(u.uFoco, vista.foco);
        gl.uniform1f(u.uAncho, limitar(e.dist * 1.15, 2.2, 34));
        gl.uniform1f(u.uGrueso, Math.max(1, (e.w / vista.W) * 0.8));
        gl.bindVertexArray(gotas.v);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, gotas.n);
        triangulos += (gotas.n + cortinas.n) * 2;
      }
      if (conNubes) {
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        programa('componer', e);
        gl.bindVertexArray(cuadro);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.depthMask(true);
      gl.bindVertexArray(null);
    },
  };
}
