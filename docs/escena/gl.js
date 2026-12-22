// Ayudas de WebGL2. Todo lo que se crea queda anotado para poder soltarlo al destruir la escena.
import { PROGRAMAS, fuente } from './sombreadores.js';

const ATRIBUTOS = ['a', 'b', 'g', 'h', 'nm'];

// Un lienzo solo admite un contexto en su vida. Al destruir se suelta la memoria de la tarjeta y aquí se guarda
// la llave para recuperarlo si la página vuelve a crear la escena en el mismo lienzo.
const llaves = new WeakMap();
const permitirRegreso = (e) => e.preventDefault();

export async function abrirGL(lienzo, antialias) {
  const gl = lienzo.getContext('webgl2', { antialias, alpha: false, stencil: true, powerPreference: 'high-performance' });
  if (!gl) return null;
  if (gl.isContextLost()) {
    const llave = llaves.get(lienzo);
    if (!llave) return null;
    const vuelve = new Promise((r) => { lienzo.addEventListener('webglcontextrestored', () => r(true), { once: true }); setTimeout(() => r(false), 3000); });
    llave.restoreContext();
    if (!await vuelve) return null;
  }
  lienzo.removeEventListener('webglcontextlost', permitirRegreso);
  const cosas = { Buffer: new Set(), Texture: new Set(), Framebuffer: new Set(), Program: new Set(), Shader: new Set(), VertexArray: new Set() };
  const nuevo = (tipo, ...a) => { const o = gl[`create${tipo}`](...a); cosas[tipo].add(o); return o; };
  const soltar = (tipo, o) => { if (o && cosas[tipo].delete(o)) gl[`delete${tipo}`](o); };

  const programas = {};
  const pausa = () => new Promise((r) => { setTimeout(r, 8); });

  return {
    gl, nuevo, soltar, programas,
    cuenta: () => Object.fromEntries(Object.entries(cosas).map(([k, v]) => [k, v.size])),
    dibujante() {
      const e = gl.getExtension('WEBGL_debug_renderer_info');
      return String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    },
    /** Compila sin trancar la página cuando el navegador lo permite. */
    async compilar(sigue = () => true) {
      const paralelo = gl.getExtension('KHR_parallel_shader_compile');
      const lista = Object.entries(PROGRAMAS).map(([nombre, partes]) => {
        const p = nuevo('Program');
        const s = partes.map((texto, i) => {
          const o = nuevo('Shader', i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER);
          gl.shaderSource(o, fuente(texto));
          gl.compileShader(o);
          gl.attachShader(p, o);
          return o;
        });
        ATRIBUTOS.forEach((a, i) => gl.bindAttribLocation(p, i, a));
        gl.linkProgram(p);
        return { nombre, p, s };
      });
      if (paralelo) for (const { p } of lista) while (sigue() && !gl.isContextLost() && !gl.getProgramParameter(p, paralelo.COMPLETION_STATUS_KHR)) await pausa();
      if (!sigue()) return;
      for (const { nombre, p, s } of lista) {
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
          throw new Error(`sombreador ${nombre}: ${s.map((o) => gl.getShaderInfoLog(o)).join(' ')} ${gl.getProgramInfoLog(p)}`);
        }
        s.forEach((o) => soltar('Shader', o));
        const u = {};
        for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i += 1) {
          const { name } = gl.getActiveUniform(p, i);
          u[name.replace('[0]', '')] = gl.getUniformLocation(p, name);
        }
        programas[nombre] = { p, u };
      }
    },
    buffer(datos, tipo = gl.ARRAY_BUFFER) {
      const b = nuevo('Buffer');
      gl.bindBuffer(tipo, b);
      gl.bufferData(tipo, datos, gl.STATIC_DRAW);
      return b;
    },
    /** atributos: [[lugar, buffer, tamaño, tipo, normalizado, paso, inicio, divisor]] */
    malla(atributos, indices = null) {
      const v = nuevo('VertexArray');
      gl.bindVertexArray(v);
      for (const [lugar, b, tam, tipo = gl.FLOAT, norm = false, paso = 0, inicio = 0, divisor = 0] of atributos) {
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.enableVertexAttribArray(lugar);
        gl.vertexAttribPointer(lugar, tam, tipo, norm, paso, inicio);
        if (divisor) gl.vertexAttribDivisor(lugar, divisor);
      }
      if (indices) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
      gl.bindVertexArray(null);
      return v;
    },
    textura(unidad, subir, { repetir = false, mip = false, tipo = gl.TEXTURE_2D } = {}) {
      const t = nuevo('Texture');
      gl.activeTexture(gl.TEXTURE0 + unidad);
      gl.bindTexture(tipo, t);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      subir();
      const borde = repetir ? gl.REPEAT : gl.CLAMP_TO_EDGE;
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(tipo, k, borde);
      gl.texParameteri(tipo, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(tipo, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      if (mip) gl.generateMipmap(tipo);
      return t;
    },
    destino(textura) {
      const d = nuevo('Framebuffer');
      gl.bindFramebuffer(gl.FRAMEBUFFER, d);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, textura, 0);
      return d;
    },
    destruir() {
      gl.bindVertexArray(null);
      for (const [tipo, s] of Object.entries(cosas)) { for (const o of s) gl[`delete${tipo}`](o); s.clear(); }
      const llave = gl.getExtension('WEBGL_lose_context');
      if (!llave) return;
      llaves.set(lienzo, llave);
      lienzo.addEventListener('webglcontextlost', permitirRegreso, { once: true });
      llave.loseContext();
    },
  };
}
