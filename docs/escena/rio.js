// El río Medellín de cerca: canal con su ancho, taludes, agua plana por debajo de la orilla, y las bocas de las quebradas tapadas.
// Los datos salen de geo/rio.py. El ancho sin dato, el tramo canalizado y la profundidad son deducidos, no medidos.
//
// El suelo no se recorta: después de pintarlo se marca en la plantilla la huella del cauce donde se ve, ahí se borra la
// profundidad y se dibuja el canal, que queda por dentro del terreno. Una montaña de por medio lo sigue tapando.
import { RELIEVE } from './geo.js';
import { pedir as traer } from './pedir.js';
import { visor } from './relieve.js';
import { PROGRAMAS, TROZOS } from './sombreadores.js';

export const DIST_RIO = 10;
export const HONDO = Object.freeze({ canal: 4, natural: 1.6 }); // m, sin exagerar
export const TALUD = 5; // m en planta de cada talud
export const ORILLA_VERDE = 16; // m de orilla que tapan la línea gruesa del mapa de lejos
const TROZO = 40; // secciones por bloque (unos 600 m)
const [HUELLA, PASTO, CONCRETO, AGUA, TIERRA, MURO, HUECO] = [0, 1, 2, 3, 4, 5, 6];

PROGRAMAS.rio = [`in vec3 a;in vec3 b;out vec3 p;out vec3 q;uniform float uAdelante;
void main(){
  p=a;q=b;vec4 P=uV*vec4(a,1.);
  // La huella se adelanta hacia el ojo solo en profundidad: así el suelo, que no sigue exacto sus puntos, no la come.
  if(uAdelante>0.){vec3 r=a-uOjo;float ds=length(r);vec4 Q=uV*vec4(a-r/ds*min(uAdelante,ds*.3),1.);P.z=Q.z/Q.w*P.w;}
  gl_Position=P;
}`, `__COLOR__
in vec3 p;in vec3 q;out vec4 o;
void main(){
  vec3 v=p-uOjo;float ds=length(v),k=q.x,lat=q.y,largo=q.z;
  vec3 n=normalize(cross(dFdx(p),dFdy(p)));if(dot(n,v)>0.)n=-n;
  float so=texture(tSombra,uvR(p.xz)).r,grano=N(p.xz*90.),mancha=N(p.xz*14.+3.);
  vec3 b=mix(vec3(.130,.225,.085),vec3(.250,.325,.130),mancha)*(.74+.52*grano);
  if(k>1.5&&k<2.5){b=vec3(.60,.585,.55)*(.84+.30*grano);b*=1.-.22*step(.93,fract(largo/6.));}
  if(k>3.5&&k<4.5)b=mix(vec3(.33,.27,.18),vec3(.23,.24,.12),mancha)*(.8+.4*grano);
  if(k>4.5)b=vec3(.66,.65,.62)*(.86+.28*grano);
  if(k>5.5)b=vec3(.035,.04,.04);
  vec3 c=b*(uLuzColor*max(dot(n,uLuz),0.)*so+uAmbiente*(.6+.4*abs(n.y)));
  if(k>2.5&&k<3.5){
    // Agua plana de orilla a orilla; las ondas bajan con la corriente (solo muestran el sentido, no la velocidad).
    vec2 w=vec2(largo/11.-uT*.45,lat/5.);
    float onda=smoothstep(.46,.74,N(w*2.)*.6+N(w*4.3+17.)*.4)*(1.-smoothstep(3.,9.,ds));
    vec3 hondo=mix(vec3(.10,.15,.15),vec3(.27,.31,.25),uDia),mira=v/ds;
    c=hondo*(.88+.34*onda)*(uLuzColor*max(uLuz.y,0.)+uAmbiente);
    c=mix(c,cielo(normalize(vec3(mira.x,max(abs(mira.y),.06),mira.z)))*.85,.12+.46*pow(1.-abs(mira.y),3.));
  }
  c+=uNoche*b*vec3(.05,.045,.04);
  // Igual que las vías: la lluvia, los relámpagos y la neblina pasan por encima.
  c=pintaLluvia(c,p.xz,.50+.42*abs(n.y),.55);c+=destello(p.xz,26.)*.5;
  o=vec4(fin(neblina(c,v/ds,ds)),1.);
}`];

PROGRAMAS.rio[1] = PROGRAMAS.rio[1].replace('__COLOR__', `${TROZOS.COLOR}${TROZOS.PINTA_LLUVIA}`);

/** rio.bin: 6 bytes por sección (x, z en 0..65535 sobre la caja; semiancho en cuartos de metro; 1 empieza cadena, 2 canal). */
export function leerRio(bytes) {
  const d = new DataView(bytes);
  const cadenas = [];
  for (let i = 0; i + 6 <= d.byteLength; i += 6) {
    const marca = d.getUint8(i + 5);
    if (marca & 1 || !cadenas.length) cadenas.push([]);
    cadenas.at(-1).push({
      x: RELIEVE.x0 + (d.getUint16(i, true) / 65535) * RELIEVE.ancho,
      z: RELIEVE.z0 + (d.getUint16(i + 2, true) / 65535) * RELIEVE.alto,
      s: d.getUint8(i + 4) / 4, canal: Boolean(marca & 2),
    });
  }
  return cadenas;
}

/** Las secciones de una cadena sobre el suelo que da `suelo(x, z)` (unidades de la escena): orillas, borde y agua. */
export function secciones(cadena, suelo) {
  const s = cadena.map((p, i) => {
    const a = cadena[Math.max(0, i - 1)];
    const b = cadena[Math.min(cadena.length - 1, i + 1)];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const nx = -(b.z - a.z) / l; const nz = (b.x - a.x) / l;
    const en = (m) => { const x = p.x + (nx * m) / 1000; const z = p.z + (nz * m) / 1000; return [x, suelo(x, z), z]; };
    const borde = p.s + (p.canal ? TALUD : TALUD * 0.6);
    const lados = [-borde - ORILLA_VERDE, -borde, 0, borde, borde + ORILLA_VERDE].map(en);
    return { ...p, nx, nz, borde, lados, piso: Math.min(lados[1][1], lados[3][1]), en };
  });
  // El agua: la orilla más baja de unos 75 m a cada lado menos la hondura, suavizada. No es un nivel medido.
  const bajo = s.map((_, i) => Math.min(...s.slice(Math.max(0, i - 5), i + 6).map((q) => q.piso)));
  s.forEach((q, i) => {
    const v = bajo.slice(Math.max(0, i - 6), i + 7);
    const hondo = (q.canal ? HONDO.canal : HONDO.natural) / 1000;
    q.agua = Math.min(v.reduce((t, x) => t + x, 0) / v.length - hondo, q.piso - hondo * 0.6);
  });
  // En el canal el agua nunca sube aguas abajo (el orden de los puntos es el de la corriente).
  let menor = Infinity;
  for (const q of s) { menor = q.canal ? Math.min(menor, q.agua) : Infinity; if (q.canal) q.agua = menor; }
  return s;
}

function cara(f, a, b, c, d, k, lat, largo) {
  const P = (p, i) => f.push(p[0], p[1], p[2], k, lat[i], largo[i < 2 ? 0 : 1]);
  P(a, 0); P(b, 1); P(c, 0 + 2); P(b, 1); P(d, 3); P(c, 2);
}

/** Vértices de un tramo de secciones: primero la huella y después el canal. */
export function armar(s, desde, hasta) {
  const huella = []; const canal = []; let largo = 0;
  for (let i = 1; i <= desde; i += 1) largo += Math.hypot(s[i].x - s[i - 1].x, s[i].z - s[i - 1].z) * 1000;
  for (let i = desde; i < hasta; i += 1) {
    const a = s[i]; const b = s[i + 1];
    const l = [largo, largo + Math.hypot(b.x - a.x, b.z - a.z) * 1000];
    largo = l[1];
    const orilla = (q, lado) => { const [x, , z] = q.en(lado * q.s); return [x, q.agua, z]; };
    for (let j = 0; j < 4; j += 1) cara(huella, a.lados[j], a.lados[j + 1], b.lados[j], b.lados[j + 1], HUELLA, [0, 0, 0, 0], l);
    const material = a.canal ? CONCRETO : TIERRA;
    cara(canal, a.lados[0], a.lados[1], b.lados[0], b.lados[1], PASTO, [0, 0, 0, 0], l);
    cara(canal, a.lados[3], a.lados[4], b.lados[3], b.lados[4], PASTO, [0, 0, 0, 0], l);
    cara(canal, a.lados[1], orilla(a, -1), b.lados[1], orilla(b, -1), material, [0, 0, 0, 0], l);
    cara(canal, orilla(a, 1), a.lados[3], orilla(b, 1), b.lados[3], material, [0, 0, 0, 0], l);
    cara(canal, orilla(a, -1), orilla(a, 1), orilla(b, -1), orilla(b, 1), AGUA, [-a.s, a.s, -b.s, b.s], l);
  }
  return { datos: new Float32Array([...huella, ...canal]), huella: huella.length / 6, canal: canal.length / 6 };
}

/** Boca de concreto de una quebrada tapada: muro de 7 x 3 m con un hueco de 4 x 2 m que mira hacia afuera. */
export function bocaDe([bx, bz, rumbo], suelo) {
  const x = RELIEVE.x0 + bx / 1000; const z = RELIEVE.z0 + bz / 1000;
  const [ux, uz] = [Math.cos(rumbo), Math.sin(rumbo)];
  const y = suelo(x, z);
  const f = [];
  const p = (lado, alto, hondo) => [x + (-uz * lado + ux * hondo) / 1000, y + alto / 1000, z + (ux * lado + uz * hondo) / 1000];
  const quad = (a, b, c, d, k) => cara(f, a, b, c, d, k, [0, 0, 0, 0], [0, 0]);
  quad(p(-3.5, -1, 0), p(3.5, -1, 0), p(-3.5, 3, 0), p(3.5, 3, 0), MURO);
  quad(p(-3.5, 3, 0), p(3.5, 3, 0), p(-3.5, 3, 1.2), p(3.5, 3, 1.2), MURO);
  quad(p(-3.5, -1, 1.2), p(3.5, -1, 1.2), p(-3.5, 3, 1.2), p(3.5, 3, 1.2), MURO);
  quad(p(-3.5, -1, 0), p(-3.5, -1, 1.2), p(-3.5, 3, 0), p(-3.5, 3, 1.2), MURO);
  quad(p(3.5, -1, 0), p(3.5, -1, 1.2), p(3.5, 3, 0), p(3.5, 3, 1.2), MURO);
  quad(p(-2, -0.3, -0.05), p(2, -0.3, -0.05), p(-2, 2, -0.05), p(2, 2, -0.05), HUECO);
  return f;
}

export function crearRio(g, base, aviso, terreno) {
  const { gl } = g;
  let cadenas = null; let bocas = []; let pidio = false;
  let bloques = []; let malla = null; let salto = 0; // con qué relieve se armó

  const leer = async () => {
    pidio = true;
    try {
      const [bin, info] = await Promise.all([
        traer(`${base}rio.bin`, { signal: aviso }, (r) => r.arrayBuffer()),
        traer(`${base}rio.json`, { signal: aviso }, (r) => r.json()),
      ]);
      cadenas = leerRio(bin); bocas = info.bocas;
    } catch { cadenas = []; /* sin estos archivos queda el río pintado */ }
  };
  const soltar = (b) => { g.soltar('VertexArray', b.v); g.soltar('Buffer', b.buf); };
  const subir = (datos, centro, radio, huella, canal) => {
    const buf = g.buffer(datos);
    const v = g.malla([[0, buf, 3, gl.FLOAT, false, 24, 0], [1, buf, 3, gl.FLOAT, false, 24, 12]]);
    return { v, buf, centro, radio, huella, canal };
  };
  function rearmar() {
    bloques.forEach(soltar); bloques = [];
    const suelo = (x, z) => terreno.enMalla(x, z);
    for (const c of cadenas) {
      if (c.length < 2) continue;
      const s = secciones(c, suelo);
      for (let i = 0; i < s.length - 1; i += TROZO) {
        const fin = Math.min(i + TROZO, s.length - 1);
        const m = armar(s, i, fin);
        const medio = s[(i + fin) >> 1];
        bloques.push(subir(m.datos, [medio.x, medio.agua, medio.z], ((fin - i) * 15) / 2000 + 0.3, m.huella, m.canal));
      }
    }
    if (bocas.length) {
      const datos = new Float32Array(bocas.flatMap((b) => bocaDe(b, suelo)));
      malla?.soltar();
      const b = subir(datos, [0, 0, 0], 1e3, 0, datos.length / 6);
      malla = { ...b, soltar: () => soltar(b) };
    }
  }

  return {
    get pendientes() { return pidio && !cadenas; },
    dibujar(e, programa) {
      if (e.dist > DIST_RIO || !terreno.mapa) return;
      if (!cadenas) { if (!pidio) leer(); return; }
      const hoy = `${terreno.salto} ${terreno.mapa.ancho}`;
      if (salto !== hoy) { salto = hoy; rearmar(); }
      const u = programa('rio', e);
      const ve = visor(e.vista.M);
      const [fx, , fz] = e.vista.foco;
      const cerca = bloques.filter((b) => Math.hypot(b.centro[0] - fx, b.centro[2] - fz) < e.dist * 3 + 3 && ve(b.centro, b.radio));
      const pinta = (huella) => { for (const b of cerca) { gl.bindVertexArray(b.v); gl.drawArrays(gl.TRIANGLES, huella ? 0 : b.huella, huella ? b.huella : b.canal); } };
      if (cerca.length) {
        gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.ALWAYS, 1, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
        // 1: marca la huella donde de verdad se ve.  2: ahí la profundidad pasa al fondo.  3: el canal.
        gl.colorMask(false, false, false, false); gl.depthMask(false);
        gl.uniform1f(u.uAdelante, 0.03); pinta(true);
        gl.stencilFunc(gl.EQUAL, 1, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
        gl.depthMask(true); gl.depthFunc(gl.ALWAYS); gl.depthRange(1, 1);
        gl.uniform1f(u.uAdelante, 0); pinta(true);
        gl.depthRange(0, 1); gl.depthFunc(gl.LEQUAL); gl.colorMask(true, true, true, true);
        pinta(false);
        gl.disable(gl.STENCIL_TEST); gl.clear(gl.STENCIL_BUFFER_BIT);
      }
      if (malla && e.dist < 5) { gl.uniform1f(u.uAdelante, 0); gl.bindVertexArray(malla.v); gl.drawArrays(gl.TRIANGLES, 0, malla.canal); }
    },
  };
}
