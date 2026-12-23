// Vías en 3D: calzada con peralte y líneas, taludes de corte y terraplén, puentes con pilas y bocas de túnel.
// Los datos salen de docs/geo/vias3d (geo/README.md). Alturas y peralte son calculados, no medidos.
//
// La vía va siempre en su rasante y el que se acomoda es el suelo: alrededor de cada vía la malla del relieve se cambia por una
// rejilla fina con sus cortes y rellenos (suelo.js), que en el borde coincide con la malla. Las hondonadas de montaña van en
// puentes bajos de columnas cortas. En el borde de la ventana el suelo vuelve a la malla y la vía se acuesta sobre él, para que
// el paso a las calles pintadas sea gradual.
import { EXAGERACION, RELIEVE, aLat, aLon } from './geo.js';
import { pedir as traer } from './pedir.js';
import { ENSANCHE } from './calle.js';
import { visor } from './relieve.js';
import { PROGRAMAS, TROZOS } from './sombreadores.js';
import { LADO, afinarPorPartes, deUna, naturalEn, repartir } from './suelo.js';

export { repartir };

const U = { zona: 15, lejos: 16, suelo: 17 };
const M = EXAGERACION / 1000; // un metro de altura del terreno, en unidades de la escena (también exagera el peralte)
const R = 1 / 1000; // metro real: tablero, baranda, cuneta y defensa no se exageran
const FLOTANTES = 15;
const DIST_MAX = 12; // más lejos la vía se ve con la línea de lejos.png
const DIST_CORTA = 1.5; // en liviana y media las vías en 3D solo van de cerca (velocidad): más lejos, las calles pintadas
const [PRIMERO, PUENTE, TUNEL, PILA, UNVIA] = [1, 2, 4, 8, 16];
const [JUNTO, CRUCE] = [2, 4]; // junto a UNVIA en el atributo `via`: el borde va casi a ras del suelo; tramo dentro de una intersección
const A_RAS = 1.2; // m del borde al suelo para que se una con la calle pintada de al lado
const LUZ = 0.022; // km entre columnas de un puente bajo
const ALREDEDOR = 0.38; // km: lo que un tramo se sale de su cuadro y lo que una vía mueve el suelo
const [CALZADA, BERMA, CORTE, LLENO, CONCRETO, BARANDA, BOCA] = [0, 1, 2, 3, 4, 5, 6];
const CELDA = 0.04; // km de cada celda para saber si otra vía está al lado
const v = (x) => x.toFixed(4);
const CAJA = `uniform vec4 uVen;uniform float uAncho;
in vec3 a;in vec4 b;in vec4 g;in vec4 nm;
float borde(vec2 p){vec2 u=(p-uVen.xy)/uVen.z;return 1.-smoothstep(.40,.48,max(abs(u.x-.5),abs(u.y-.5)));}`;
PROGRAMAS.v3dZona = [`${CAJA}
void main(){vec2 u=(a.xz-uVen.xy)/uVen.z;gl_Position=vec4(u*2.-1.,0.,1.);}`, `out vec4 o;void main(){o=vec4(1.);}`];
PROGRAMAS.v3d = [`${CAJA}
out vec3 p;out vec4 q;flat out vec3 m;
void main(){
  float k=borde(a.xz)*(1.-nm.w);vec3 w=a;w.y=mix(b.x+.0008,a.y,k);
  // La calzada se dibuja un tercio más ancha que la medida, y de lejos nunca baja de unos puntos de pantalla: se lee
  // igual que las calles pintadas y sin serrucho.
  if(nm.z>.5)w.xz+=nm.xy*max(b.w*${(ENSANCHE / 1000).toFixed(6)},length(w-uOjo)*uAncho-b.w*.001);
  p=w;q=vec4(b.y,b.z,b.w,g.w);m=g.xyz;
  gl_Position=uV*vec4(w,1.);}`,
`__COLOR__
in vec3 p;in vec4 q;flat in vec3 m;uniform vec4 uVen;out vec4 o;uniform sampler2DArray tFotos;uniform float uFotos;uniform sampler2D tLinea;uniform vec4 uFina;uniform float uLinea;
__VIA__
// Metros hacia adentro de la calle pintada que pasa por aquí (negativo: afuera). -9: no se sabe.
float pintadaEn(vec2 x){vec2 u=(x-uFina.xy)/uFina.z;return uLinea*uFina.w<.5||max(abs(u.x-.5),abs(u.y-.5))>.44?-9.:textureLod(tLinea,u,0.).r*16.-6.;}
void main(){
  vec2 u=(p.xz-uVen.xy)/uVen.z;if(max(abs(u.x-.5),abs(u.y-.5))>.485)discard;
  vec3 v=p-uOjo;float ds=length(v);
  vec3 n=normalize(cross(dFdx(p),dFdy(p)));
  // Un corte visto por detrás es la ladera misma: no se pinta, para que no tape la calzada. Las caras casi
  // verticales se pintan siempre: ahí el sentido de la normal es ruido y salían punteadas.
  if(m.x>1.5&&m.x<2.5&&abs(n.y)>.08&&dot(n.y<0.?-n:n,v)>0.)discard;
  if(dot(n,v)>0.)n=-n;
  float grano=0.,mancha=0.,so=texture(tSombra,uvR(p.xz)).r*viaNube(p),k=m.x,ciudad=texture(tFormas,uvR(p.xz)).a;
  float lat=q.x,largo=q.y*1000.,hw=q.z,t=q.w,marca=floor(m.y+.5),una=mod(marca,2.),ras=mod(floor(marca/2.),2.),D3=-9.;
  if(k>1.5&&k<4.5&&ras>.5)D3=pintadaEn(p.xz);
  if(k>1.5){grano=N(p.xz*90.);mancha=N(p.xz*14.+3.);}
  vec3 pasto=mix(vec3(.130,.225,.085),vec3(.250,.325,.130),mancha)*(.74+.52*grano),b;
  if(k<1.5){
    // La misma función de la calle pintada (vias3d-glsl.js). t: 1 en la punta que sigue pintada, sin líneas en el cruce.
    // El borde es el de las dos juntas: donde se le une una calle pintada, la línea y la banca siguen por la orilla de afuera.
    float px=fwidth(lat)+1e-4,filo=hw-abs(lat),libre=1.-smoothstep(.5,.6,t),centro=libre*(1.-step(3.5,marca)),lados=libre;
    if(ras>.5&&filo<1.5){float D=pintadaEn(p.xz);if(D>-8.)filo=max(filo,D/1.3);else lados=centro;}
    b=viaColor(p.xz,ds,lat,hw,px,filo,px,una,step(fract(largo/9.),.45),centro,lados,max(clamp(filo/px+.5,0.,1.),1.-lados),step(m.z,2.5));
  }
  else if(k<2.5){
    // Corte: tierra con vetas de roca; el borde de arriba se funde con el pasto.
    float roca=smoothstep(.40,.68,N(vec2(p.x+p.z,p.y*3.)*55.));
    b=mix(vec3(.47,.33,.20),vec3(.44,.41,.37),roca)*(.78+.5*grano);
    // Solo los cortes altos quedan en tierra y roca; los bajos y el borde de arriba se cubren de pasto.
    b=mix(b,pasto,max(smoothstep(.55,1.,t+(mancha-.5)*.9),1.-smoothstep(2.,6.,m.z+(mancha-.5)*4.)));
  }else if(k<3.5)b=mix(mix(vec3(.36,.27,.17),pasto,smoothstep(.02,.22,t+(grano-.5)*.3)),pasto,t);
  else if(k<4.5)b=vec3(.56,.55,.51)*(.84+.3*grano);
  else if(k<5.5)b=vec3(.74,.73,.69)*(.9+.2*grano);
  else b=vec3(.012,.012,.016);
  // El escalón bajo entre la vía y la calle pintada de al lado va del color de esa calle, no de tierra.
  bool calle=D3>-2.;if(calle)b=viaColor(p.xz,ds,9.,1.,.1,D3/1.3,.08,1.,0.,0.,1.,clamp(D3/.1+.5,0.,1.),0.);
  float l=max(dot(n,uLuz)*.8+.2,0.)*so;
  vec3 c=b*(uLuzColor*l+uAmbiente*(.62+.38*n.y));
  if(k<1.5||calle)c=viaLuz(b,p.xz,ds,so,m.z<2.5?1.:m.z<4.5?.6:.32);
  else c+=uNoche*vec3(1.,.50,.19)*smoothstep(.02,.32,ciudad)*.07;
  if(k>5.5){c=b+uNoche*vec3(.05,.03,.01);}
  c=pintaLluvia(c,p.xz,k<1.5?.92:.50+.42*n.y,.55);c+=destello(p.xz,26.)*.5;
  o=vec4(fin(neblina(c,v/ds,ds)),1.);}`];
PROGRAMAS.v3d[1] = PROGRAMAS.v3d[1].replace('__COLOR__', `${TROZOS.COLOR}${TROZOS.PINTA_LLUVIA}`).replace('__VIA__', TROZOS.VIA);
// Cuánto se movió el suelo, visto desde arriba: lo leen los árboles, los edificios y el río.
PROGRAMAS.v3dAlza = [`uniform vec4 uVen;in vec2 a;in vec4 b;out float d;
void main(){vec2 q=vec2(${v(RELIEVE.x0)},${v(RELIEVE.z0)})+a*vec2(${v(RELIEVE.ancho)},${v(RELIEVE.alto)});d=b.y;gl_Position=vec4((q-uVen.xy)/uVen.z*2.-1.,0.,1.);}`,
`in float d;out vec4 o;void main(){float e=clamp(d*2.+.5,0.,.999)*256.;o=vec4(floor(e)/255.,fract(e),1.,1.);}`];

const [DESVIO, FLECHA] = [1, 0.00012]; // m que el eje se puede separar del dato; km que una recta se puede apartar de la curva
/**
 * Redondea en planta una tira de pocos puntos, que en las curvas se veía quebrada: cada recta se cambia por una curva que sale y
 * llega con el rumbo medio de cada vértice, y el vértice se corre un poco hacia adentro. Las puntas no se mueven y nada se aparta
 * más de DESVIO del dato: en un cruce las dos vías se siguen pisando. La cota y el ancho son los del dato.
 */
export function suavizar(tira) {
  const n = tira.length; if (n < 3) return tira;
  const h = []; for (let i = 0; i + 1 < n; i += 1) { const [dx, dz] = [tira[i + 1].x - tira[i].x, tira[i + 1].z - tira[i].z]; const l = Math.hypot(dx, dz) || 1e-9; h.push([dx / l, dz / l, l]); }
  let gira = false;
  const p = tira.map((q, i) => {
    if (!i || i === n - 1) return [q.x, q.z];
    const [a, b] = [h[i - 1], h[i]]; const g = Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]); if (Math.abs(g) > 0.03) gira = true;
    const c = Math.sign(g) * Math.min(DESVIO * 0.4e-3, (Math.min(a[2], b[2]) * Math.abs(g)) / 24); const [mx, mz] = [a[0] + b[0], a[1] + b[1]]; const m = Math.hypot(mx, mz);
    return m < 0.5 ? [q.x, q.z] : [q.x - (mz / m) * c, q.z + (mx / m) * c]; // hacia adentro de la curva
  });
  if (!gira) return tira;
  // Rumbo en cada vértice: el de sus dos rectas, con más peso la más corta. Uno muy cerrado es una esquina y se respeta.
  const d = p.map((q, i) => { const [a, b] = [p[i - 1] ?? q, p[i + 1] ?? q]; const [ux, uz, vx, vz] = [q[0] - a[0], q[1] - a[1], b[0] - q[0], b[1] - q[1]]; return [ux, uz, Math.hypot(ux, uz), vx, vz, Math.hypot(vx, vz)]; });
  const rumbo = d.map(([ux, uz, u, vx, vz, w]) => { if (!u || !w) return null; const [x, z] = [(ux / u) * w + (vx / w) * u, (uz / u) * w + (vz / w) * u]; const m = Math.hypot(x, z); return (ux * vx + uz * vz) / (u * w) < 0.2 ? null : [x / m, z / m]; });
  const r = [];
  for (let i = 0; i + 1 < n; i += 1) {
    const [a, b] = [tira[i], tira[i + 1]]; const [A, B] = [p[i], p[i + 1]]; const [dx, dz, l] = [d[i][3], d[i][4], d[i][5]]; r.push({ ...a, x: A[0], z: A[1] }); if (!l) continue;
    const [ex, ez] = [dx / l, dz / l]; const lado = (q) => (q ? Math.max(-1, Math.min(1, (q[1] * ex - q[0] * ez) / Math.max(0.3, q[0] * ex + q[1] * ez))) : 0); const [ta, tb] = [lado(rumbo[i]), lado(rumbo[i + 1])];
    const alza = (l * Math.max(Math.abs(ta), Math.abs(tb), Math.abs(ta - tb))) / 7; if (alza < FLECHA) continue; const k = Math.min(Math.ceil(l / 0.004), Math.ceil(Math.sqrt(alza / FLECHA))); const cabe = Math.min(1, (DESVIO * 0.95e-3) / alza);
    for (let j = 1; j < k; j += 1) {
      const t = j / k; const o = l * cabe * (ta * t * (1 - t) * (1 - t) - tb * t * t * (1 - t)); const en = (c) => a[c] + (b[c] - a[c]) * t;
      r.push({ sigue: false, x: A[0] + dx * t - ez * o, z: A[1] + dz * t + ex * o, y: en('y'), w: en('w'), izq: en('izq'), der: en('der'), f: a.f & ~(PILA | PRIMERO) });
    }
  }
  r.push(tira[n - 1]);
  return r;
}

const ABRE = 100; // metros de ancho por km: la vía gana o pierde 1 m cada 10 m, como un carril que se abre
/**
 * El dato cambia de ancho de golpe donde OpenStreetMap parte la vía. Aquí la parte angosta se va abriendo hasta llegar al ancho de la
 * otra. Las puntas guardan el suyo: ahí empalman con la calle pintada o con el cuadro vecino.
 */
export function abocinar(tira) {
  if (tira.every((q) => Math.abs(q.w - tira[0].w) < 0.2)) return tira;
  const s = [0]; for (let i = 1; i < tira.length; i += 1) s.push(s[i - 1] + Math.hypot(tira[i].x - tira[i - 1].x, tira[i].z - tira[i - 1].z));
  const w = tira.map((q) => q.w); const n = w.length - 1; const tope = (i) => Math.min(tira[0].w + ABRE * s[i], tira[n].w + ABRE * (s[n] - s[i]));
  for (let i = 1; i <= n; i += 1) w[i] = Math.max(w[i], w[i - 1] - ABRE * (s[i] - s[i - 1]));
  for (let i = n - 1; i >= 0; i -= 1) w[i] = Math.max(w[i], w[i + 1] - ABRE * (s[i + 1] - s[i]));
  return tira.map((q, i) => ({ ...q, w: Math.max(q.w, Math.min(w[i], tope(i))) }));
}

/** Puntos de un cuadro .bin: tiras de {x, z (escena), y (metros), w, izq, der, f}. */
export function leerCuadro(bytes, indice, clave) {
  const [fila, col] = clave.split('_').map(Number);
  const cx = (RELIEVE.ancho * 1000) / indice.nx; const cz = (RELIEVE.alto * 1000) / indice.nz; const g = indice.margen;
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tiras = []; let tira = null;
  for (let o = 0; o + indice.bytes <= d.byteLength; o += indice.bytes) {
    const f = d.getUint8(o + 9);
    if (f & PRIMERO || !tira) { tira = []; tiras.push(tira); }
    tira.push({
      x: RELIEVE.x0 + ((d.getUint16(o, true) / 65535) * (cx + 2 * g) - g + col * cx) / 1000,
      z: RELIEVE.z0 + ((d.getUint16(o + 2, true) / 65535) * (cz + 2 * g) - g + fila * cz) / 1000,
      sigue: d.getUint8(o + 10) === 255, // solo en las puntas: ahí no hay intersección y las líneas no se cortan
      y: d.getUint16(o + 4, true) / 16, w: d.getUint8(o + 6) / 4, izq: d.getInt8(o + 7) / 1000, der: d.getInt8(o + 8) / 1000, f,
    });
  }
  return tiras.map((t) => suavizar(abocinar(t)));
}

/** Las secciones de una tira: cada `paso` km y además en los `cortes` (km desde el comienzo): puentes y puntas. */
function seccionesDe(tira, paso, cortes) {
  const p = repartir(tira, paso);
  for (const s0 of cortes) {
    const i = p.findIndex((q) => q.s > s0 - 0.0005); if (i <= 0 || Math.abs(p[i].s - s0) < 0.0006) continue;
    const [a, b] = [p[i - 1], p[i]]; const t = (s0 - a.s) / (b.s - a.s); const q = { ...a, s: s0, f: a.f & ~PILA };
    for (const c of ['x', 'z', 'y', 'w', 'izq', 'der', 'nx', 'nz']) q[c] = a[c] + (b[c] - a[c]) * t;
    p.splice(i, 0, q);
  }
  return p;
}

/**
 * Arma los triángulos de las vías de una parcela. Devuelve { datos, corte, visibles, borra, sombra, limpia }: en el búfer van
 * seguidos la calzada con sus bordes, lo demás que se ve, la franja que borra la calle pintada, la sombra de los puentes y la
 * franja sin árboles. suelo(x, z): altura del suelo ya afinado; malla(x, z): la de la malla gruesa; natural(x, z): la del terreno
 * sin la vía. tramos(tira): ver tramosDe; dentro(x, z): si ese punto es de esta parcela; libre(x, z, tira): si cabe una columna.
 */
export const armar = (...a) => deUna(armarPorPartes(...a));
export function* armarPorPartes(tiras, bocas, { paso, berma, clases = 6, suelo, malla = suelo, natural = suelo, tramos = () => null, sueltas = () => 0, dentro = () => true, libre = () => true }) {
  const partes = { corte: [], resto: [], borra: [], sombra: [], limpia: [] };
  const punto = (arr, q, kind, o = {}) => arr.push(q[0], q[1], q[2], o.g ?? q[1], o.u ?? 0, o.s ?? 0, o.hw ?? 0, kind, o.via ?? 0, o.hondo ?? 0, o.t ?? 0, o.lat?.[0] ?? 0, o.lat?.[1] ?? 0, o.ancha ? 1 : 0, 0);
  // Cuatro esquinas: a y b en una sección, c y d en la siguiente.
  const cara = (arr, a, b, c, d, kind, oa = {}, ob = oa, oc = oa, od = ob) => {
    punto(arr, a, kind, oa); punto(arr, b, kind, ob); punto(arr, c, kind, oc);
    punto(arr, b, kind, ob); punto(arr, d, kind, od); punto(arr, c, kind, oc);
  };
  const gm = (q) => malla(q[0], q[2]);
  const columna = (q, hw) => {
    const tope = q.y * M - 1.5 * R; const pie = suelo(q.x, q.z);
    if (tope - pie < 1 * M) return;
    const lat = Math.max(1.4, hw * 0.62) / 1000; const lon = 0.9 / 1000; const [tx, tz] = [q.nz, -q.nx]; const fondo = pie - 2 * M;
    const e = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([i, j]) => [q.x + q.nx * lat * i + tx * lon * j, q.z + q.nz * lat * i + tz * lon * j]);
    const o = { g: malla(q.x, q.z) - 2 * M };
    e.forEach((a, k) => { const b = e[(k + 1) % 4]; cara(partes.resto, [a[0], tope, a[1]], [a[0], fondo, a[1]], [b[0], tope, b[1]], [b[0], fondo, b[1]], CONCRETO, o); });
  };

  let turno = 0;
  // Las calzadas de la parcela por celdas: donde un ramal se une a otra vía, el lado que ya va dentro de ella no lleva línea ni banca.
  const cerca = new Map(); const casilla = (x, z) => Math.floor(x / 0.02) * 100003 + Math.floor(z / 0.02);
  for (const tira of tiras) {
    if (++turno % 24 === 0) yield;
    for (const q of repartir(tira, 0.01)) if (!(q.f & TUNEL)) { const k = casilla(q.x, q.z); const l = cerca.get(k); if (l) l.push([q, tira]); else cerca.set(k, [[q, tira]]); }
  }
  const pisa = (x, z, y, mia) => {
    for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) for (const [q, t] of cerca.get(casilla(x + i * 0.02, z + j * 0.02)) ?? []) {
      if (t === mia || Math.abs(q.y - y) > 1) continue; const [dx, dz] = [(x - q.x) * 1000, (z - q.z) * 1000];
      if (Math.abs(dx * q.nx + dz * q.nz) < (q.w / 2) * (1 + ENSANCHE) - 0.3 && Math.abs(dx * q.nz - dz * q.nx) < 5.5) return true;
    }
    return false;
  };
  for (const tira of tiras) {
    if (++turno % 4 === 0) yield;
    const lista = tramos(tira); let r = 0;
    // Una punta que sigue como calle pintada: en la intersección no van líneas ni berma.
    const libres = []; const cortes = lista?.slice(1).map((t) => t.s0) ?? []; const suelta = sueltas(tira);
    if (suelta) {
      let L = 0; for (let i = 0; i + 1 < tira.length; i += 1) L += Math.hypot(tira[i + 1].x - tira[i].x, tira[i + 1].z - tira[i].z);
      for (const [bit, q, s, a] of [[1, tira[0], 0, 1], [2, tira.at(-1), L, -1]]) {
        const l = (q.w * 0.5 * (1 + ENSANCHE) + 2.5) / 1000; if (!(suelta & bit) || q.sigue || l > L * 0.4) continue;
        cortes.push(s + a * (l - 0.0008), s + a * l); libres.push([Math.min(s, s + a * (l - 0.0006)), Math.max(s, s + a * (l - 0.0006))]);
      }
    }
    const p = seccionesDe(tira, paso, cortes);
    const secciones = p.map((q) => {
      const clase = Math.min(clases - 1, q.f >> 5); const hw = q.w / 2; const libre = libres.some(([a, b]) => q.s >= a && q.s <= b) ? 1 : 0;
      const bm = Math.max(0.7, berma[clase] ?? 0);
      const alza = (6 - clase) * 0.04; // metros: la vía mayor queda encima donde dos se pisan
      const en = (lado, d, pend, baja = 0) => [q.x + (q.nx * lado * d) / 1000, (q.y + alza + pend * Math.min(d, hw + bm)) * M - baja, q.z + (q.nz * lado * d) / 1000];
      const S = { q, hw, bm, clase, libre, via: q.f & UNVIA ? 1 : 0, centro: [q.x, (q.y + alza) * M, q.z], lados: [] };
      for (const [lado, pend] of [[-1, q.izq], [1, q.der]]) {
        const orilla = en(lado, hw + bm, pend); const fuera = (m) => [q.x + (q.nx * lado * m) / 1000, q.z + (q.nz * lado * m) / 1000];
        // El borde de la banca baja hasta el suelo que se dibuja: medio metro casi siempre, un muro donde dos vías van pegadas.
        const w = hw * (1 + ENSANCHE) + bm; const g = Math.min(suelo(...fuera(w)), suelo(...fuera(w + 0.4))); const hondo = (orilla[1] - g) / M;
        const pie = en(lado, hw + bm + 0.4, pend, 0); pie[1] = Math.min(orilla[1] - 0.4 * M, g - 0.2 * M);
        S.lados.push({ lado, orilla, pie, dentro: pisa(...fuera(hw * (1 + ENSANCHE) + bm / 2), q.y + pend * hw, tira), ras: hondo < A_RAS, muro: hondo > 1.6, corte: natural(...fuera(w + 3)) > orilla[1] + 0.5 * M, abismo: (orilla[1] - suelo(...fuera(w + 9))) / M > 3 });
      }
      return S;
    });
    const modoDe = (s, f) => { if (!lista) return f & TUNEL ? TUNEL : f & PUENTE; while (r > 0 && lista[r].s0 > s) r -= 1; while (r + 1 < lista.length && lista[r].s1 <= s) r += 1; return lista[r].modo; };
    const franja = (arr, S, T, m) => {
      const l = (Q, k) => [Q.q.x + (Q.q.nx * k * (Q.hw + Q.bm + m)) / 1000, 0, Q.q.z + (Q.q.nz * k * (Q.hw + Q.bm + m)) / 1000];
      cara(arr, l(S, -1), l(S, 1), l(T, -1), l(T, 1), 0);
    };
    for (let i = 0; i + 1 < secciones.length; i += 1) {
      const A = secciones[i]; const B = secciones[i + 1]; if (!dentro((A.q.x + B.q.x) / 2, (A.q.z + B.q.z) / 2)) continue;
      const modo = modoDe((A.q.s + B.q.s) / 2, A.q.f); if (modo === TUNEL) continue;
      const puente = modo === PUENTE;
      const de = (S, L, q, extra = {}) => ({ g: gm(q), s: S.q.s, hw: S.hw, via: S.via, hondo: S.clase, t: 0, lat: [S.q.nx * L, S.q.nz * L], ...extra });
      for (const [a, b] of [[A.lados[0], B.lados[0]], [A.lados[1], B.lados[1]]]) {
        const l = a.lado; const [ca, cb] = [A.centro, B.centro]; const punta = A.libre && B.libre; const junto = !puente && (punta || (a.ras && b.ras)) ? JUNTO : 0; const via = A.via + junto + (punta ? CRUCE : 0); // la punta siempre empalma con la calle pintada
        cara(partes.corte, ca, a.orilla, cb, b.orilla, CALZADA, de(A, l, ca, { via }), de(A, l, a.orilla, { via, u: l * (A.hw + A.bm), ancha: true, t: a.dentro ? 1 : 0 }), de(B, l, cb, { via }), de(B, l, b.orilla, { via, u: l * (B.hw + B.bm), ancha: true, t: b.dentro ? 1 : 0 }));
        if (a.dentro && b.dentro) continue; // ese lado es asfalto de la otra vía
        const [ea, eb] = [de(A, l, a.orilla, { via, ancha: true, t: 0.05 }), de(B, l, b.orilla, { via, ancha: true, t: 0.05 })];
        const baja = (q, m) => [q[0], q[1] - m * R, q[2]];
        if (puente) {
          cara(partes.resto, a.orilla, baja(a.orilla, 1.6), b.orilla, baja(b.orilla, 1.6), CONCRETO, ea, ea, eb, eb);
          cara(partes.resto, baja(a.orilla, -1.0), a.orilla, baja(b.orilla, -1.0), b.orilla, BARANDA, ea, ea, eb, eb);
          cara(partes.resto, baja(ca, 1.6), baja(a.orilla, 1.6), baja(cb, 1.6), baja(b.orilla, 1.6), CONCRETO, de(A, l, ca), ea, de(B, l, cb), eb);
          continue;
        }
        cara(partes.corte, a.orilla, a.pie, b.orilla, b.pie, a.muro || b.muro || a.corte || b.corte ? CONCRETO : LLENO, ea, ea, eb, eb);
        if (a.abismo && b.abismo) cara(partes.resto, baja(a.orilla, -0.8), a.orilla, baja(b.orilla, -0.8), b.orilla, BARANDA, ea, ea, eb, eb); // defensa
      }
      franja(partes.borra, A, B, A.libre && B.libre ? -0.3 : 6); // en la punta se ven al lado las calles que llegan
      if (puente) { franja(partes.sombra, A, B, 0.5); franja(partes.limpia, A, B, 13); } else franja(partes.limpia, A, B, 5);
    }

    // Columnas: las del dato en los puentes del mapa, y cada LUZ en los puentes bajos.
    for (const S of secciones) if (S.q.f & PILA && dentro(S.q.x, S.q.z)) columna(S.q, S.hw);
    for (const { s0, s1, modo } of lista ?? []) {
      if (modo !== PUENTE) continue; const n = Math.max(1, Math.round((s1 - s0) / LUZ)); let i = 0;
      for (let k = 1; k < n; k += 1) {
        const s = s0 + ((s1 - s0) * k) / n; while (i + 2 < p.length && p[i + 1].s < s) i += 1;
        const [a, b] = [p[i], p[i + 1]]; if (a.f & PUENTE) continue; const t = (s - a.s) / (b.s - a.s); const q = {};
        for (const c of ['x', 'z', 'y', 'w', 'nx', 'nz']) q[c] = a[c] + (b[c] - a[c]) * t;
        if (dentro(q.x, q.z) && libre(q.x, q.z, tira)) columna(q, q.w / 2);
      }
    }
  }

  // Bocas de túnel: muro de concreto contra la ladera, marco y la boca oscura. rumbo: hacia adentro, desde el norte.
  for (const [x, z, y, rumbo, ancho, , sep = 0, sube = 0] of bocas) {
    const r = (rumbo * Math.PI) / 180; const [dx, dz] = [Math.sin(r), -Math.cos(r)]; const [lx, lz] = [-dz, dx];
    const y0 = (y - Math.abs(sube) / 2) * M; const tubo = ancho / 2 + 0.6; const luz = sep / 2 + tubo + 0.6; const gal = 5.8;
    const alto = Math.min(34, Math.max(gal + 2.4, (natural(x + dx * 0.012, z + dz * 0.012) - y0) / M + 1.5));
    const en = (lat, h, m) => [x + (lx * lat - dx * m) / 1000, y0 + h * M, z + (lz * lat - dz * m) / 1000];
    const o = { g: malla(x, z) };
    const panel = (kind, a, b, h0, h1, m, arr = partes.resto) => cara(arr, en(a, h1, m), en(a, h0, m), en(b, h1, m), en(b, h0, m), kind, o);
    const arriba = Math.max(alto, gal + Math.abs(sube) + 1.2);
    panel(CONCRETO, -luz - 7, -luz, -2, Math.min(arriba, gal + 3 + Math.abs(sube)), 0); panel(CONCRETO, luz, luz + 7, -2, Math.min(arriba, gal + 3 + Math.abs(sube)), 0);
    // Un solo frontal; cada tubo a su cota (dy sobre la del más bajo), con concreto encima, debajo y entre los dos.
    const tubos = sep ? [[-sep / 2, Math.max(0, -sube)], [sep / 2, Math.max(0, sube)]] : [[0, 0]];
    const medio = sep ? Math.max(1.5, Math.min(tubo, sep / 2 - 0.5)) : tubo;
    let desde = -luz;
    for (const [c, dy] of tubos) {
      if (c - medio > desde) panel(CONCRETO, desde, c - medio, -0.5, arriba, 0);
      desde = c + medio;
      panel(CONCRETO, c - medio, c + medio, gal + dy, arriba, 0);
      if (dy > 0.3) panel(CONCRETO, c - medio, c + medio, -0.5, dy, 0);
      panel(BOCA, c - medio, c + medio, dy - 0.3, dy + gal, 0.15);
      for (const [a, b, h0, h1] of [[-medio - 0.9, -medio, -0.5, gal + 0.9], [medio, medio + 0.9, -0.5, gal + 0.9], [-medio - 0.9, medio + 0.9, gal, gal + 0.9]]) panel(BARANDA, c + a, c + b, h0 + dy, h1 + dy, 0.9);
    }
    if (luz > desde) panel(CONCRETO, desde, luz, -0.5, arriba, 0);
    // Falso túnel: los primeros metros van cubiertos de tierra, desde el frontal hasta donde la ladera vuelve a su sitio.
    const LARGO = 36; const lomo = (lat, m) => { const q = en(lat, 0, -m); const h = Math.min(arriba, Math.max(gal + 1 + Math.abs(sube), (natural(q[0], q[2]) - y0) / M + 0.2)); q[1] = Math.max(y0 + h * M, m >= LARGO ? suelo(q[0], q[2]) - 0.3 * M : 0); return q; };
    const caida = (lat, m) => { const q = lomo(lat, m); return [q[0], Math.min(q[1], suelo(q[0], q[2]) - 0.3 * M), q[2]]; };
    const pasto = { ...o, t: 1 }; const anchos = [-1, -0.5, 0, 0.5, 1].map((u) => u * (luz + 1));
    for (let m = 0; m < LARGO; m += 6) {
      for (let k = 0; k < 4; k += 1) cara(partes.resto, lomo(anchos[k], m), lomo(anchos[k + 1], m), lomo(anchos[k], m + 6), lomo(anchos[k + 1], m + 6), LLENO, pasto);
      for (const lat of [anchos[0], anchos[4]]) cara(partes.resto, lomo(lat, m), caida(lat, m), lomo(lat, m + 6), caida(lat, m + 6), CONCRETO, o);
    }
  }

  const n = (a) => a.length / FLOTANTES;
  const total = Object.values(partes).reduce((s, a) => s + a.length, 0);
  const datos = new Float32Array(total); let o = 0;
  for (const a of [partes.corte, partes.resto, partes.borra, partes.sombra, partes.limpia]) { datos.set(a, o); o += a.length; }
  return { datos, corte: n(partes.corte), visibles: n(partes.corte) + n(partes.resto), borra: n(partes.borra), sombra: n(partes.sombra), limpia: n(partes.limpia) };
}

export function crearVias3d(g, base, cancelar, terreno) {
  const { gl } = g;
  let indice = null;
  let pidio = false;
  let pidiendo = 0;
  let lejos = false;
  const cuadros = new Map(); // clave -> { estado, tiras, bocas }
  const parcelas = new Map(); // clave -> { malla y suelo ya en la tarjeta, celdas que reemplaza, salto, mapa, uso }
  const vecinas = new Map(); // celda -> puntos de todas las vías cargadas
  let destino = null;
  let ventana = [0, 0, 1, 0];
  let clave = '';
  let vez = 0;
  let tarea = null; // la parcela que se está armando
  let dibujables = []; // las parcelas de la ventana que se ve; `afinadas`, las que además mueven el suelo
  let afinadas = [];
  let rotulos = [];

  const celda = (x, z) => Math.floor(x / CELDA) * 100003 + Math.floor(z / CELDA);
  function anotar(tiras) {
    for (const tira of tiras) {
      for (const q of repartir(tira, 0.01)) {
        const k = celda(q.x, q.z); let l = vecinas.get(k);
        if (!l) vecinas.set(k, (l = []));
        l.push({ x: q.x, z: q.z, y: q.y, r: q.w / 2000, tira, s: q.s, alto: q.f & (PUENTE | TUNEL), f: q.f });
      }
    }
  }
  function alLado(x, z, sirve) {
    let mejor = null;
    for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) {
      for (const p of vecinas.get(celda(x + i * CELDA, z + j * CELDA)) ?? []) {
        const d = Math.hypot(p.x - x, p.z - z) - p.r;
        if (sirve(p, d) && (!mejor || d < mejor.d)) mejor = { p, d };
      }
    }
    return mejor?.p ?? null;
  }
  /** Que una columna no caiga sobre otra vía. */
  const libre = (x, z, mia) => !alLado(x, z, (p, d) => p.tira !== mia && !(p.f & TUNEL) && d < 0.0025);
  // La usan los buses: la cota de la calzada bajo (x, z) más cercana a la altura que traían.
  terreno.alturaVia = (x, z, cerca) => {
    if (ventana[3] !== 1) return null;
    let mejor = null;
    for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) {
      for (const p of vecinas.get(celda(x + i * CELDA, z + j * CELDA)) ?? []) {
        if (p.f & TUNEL || Math.hypot(p.x - x, p.z - z) > p.r + 0.006) continue;
        const d = Math.abs(p.y * M - cerca);
        if (!mejor || d < mejor.d) mejor = { d, y: p.y * M };
      }
    }
    return mejor?.y ?? null;
  };

  async function pedirIndice() {
    pidio = true; pidiendo += 1;
    try {
      indice = await traer(`${base}vias3d/indice.json`, { signal: cancelar }, (r) => r.json());
      rotulos = indice.obras.filter(([tipo, nombre, largo]) => nombre && (tipo === 'tunel' ? largo > 150 : largo > 180))
        .map(([tipo, nombre, , , lat, lon]) => ({ nombre: tipo === 'tunel' || /puente|viaducto/i.test(nombre) ? nombre : `${nombre} (puente)`, lat, lon, x: (lon - aLon(0)) * 110.6, z: (aLat(0) - lat) * 111.2 }));
    } catch (e) { if (e.status !== 404) setTimeout(() => { pidio = false; }, 8000); } finally { pidiendo -= 1; }
  }
  async function pedirCuadro(k, c) {
    c.estado = 'pidiendo'; pidiendo += 1;
    try {
      const b = new Uint8Array(await traer(`${base}vias3d/${k}.bin`, { signal: cancelar }));
      if (cancelar.aborted) return;
      c.tiras = leerCuadro(b, indice, k);
      anotar(c.tiras);
      c.estado = 'listo';
    } catch { c.estado = 'falla'; setTimeout(() => { c.estado = 'pendiente'; }, 8000); } finally { pidiendo -= 1; }
  }
  async function pedirLejos() {
    lejos = true;
    try {
      const im = await createImageBitmap(await traer(`${base}vias3d/lejos.png`, { signal: cancelar }, (r) => r.blob()), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      if (cancelar.aborted) return;
      g.textura(U.lejos, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, im), { mip: true });
      im.close();
    } catch { /* de lejos quedan las calles pintadas */ }
  }

  function preparar3(lado) {
    if (destino?.lado === lado) return destino;
    if (destino) for (const [f, x] of [[destino.d, destino.zona], [destino.ds, destino.suelo]]) { g.soltar('Framebuffer', f); g.soltar('Texture', x); }
    const zona = g.textura(U.zona, () => gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, lado, lado));
    const d = g.destino(zona);
    const suelo = g.textura(U.suelo, () => gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, lado, lado)); // se lee punto a punto, sin mezclar
    destino = { lado, d, zona, suelo, ds: g.destino(suelo) };
    clave = '';
    return destino;
  }

  const [CX, CZ] = [() => RELIEVE.ancho / indice.nx, () => RELIEVE.alto / indice.nz];
  const lados = () => [(RELIEVE.ancho / (terreno.mapa.ancho - 1)) * LADO, (RELIEVE.alto / (terreno.mapa.alto - 1)) * LADO];
  /** Los cuadros de datos que hacen falta para la parcela: los suyos y los de alrededor. */
  function cuadrosDe(ci, cj) {
    const [lx, lz] = lados(); const lista = [];
    const entre = (a, b, n) => { const v = []; for (let i = Math.max(0, Math.floor(a)); i <= Math.min(n - 1, Math.floor(b)); i += 1) v.push(i); return v; };
    for (const f of entre((cj * lz - ALREDEDOR) / CZ(), ((cj + 1) * lz + ALREDEDOR) / CZ(), indice.nz)) for (const c of entre((ci * lx - ALREDEDOR) / CX(), ((ci + 1) * lx + ALREDEDOR) / CX(), indice.nx)) {
      const k = `${f}_${c}`; if (!indice.cuadros[k]) continue;
      let q = cuadros.get(k);
      if (!q) {
        const bocas = indice.bocas.filter(([x, z]) => Math.floor(z / 1000 / CZ()) === f && Math.floor(x / 1000 / CX()) === c).map(([x, z, ...r]) => [RELIEVE.x0 + x / 1000, RELIEVE.z0 + z / 1000, ...r]);
        cuadros.set(k, (q = { clave: k, estado: 'pendiente', bocas }));
      }
      lista.push(q);
    }
    return lista;
  }
  const alDia = (p, paso) => p.hecha && p.salto === terreno.salto && p.mapa === terreno.mapa && p.paso === paso;
  function* armarParcela(p, datos, paso) {
    const { mapa, salto } = terreno; const [lx, lz] = lados(); const [x0, z0] = [RELIEVE.x0 + p.ci * lx, RELIEVE.z0 + p.cj * lz];
    const dentro = (x, z) => x >= x0 && x < x0 + lx && z >= z0 && z < z0 + lz;
    const tiras = datos.flatMap((q) => q.tiras); const bocas = datos.flatMap((q) => q.bocas).filter(([x, z]) => dentro(x, z));
    const f = yield* afinarPorPartes(mapa, salto, p.ci, p.cj, tiras, indice.berma);
    const b = f && (yield* armarPorPartes(tiras, bocas, { paso, berma: indice.berma, suelo: f.en, malla: (x, z) => terreno.enMalla(x, z), natural: (x, z) => naturalEn(mapa, x, z), tramos: f.tramos, sueltas: f.sueltas, dentro, libre }));
    soltar(p);
    Object.assign(p, { hecha: true, salto, mapa, paso, centro: [x0 + lx / 2, 3, z0 + lz / 2], radio: Math.hypot(lx, lz) / 2 + 2.6 });
    if (!f) return;
    if (f.indices.length) {
      const [vb, ib] = [g.buffer(f.vertices), g.buffer(f.indices, gl.ELEMENT_ARRAY_BUFFER)];
      p.suelo = { v: g.malla([[0, vb, 2, gl.FLOAT, false, 28, 0], [1, vb, 4, gl.FLOAT, false, 28, 8], [2, vb, 1, gl.FLOAT, false, 28, 24]], ib), b: [vb, ib], n: f.indices.length };
      p.celdas = f.celdas;
    }
    if (b.datos.length) {
      const buf = g.buffer(b.datos); const paso4 = FLOTANTES * 4;
      p.malla = { ...b, datos: null, buf, v: g.malla([[0, buf, 3, gl.FLOAT, false, paso4, 0], [1, buf, 4, gl.FLOAT, false, paso4, 12], [2, buf, 4, gl.FLOAT, false, paso4, 28], [4, buf, 4, gl.FLOAT, false, paso4, 44]]) };
    }
  }
  function soltar(p) {
    if (p.malla) { g.soltar('VertexArray', p.malla.v); g.soltar('Buffer', p.malla.buf); }
    if (p.suelo) { g.soltar('VertexArray', p.suelo.v); p.suelo.b.forEach((b) => g.soltar('Buffer', b)); }
    p.malla = p.suelo = null; p.celdas = []; p.hecha = false;
  }

  return {
    get pendientes() { return pidiendo; },
    /** Si ya hay vías en 3D a la vista: mientras no, la calle pintada lleva sus líneas. */
    get activa() { return ventana[3] === 1; },
    get triangulos() { return dibujables.reduce((s, m) => s + (m.malla?.visibles ?? 0) / 3, 0); },
    /** Las parcelas que reemplazan celdas de la malla del relieve. La lista solo cambia cuando cambia lo que se ve. */
    get afinadas() { return afinadas; },
    /** Nombres de túneles y puentes largos cerca del punto que se mira. */
    nombres(foco, dist) {
      if (dist > 7) return [];
      return rotulos.map((r) => ({ ...r, clase: 1, d: Math.hypot(r.x - foco[0], r.z - foco[2]) })).filter((r) => r.d < dist * 0.9).sort((a, b) => a.d - b.d).slice(0, 3);
    },
    /** Antes del cuadro: pide lo que falte y vuelve a pintar las texturas de recorte si la vista cambió de sitio. */
    preparar(e) {
      if (!lejos) pedirLejos();
      const activo = e.dist < (e.nivel.malla > 1 ? DIST_CORTA : DIST_MAX) && e.capas.calles !== false && !!terreno.mapa;
      // -1: la capa de calles está apagada y tampoco va la línea de lejos.
      const quieta = (w) => { ventana = [ventana[0], ventana[1], ventana[2], w]; if (dibujables.length) { dibujables = []; afinadas = []; clave = ''; } };
      this.faltaArmar = false;
      if (!activo) { quieta(e.capas.calles === false ? -1 : 0); return; }
      if (!indice) { if (!pidio) pedirIndice(); quieta(0); return; }
      const liviana = e.nivel.malla > 2;
      const lado = Math.min(liviana ? 3 : e.nivel.malla > 1 ? 4.5 : 6, Math.max(3, 1.5 * 2 ** Math.ceil(Math.log2(Math.max(1, e.dist)))));
      const { foco, ojo } = e.vista;
      const dx = foco[0] - ojo[0]; const dz = foco[2] - ojo[2]; const l = Math.hypot(dx, dz) || 1;
      const salto16 = lado / 16;
      const x0 = Math.round((foco[0] + (dx / l) * lado * 0.18 - lado / 2) / salto16) * salto16;
      const z0 = Math.round((foco[2] + (dz / l) * lado * 0.18 - lado / 2) / salto16) * salto16;
      const [lx, lz] = lados(); const toca = [];
      for (let j = Math.max(0, Math.floor((z0 - RELIEVE.z0) / lz)); j <= Math.min(Math.ceil(RELIEVE.alto / lz) - 1, Math.floor((z0 + lado - RELIEVE.z0) / lz)); j += 1) {
        for (let i = Math.max(0, Math.floor((x0 - RELIEVE.x0) / lx)); i <= Math.min(Math.ceil(RELIEVE.ancho / lx) - 1, Math.floor((x0 + lado - RELIEVE.x0) / lx)); i += 1) {
          const k = `${i}_${j}`; let p = parcelas.get(k);
          if (!p) parcelas.set(k, (p = { ci: i, cj: j, celdas: [], hecha: false }));
          p.d = Math.hypot(RELIEVE.x0 + (i + 0.5) * lx - foco[0], RELIEVE.z0 + (j + 0.5) * lz - foco[2]); toca.push(p);
        }
      }
      toca.sort((a, b) => a.d - b.d);
      // La parcela empezada se termina primero, aunque al moverse otra quede más cerca: si no, el trabajo hecho se perdía.
      const empezada = toca.indexOf(tarea?.p); if (empezada > 0) toca.unshift(...toca.splice(empezada, 1));
      vez += 1;
      const paso = liviana ? 0.032 : e.nivel.malla > 1 ? 0.024 : 0.018;
      // Una parcela a la vez y por partes, la más cercana primero, para no trancar la imagen. Empieza cuando llegaron sus cuadros.
      let armo = false;
      for (const p of toca) {
        p.uso = vez; if (alDia(p, paso)) continue;
        this.faltaArmar = true; const datos = cuadrosDe(p.ci, p.cj);
        for (const q of datos) if (q.estado === 'pendiente' && pidiendo < 5) pedirCuadro(q.clave, q);
        if (armo || !datos.every((q) => q.estado === 'listo')) continue;
        armo = true;
        if (!(tarea?.p === p && tarea.salto === terreno.salto && tarea.mapa === terreno.mapa && tarea.paso === paso)) tarea = { p, salto: terreno.salto, mapa: terreno.mapa, paso, partes: armarParcela(p, datos, paso) };
        // Con una ventana ya a la vista se trabaja poco por cuadro; si todavía no hay ninguna, más, para que aparezca pronto.
        const hasta = performance.now() + (ventana[3] === 1 ? 6 : 20);
        do if (tarea.partes.next().done) { tarea = null; break; } while (performance.now() < hasta);
      }
      // La ventana solo pasa al sitio nuevo cuando todo su suelo está listo: mientras tanto sigue la anterior, y así nunca hay un
      // borde entre una parcela afinada y otra que falta.
      const lista = toca.every((p) => alDia(p, paso));
      if (!lista) { if (!(ventana[3] === 1 && dibujables.every((p) => alDia(p, paso)))) quieta(0); for (const p of dibujables) p.uso = vez; return; }
      for (const [k, p] of parcelas) if (vez - p.uso > 600) { soltar(p); parcelas.delete(k); }
      dibujables = toca.filter((p) => p.malla || p.suelo);

      const tam = liviana ? 1024 : 2048;
      const d = preparar3(tam);
      ventana = [x0, z0, lado, 1];
      const nueva = `${x0.toFixed(3)} ${z0.toFixed(3)} ${lado} ${terreno.salto} ${dibujables.map((p) => `${p.ci}_${p.cj}`).join()}`;
      if (nueva === clave && afinadas.mapa === terreno.mapa) return;
      afinadas = dibujables.filter((p) => p.suelo); afinadas.mapa = terreno.mapa;
      clave = nueva;
      // Mientras se escribe, la textura no puede estar puesta en su unidad de lectura.
      gl.activeTexture(gl.TEXTURE0 + U.zona); gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, d.d);
      gl.viewport(0, 0, tam, tam);
      gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      const { p, u } = g.programas.v3dZona;
      gl.useProgram(p);
      gl.uniform4f(u.uVen, x0, z0, lado, 0);
      for (const { malla: m } of dibujables) {
        if (!m) continue;
        gl.bindVertexArray(m.v);
        gl.colorMask(false, false, true, true); gl.drawArrays(gl.TRIANGLES, 0, m.corte);
        gl.colorMask(false, false, true, false); if (m.limpia) gl.drawArrays(gl.TRIANGLES, m.visibles + m.borra + m.sombra, m.limpia);
        gl.colorMask(true, false, false, false); if (m.borra) gl.drawArrays(gl.TRIANGLES, m.visibles, m.borra);
        gl.colorMask(false, true, false, false); if (m.sombra) gl.drawArrays(gl.TRIANGLES, m.visibles + m.borra, m.sombra);
      }
      gl.colorMask(true, true, true, true);
      gl.activeTexture(gl.TEXTURE0 + U.suelo); gl.bindTexture(gl.TEXTURE_2D, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, d.ds); gl.clear(gl.COLOR_BUFFER_BIT);
      const s = g.programas.v3dAlza; gl.useProgram(s.p); gl.uniform4f(s.u.uVen, x0, z0, lado, 0);
      for (const p of afinadas) { gl.bindVertexArray(p.suelo.v); gl.drawElements(gl.TRIANGLES, p.suelo.n, gl.UNSIGNED_INT, 0); }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, d.suelo);
      gl.activeTexture(gl.TEXTURE0 + U.zona); gl.bindTexture(gl.TEXTURE_2D, d.zona);
    },
    /** Lo llama dibujo.js con cada programa: unidades de textura y ventana. */
    uniformes(u) {
      if (u.tZona) gl.uniform1i(u.tZona, U.zona);
      if (u.tSuelo) gl.uniform1i(u.tSuelo, U.suelo);
      if (u.tLejos) gl.uniform1i(u.tLejos, U.lejos);
      if (u.uV3d) gl.uniform4fv(u.uV3d, ventana);
    },
    /** La vía, justo después del suelo. programa(nombre) es el de dibujo.js. */
    dibujar(e, programa) {
      if (!ventana[3] || !dibujables.length) return;
      const u = programa('v3d', e);
      gl.uniform4f(u.uVen, ...ventana);
      gl.uniform1f(u.uAncho, 3 / Math.max(300, e.h));
      const c = e.calleFina; gl.uniform4f(u.uFina, c?.x0 ?? 0, c?.z0 ?? 0, c?.lado || 1, c ? 1 : 0); gl.uniform1f(u.uLinea, c?.trazo ? 1 : 0);
      const ve = visor(e.vista.M); const vistas = dibujables.filter((m) => m.malla && ve(m.centro, m.radio));
      const pinta = () => { for (const { malla: m } of vistas) { gl.bindVertexArray(m.v); gl.drawArrays(gl.TRIANGLES, 0, m.visibles); } };
      pinta();
    },
  };
}
