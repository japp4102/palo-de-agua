// Sombreadores GLSL. Todos leen la lluvia y las nubes de la misma textura (campo.js): sin dato no hay dibujo.
import { ORILLA, RELIEVE } from './geo.js';
import { REGION } from './campo.js';
import { CAJA_VALLE } from './siembra.js';
import { V3D_ARBOL, V3D_SUELO, V3D_VERTICE } from './vias3d-glsl.js';

const f = (v) => v.toFixed(4);
export const NUBE = Object.freeze({ base: 7.4, alto: 3.4 }); // altura ilustrativa: el satélite no la mide aquí

const CABEZA = `#version 300 es
precision highp float;precision highp int;precision highp sampler2D;precision highp sampler3D;precision highp sampler2DArray;
`;
const COMUN = `
uniform mat4 uV;uniform vec3 uOjo,uF,uD,uA,uSol,uLuna,uLuz,uLuzColor,uAmbiente;
uniform vec2 uPx;uniform float uT,uIlum,uDia,uOcaso,uNoche;uniform vec4 uRayo[3];uniform vec2 uCapa;uniform float uCerca;
uniform sampler2D tAlto,tCalles,tRuido,tCampo,tFormas,tSombra;
const float BASE=${f(NUBE.base)},ALTO=${f(NUBE.alto)};
vec2 uvR(vec2 p){return (p-vec2(${f(RELIEVE.x0)},${f(RELIEVE.z0)}))/vec2(${f(RELIEVE.ancho)},${f(RELIEVE.alto)});}
// Todo lo que pisa el suelo se funde con el cielo en la misma franja: así no quedan árboles ni casas en el aire.
float orilla(vec2 p){vec2 t=abs(uvR(p)-.5)*2.;return smoothstep(${f(ORILLA[0])},${f(ORILLA[1])},max(t.x,t.y));}
vec2 uvC(vec2 p){return (p-vec2(${f(REGION.x0)},${f(REGION.z0)}))/${f(REGION.lado)};}
float altura(vec2 p){vec2 s=vec2(textureSize(tAlto,0));return textureLod(tAlto,(clamp(uvR(p),0.,1.)*(s-1.)+.5)/s,0.).r;}
vec4 campo(vec2 p){return textureLod(tCampo,uvC(p),0.);}
float N(vec2 p){return texture(tRuido,p/64.).r;}
float F(vec2 p){return N(p)*.5+N(p*2.03+7.)*.26+N(p*4.1+3.)*.15+N(p*8.3)*.09;}
float azar(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
`;
const COLOR = `
vec3 cielo(vec3 d){
  float e=clamp(d.y,0.,1.),a=dot(normalize(d.xz+1e-5),normalize(uSol.xz+1e-5))*.5+.5;
  vec3 h=mix(vec3(.034,.048,.098),vec3(.60,.72,.82),uDia),z=mix(vec3(.006,.011,.030),vec3(.10,.27,.55),uDia);
  h=mix(h,mix(vec3(.40,.27,.42),vec3(1.02,.50,.19),a*a),uOcaso*.92);
  vec3 m=mix(vec3(.24,.17,.36),vec3(.78,.36,.34),a*a);
  z=mix(z,vec3(.11,.13,.30),uOcaso*.75);
  vec3 c=mix(h,z,pow(e,.72));return mix(c,m,uOcaso*.55*exp(-pow((e-.17)/.13,2.)));}
vec3 neblina(vec3 c,vec3 v,float ds){return mix(c,cielo(vec3(v.x,.02*ds,v.z)/ds),1.-exp(-ds*ds/5200.)*(1.-orilla(uOjo.xz+v.xz)));}
vec3 fin(vec3 c){c=c/(1.+c*.20)*1.12;return c+(azar(gl_FragCoord.xy)-.5)/170.;}
vec3 destello(vec2 p,float ancho){vec3 s=vec3(0.);for(int i=0;i<3;i++){vec2 d=p-uRayo[i].xy;s+=uRayo[i].w*vec3(.62,.70,1.)*exp(-dot(d,d)/ancho);}return s;}
`;
const PANTALLA = `in vec2 a;out vec2 n;void main(){n=a;gl_Position=vec4(a,1.,1.);}`;

// Lluvia medida: azul lleno. Lluvia del modelo: lila en rayas diagonales.
const PINTA_LLUVIA = `
vec3 pintaLluvia(vec3 c,vec2 p,float luz,float fuerza){
  vec4 k=campo(p);
  float m=smoothstep(.010,.12,k.r),x=k.r*1.12;
  vec3 r=mix(vec3(.13,.27,.86),vec3(.13,.47,1.),smoothstep(.08,.40,x));r=mix(r,vec3(.35,.86,1.),smoothstep(.42,.70,x));r=mix(r,vec3(.96,1.,1.),smoothstep(.72,.98,x));
  c=mix(c,r*luz,m*fuerza*uCapa.y);
  float e=smoothstep(.010,.12,k.g),t=fract((gl_FragCoord.x+gl_FragCoord.y)/(uPx.y*.013));
  float raya=smoothstep(.0,.14,t)*(1.-smoothstep(.34,.48,t));
  // De cerca las rayas bajan para que se vean calles y edificios.
  float cerca=mix(.5,1.,smoothstep(2.,9.,length(p-uOjo.xz)));
  return mix(c,vec3(.74,.62,1.)*(.55+luz*.55),e*(.10+raya*(.34+.4*k.g))*fuerza*1.3*cerca*uCapa.y);}
`;

const ARBOL = `${V3D_ARBOL}in vec3 a;in vec4 b;in vec4 g;in vec4 nm;uniform float uEspecie;out vec3 p;out vec3 n;out vec3 q;flat out vec3 k;out float hoja;
void main(){
  float h=b.w,c=cos(g.x),s=sin(g.x);vec3 r=vec3(a.x*g.y,a.y,a.z*g.y)*h;
  // Viento: la copa se mece despacio y el pie no se mueve. Con movimiento reducido uT no avanza.
  float m=(sin(uT*.9+b.x*37.+b.z*23.)+.5*sin(uT*1.7+b.x*91.))*h*.014*a.y*a.y*(uEspecie>2.5&&uEspecie<3.5?1.8:1.);
  r.xz=mat2(c,-s,s,c)*r.xz;p=b.xyz+r+vec3(m,v3dAlza(b.xz),m*.6);
  n=vec3(c*nm.x+s*nm.z,nm.y,-s*nm.x+c*nm.z);q=r*1000.+g.w*70.;hoja=nm.w;k=vec3(floor(g.z),fract(g.z),g.w);
  gl_Position=v3dTapa(b.xz)?vec4(2.,2.,2.,1.):uV*vec4(p,1.);}`;
// Paletas: ciudad, monte, guayacán amarillo, guayacán rosado y yarumo blanco.
const PALETA = `vec3 c0=k.x<.5?mix(vec3(.095,.185,.055),vec3(.235,.320,.095),k.y):k.x<1.5?mix(vec3(.075,.165,.060),vec3(.185,.285,.090),k.y):k.x<2.5?mix(vec3(.86,.60,.05),vec3(.95,.74,.12),k.y):k.x<3.5?mix(vec3(.74,.36,.52),vec3(.88,.55,.66),k.y):vec3(.44,.52,.41);`;
const HOJAS = (cerca) => `${COLOR}${PINTA_LLUVIA}
in vec3 p;in vec3 n;in vec3 q;flat in vec3 k;in float hoja;out vec4 o;
void main(){
  vec3 v=p-uOjo;float ds=length(v),luz=clamp(hoja-1.,0.,1.),es=smoothstep(.6,.95,hoja);v/=ds;vec3 N1=normalize(n);
  // El ruido se lee por la cara que más mira: así las hojas no se estiran.
  vec3 a=abs(N1);vec2 w=a.y>.62?q.xz:a.x>a.z?q.zy:q.xy;float g1=N(w*.9),g2=N(w*2.3+17.);
  ${cerca ? `float g3=N(w*4.3+11.),g4=N(w*8.9+5.),fino=1.-smoothstep(.10,.32,ds);
  // El borde de la copa se deshilacha: hojas y huecos en vez de un contorno liso.
  float filo=abs(dot(N1,v));if(es>.5&&filo+(g3*.5+g4*.5)*1.1<mix(.5,.68,fino))discard;
  N1=normalize(N1+(vec3(g1+g4,g2+g3,g3+g4)-1.)*1.3*es);` : 'float g3=g1;N1=normalize(N1+(vec3(g1,g2,g1)-.5)*.8*es);'}
  ${PALETA}
  vec3 b=mix(vec3(.24,.19,.14),c0*(.62+.38*g1+.42*g2*g3+.2*g2),es);
  float hueco=mix(.8,mix(.34,1.08,luz)*(.72+.5*g1),es);
  float so=texture(tSombra,uvR(p.xz)).r,l=max(dot(N1,uLuz)*.78+.22,0.),pasa=pow(max(dot(v,uLuz),0.),6.)*.35*es;
  vec3 c=b*(uLuzColor*(l+pasa)*so*hueco+uAmbiente*(.62+.42*N1.y)*mix(hueco,1.,.25));
  // De noche el alumbrado de la calle alcanza la parte de abajo de la copa, solo donde hay ciudad.
  c+=uNoche*b*vec3(1.,.62,.28)*.55*(1.-luz*.75)*smoothstep(.10,.40,texture(tFormas,uvR(p.xz)).a);
  c=pintaLluvia(c,p.xz,.45+.40*N1.y,.34);c+=destello(p.xz,26.)*.22;
  o=vec4(fin(neblina(c,v*ds,ds)),1.);}`;

export const PROGRAMAS = {
  cielo: [PANTALLA, `${COLOR}
in vec2 n;out vec4 o;
void main(){
  vec3 d=normalize(uF+uD*n.x+uA*n.y),c=cielo(vec3(d.x,max(d.y,0.),d.z));
  float s=dot(d,uSol),visible=smoothstep(-.10,-.015,uSol.y);
  vec3 w=mix(vec3(1.,.50,.20),vec3(1.,.94,.80),smoothstep(0.,.4,uSol.y));
  c+=w*visible*(exp((s-1.)*900.)*.8+exp((s-1.)*70.)*.36+exp((s-1.)*9.)*.17);
  c=mix(c,w*1.9,smoothstep(.99946,.99958,s)*visible);
  // Estrellas: fondo decorativo, no un mapa del cielo.
  vec3 b=abs(d);vec2 g=(b.y>b.x&&b.y>b.z?d.xz/b.y+5.:b.x>b.z?d.yz/b.x+9.:d.xy/b.z+14.)*78.;float e=azar(floor(g)),cent=dot(fract(g)-.5,fract(g)-.5);
  c+=pow(uNoche,2.)*step(.982,e)*exp(-cent*46.)*(.35+.9*fract(e*917.))*smoothstep(.0,.25,d.y)*vec3(.86,.92,1.);
  // La luna: esfera iluminada desde donde está el sol, así la parte clara y su inclinación salen solas.
  float m=dot(d,uLuna),r=.031,sobre=smoothstep(-.035,.0,uLuna.y);
  c+=vec3(.55,.64,.86)*(exp((m-1.)*2600.)*.42+exp((m-1.)*210.)*.20)*uIlum*sobre*(1.-.8*uDia);
  vec3 p=(d-uLuna*m)/r;float q=dot(p,p);
  if(q<1.&&m>0.){
    vec3 k=normalize(p-uLuna*sqrt(1.-q)),der=normalize(cross(uLuna,vec3(0.,1.,.001))),arr=cross(der,uLuna);
    vec2 t=vec2(dot(p,der),dot(p,arr));
    float mares=smoothstep(.44,.62,F(t*3.2+11.)),crater=F(t*11.+5.),claro=smoothstep(-.03,.10,dot(k,uSol));
    vec3 lisa=vec3(1.18,1.17,1.10)*(.80+.30*crater)*(1.-.34*mares);
    vec3 oscura=mix(vec3(.045,.055,.085),c,.55+.45*uDia);
    c=mix(c,mix(oscura,mix(lisa,c+lisa*.42,uDia*.75),claro),smoothstep(1.,.92,q)*sobre);
  }
  o=vec4(fin(c),1.);}`],

  via: [`in vec2 a;in vec4 b;in float g;uniform vec4 uVentana;out vec2 q;flat out vec3 m;
void main(){
  vec2 A=b.xy*vec2(${f(RELIEVE.ancho)},${f(RELIEVE.alto)})+vec2(${f(RELIEVE.x0)},${f(RELIEVE.z0)}),B=b.zw*vec2(${f(RELIEVE.ancho)},${f(RELIEVE.alto)})+vec2(${f(RELIEVE.x0)},${f(RELIEVE.z0)});
  float px=uVentana.z/uVentana.w,largo=max(length(B-A),1e-5);vec2 e=(B-A)/largo,s=vec2(-e.y,e.x);
  // Media calzada en km: 3,2 m la local, 5 m la secundaria y 7,5 m la principal. El andén suma 2 m por lado.
  float r=g>2.5?.009:g>1.5?.0075:g>.5?.005:.0032,h=r+.002+px;
  vec2 w=mix(A-e*h,B+e*h,a.x)+s*a.y*h;q=vec2(mix(-h,largo+h,a.x),a.y*h);m=vec3(r,largo,g);
  vec2 c=(w-uVentana.xy)/uVentana.z*2.-1.;gl_Position=vec4(c,0.,1.);}`,
    `in vec2 q;flat in vec3 m;uniform vec4 uVentana;out vec4 o;
void main(){
  float px=uVentana.z/uVentana.w,d=length(vec2(q.x-clamp(q.x,0.,m.y),q.y));
  float calzada=clamp((m.x-d)/px+.5,0.,1.),anden=clamp((m.x+.002-d)/px+.5,0.,1.);
  // Rojo: con andén. Verde: calzada. Azul: raya del centro. Alfa: importancia.
  float raya=m.z>.5?clamp((.00045-abs(q.y))/px+.5,0.,1.)*step(.5,fract(q.x/.012))*step(px,.0022):0.;
  o=vec4(anden,calzada,raya,calzada*(m.z>1.5?1.:m.z>.5?.6:.32));
  // Clase 3: el balasto del tren. Quita el agua de debajo, sin calzada.
  if(m.z>2.5)o=vec4(anden,0.,0.,0.);}`],

  relieve: [`${V3D_VERTICE}out vec3 p;out vec3 sube;void main(){vec2 q=vec2(${f(RELIEVE.x0)},${f(RELIEVE.z0)})+a*vec2(${f(RELIEVE.ancho)},${f(RELIEVE.alto)});float k=uV3d.w>.5?v3dBorde((q-uV3d.xy)/uV3d.z):0.;sube=vec3(b.zw,g)*k;p=vec3(q.x,(b.x<0.?altura(q):b.x)+b.y*k,q.y);gl_Position=uV*vec4(p,1.);}`,
    `${COLOR}${PINTA_LLUVIA}
in vec3 p;in vec3 sube;out vec4 o;uniform sampler2D tFina,tAmplia,tVerde,tValle,tDosel;uniform vec4 uFina,uAmplia;uniform vec3 uVerde;uniform sampler2DArray tFotos;uniform float uFotos;
${V3D_SUELO}
void main(){
  vec2 t=uvR(p.xz);vec4 g=texture(tFormas,t);vec3 n;n.xz=g.xy*2.-1.;n.y=sqrt(max(.02,1.-dot(n.xz,n.xz)));
  vec2 cae0=n.xz-sube.xy*n.y;n=normalize(vec3(cae0.x,n.y,cae0.y)); // donde el suelo se afinó, se inclina lo que se movió
  vec3 v=p-uOjo;float ds=length(v),z=p.y/1.75,cerca=1.-smoothstep(4.,16.,ds);
  float grano=F(p.xz*7.),mancha=F(p.xz*1.3+3.);
  // Sombra de las montañas (precalculada) y de las nubes que sí están en el campo.
  float so=texture(tSombra,t).r;
  vec2 q=p.xz+uLuz.xz*(BASE-p.y)/max(uLuz.y,.22);float cob=campo(q).b*uCapa.x;
  so*=1.-.62*smoothstep(1.-cob,1.-cob+.42,F(q*.55+vec2(uT*.012,uT*.004))*1.5-.25)*step(.01,cob);
  float l=max(dot(n,uLuz),0.)*so,lisa=l;
  vec3 b=mix(vec3(.12,.235,.10),vec3(.26,.37,.145),mancha*.9);
  b=mix(b,vec3(.080,.165,.090),smoothstep(2.0,2.7,z+mancha*.5));
  b=mix(b,vec3(.30,.27,.19),smoothstep(.34,.66,1.-n.y)*.7);b*=.78+.44*grano;
  if(uFotos>.5&&ds<3.)b*=mix(vec3(1.),texture(tFotos,vec3(p.xz*170.,3.)).rgb/vec3(0.592,0.515,0.35),(1.-smoothstep(.6,3.,ds))*.8);
  vec2 px=vec2(.35)/vec2(textureSize(tCalles,0));
  float via=(texture(tCalles,t+px).r+texture(tCalles,t-px).r+texture(tCalles,t+vec2(px.x,-px.y)).r+texture(tCalles,t+vec2(-px.x,px.y)).r)*.25,ciudad=g.a;
  vec3 suelo=mix(vec3(.34,.32,.29),vec3(.46,.42,.37),grano*.7+mancha*.3);
  // Verde: grados de 0 a 1 (nada, pasto, árboles sueltos, bosque). Un poco de ruido en la lectura borra la rejilla del dato.
  vec2 mueve=vec2(grano,1.-mancha)-.5;
  vec2 tl=(p.xz-vec2(${f(CAJA_VALLE.x0)},${f(CAJA_VALLE.z0)}))/vec2(${f(CAJA_VALLE.ancho)},${f(CAJA_VALLE.alto)});
  float enValle=uVerde.y*smoothstep(.5,.49,max(abs(tl.x-.5),abs(tl.y-.5))),grado=mix(texture(tVerde,t+mueve*.0014).r*uVerde.x,texture(tValle,tl+mueve*.0011).r,enValle);
  float pasto=smoothstep(.12,.30,grado),copa=smoothstep(.40,.92,grado);
  b=mix(b,mix(vec3(.150,.245,.095),vec3(.265,.335,.140),mancha)*(.72+.56*grano),pasto*(1.-smoothstep(.34,.66,1.-n.y)*.4));
  b=mix(b,suelo,smoothstep(.05,.34,ciudad)*.88*(1.-pasto*.88));
  vec2 dx=dFdx(p.xz),dy=dFdy(p.xz); // fuera de la condición: así la tarjeta se salta de verdad lo que no es bosque
  if(copa>.01){
    // Copas vistas desde arriba, a dos escalas: cada árbol y los grupos. Donde hay árboles sueltos solo asoman las más altas.
    vec4 d1=textureGrad(tDosel,p.xz*3.1,dx*3.1,dy*3.1),d2=textureGrad(tDosel,p.xz*.43+.37,dx*.43,dy*.43);
    float alza=d1.b*.62+d2.b*.38,umbral=mix(.62,-.1,smoothstep(.45,.95,copa));
    // De cerca los árboles tienen volumen: la masa pintada se apaga justo donde ya están todos (uVerde.z crece a medida que
    // se siembran) y queda el piso del bosque, en un verde más oscuro que las copas.
    float junto=1.-smoothstep(uVerde.z*.5,uVerde.z*.9,ds),hay=smoothstep(umbral-.06,umbral+.10,alza)*mix(1.,smoothstep(.75,1.,copa),junto);
    vec2 cae=(d1.rg-.5)*2.4+(d2.rg-.5)*2.6;
    vec3 nc=normalize(n+vec3(cae.x,0.,cae.y)*mix(1.,.35,junto));
    float lc=max(dot(nc,uLuz)*.85+.15,0.)*so;
    vec3 hoja=mix(vec3(.070,.155,.060),vec3(.190,.285,.095),d1.a*.55+d2.a*.25+mancha*.2)*mix(.45,1.25,smoothstep(.15,.95,alza));
    hoja*=mix(vec3(1.),vec3(.78,.90,1.12),smoothstep(1.9,2.7,z)); // el monte alto es más oscuro y frío
    hoja=mix(hoja,vec3(.080,.135,.052),junto*.6);
    b=mix(b,hoja,hay);l=mix(l,lc,hay);
  }
  // Corte y relleno de las vías: tierra con vetas de roca en lo empinado, pasto en lo demás.
  if(abs(sube.z)>.3){
    float roca=smoothstep(.40,.68,N(vec2(p.x+p.z,p.y*3.)*55.)),tajo=smoothstep(1.5,4.5,-sube.z+(mancha-.5)*2.)*smoothstep(.10,.30,1.-n.y),lleno=smoothstep(.4,1.8,sube.z);
    b=mix(b,mix(vec3(.150,.245,.095),vec3(.265,.335,.140),mancha)*(.72+.56*grano),lleno*.75);
    b=mix(b,mix(vec3(.47,.33,.20),vec3(.44,.41,.37),roca)*(.78+.5*grano),tajo*.85);l=mix(l,lisa,max(tajo,lleno));
  }
  // Calles de cerca: la ventana amplia y, encima, la fina. Donde hay detalle, la imagen general se apaga.
  vec2 ta=(p.xz-uAmplia.xy)/uAmplia.z,tf=(p.xz-uFina.xy)/uFina.z;
  float da=uAmplia.w*(1.-smoothstep(.44,.5,max(abs(ta.x-.5),abs(ta.y-.5)))),df=uFina.w*(1.-smoothstep(.44,.5,max(abs(tf.x-.5),abs(tf.y-.5))));
  vec4 calle=mix(texture(tAmplia,ta)*da,texture(tFina,tf),df);float detalle=max(da,df);
  // Vías en 3D: bajo la malla y sobre los túneles no va la calle pintada; de lejos, las principales en claro.
  vec4 z3=v3dZona(p.xz);vec2 lj=texture(tLejos,t).rg;float quita=max(z3.r,lj.g),linea=lj.r*smoothstep(5.,13.,ds)*(1.-z3.a)*step(-.5,uV3d.w);calle*=1.-quita;via*=1.-quita;b*=1.-.42*z3.g;b=mix(b,vec3(.82,.76,.62),linea*.8);via=max(via,linea*.5);
  b=mix(b,mix(vec3(.70,.67,.61),vec3(.40,.40,.40),cerca),mix(via*.28,smoothstep(.35,.8,via)*.75,cerca)*(1.-detalle));
  b=mix(b,vec3(.60,.58,.54),calle.r*.85);vec3 brea=vec3(.215,.22,.235)*(.92+.16*grano);if(uFotos>.5&&ds<1.6)brea*=mix(vec3(1.),texture(tFotos,vec3(p.xz*240.,2.)).rgb/vec3(0.355,0.352,0.332),(1.-smoothstep(.3,1.6,ds))*.8);b=mix(b,brea,calle.g*.94);b=mix(b,vec3(.86,.80,.58),calle.b*.8);
  via=mix(via,max(calle.a,calle.g*.66),detalle);
  // Agua: canal verde de la textura de calles. De lejos se ensancha un poco para que el río no se pierda.
  float rio=max(texture(tCalles,t).g,textureLod(tCalles,t,1.6).g*1.7*smoothstep(8.,30.,ds)),agua=smoothstep(.20,.55,rio)*(1.-calle.r*smoothstep(.0,.2,calle.r)); // las vías pasan por encima: son los puentes
  vec3 hondo=mix(vec3(.10,.15,.15),vec3(.27,.31,.25),uDia); // ríos turbios de montaña, no celestes
  // Corriente: el dibujo del agua se desliza hacia donde corre el río (canal azul). Dos fases alternas evitan que se estire.
  float onda=0.;
  if(agua>.02){
    ivec2 lado=textureSize(tCalles,0);vec2 z0=t*vec2(lado)-.5,fz=fract(z0),e=vec2(0.);
    for(int k=0;k<4;k++){
      ivec2 d=ivec2(k&1,k>>1);float an=texelFetch(tCalles,clamp(ivec2(floor(z0))+d,ivec2(0),lado-1),0).b*255.;
      vec2 w=mix(1.-fz,fz,vec2(d));if(an>.5){an=(an-1.)/254.*6.2831853;e+=vec2(cos(an),sin(an))*w.x*w.y;}
    }
    e*=min(1.,1./max(length(e),.35));
    float f0=fract(uT*.22),f1=fract(f0+.5),m=abs(1.-2.*f0);vec2 q=p.xz*30.,s=e*1.1;
    for(int k=-1;k<=1;k++){vec2 r=q+s*float(k);onda+=mix(N(r-e*f0*6.),N(r+31.-e*f1*6.),m)/3.;}
    onda=smoothstep(.46,.74,onda)*(1.-smoothstep(12.,36.,ds));
  }
  b=mix(b,hondo*(.88+.34*onda),agua*.92);
  l=mix(l,lisa,max(min(calle.r*1.6,1.),agua)); // la calzada y el agua no llevan la sombra del bosque
  float ao=mix(.55,1.,g.z);
  vec3 c=b*(uLuzColor*l+uAmbiente*(.55+.45*n.y)*ao);
  float lejos=smoothstep(3.,24.,ds);
  c+=uNoche*(vec3(1.,.66,.31)*pow(via,mix(1.9,1.2,lejos))*mix(.20+1.1*pow(uNoche>.01?F(p.xz*46.):0.,2.),1.5,smoothstep(3.,14.,ds))*mix(.22,1.,smoothstep(.03,.22,ciudad))+vec3(1.,.50,.19)*smoothstep(.02,.32,ciudad)*mix(.10,.46,lejos)*(.6+.8*grano));
  vec3 mira=v/ds,refleja=vec3(mira.x,max(abs(mira.y),.06),mira.z);
  c=mix(c,cielo(normalize(refleja))*.85,agua*(.12+.46*pow(1.-abs(mira.y),3.)));
  c+=agua*onda*(uLuzColor*.05+uAmbiente*.05+uNoche*vec3(.03,.045,.07));
  c=pintaLluvia(c,p.xz,.50+.42*n.y*mix(.62,1.,uDia)*(.55+.45*so),.60);
  c+=destello(p.xz,26.)*(.30+.7*n.y)*.8;
  c=neblina(c,v,ds);
  o=vec4(fin(c),1.);}`],

  edificio: [`${V3D_ARBOL}in vec3 a;in vec4 b;in vec2 g;uniform float uAlza,uSombra;out vec3 p;out vec3 n;out vec2 w;out float s;flat out float alto;
void main(){
  vec2 m=vec2(${f(RELIEVE.x0)},${f(RELIEVE.z0)})+b.xy*vec2(${f(RELIEVE.ancho)},${f(RELIEVE.alto)}),d=b.zw*6.5535;
  float an=g.x*3.14159265,h=g.y*.255*1.30*uAlza;vec2 e=vec2(cos(an),sin(an)),j=vec2(-e.y,e.x),q=a.xz*d;
  float piso=altura(m)+v3dAlza(m);
  s=fract(sin(dot(b.xy,vec2(1291.,7823.)))*4375.);alto=g.y*255.;
  // Teja a dos aguas en casas bajas y angostas; lo demás, cubierta plana. El tipo de techo no es un dato.
  float cumbre=s<.46&&alto<11.5&&d.y<.016?d.y*.5*.42*1.3*uAlza:0.;
  p=vec3(m.x+e.x*q.x+j.x*q.y,piso-.03+min(a.y,1.)*(h+.03)+max(a.y-1.,0.)*cumbre,m.y+e.y*q.x+j.y*q.y);
  if(uSombra>.5){float y=max(p.y-piso,0.);vec2 cae=-uLuz.xz/max(uLuz.y,.16)*y;p.xz+=cae;p.y=altura(p.xz)+v3dAlza(p.xz)+.006;}
  int k=gl_VertexID/6;float cae2=cumbre/max(d.y*.5,1e-4);vec3 l=k==0?normalize(vec3(0,1,-cae2)):k==1?normalize(vec3(0,1,cae2)):gl_VertexID<15?vec3(1,0,0):gl_VertexID<18?vec3(-1,0,0):k==3?vec3(1,0,0):k==4?vec3(-1,0,0):k==5?vec3(0,0,1):vec3(0,0,-1);
  n=vec3(e.x*l.x+j.x*l.z,l.y,e.y*l.x+j.y*l.z);w=vec2(k<5?q.y:q.x,(min(a.y,1.)*g.y*.255+max(a.y-1.,0.)*cumbre/1.3))*1000.;
  gl_Position=v3dEnLaVia(m)?vec4(2.,2.,2.,1.):uV*vec4(p,1.);}`,
    `${COLOR}${PINTA_LLUVIA}
in vec3 p;in vec3 n;in vec2 w;in float s;flat in float alto;uniform float uSombra,uFotos;uniform sampler2DArray tFotos;out vec4 o;
void main(){
  if(uSombra>.5){o=vec4(.02,.03,.06,.42*clamp(uLuzColor.g,0.,1.));return;}
  vec3 v=p-uOjo;float ds=length(v),cerca=1.-smoothstep(1.8,6.,ds),techo=step(.5,n.y);
  // Ladrillo, revoque claro y concreto. El color no es un dato del edificio.
  vec3 muro=s<.50?mix(vec3(.50,.30,.22),vec3(.58,.39,.29),s*2.):s<.80?vec3(.62,.58,.51):vec3(.50,.51,.52);
  vec3 teja=s<.46?vec3(.47,.28,.21):s<.8?vec3(.46,.45,.42):vec3(.55,.54,.52);
  vec3 b=mix(muro,teja,techo)*(.92+.16*fract(s*37.));
  if(uFotos>.5&&ds<2.6){
    float f=1.-smoothstep(.5,2.6,ds);
    if(techo>.5){if(s<.46)b*=mix(vec3(1.),texture(tFotos,vec3(p.xz*330.,0.)).rgb/vec3(0.57,0.313,0.168),f);else b*=mix(vec3(1.),texture(tFotos,vec3(p.xz*260.,2.)).rgb/vec3(0.355,0.352,0.332),f*.6);}
    else if(s<.50)b*=mix(vec3(1.),texture(tFotos,vec3(w*vec2(.42,.42),1.)).rgb/vec3(0.417,0.327,0.295),f);
  }
  vec2 q=w/vec2(3.4,3.),c0=floor(q),r=fract(q);
  float vent=(1.-techo)*step(.24,r.x)*step(r.x,.78)*step(.30,r.y)*step(r.y,.80);
  // En los edificios altos, una franja de balcón por piso con su sombra debajo, en tramos.
  float torre=(1.-techo)*step(14.,alto),tramo=step(.5,azar(vec2(floor(w.x/6.8),s*53.))),losa=torre*tramo*(1.-smoothstep(.10,.16,r.y));
  vent*=mix(step(w.y,alto-.6),1.,torre);
  b=mix(b,vec3(.17,.21,.26),vent*cerca*.78);
  b=mix(b,vec3(.70,.69,.66),losa*cerca*.8);b*=1.-.30*torre*tramo*cerca*smoothstep(.72,1.,r.y);
  float pie=mix(.62,1.,smoothstep(0.,9.,w.y+techo*99.));
  float so=texture(tSombra,uvR(p.xz)).r;
  vec3 c=b*(uLuzColor*max(dot(n,uLuz),0.)*so+uAmbiente*(.86+.30*n.y)*pie);
  float prende=step(.50,azar(c0+s*91.));
  vec3 luces=mix(vec3(.62,.41,.21)*(.35+.9*s),vec3(1.40,1.0,.56)*mix(.5,1.,azar(c0+7.))*prende*vent,cerca);
  c+=uNoche*mix(luces,vec3(.092,.060,.038),techo);
  c=pintaLluvia(c,p.xz,.45+.45*n.y,.34);c+=destello(p.xz,26.)*.5;
  o=vec4(fin(neblina(c,v,ds)),1.);}`],

  gota: [`in vec2 a;in vec4 b;uniform vec3 uFoco;uniform float uAncho,uGrueso;out float z;out vec3 tinte;
void main(){
  vec2 q=uFoco.xz+(fract(b.xy-uFoco.xz/uAncho)-.5)*uAncho;vec4 k=campo(q);
  float medida=step(.018,k.r),v=max(k.r,k.g*.9),viva=step(.018,v)*step(b.z,.12+v*1.3)*uCapa.y;
  float piso=altura(q),techo=min(BASE,piso+uAncho*.42),cae=fract(b.w+uT*(.9+.5*b.z)),y=mix(techo,piso,cae),largo=uAncho*(.010+.020*v);
  vec4 A=uV*vec4(q.x+largo*.10,y+largo,q.y,1.),B=uV*vec4(q.x,y,q.y,1.);
  vec2 d=normalize((B.xy/B.w-A.xy/A.w)*uPx+1e-4),lado=vec2(-d.y,d.x)*uGrueso/uPx;
  vec4 c=mix(B,A,a.y);c.xy+=lado*a.x*c.w;z=(1.-a.y)*smoothstep(0.,.08,cae)*(.30+.5*v)*step(.2,B.w);
  tinte=mix(vec3(.80,.72,1.),mix(vec3(.52,.68,.95),vec3(.90,.96,1.),uDia),medida);
  gl_Position=viva>.5?c:vec4(2.,2.,2.,1.);}`,
    `${COLOR}in float z;in vec3 tinte;out vec4 o;void main(){o=vec4(fin(tinte),z);}`],

  cortina: [`in vec2 a;in vec4 b;uniform vec3 uFoco;uniform float uAncho,uCeldas;out vec2 q;out float v;out float ds;
void main(){
  float paso=uAncho/uCeldas;vec2 c=(floor(uFoco.xz/paso)+b.xy-floor(uCeldas*.5)+.5)*paso+(b.zw-.5)*paso*.7;
  v=campo(c).r*uCapa.y;float piso=altura(c);vec2 r=normalize(uD.xz);
  vec3 p=vec3(c.x+r.x*a.x*paso*.95,mix(piso-.1,BASE+.35,a.y),c.y+r.y*a.x*paso*.95);
  q=vec2(a.x+b.z*7.,a.y);ds=length(p-uOjo);gl_Position=v>.05?uV*vec4(p,1.):vec4(2.,2.,2.,1.);}`,
    `${COLOR}in vec2 q;in float v;in float ds;out vec4 o;
void main(){float x=fract(q.x*.5+.5);float hilos=.45+.75*N(vec2(q.x*26.,q.y*5.+uT*2.2))*N(vec2(q.x*9.,q.y*1.5+uT*.8))*2.;
  float borde=smoothstep(0.,.5,x)*smoothstep(1.,.5,x)*4.;borde=min(1.,borde*borde*.25);
  float al=v*v*.62*hilos*borde*smoothstep(0.,.12,q.y)*smoothstep(1.,.86,q.y)*smoothstep(2.,8.,ds);
  vec3 c=mix(vec3(.10,.14,.24)+uLuzColor*.12,vec3(.62,.72,.82),uDia)+uOcaso*vec3(.22,.08,.04);
  o=vec4(fin(c),clamp(al,0.,.5));}`],

  // Nubes con volumen: se recorre la capa por pasos en un cuadro pequeño y luego se compone.
  nube: [PANTALLA, `${COLOR}
in vec2 n;uniform sampler3D tVapor;uniform int uPasos,uLuces;out vec4 o;
float densidad(vec3 p,out float g){
  vec4 k=campo(p.xz);g=k.a;float c=k.b;if(c<.015)return 0.;
  float h=(p.y-BASE)/ALTO-.16*N(p.xz*2.3+uT*.01),tope=mix(.26,1.,g);if(h<0.||h>tope)return 0.;
  vec3 q=vec3(p.xz,p.y*.7)*.085+vec3(uT*.0011,0.,uT*.0004);q=q.xzy;
  vec2 v=texture(tVapor,q).rg;float d=smoothstep(1.-c,1.-c*.62,v.r);
  d*=smoothstep(0.,.05,h)*(1.-smoothstep(tope*.45,tope,h));if(d<=0.)return 0.;
  float e=texture(tVapor,q*3.7+.3).g;return clamp(d-(1.-e)*.50*(1.-d*.8),0.,1.);}
void main(){
  vec3 d=normalize(uF+uD*n.x+uA*n.y);float t0=(BASE-uOjo.y)/d.y,t1=(BASE+ALTO-uOjo.y)/d.y;
  if(abs(d.y)<1e-4){t0=uOjo.y>BASE&&uOjo.y<BASE+ALTO?0.:-1.;t1=70.;}
  float a=max(0.,min(t0,t1)),b=min(max(t0,t1),78.);if(b<=a||b<0.){o=vec4(0.);return;}
  // Pasos cortos cerca y largos lejos; el corrimiento por punto evita franjas y se suaviza al componer.
  b=min(b,a+42.);float a1=max(a,.6),razon=pow(max(b,a1*1.01)/a1,1./float(uPasos)),t=a1,azarP=azar(floor(gl_FragCoord.xy));
  float T=1.,s=dot(d,uLuz),halo=.12+.9*pow(max(s,0.),14.)+.35*pow(max(s,0.),3.);vec3 c=vec3(0.);float medio=0.,peso=0.;
  vec3 base=mix(vec3(.030,.038,.066),vec3(.42,.49,.58),uDia)+uOcaso*vec3(.13,.05,.08),alto=mix(vec3(.050,.062,.105),vec3(.56,.62,.70),uDia)+uOcaso*vec3(.20,.10,.13);
  for(int i=0;i<uPasos;i++){
    float paso=t*(razon-1.);vec3 p=uOjo+d*(t+paso*azarP);float g,q=densidad(p,g);
    if(q>.004){
      float sombra=0.;for(int j=1;j<=uLuces;j++){float x;sombra+=densidad(p+uLuz*(.30*float(j*j)*.6),x)*float(j);}
      float luz=exp(-sombra*1.15)*.85+exp(-sombra*.28)*.22,h=(p.y-BASE)/ALTO;
      vec3 k=uLuzColor*luz*(halo+.34)+mix(base*(1.-.66*g),alto,smoothstep(0.,.55,h));
      k+=uNoche*vec3(.16,.085,.035)*(1.-smoothstep(0.,.25,h));k+=destello(p.xz,16.)*(1.6-h);
      float ex=exp(-q*paso*1.5),w=T*(1.-ex);c+=k*w;medio+=t*w;peso+=w;T*=ex;if(T<.02)break;}
    t*=razon;}
  if(peso<.003){o=vec4(0.);return;}
  medio/=peso;float al=1.-T;c/=peso;
  c=mix(c,cielo(vec3(d.x,max(d.y,.02),d.z)),1.-exp(-medio*medio/1100.));
  // Desde arriba las nubes se aclaran para no esconder la ciudad.
  float arriba=smoothstep(BASE-1.,BASE+5.,uOjo.y)*smoothstep(.0,.35,-d.y);
  al*=(1.-.58*arriba)*mix(1.,smoothstep(-.005,.075,abs(d.y)),smoothstep(10.,24.,medio))*mix(smoothstep(.4,5.,medio),smoothstep(7.,19.,medio),smoothstep(BASE-1.5,BASE,uOjo.y)*step(uOjo.y,BASE+ALTO))*(1.-smoothstep(44.,74.,medio))*uCapa.x;
  o=vec4(fin(c)*al,al);}`],
  // Vías, torres, estaciones y vehículos del Metro: cajas orientadas. De lejos los vehículos crecen para que se vean.
  caja: [`in vec3 a;in vec4 b;in vec4 g;in vec4 h;out vec3 p;out vec3 n;out vec3 q;flat out vec4 k;
void main(){
  float ds=distance(uOjo,b.xyz),tipo=h.a,s=1.;vec3 m=vec3(b.w,g.y,g.x);
  if(tipo>1.9&&tipo<2.9){bool cabina=tipo>2.4;s=clamp(ds*(cabina?3.2:1.7),cabina?1.6:1.15,cabina?14.:10.);m*=vec3(max(1.,s*(cabina?1.:.40)),s,s);}
  else if(tipo>.9){s=clamp(ds*(tipo>2.9?15.:1.3),1.,tipo>2.9?130.:22.);m.z*=s;m.y*=min(s,tipo>2.9?130.:6.);}
  vec3 c=b.xyz;c.y+=(m.y-g.y)*(tipo>2.4?-1.:1.);
  vec2 e=vec2(cos(g.z),sin(g.z)),j=vec2(-e.y,e.x);float sc=sin(g.w),cc=cos(g.w);
  vec3 X=vec3(e.x*cc,sc,e.y*cc),Z=vec3(j.x,0.,j.y),Y=cross(Z,X);
  // Cada sentido va por su derecha: la separación crece con el tamaño dibujado, así nunca se montan.
  if(tipo>1.9&&tipo<2.9)c+=Z*m.z*(tipo>2.4?1.9:1.22);
  p=c+X*a.x*m.x+Y*a.y*m.y+Z*a.z*m.z;
  int f=gl_VertexID/12;vec3 l=f==0?vec3(a.x,0,0):f==1?vec3(0,a.y,0):vec3(0,0,a.z);
  n=normalize(X*l.x+Y*l.y+Z*l.z);q=a;k=vec4(h.rgb,tipo);gl_Position=uV*vec4(p,1.);
  if(tipo>.9)gl_Position.z-=.00012*gl_Position.w;}`,
    `${COLOR}${PINTA_LLUVIA}
in vec3 p;in vec3 n;in vec3 q;flat in vec4 k;out vec4 o;
void main(){
  vec3 v=p-uOjo;float ds=length(v),lejos=smoothstep(.7,3.2,ds),tipo=k.a;vec3 b=k.rgb,luz=vec3(0.);
  if(tipo>1.9&&tipo<2.9){
    // Coche claro con franja del color de la línea y ventanas corridas; de lejos manda el color de la línea.
    float lado=1.-step(.5,abs(n.y)),vent=lado*step(.02,q.y)*step(q.y,.62)*step(.12,abs(fract(q.x*(tipo>2.4?1.:3.)+.5)-.5)*2.);
    vec3 coche=mix(vec3(.80,.81,.82),k.rgb,lado*step(q.y,-.30)+step(.75,q.y)*lado);
    if(tipo>2.4)coche=mix(vec3(.78,.80,.82),k.rgb,step(.62,abs(q.y)));
    coche=mix(coche,vec3(.09,.12,.16),vent);
    b=mix(coche,k.rgb*1.15,lejos*.85);
    luz=uNoche*(mix(vec3(1.25,1.05,.72)*vent,k.rgb*1.5,lejos*.8)+vec3(.05));
  }else if(tipo>.9){b=mix(vec3(.24),k.rgb,.35+.65*lejos);luz=uNoche*k.rgb*.75*lejos;}
  float so=texture(tSombra,uvR(p.xz)).r;
  vec3 c=b*(uLuzColor*max(dot(n,uLuz),0.)*so+uAmbiente*(.80+.34*n.y))+luz;
  o=vec4(fin(neblina(c,v,ds)),1.);}`],

  // Árboles (siembra.js los elige y dice dónde). b: x y z y alto; g: giro, ancho de la copa, tinte (la parte entera es la
  // paleta) y semilla. nm.w: 0 tronco, de 1 a 2 hoja según la luz que le llega. Su lugar exacto no es un dato.
  arbol: [ARBOL, HOJAS(false)],
  arbolCerca: [ARBOL, HOJAS(true)],
  // De lejos cada árbol ocupa pocos puntos: la luz se calcula por vértice y sin dibujo de hojas.
  arbolLejos: [ARBOL.replace('out vec3 q;', 'out vec3 q;out vec3 tono;').replace(/}$/, `${PALETA}
  float luz=clamp(hoja-1.,0.,1.),es=step(.6,hoja),so=textureLod(tSombra,uvR(b.xz),0.).r,hueco=mix(.8,mix(.34,1.08,luz)*.86,es);
  tono=mix(vec3(.24,.19,.14),c0*vec3(1.08,1.14,1.05),es);tono=tono*(uLuzColor*max(dot(n,uLuz)*.78+.22,0.)*so*hueco+uAmbiente*(.62+.42*n.y)*mix(hueco,1.,.25))
    +uNoche*tono*vec3(1.,.62,.28)*.55*(1.-luz*.75)*smoothstep(.10,.40,textureLod(tFormas,uvR(b.xz),0.).a);}`),
    `${COLOR}${PINTA_LLUVIA}
in vec3 p;in vec3 n;in vec3 tono;out vec4 o;
void main(){vec3 v=p-uOjo;float ds=length(v);vec3 c=pintaLluvia(tono,p.xz,.45+.40*n.y,.34);c+=destello(p.xz,26.)*.22;o=vec4(fin(neblina(c,v,ds)),1.);}`],
  // Sombra: el contorno de la copa llevado al suelo en la dirección de la luz.
  arbolSombra: [`${V3D_ARBOL}in vec2 a;in vec4 b;in vec4 g;uniform float uEspecie;out vec2 q;out float s;out float z;
void main(){
  float h=b.w,w=h*g.y*.47,cy=uEspecie<.5?.74:uEspecie<1.5?.62:uEspecie<2.5?.55:uEspecie<3.5?.8:.66,ry=h*(uEspecie<.5?.20:uEspecie<2.5&&uEspecie>1.5?.42:uEspecie>2.5&&uEspecie<3.5?.16:.32);
  vec3 l=uLuz,u=normalize(cross(l,vec3(0.,1.,.001))),v=cross(u,l),c=u*a.x*w+v*a.y*sqrt(v.y*v.y*ry*ry+(1.-v.y*v.y)*w*w);
  float y=max(0.,cy*h+c.y);vec3 p=b.xyz+vec3(c.x,0.,c.z);p.xz-=l.xz/max(l.y,.16)*y;p.y=altura(p.xz)+v3dAlza(p.xz)+.006;
  q=a;s=g.w*50.;z=1.-orilla(p.xz);gl_Position=v3dTapa(b.xz)?vec4(2.,2.,2.,1.):uV*vec4(p,1.);}`,
    `in vec2 q;in float s;in float z;out vec4 o;
void main(){float r=length(q);if(r+N(q*4.+s)*.5>1.12)discard;o=vec4(.02,.03,.06,.40*z*clamp(uLuzColor.g,0.,1.));}`],
  // Mancha de contacto al pie de los que no proyectan su sombra. b: x y z y radio. Cae un poco hacia el lado contrario de la luz.
  arbolMancha: [`${V3D_ARBOL}in vec2 a;in vec4 b;out vec2 q;out float z;
void main(){
  vec2 d=-uLuz.xz/max(uLuz.y,.35)*.45;vec2 e=normalize(d+1e-4);float l=min(length(d),.8);
  vec2 r=a+e*dot(a,e)*l*.6+d*.7;vec2 p=b.xz+r*b.w;q=a;z=1.-orilla(p);
  gl_Position=v3dTapa(b.xz)?vec4(2.,2.,2.,1.):uV*vec4(p.x,b.y+altura(p)-altura(b.xz)+v3dAlza(p)+.0015,p.y,1.);}`,
    `in vec2 q;in float z;out vec4 o;void main(){o=vec4(.02,.03,.05,.52*z*(1.-smoothstep(.25,1.,length(q)))*clamp(uLuzColor.g,0.,1.));}`],

  // Vehículos modelados (coches.js). b: x y z y sentido; g: escala, giro, cabeceo, modo; h: color de la línea y largo medio.
  coche: [`in vec3 a;in vec4 b;in vec4 g;in vec4 h;in vec4 nm;out vec3 p;out vec3 n;out vec3 q;flat out vec4 k;flat out vec2 w;
void main(){
  float s=g.x,modo=g.w;vec3 r=a*.001*vec3(max(1.,s*.40),1.3*s,s);
  float gi=g.y+(b.w<0.?3.14159265:0.),ca=g.z*b.w;
  vec2 e=vec2(cos(gi),sin(gi)),j=vec2(-e.y,e.x);float sc=sin(ca),cc=cos(ca);
  vec3 X=vec3(e.x*cc,sc,e.y*cc),Z=vec3(j.x,0.,j.y),Y=cross(Z,X);
  // El corrimiento a la derecha es del sentido de la marcha, no del coche que mira hacia atrás.
  // El tren y el tranvía ya van cada uno por su vía: solo se corren lo que les falta al agrandarse de lejos.
  float der=modo>2.5?s*.0021:modo>1.5?s*.00195:max(0.,s*.00195-(modo<.5?.0023:.0017));
  vec3 c=b.xyz+vec3(-sin(g.y),0.,cos(g.y))*der;
  p=c+X*r.x+Y*r.y+Z*r.z;n=normalize(X*nm.x+Y*nm.y+Z*nm.z);q=a;k=vec4(h.rgb,nm.w);w=vec2(modo,h.a);
  gl_Position=uV*vec4(p,1.);gl_Position.z-=.00010*gl_Position.w;}`,
    `${COLOR}${PINTA_LLUVIA}
in vec3 p;in vec3 n;in vec3 q;flat in vec4 k;flat in vec2 w;out vec4 o;
float franja(float v,float a,float b,float f){return smoothstep(a-f,a+f,v)*(1.-smoothstep(b-f,b+f,v));}
void main(){
  vec3 v=p-uOjo;float ds=length(v),f=clamp(ds*.05,.006,.12),mat=k.a,modo=w.x,L=w.y;vec3 N=normalize(n),b,luz=vec3(0.);float brillo=.10;
  float lado=smoothstep(.55,.8,abs(q.z)/max(.01,modo<.5?1.6:modo<1.5?1.1:modo<2.5?1.27:1.02)),punta=smoothstep(L-(modo<.5?1.5:modo<1.5?2.2:.5),L-.15,q.x);
  if(mat<.5){
    float y=q.y,x=q.x,vid=0.,puerta=0.,raya=0.;vec3 base=vec3(.80,.81,.80);
    if(modo<.5){ // tren: cuatro puertas dobles por costado y ventanas corridas
      float t=abs(mod(x+2.65,5.3)-2.65);puerta=lado*(1.-smoothstep(.62-f,.62+f,t))*franja(y,1.12,3.1,f);
      vid=lado*franja(y,1.95,2.92,f)*smoothstep(.80-f,.80+f,t)*(1.-punta);vid=max(vid,puerta*franja(y,1.85,2.85,f)*smoothstep(.05,.05+f,t));
      raya=lado*franja(y,1.12,1.45,f)+lado*franja(y,3.25,3.42,f);vid=max(vid,punta*(1.-lado*.6)*franja(y,2.05,3.25,f));
    }else if(modo<1.5){ // tranvía
      float t=abs(mod(x+3.8,7.6)-3.8);puerta=lado*(1.-smoothstep(.65-f,.65+f,t))*franja(y,.42,2.5,f);
      vid=max(lado*franja(y,1.15,2.45,f)*smoothstep(.12,.12+f,abs(mod(x,1.9)-.95)),punta*franja(y,1.2,2.6,f));raya=lado*franja(y,.40,.85,f)+franja(y,2.62,2.85,f)*lado;
    }else if(modo<2.5){ // bus articulado
      float t=abs(mod(x+2.1,4.2)-2.1);puerta=lado*step(0.,q.z)*(1.-smoothstep(.62-f,.62+f,t))*franja(y,.5,2.75,f);
      vid=max(lado*franja(y,1.45,2.55,f)*smoothstep(.05,.05+f,abs(mod(x,1.4)-.7)),punta*franja(y,1.35,2.85,f));base=mix(vec3(.80,.81,.80),k.rgb,.86);raya=0.;
    }else{ // cabina
      vid=franja(y,-4.35,-3.15,f)*smoothstep(.04,.04+f,abs(abs(q.x)-.55));raya=franja(y,-4.95,-4.50,f);puerta=lado*(1.-smoothstep(.40-f,.40+f,abs(q.x)))*franja(y,-4.85,-3.0,f)*.5;
    }
    b=mix(base,k.rgb,clamp(raya,0.,1.)*.95);b=mix(b,b*.72,puerta);b=mix(b,vec3(.045,.06,.075),clamp(vid,0.,1.));brillo=mix(.16,.55,clamp(vid,0.,1.));
    luz=uNoche*vec3(1.30,1.12,.82)*clamp(vid,0.,1.)*(1.-punta*.85);
    float foco=punta*(1.-smoothstep(.14,.14+f,length(vec2(abs(q.z)-(modo<.5?1.02:.78),y-(modo<.5?1.55:modo<1.5?.95:.85)))));
    if(modo<2.5)luz+=foco*(w.x>-1.?vec3(1.6,1.5,1.25):vec3(0.))*(.35+uNoche);
  }else b=mat<1.5?vec3(.46,.47,.48):mat<2.5?vec3(.055,.055,.06):mat<3.5?vec3(.085,.085,.09):vec3(.34,.35,.37);
  float so=texture(tSombra,uvR(p.xz)).r;vec3 m=v/ds,r=reflect(m,N);
  vec3 c=b*(uLuzColor*max(dot(N,uLuz),0.)*so+uAmbiente*(.70+.45*N.y));
  c+=cielo(vec3(r.x,max(r.y,.02),r.z))*brillo*(.25+.75*pow(1.-max(dot(-m,N),0.),4.))+uLuzColor*so*pow(max(dot(r,uLuz),0.),60.)*brillo*1.6+luz;
  // De lejos manda el color de la línea, para distinguirlos.
  float lejos=smoothstep(1.4,3.6,ds);c=mix(c,k.rgb*(uLuzColor*.7*so+uAmbiente+uNoche*1.3),lejos*.75);
  o=vec4(fin(neblina(c,v,ds)),1.);}`],

  componer: [PANTALLA, `in vec2 n;uniform sampler2D tNube;out vec4 o;
void main(){
  vec2 u=n*.5+.5,e=1./vec2(textureSize(tNube,0));vec4 c=texture(tNube,u)*.16;
  for(int i=0;i<8;i++){float a=float(i)*.7854+.3;c+=texture(tNube,u+vec2(cos(a),sin(a))*e*(i%2==0?1.1:2.1))*.105;}
  if(c.a<.003)discard;
  // Profundidad de entrada a la capa: así una montaña delante la tapa con borde limpio.
  vec3 d=normalize(uF+uD*n.x+uA*n.y);float t=uOjo.y<BASE?(BASE-uOjo.y)/max(d.y,1e-4):uOjo.y>BASE+ALTO?(BASE+ALTO-uOjo.y)/min(d.y,-1e-4):.5;
  vec4 q=uV*vec4(uOjo+d*clamp(t,.3,180.),1.);gl_FragDepth=clamp(q.z/q.w*.5+.5,0.,1.);o=c;}`],

  // --- cálculos que se hacen una vez o solo cuando se mueve la luz ---
  formas: [PANTALLA, `in vec2 n;out vec4 o;
void main(){
  vec2 u=n*.5+.5,p=vec2(${f(RELIEVE.x0)},${f(RELIEVE.z0)})+u*vec2(${f(RELIEVE.ancho)},${f(RELIEVE.alto)});float e=.087,h=altura(p),s=0.;
  vec3 v=normalize(vec3(altura(p-vec2(e,0))-altura(p+vec2(e,0)),2.*e,altura(p-vec2(0,e))-altura(p+vec2(0,e))));
  for(int i=0;i<24;i++){float a=float(i)*2.39996,r=.22+float(i)*.12;s+=smoothstep(0.,1.1,(altura(p+vec2(cos(a),sin(a))*r)-h)/r);}
  float ciudad=0.;for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)ciudad+=textureLod(tCalles,u+vec2(i,j)*.0042,3.6).r/9.;
  o=vec4(v.xz*.5+.5,1.-s/24.,clamp(ciudad*1.25,0.,1.));}`],
  sombra: [PANTALLA, `in vec2 n;out vec4 o;
void main(){
  vec2 p=vec2(${f(RELIEVE.x0)},${f(RELIEVE.z0)})+(n*.5+.5)*vec2(${f(RELIEVE.ancho)},${f(RELIEVE.alto)});vec3 q=vec3(p.x,altura(p)+.02,p.y);float s=1.,t=.09;
  for(int i=0;i<56;i++){vec3 z=q+uLuz*t;if(z.y>5.6)break;s=min(s,1.-smoothstep(-.02*t,.05+.05*t,altura(z.xz)-z.y));t+=.06+t*.075;}
  o=vec4(s);}`],
  vapor: [PANTALLA, `in vec2 n;uniform float uCapa3;out vec4 o;
vec3 h3(vec3 p){p=vec3(dot(p,vec3(127.1,311.7,74.7)),dot(p,vec3(269.5,183.3,246.1)),dot(p,vec3(113.5,271.9,124.6)));return fract(sin(p)*43758.5453);}
float suaveR(vec3 p,float l){vec3 i=floor(p),x=fract(p);x=x*x*x*(x*(x*6.-15.)+10.);float s=0.;
  for(int k=0;k<8;k++){vec3 e=vec3(k&1,(k>>1)&1,(k>>2)&1);vec3 g=h3(mod(i+e,l))*2.-1.,w=mix(1.-x,x,e);s+=dot(g,fract(p)-e)*w.x*w.y*w.z;}return s;}
float celdas(vec3 p,float l){vec3 i=floor(p),x=fract(p);float m=9.;for(int a=-1;a<=1;a++)for(int b=-1;b<=1;b++)for(int c=-1;c<=1;c++){vec3 e=vec3(a,b,c),r=e+h3(mod(i+e,l))-x;m=min(m,dot(r,r));}return 1.-clamp(sqrt(m),0.,1.);}
void main(){
  vec3 p=vec3(n*.5+.5,uCapa3);
  float g=suaveR(p*4.,4.)+suaveR(p*8.,8.)*.5+suaveR(p*16.,16.)*.25,c=celdas(p*4.,4.)*.6+celdas(p*8.,8.)*.3+celdas(p*16.,16.)*.1;
  // Repartido de 0 a 1 para que una cobertura de 0,4 tape cerca del 40 % del cielo.
  float forma=smoothstep(0.,1.,smoothstep(.10,.90,(g*.85+.5)*.55+c*.62-.06)),detalle=celdas(p*6.,6.)*.5+celdas(p*12.,12.)*.32+celdas(p*22.,22.)*.18;
  o=vec4(forma,smoothstep(0.,1.,smoothstep(.12,.78,detalle)),0.,1.);}`],
};

export const TROZOS = { COLOR, PINTA_LLUVIA };
export const fuente = (texto) => CABEZA + COMUN + texto;
