// Vías en 3D: calzada con peralte y líneas, taludes de corte y terraplén, puentes con pilas y bocas de túnel.
// Los datos salen de docs/geo/vias3d (geo/README.md). Alturas y peralte son calculados, no medidos.
//
// El suelo se amolda a la vía: la malla del relieve tiene un punto cada 87 m, así que no se deforma; se abre (no se pinta)
// donde va la calzada o un corte, según una textura vista desde arriba (vias3d-glsl.js), y ese hueco lo llenan la
// calzada, la cuneta y los taludes, que terminan justo en el suelo. En relleno el talud baja por encima del terreno. Se
// calcula contra la malla que se está dibujando, así que sirve en las tres calidades. En el borde de la ventana todo se
// acuesta sobre el suelo para que el paso a las calles pintadas sea gradual.
//
// Trincheras: donde el suelo dibujado queda muy por encima de la calzada (6 m; troncales 10 m) y no hay túnel, la vía no
// abre el suelo: la calzada queda acostada sobre el terreno (salvo la entrada corta a una boca de túnel). El tramo pintado se alarga, se traga los pedazos 3D cortos y la vía se
// acuesta sobre el suelo antes de llegar a él. Detrás de todo hueco va además una red de tierra (v3dRed): nunca se ve cielo.
import { EXAGERACION, RELIEVE, aLat, aLon } from './geo.js';
import { pedir as traer } from './pedir.js';
import { visor } from './relieve.js';
import { PROGRAMAS, TROZOS } from './sombreadores.js';

const U = { zona: 15, lejos: 16 };
const M = EXAGERACION / 1000; // un metro de altura del terreno, en unidades de la escena (también exagera el peralte)
const R = 1 / 1000; // metro real: tablero, baranda, cuneta y defensa no se exageran
const FLOTANTES = 15;
const DIST_MAX = 12; // más lejos la vía se ve con la línea de lejos.png
const DIST_CORTA = 1.5; // en liviana y media las vías en 3D solo van de cerca (velocidad): más lejos, las calles pintadas
const [PRIMERO, PUENTE, TUNEL, PILA, UNVIA] = [1, 2, 4, 8, 16];
const [CALZADA, BERMA, CORTE, LLENO, CONCRETO, BARANDA, BOCA] = [0, 1, 2, 3, 4, 5, 6];
const CARA = 1.2; // m: donde la ladera es tan empinada que el talud nunca sale, cara de roca pegada a la vía
const QUIEBRE = 0.8; // m: lo más que puede salir de más un talud por cada metro de vía; así no salta entre secciones
const CELDA = 0.04; // km de cada celda para saber si otra vía está al lado
const HONDO_GRUESO = [5, 4]; // lo mismo en las mallas media y liviana: su suelo pasa por encima de vías que en la realidad van a ras
const HONDO = [10, 6]; // m de suelo sobre la calzada a partir de los cuales no va en 3D: troncales y las demás
const ALARGA = 0.04; // km que el tramo pintado se alarga a cada lado
const SUELTO = 0.12; // km: un pedazo 3D más corto que esto junto a lo pintado también queda pintado
const PASA = 0.04; // km en los que la vía se acuesta sobre el suelo antes de lo pintado
const ENTRADA = 0.2; // km: el corte hondo que llega a una boca y mide hasta esto es la entrada del portal y sigue en 3D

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
  if(nm.z>.5)w.xz+=nm.xy*max(b.w*.00035,length(w-uOjo)*uAncho-b.w*.001);
  p=w;q=vec4(b.y,b.z,b.w,g.w);m=g.xyz;
  gl_Position=uV*vec4(w,1.);}`,
`__COLOR__
in vec3 p;in vec4 q;flat in vec3 m;uniform vec4 uVen;out vec4 o;
float raya(float d,float ancho){float px=fwidth(d)+1e-5;return clamp((ancho-d)/px+.5,0.,1.)*min(1.,ancho*2./px);}
void main(){
  vec2 u=(p.xz-uVen.xy)/uVen.z;if(max(abs(u.x-.5),abs(u.y-.5))>.485)discard;
  vec3 v=p-uOjo;float ds=length(v);
  vec3 n=normalize(cross(dFdx(p),dFdy(p)));
  // Un corte visto por detrás es la ladera misma: no se pinta, para que no tape la calzada. Las caras casi
  // verticales se pintan siempre: ahí el sentido de la normal es ruido y salían punteadas.
  if(m.x>1.5&&m.x<2.5&&abs(n.y)>.08&&dot(n.y<0.?-n:n,v)>0.)discard;
  if(dot(n,v)>0.)n=-n;
  float grano=N(p.xz*90.),mancha=N(p.xz*14.+3.),so=texture(tSombra,uvR(p.xz)).r,k=m.x,ciudad=texture(tFormas,uvR(p.xz)).a;
  float lat=q.x,largo=q.y*1000.,hw=q.z,t=q.w;
  vec3 pasto=mix(vec3(.130,.225,.085),vec3(.250,.325,.130),mancha)*(.74+.52*grano),b;
  if(k<1.5){
    b=vec3(.235,.242,.262)*(.88+.24*grano);
    float blanca=raya(abs(abs(lat)-(hw-.35)),.16);
    // Carriles según el ancho: en un solo sentido se separan con línea cortada; en doble, amarilla doble al centro.
    float nc=max(1.,floor(2.*hw/3.4+.3)),paso=2.*hw/nc,u=mod(lat+hw,paso),guion=step(fract(largo/9.),.45);
    float carril=nc>1.5&&abs(lat)<hw-.5*paso?raya(min(u,paso-u),.13)*guion:0.;
    float eje=m.y>.5?carril:raya(abs(abs(lat)-.22),.11);
    if(m.y<.5&&nc>3.5&&abs(lat)>.6)b=mix(b,vec3(.82,.83,.80),carril*.9);
    b=mix(b,vec3(.82,.83,.80),max(blanca,m.y>.5?eje:0.)*.92);
    if(m.y<.5)b=mix(b,vec3(.95,.70,.08),eje*.95*(1.-.6*smoothstep(1.,3.,ds)));
    if(abs(lat)>hw)b=vec3(.56,.54,.49)*(.86+.28*grano);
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
  // De lejos las principales pasan a una línea clara, como la que sigue más allá de la ventana (lejos.png).
  if(k<1.5&&m.z<2.5)b=mix(b,vec3(.80,.74,.60),smoothstep(3.,9.,ds)*.85);
  float l=max(dot(n,uLuz)*.8+.2,0.)*so;
  vec3 c=b*(uLuzColor*l+uAmbiente*(.62+.38*n.y));
  // De noche, la misma luz que ya tiene la calle pintada: según cuánta ciudad haya alrededor.
  if(k<1.5)c+=uNoche*vec3(1.,.62,.27)*(.10+.24*smoothstep(.03,.22,ciudad))*(.7+.6*grano);
  else c+=uNoche*vec3(1.,.50,.19)*smoothstep(.02,.32,ciudad)*.07;
  if(k>5.5){c=b+uNoche*vec3(.05,.03,.01);}
  c=pintaLluvia(c,p.xz,.50+.42*n.y,.55);c+=destello(p.xz,26.)*.5;
  o=vec4(fin(neblina(c,v/ds,ds)),1.);}`];
PROGRAMAS.v3d[1] = PROGRAMAS.v3d[1].replace('__COLOR__', `${TROZOS.COLOR}${TROZOS.PINTA_LLUVIA}`);
// La red bajo los huecos: los mismos triángulos, a la altura del suelo (b.x), con tierra y pasto. Se dibuja antes del
// relieve y sin escribir profundidad, así que solo se ve donde nada más tapa el hueco.
PROGRAMAS.v3dRed = [`in vec3 a;in vec4 b;out vec3 p;
void main(){p=vec3(a.x,b.x,a.z);gl_Position=uV*vec4(p,1.);}`,
`${TROZOS.COLOR}${TROZOS.PINTA_LLUVIA}
in vec3 p;out vec4 o;
void main(){
  vec3 v=p-uOjo;float ds=length(v);
  vec3 n=normalize(cross(dFdx(p),dFdy(p)));if(n.y<0.)n=-n;
  float grano=N(p.xz*90.),mancha=N(p.xz*14.+3.),so=texture(tSombra,uvR(p.xz)).r,ciudad=texture(tFormas,uvR(p.xz)).a;
  vec3 b=mix(vec3(.12,.235,.10),vec3(.26,.37,.145),mancha*.9);
  b=mix(b,vec3(.36,.27,.17),smoothstep(.45,.75,N(p.xz*40.))*.55)*(.78+.44*grano);
  vec3 c=b*(uLuzColor*max(dot(n,uLuz),0.)*so+uAmbiente*(.55+.45*n.y));
  c+=uNoche*vec3(1.,.50,.19)*smoothstep(.02,.32,ciudad)*.10;
  c=pintaLluvia(c,p.xz,.50+.42*n.y,.55);c+=destello(p.xz,26.)*.5;
  o=vec4(fin(neblina(c,v/ds,ds)),1.);}`];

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
      y: d.getUint16(o + 4, true) / 16, w: d.getUint8(o + 6) / 4, izq: d.getInt8(o + 7) / 1000, der: d.getInt8(o + 8) / 1000, f,
    });
  }
  return tiras;
}

/** Reparte puntos intermedios cada `paso` km y les pone rumbo, distancia recorrida y bandera del tramo. */
export function repartir(tira, paso) {
  const p = []; let s = 0;
  for (let i = 0; i + 1 < tira.length; i += 1) {
    const a = tira[i]; const b = tira[i + 1]; const l = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(l / paso));
    for (let k = i ? 1 : 0; k <= n; k += 1) {
      const t = k / n; const m = (c) => a[c] + (b[c] - a[c]) * t;
      // Las banderas valen para el tramo que sale del punto.
      p.push({ x: m('x'), z: m('z'), y: m('y'), w: m('w'), izq: m('izq'), der: m('der'), f: k === n ? b.f : a.f & ~(k ? PILA : 0), s: s + l * t });
    }
    s += l;
  }
  p.forEach((q, i) => {
    const a = p[Math.max(0, i - 1)]; const b = p[Math.min(p.length - 1, i + 1)]; const h = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    q.nx = -(b.z - a.z) / h; q.nz = (b.x - a.x) / h; // la derecha según el sentido de los puntos
  });
  return p;
}

/**
 * Qué pedazos de cada tira quedan como calle pintada en la malla que se dibuja. Deja en tira.via3d las muestras cada 10 m:
 * {s, pintado, acostado} (acostado: 1 = la vía va pegada al suelo, 0 = en su cota). Mira también las tiras de `contexto`
 * (los cuadros vecinos), para que el paso siga de una tira a la otra, pero solo anota las de `tiras`.
 */
export function pintados(tiras, { suelo, contexto = [], limites = HONDO }) {
  const nodos = []; const rejilla = new Map(); const extremos = [];
  const llave = (i, j) => i * 1000003 + j;
  const une = (a, b, largo) => { a.vec.push([b, largo]); b.vec.push([a, largo]); };
  const todas = [...tiras, ...contexto];
  const muestras = todas.map((tira) => {
    const p = repartir(tira, 0.01).map((q) => {
      const alto = suelo(q.x, q.z) / M - q.y; // m de suelo por encima de la calzada
      const n = { x: q.x, z: q.z, s: q.s, f: q.f, alto, tira, vec: [], hondo: false, tunel: false };
      nodos.push(n);
      n.portal = false;
      const k = llave(Math.floor(q.x / 0.002), Math.floor(q.z / 0.002));
      if (!rejilla.has(k)) rejilla.set(k, []);
      rejilla.get(k).push(n);
      return n;
    });
    for (let i = 0; i + 1 < p.length; i += 1) {
      if (p[i].f & TUNEL) { p[i].tunel = p[i + 1].tunel = true; continue; }
      une(p[i], p[i + 1], p[i + 1].s - p[i].s);
      for (const n of [p[i], p[i + 1]]) if (n.alto > limites[Math.min(1, n.f >> 5)]) n.hondo = true;
    }
    extremos.push(p[0], p.at(-1));
    return p;
  });
  for (const e of extremos) {
    const [i, j] = [Math.floor(e.x / 0.002), Math.floor(e.z / 0.002)];
    for (let u = -1; u <= 1; u += 1) for (let v = -1; v <= 1; v += 1) for (const n of rejilla.get(llave(i + u, j + v)) ?? []) {
      const d = Math.hypot(n.x - e.x, n.z - e.z);
      if (n.tira !== e.tira && d < 0.0005) une(e, n, d);
    }
  }
  // La entrada de cada portal: desde la boca, mientras siga hondo. Si es corta se queda en 3D, para no enterrar la boca.
  for (const boca of nodos.filter((n) => n.tunel && n.vec.length)) {
    const lejos = new Map([[boca, 0]]); const cola = [boca]; let largo = 0;
    for (let k = 0; k < cola.length && largo <= ENTRADA; k += 1) {
      for (const [o, l] of cola[k].vec) {
        const d = lejos.get(cola[k]) + l;
        if (lejos.has(o) || !(o.hondo || d <= 0.02)) continue;
        lejos.set(o, d); cola.push(o); if (o.hondo) largo = Math.max(largo, d);
      }
    }
    if (largo <= ENTRADA) for (const n of cola) n.portal = true;
  }
  for (const n of nodos) if (n.portal) n.hondo = false;
  /** Distancia por la red desde los nodos de partida, hasta `tope`. */
  const desde = (partida, tope, campo) => {
    for (const n of nodos) n[campo] = Infinity;
    const cola = nodos.filter(partida); for (const n of cola) n[campo] = 0;
    for (let k = 0; k < cola.length; k += 1) {
      const n = cola[k];
      for (const [o, l] of n.vec) { const d = n[campo] + l; if (d <= tope && d < o[campo] - 1e-9 && !o.portal) { o[campo] = d; cola.push(o); } }
    }
  };
  desde((n) => n.hondo, ALARGA + 1e-6, 'd');
  for (const n of nodos) n.pintado = n.d <= ALARGA + 1e-6;
  // Pedazos 3D sueltos y cortos junto a lo pintado. Los que llegan a una boca de túnel se quedan: su portal va en 3D.
  const visto = new Set();
  for (const inicio of nodos) {
    if (inicio.pintado || inicio.portal || visto.has(inicio) || !inicio.vec.length) continue;
    const grupo = [inicio]; visto.add(inicio);
    let largo = 0; let toca = false; let boca = false;
    for (let k = 0; k < grupo.length; k += 1) {
      if (grupo[k].tunel) boca = true;
      for (const [o, l] of grupo[k].vec) {
        if (o.pintado) { toca = true; largo += l; continue; }
        largo += l / 2; // cada tramo de adentro se cuenta desde sus dos puntas
        if (!visto.has(o)) { visto.add(o); grupo.push(o); }
      }
    }
    if (toca && !boca && largo < SUELTO) for (const n of grupo) n.pintado = true;
  }
  desde((n) => n.pintado, PASA, 'e');
  tiras.forEach((tira, i) => {
    const p = muestras[i];
    tira.via3d = {
      s: p.map((n) => n.s),
      pintado: p.map((n) => n.pintado),
      // Un puente con aire debajo no se acuesta: se caería al fondo.
      acostado: p.map((n) => {
        if (n.pintado) return 1;
        const t = Math.max(0, 1 - n.e / PASA);
        return t * t * (3 - 2 * t) * (n.f & PUENTE ? Math.max(0, Math.min(1, (n.alto + 4) / 2)) : 1);
      }),
    };
  });
}

/** Estado de la tira a `s` km de su comienzo: {pintado, acostado}. */
export function estadoEn(tira, s) {
  const v = tira.via3d;
  if (!v) return { pintado: false, acostado: 0 };
  let a = 0; let b = v.s.length - 1;
  while (b - a > 1) { const c = (a + b) >> 1; if (v.s[c] <= s) a = c; else b = c; }
  const u = Math.max(0, Math.min(1, (s - v.s[a]) / Math.max(1e-9, v.s[b] - v.s[a])));
  return { pintado: v.pintado[u < 0.5 ? a : b], acostado: v.acostado[a] + (v.acostado[b] - v.acostado[a]) * u };
}

/**
 * Arma los triángulos de un cuadro. Devuelve { datos, corte, visibles, borra, sombra }: en el búfer van seguidos lo que
 * recorta el suelo, lo que solo se ve, la franja que borra la calle pintada, la sombra de los puentes, la franja sin
 * árboles y el hueco. suelo(x, z): altura del terreno dibujado. otra(x, z, mia, s): cota de otra vía en ese punto, o null.
 * contexto: tiras de los cuadros vecinos (ver pintados). Los tramos hondos dejan solo la calzada acostada: no abren el suelo.
 */
export function armar(tiras, bocas, { paso, berma, clases = 6, suelo, otra = () => null, contexto = [], limites = HONDO }) {
  pintados(tiras, { suelo, contexto, limites });
  const partes = { corte: [], resto: [], borra: [], sombra: [], limpia: [], hueco: [] };
  const punto = (arr, q, kind, o = {}) => arr.push(q[0], q[1], q[2], o.g ?? q[1], o.u ?? 0, o.s ?? 0, o.hw ?? 0, kind, o.via ?? 0, o.hondo ?? 0, o.t ?? 0, o.lat?.[0] ?? 0, o.lat?.[1] ?? 0, o.ancha ? 1 : 0, o.acostado ?? 0);
  // Cuatro esquinas: a y b en una sección, c y d en la siguiente.
  const cara = (arr, a, b, c, d, kind, oa = {}, ob = oa, oc = oa, od = ob) => {
    punto(arr, a, kind, oa); punto(arr, b, kind, ob); punto(arr, c, kind, oc);
    punto(arr, b, kind, ob); punto(arr, d, kind, od); punto(arr, c, kind, oc);
  };

  for (const tira of tiras) {
    const p = repartir(tira, paso);
    const secciones = p.map((q) => {
      const clase = Math.min(clases - 1, q.f >> 5); const hw = q.w / 2; const bm = Math.max(0.7, berma[clase] ?? 0);
      const alza = (6 - clase) * 0.04; // metros: la vía mayor queda encima donde dos se pisan
      const en = (lado, d, pend) => [q.x + (q.nx * lado * d) / 1000, (q.y + alza + pend * Math.min(d, hw + bm)) * M, q.z + (q.nz * lado * d) / 1000];
      const s = { q, hw, bm, clase, via: q.f & UNVIA ? 1 : 0, lados: [], ...estadoEn(tira, q.s) };
      for (const [lado, pend] of [[-1, q.izq], [1, q.der]]) {
        const carril = en(lado, hw, pend); const orilla = en(lado, hw + bm, pend);
        const L = { lado, carril, orilla };
        if (!(q.f & (PUENTE | TUNEL))) {
          // Talud hasta donde alcanza el suelo que se dibuja: 1 a 1 en corte y 1,5 a 1 en terraplén, con la altura exagerada.
          // En corte va primero la cuneta, en metros reales.
          const corte = suelo(orilla[0], orilla[2]) > orilla[1] + 0.3 * M; const sube = corte ? M : -M / 1.5;
          const fondo = corte ? [orilla[0] + (q.nx * lado * 0.9) / 1000, orilla[1] - 0.35 * R, orilla[2] + (q.nz * lado * 0.9) / 1000] : orilla;
          const en2 = (d) => [fondo[0] + (q.nx * lado * d) / 1000, fondo[1] + sube * d, fondo[2] + (q.nz * lado * d) / 1000];
          let d = 0; let antes = 0; let pie = null; let junto = false; let sale = CARA;
          const fuera = (c) => (corte ? c[1] >= suelo(c[0], c[2]) : c[1] <= suelo(c[0], c[2]));
          while (!pie) {
            const c = en2(d); const vecina = d > 0 ? otra(c[0], c[2], tira, p[0].s + q.s) : null;
            if (vecina !== null) { pie = [c[0], vecina * M - 0.0002, c[2]]; junto = true; sale = d; }
            else if (fuera(c)) {
              // El punto justo donde el talud toca el suelo, partiendo el último paso.
              let [lo, hi] = [antes, d];
              for (let k = 0; k < 6 && hi > lo; k += 1) { const m = (lo + hi) / 2; if (fuera(en2(m))) hi = m; else lo = m; }
              sale = hi; pie = en2(hi);
            } else if (d >= (corte ? 36 : 18)) pie = en2(CARA); // nunca sale: cara de roca o muro corto, sin abrir más suelo
            else { antes = d; d += d < 6 ? 1.5 : 3; }
          }
          Object.assign(L, { fondo, pie, junto, sale, en2, tipo: corte ? CORTE : LLENO });
        }
        s.lados.push(L);
      }
      return s;
    });

    // El talud no salta entre secciones vecinas: lo que sale cambia como mucho QUIEBRE por metro de vía (solo se recorta,
    // en las dos direcciones). Donde se recorta, lo que falta hasta el suelo es la cara de roca o el muro.
    for (const k of [0, 1]) {
      const lados = secciones.map((S) => S.lados[k]);
      for (const sentido of [1, -1]) {
        for (let i = sentido > 0 ? 1 : lados.length - 2; i >= 0 && i < lados.length; i += sentido) {
          const L = lados[i]; const V = lados[i - sentido];
          if (!L.pie || !V.pie || L.junto || V.junto || V.tipo !== L.tipo) continue;
          L.sale = Math.min(L.sale, V.sale + QUIEBRE * Math.abs(secciones[i].q.s - secciones[i - sentido].q.s) * 1000);
        }
      }
      lados.forEach((L, i) => {
        const S = secciones[i]; if (!L.pie) return;
        if (!L.junto) L.pie = L.en2(L.sale);
        const g = suelo(L.pie[0], L.pie[2]); const falta = g - L.pie[1];
        const corte = L.tipo === CORTE;
        // El talud que llega al suelo termina justo encima de él; el que no llega se completa con cara de roca o muro.
        // Contra otra vía no se levanta pared hasta el suelo: ese lado ya lo abre y lo cierra el corte de la vecina.
        L.muro = (L.junto ? falta < -1.5 * M : corte ? falta > 0.5 * M : falta < -1.5 * M) ? [L.pie[0], g + Math.sign(falta) * 0.3 * M, L.pie[2]] : null;
        if (!L.muro && !L.junto) L.pie = [L.pie[0], g + (corte ? 0.25 : -0.25) * M, L.pie[2]];
        L.hondo = Math.abs(g - L.orilla[1]) / M;
      });
    }

    const franja = (arr, S, T, m, y) => {
      const l = (R, k) => [R.q.x + (R.q.nx * k * (R.hw + R.bm + m)) / 1000, y, R.q.z + (R.q.nz * k * (R.hw + R.bm + m)) / 1000];
      cara(arr, l(S, -1), l(S, 1), l(T, -1), l(T, 1), 0);
    };
    // Un tramo hondo no abre el suelo: la calzada va acostada sobre el terreno, en trozos cortos para seguirlo. No se deja
    // solo a la calle pintada, porque muchas vías no la tienen y se verían cortadas.
    const acostada = (A, B) => {
      const n = Math.max(1, Math.ceil(((B.q.s - A.q.s) * 1000) / 6));
      const fila = (u) => {
        const m = (c) => A.q[c] + (B.q[c] - A.q[c]) * u; const ancho = A.hw + A.bm + (B.hw + B.bm - A.hw - A.bm) * u;
        return [-1, 0, 1].map((l) => {
          const x = m('x') + (m('nx') * l * ancho) / 1000; const z = m('z') + (m('nz') * l * ancho) / 1000; const g = suelo(x, z) + 0.5 * M;
          return [[x, g, z], { g, acostado: 1, u: l * ancho, s: m('s'), hw: A.hw + (B.hw - A.hw) * u, via: A.via, hondo: A.clase, lat: [m('nx') * l, m('nz') * l], ancha: l !== 0 }];
        });
      };
      for (let k = 0; k < n; k += 1) {
        const f = fila(k / n); const t = fila((k + 1) / n);
        for (const l of [0, 2]) cara(partes.resto, f[1][0], f[l][0], t[1][0], t[l][0], CALZADA, f[1][1], f[l][1], t[1][1], t[l][1]);
      }
      franja(partes.borra, A, B, 6, 0); franja(partes.limpia, A, B, 2, 0); // sin calle doble ni árboles encima
    };
    for (let i = 0; i + 1 < secciones.length; i += 1) {
      const A = secciones[i]; const B = secciones[i + 1];
      if (A.q.f & TUNEL) continue;
      if (estadoEn(tira, (A.q.s + B.q.s) / 2).pintado) { acostada(A, B); continue; }
      const puente = A.q.f & PUENTE;
      const gs = (q) => suelo(q[0], q[2]);
      const de = (S, L, q, extra = {}) => ({ g: gs(q), acostado: S.acostado, s: S.q.s, hw: S.hw, via: S.via, hondo: S.clase, lat: [S.q.nx * L, S.q.nz * L], ...extra });
      const centro = (S) => [S.q.x, (S.q.y + (6 - Math.min(clases - 1, S.q.f >> 5)) * 0.04) * M, S.q.z];
      const [al, ar] = A.lados; const [bl, br] = B.lados;
      const ca = centro(A); const cb = centro(B);
      for (const [a, b] of [[al, bl], [ar, br]]) {
        const l = a.lado;
        cara(partes.corte, ca, a.orilla, cb, b.orilla, CALZADA, de(A, l, ca), de(A, l, a.orilla, { u: l * (A.hw + A.bm), ancha: true }), de(B, l, cb), de(B, l, b.orilla, { u: l * (B.hw + B.bm), ancha: true }));
        if (puente) {
          const baja = (q, m) => [q[0], q[1] - m * R, q[2]];
          cara(partes.resto, a.orilla, baja(a.orilla, 1.6), b.orilla, baja(b.orilla, 1.6), CONCRETO, de(A, l, a.orilla), de(A, l, a.orilla), de(B, l, b.orilla), de(B, l, b.orilla));
          cara(partes.resto, baja(a.orilla, -1.0), a.orilla, baja(b.orilla, -1.0), b.orilla, BARANDA, de(A, l, a.orilla), de(A, l, a.orilla), de(B, l, b.orilla), de(B, l, b.orilla));
          cara(partes.resto, baja(ca, 1.6), baja(a.orilla, 1.6), baja(cb, 1.6), baja(b.orilla, 1.6), CONCRETO, de(A, l, ca), de(A, l, a.orilla), de(B, l, cb), de(B, l, b.orilla));
          // En las mallas gruesas el suelo puede pasar por encima del tablero: ahí se abre y lo sostiene un muro.
          if (gs(a.orilla) > a.orilla[1] || gs(b.orilla) > b.orilla[1] || gs(ca) > ca[1]) {
            const arriba = (q) => [q[0], Math.max(q[1], gs(q)), q[2]];
            cara(partes.resto, a.orilla, arriba(a.orilla), b.orilla, arriba(b.orilla), CONCRETO, de(A, l, a.orilla), de(A, l, a.orilla), de(B, l, b.orilla), de(B, l, b.orilla));
            cara(partes.hueco, ca, a.orilla, cb, b.orilla, 0, { g: gs(ca) }, { g: gs(a.orilla) }, { g: gs(cb) }, { g: gs(b.orilla) });
          }
        } else if (a.pie && b.pie) {
          const t = (S, q, k) => de(S, l, q, { t: k, hondo: (S === A ? a : b).hondo });
          if (a.fondo !== a.orilla || b.fondo !== b.orilla) cara(partes.corte, a.orilla, a.fondo, b.orilla, b.fondo, CONCRETO, de(A, l, a.orilla), de(A, l, a.fondo), de(B, l, b.orilla), de(B, l, b.fondo));
          cara(partes.corte, a.fondo, a.pie, b.fondo, b.pie, a.tipo === b.tipo ? a.tipo : LLENO, t(A, a.fondo, 0), t(A, a.pie, 1), t(B, b.fondo, 0), t(B, b.pie, 1));
          const mixto = a.tipo !== b.tipo;
          if (a.muro || b.muro) {
            // En corte la cara es de roca (color de talud); en relleno, muro de concreto.
            const roca = a.tipo === CORTE && !mixto;
            const o = (S, q) => de(S, l, q, roca ? { t: 0.1, hondo: (S === A ? a : b).hondo } : {});
            cara(partes.resto, a.pie, a.muro ?? a.pie, b.pie, b.muro ?? b.pie, roca ? CORTE : CONCRETO, o(A, a.pie), o(A, a.muro ?? a.pie), o(B, b.pie), o(B, b.muro ?? b.pie));
          }
          // Defensa al borde de los rellenos altos.
          if (a.tipo === LLENO && a.hondo > 3) {
            const alta = (q) => [q[0], q[1] + 0.8 * R, q[2]];
            cara(partes.resto, alta(a.orilla), a.orilla, alta(b.orilla), b.orilla, BARANDA, de(A, l, a.orilla), de(A, l, a.orilla), de(B, l, b.orilla), de(B, l, b.orilla));
          }
          // El hueco del suelo: la calzada siempre, y en corte todo lo que ocupa el talud.
          const ea = a.tipo === CORTE ? a.pie : a.orilla; const eb = b.tipo === CORTE ? b.pie : b.orilla;
          cara(partes.hueco, ca, ea, cb, eb, 0, { g: gs(ca) }, { g: gs(ea) }, { g: gs(cb) }, { g: gs(eb) });
          // Entre dos secciones el suelo puede subir por encima del borde de ese hueco: se cierra siguiendo el terreno,
          // para que no quede una rendija.
          if ((a.tipo === CORTE || b.tipo === CORTE) && !a.junto && !b.junto) {
            const borde = [0, 1, 2, 3, 4].map((n) => {
              const q = ea.map((v, j) => v + ((eb[j] - v) * n) / 4);
              return [q, [q[0], Math.max(q[1], gs(q) + 0.3 * M), q[2]]];
            });
            if (borde.slice(1, 4).some(([q, arriba]) => arriba[1] - q[1] > 0.8 * M)) {
              const o = de(A, l, ea, { t: 0.1, hondo: Math.max(a.hondo, b.hondo) });
              for (let n = 0; n < 4; n += 1) cara(partes.resto, borde[n][0], borde[n][1], borde[n + 1][0], borde[n + 1][1], CORTE, o);
            }
          }
          // Donde el corte termina contra un túnel o un puente, la sección se cierra con tierra.
          for (const [S, L, vecina] of [[A, a, secciones[i - 1]], [B, b, secciones[i + 1] && secciones[i + 1].q.f & (PUENTE | TUNEL) ? B : null]]) {
            if (!vecina || (S === A && !(vecina.q.f & (PUENTE | TUNEL))) || L.tipo !== CORTE) continue;
            const arriba = (q) => [q[0], Math.max(q[1], gs(q)), q[2]];
            const en = (u) => L.orilla.map((o, k) => o + (L.pie[k] - o) * u);
            // Por trozos: la tapa sigue el suelo y no asoma como una lámina suelta.
            for (let k = 0; k < 8; k += 1) cara(partes.resto, en(k / 8), arriba(en(k / 8)), en((k + 1) / 8), arriba(en((k + 1) / 8)), CONCRETO, de(S, l, L.orilla));
          }
        }
      }
      franja(partes.borra, A, B, 6, 0);
      if (puente) { franja(partes.sombra, A, B, 0.5, 0); franja(partes.limpia, A, B, 13, 0); } // sin árboles que tapen las pilas
    }

    // Pilas cada tanto bajo los puentes, desde el tablero hasta el suelo.
    for (const S of secciones) {
      const { q } = S;
      if (!(q.f & PILA) || S.pintado || S.acostado > 0.05) continue;
      const tope = q.y * M - 1.5 * R; const pie = suelo(q.x, q.z) - 2 * M;
      if (tope - pie < 3 * M) continue;
      const lat = Math.max(1.4, S.hw * 0.62) / 1000; const lon = 0.9 / 1000;
      const [tx, tz] = [q.nz, -q.nx];
      const e = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([i, j]) => [q.x + q.nx * lat * i + tx * lon * j, q.z + q.nz * lat * i + tz * lon * j]);
      e.forEach((a, k) => { const b = e[(k + 1) % 4]; const o = { g: pie }; cara(partes.resto, [a[0], tope, a[1]], [a[0], pie, a[1]], [b[0], tope, b[1]], [b[0], pie, b[1]], CONCRETO, o); });
    }
  }

  // Bocas de túnel: muro de concreto contra la ladera, marco y la boca oscura. rumbo: hacia adentro, desde el norte.
  for (const [x, z, y, rumbo, ancho, , sep = 0, sube = 0] of bocas) {
    const r = (rumbo * Math.PI) / 180; const [dx, dz] = [Math.sin(r), -Math.cos(r)]; const [lx, lz] = [-dz, dx];
    const y0 = (y - Math.abs(sube) / 2) * M; const tubo = ancho / 2 + 0.6; const luz = sep / 2 + tubo + 0.6; const gal = 5.8;
    const alto = Math.min(34, Math.max(gal + 2.4, (suelo(x + dx * 0.012, z + dz * 0.012) - y0) / M + 1.5));
    const en = (lat, h, m) => [x + (lx * lat - dx * m) / 1000, y0 + h * M, z + (lz * lat - dz * m) / 1000];
    const panel = (kind, a, b, h0, h1, m, arr = partes.resto) => cara(arr, en(a, h1, m), en(a, h0, m), en(b, h1, m), en(b, h0, m), kind, { g: y0 });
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
  }

  const n = (a) => a.length / FLOTANTES;
  const total = Object.values(partes).reduce((s, a) => s + a.length, 0);
  const datos = new Float32Array(total); let o = 0;
  for (const a of [partes.corte, partes.resto, partes.borra, partes.sombra, partes.limpia, partes.hueco]) { datos.set(a, o); o += a.length; }
  return { datos, corte: n(partes.corte), visibles: n(partes.corte) + n(partes.resto), borra: n(partes.borra), sombra: n(partes.sombra), limpia: n(partes.limpia), hueco: n(partes.hueco) };
}

export function crearVias3d(g, base, cancelar, terreno) {
  const { gl } = g;
  let indice = null;
  let pidio = false;
  let pidiendo = 0;
  let lejos = false;
  const cuadros = new Map(); // clave -> { estado, tiras, bocas, malla, salto, uso }
  const vecinas = new Map(); // celda -> puntos de todas las vías cargadas
  let destino = null;
  let ventana = [0, 0, 1, 0];
  let clave = '';
  let vez = 0;
  let armadas = 0;
  let dibujables = [];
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
  const otra = (x, z, mia) => alLado(x, z, (p, d) => p.tira !== mia && !p.alto && d < 0.0005 && !estadoEn(p.tira, p.s).pintado)?.y ?? null;
  // La usan los buses: la cota de la calzada bajo (x, z) más cercana a la altura que traían.
  terreno.alturaVia = (x, z, cerca) => {
    if (ventana[3] !== 1) return null;
    let mejor = null;
    for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) {
      for (const p of vecinas.get(celda(x + i * CELDA, z + j * CELDA)) ?? []) {
        if (p.f & TUNEL || Math.hypot(p.x - x, p.z - z) > p.r + 0.006 || estadoEn(p.tira, p.s).acostado > 0.5) continue;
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
    if (destino) { g.soltar('Framebuffer', destino.d); g.soltar('Texture', destino.zona); }
    const zona = g.textura(U.zona, () => gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, lado, lado));
    const d = g.destino(zona);
    destino = { lado, d, zona };
    clave = '';
    return destino;
  }

  /** Los cuadros de alrededor que ya llegaron: con ellos el paso entre 3D y calle pintada sigue de un cuadro al otro. */
  function vecinosDe(c) {
    const [f, k] = c.clave.split('_').map(Number);
    const lista = [];
    for (let i = -1; i <= 1; i += 1) for (let j = -1; j <= 1; j += 1) {
      const q = (i || j) && cuadros.get(`${f + i}_${k + j}`);
      if (q) lista.push(q);
    }
    return lista;
  }
  const porArmar = (c, salto, paso) => !c.malla || c.salto !== salto || c.paso !== paso || vecinosDe(c).some((q) => q.tiras && !c.con.has(q.clave));
  function mallaDe(c, salto, paso) {
    const con = vecinosDe(c).filter((q) => q.tiras);
    const b = armar(c.tiras, c.bocas, { paso, berma: indice.berma, suelo: (x, z) => terreno.enMalla(x, z), otra, contexto: con.flatMap((q) => q.tiras), limites: salto > 1 ? HONDO_GRUESO : HONDO });
    c.con = new Set(con.map((q) => q.clave));
    soltar(c);
    const buf = g.buffer(b.datos); const paso4 = FLOTANTES * 4;
    const [f, k] = c.clave.split('_').map(Number); const [cx, cz] = [RELIEVE.ancho / indice.nx, RELIEVE.alto / indice.nz];
    c.malla = { ...b, id: (armadas += 1), centro: [RELIEVE.x0 + (k + 0.5) * cx, 3, RELIEVE.z0 + (f + 0.5) * cz], radio: Math.hypot(cx, cz) / 2 + 2.6, datos: null, buf, v: g.malla([[0, buf, 3, gl.FLOAT, false, paso4, 0], [1, buf, 4, gl.FLOAT, false, paso4, 12], [2, buf, 4, gl.FLOAT, false, paso4, 28], [4, buf, 4, gl.FLOAT, false, paso4, 44]]) };
    c.salto = salto; c.paso = paso;
  }
  function soltar(c) { if (c.malla) { g.soltar('VertexArray', c.malla.v); g.soltar('Buffer', c.malla.buf); c.malla = null; } }

  return {
    get pendientes() { return pidiendo; },
    get triangulos() { return dibujables.reduce((s, m) => s + m.visibles / 3, 0); },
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
      ventana = [ventana[0], ventana[1], ventana[2], e.capas.calles === false ? -1 : activo ? 1 : 0];
      dibujables = [];
      this.faltaArmar = false;
      if (!activo) return;
      if (!indice) { if (!pidio) pedirIndice(); ventana[3] = 0; return; }
      const liviana = e.nivel.malla > 2;
      const lado = Math.min(liviana ? 3 : e.nivel.malla > 1 ? 4.5 : 6, Math.max(3, 1.5 * 2 ** Math.ceil(Math.log2(Math.max(1, e.dist)))));
      const { foco, ojo } = e.vista;
      const dx = foco[0] - ojo[0]; const dz = foco[2] - ojo[2]; const l = Math.hypot(dx, dz) || 1;
      const salto16 = lado / 16;
      const x0 = Math.round((foco[0] + (dx / l) * lado * 0.18 - lado / 2) / salto16) * salto16;
      const z0 = Math.round((foco[2] + (dz / l) * lado * 0.18 - lado / 2) / salto16) * salto16;
      const [cx, cz] = [RELIEVE.ancho / indice.nx, RELIEVE.alto / indice.nz];
      const toca = [];
      for (let f = Math.max(0, Math.floor((z0 - RELIEVE.z0) / cz)); f <= Math.min(indice.nz - 1, Math.floor((z0 + lado - RELIEVE.z0) / cz)); f += 1) {
        for (let c = Math.max(0, Math.floor((x0 - RELIEVE.x0) / cx)); c <= Math.min(indice.nx - 1, Math.floor((x0 + lado - RELIEVE.x0) / cx)); c += 1) {
          const k = `${f}_${c}`;
          if (!indice.cuadros[k]) continue;
          let q = cuadros.get(k);
          if (!q) {
            const bocas = indice.bocas.filter(([x, z]) => Math.floor(z / 1000 / cz) === f && Math.floor(x / 1000 / cx) === c).map(([x, z, ...r]) => [RELIEVE.x0 + x / 1000, RELIEVE.z0 + z / 1000, ...r]);
            cuadros.set(k, (q = { clave: k, estado: 'pendiente', bocas }));
          }
          q.d = Math.hypot(RELIEVE.x0 + (c + 0.5) * cx - foco[0], RELIEVE.z0 + (f + 0.5) * cz - foco[2]);
          toca.push([k, q]);
        }
      }
      toca.sort((a, b) => a[1].d - b[1].d);
      vez += 1;
      for (const [k, q] of toca) if (q.estado === 'pendiente' && pidiendo < 5) pedirCuadro(k, q);
      // Se arman de a dos cuadros por vuelta, los más cercanos primero, para no trancar la imagen.
      let armados = 0;
      const paso = liviana ? 0.032 : e.nivel.malla > 1 ? 0.024 : 0.018;
      for (const [, q] of toca) {
        q.uso = vez;
        if (q.estado !== 'listo') continue;
        // Se espera a los vecinos que vienen en camino, para no armar dos veces.
        if (porArmar(q, terreno.salto, paso) && armados < 2 && !vecinosDe(q).some((o) => o.estado === 'pidiendo')) { mallaDe(q, terreno.salto, paso); armados += 1; }
        if (q.malla) dibujables.push(q.malla);
      }
      this.faltaArmar = toca.some(([, q]) => q.estado === 'listo' && porArmar(q, terreno.salto, paso));
      for (const q of cuadros.values()) if (vez - q.uso > 600) soltar(q);

      const tam = liviana ? 1024 : 2048;
      const d = preparar3(tam);
      ventana = [x0, z0, lado, 1];
      const nueva = `${x0.toFixed(3)} ${z0.toFixed(3)} ${lado} ${terreno.salto} ${dibujables.map((m) => m.id).join()}`;
      if (nueva === clave) return;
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
      for (const m of dibujables) {
        gl.bindVertexArray(m.v);
        gl.colorMask(false, false, true, false); gl.drawArrays(gl.TRIANGLES, 0, m.corte);
        if (m.limpia) gl.drawArrays(gl.TRIANGLES, m.visibles + m.borra + m.sombra, m.limpia);
        gl.colorMask(true, false, false, false); if (m.borra) gl.drawArrays(gl.TRIANGLES, m.visibles, m.borra);
        gl.colorMask(false, true, false, false); if (m.sombra) gl.drawArrays(gl.TRIANGLES, m.visibles + m.borra, m.sombra);
        gl.colorMask(false, false, true, true); if (m.hueco) gl.drawArrays(gl.TRIANGLES, m.visibles + m.borra + m.sombra + m.limpia, m.hueco);
      }
      gl.colorMask(true, true, true, true);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.activeTexture(gl.TEXTURE0 + U.zona); gl.bindTexture(gl.TEXTURE_2D, d.zona);
    },
    /** Lo llama dibujo.js con cada programa: unidades de textura y ventana. */
    uniformes(u) {
      if (u.tZona) gl.uniform1i(u.tZona, U.zona);
      if (u.tLejos) gl.uniform1i(u.tLejos, U.lejos);
      if (u.uV3d) gl.uniform4fv(u.uV3d, ventana);
    },
    /** La red bajo los huecos: después del cielo y antes del suelo, sin escribir profundidad. */
    red(e, programa) {
      if (ventana[3] !== 1 || !dibujables.length) return;
      programa('v3dRed', e);
      gl.depthMask(false);
      for (const m of dibujables) if (m.hueco) { gl.bindVertexArray(m.v); gl.drawArrays(gl.TRIANGLES, m.visibles + m.borra + m.sombra + m.limpia, m.hueco); }
      gl.depthMask(true);
    },
    /** La vía, justo después del suelo. programa(nombre) es el de dibujo.js. */
    dibujar(e, programa) {
      if (!ventana[3] || !dibujables.length) return;
      const u = programa('v3d', e);
      gl.uniform4f(u.uVen, ...ventana);
      gl.uniform1f(u.uAncho, 3 / Math.max(300, e.h));
      const ve = visor(e.vista.M); const vistas = dibujables.filter((m) => ve(m.centro, m.radio));
      const pinta = () => { for (const m of vistas) { gl.bindVertexArray(m.v); gl.drawArrays(gl.TRIANGLES, 0, m.visibles); } };
      pinta();
    },
  };
}
