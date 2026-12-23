import { ENSANCHE } from './calle.js';

// Trozos de GLSL de las vías en 3D que usan los sombreadores del suelo y de los árboles (sombreadores.js).
// tZona (ventana vista desde arriba): rojo borra la calle pintada, verde es la sombra del puente, azul es donde no nace nada
// y alfa es la calzada. tSuelo (la misma ventana): cuánto sube o baja el suelo afinado (suelo.js) sobre la malla del relieve,
// en dos canales. tLejos (toda la caja): rojo vía principal y verde túnel.
const BORDE = `float v3dBorde(vec2 u){return 1.-smoothstep(.40,.48,max(abs(u.x-.5),abs(u.y-.5)));}`;
/** Vértices del suelo. b: altura de la malla (-1: la de la textura), cuánto se movió y su pendiente; g: metros que mandó la vía. */
export const V3D_VERTICE = `uniform vec4 uV3d;in vec2 a;in vec4 b;in float g;
${BORDE}`;
export const V3D_SUELO = `
uniform sampler2D tZona,tLejos;uniform vec4 uV3d;
${BORDE}
vec4 v3dZona(vec2 p){
  if(uV3d.w<.5)return vec4(0.);vec2 u=(p-uV3d.xy)/uV3d.z;
  return max(abs(u.x-.5),abs(u.y-.5))<.5?vec4(texture(tZona,u).rgb*v3dBorde(u),v3dBorde(u)):vec4(0.);}
`;
export const V3D_ALZA = `uniform sampler2D tSuelo;
${BORDE}
float v3dAlza(vec2 p){
  if(uV3d.w<.5)return 0.;vec2 u=(p-uV3d.xy)/uV3d.z;if(max(abs(u.x-.5),abs(u.y-.5))>.48)return 0.;
  vec4 e=texelFetch(tSuelo,ivec2(u*vec2(textureSize(tSuelo,0))),0);return e.b<.5?0.:((e.r*255.+e.g)/256.-.5)*.5*v3dBorde(u);}`;
export const V3D_ARBOL = `
uniform sampler2D tZona;uniform vec4 uV3d;
${V3D_ALZA}
bool v3dTapa(vec2 p){
  if(uV3d.w<.5)return false;vec2 u=(p-uV3d.xy)/uV3d.z;
  return max(abs(u.x-.5),abs(u.y-.5))<.46&&textureLod(tZona,u,0.).b>.5;}
bool v3dEnLaVia(vec2 p){
  if(uV3d.w<.5)return false;vec2 u=(p-uV3d.xy)/uV3d.z;
  return max(abs(u.x-.5),abs(u.y-.5))<.46&&textureLod(tZona,u,0.).a>.5;}
`;

/**
 * El dibujo de una vía: lo usan la calle pintada (sombreador del suelo) y la vía en 3D, con la misma luz de día y de noche.
 * Necesita COLOR y las texturas tFotos y uFotos. Medidas en metros sin el ensanche del dibujo.
 */
export const VIA = `
// Sombra de las nubes que sí están en el campo.
float viaNube(vec3 p){vec2 q=p.xz+uLuz.xz*(BASE-p.y)/max(uLuz.y,.22);float cob=campo(q).b*uCapa.x;if(cob<.01)return 1.;
  return 1.-.62*smoothstep(1.-cob,1.-cob+.42,F(q*.55+vec2(uT*.012,uT*.004))*1.5-.25)*step(.01,cob);}
float viaRaya(float d,float ancho,float px){return clamp((ancho-d)/px+.5,0.,1.)*min(1.,ancho*2./px);}
// lat: del eje hacia la derecha; hw: media calzada; filo: del borde de la calzada hacia adentro, con su punto fpx; una: un solo
// sentido; corta: 1 donde va el trazo de la línea cortada; centro y lados: 0 donde no van líneas (intersecciones).
vec3 viaColor(vec2 p,float ds,float lat,float hw,float px,float filo,float fpx,float una,float corta,float centro,float lados,float asfalto,float mayor){
  float g=N(p*90.);vec3 b=vec3(.235,.242,.262)*(.88+.24*g),blanco=vec3(.82,.83,.80);
  if(uFotos>.5&&ds<1.6)b*=mix(vec3(1.),texture(tFotos,vec3(p*240.,2.)).rgb/vec3(.355,.352,.332),(1.-smoothstep(.3,1.6,ds))*.8);
  // Carriles según el ancho: en un solo sentido se separan con línea cortada; en doble, amarilla doble al centro.
  float nc=max(1.,floor(2.*hw/3.4+.3)),paso=2.*hw/nc,u=mod(lat+hw,paso);
  float carril=nc>1.5&&abs(lat)<hw-.5*paso&&(una>.5||nc>3.5&&abs(lat)>.6)?viaRaya(min(u,paso-u),.13,px)*corta:0.;
  b=mix(b,blanco,max(viaRaya(abs(filo-.35),.16,fpx)*lados,carril*centro)*.92);
  b=mix(b,vec3(.95,.70,.08),(1.-una)*centro*viaRaya(abs(abs(lat)-.22),.11,px)*.95*(1.-.6*smoothstep(1.,3.,ds)));
  b=mix(vec3(.56,.54,.49)*(.86+.28*g),b,asfalto); // berma o andén
  // De lejos las principales pasan a una línea clara, como la que sigue más allá de la ventana (lejos.png).
  return mix(b,vec3(.80,.74,.60),smoothstep(3.,9.,ds)*.85*mayor);}
// La luz de una vía va como si fuera plana: así el tono no cambia entre la pintada, que sigue el relieve, y la construida.
vec3 viaLuz(vec3 b,vec2 p,float ds,float so,float peso){
  vec3 c=b*(uLuzColor*max(uLuz.y*.8+.2,0.)*so+uAmbiente);if(uNoche<.001)return c;
  float g=N(p*90.),ciudad=smoothstep(.03,.22,texture(tFormas,uvR(p)).a);
  return c+uNoche*vec3(1.,.63,.29)*mix((.10+.24*ciudad)*(.7+.6*g)*mix(.5,1.,peso),1.5*mix(.22,1.,ciudad)*pow(peso,1.2),smoothstep(3.,14.,ds));}
`;
const FILO = `int i=int(g.y+.5);clase=float(i&7);marca=i;float hw=g.x,bm=clase<.5?1.8:clase<1.5?1.:.7,riel=step(6.5,clase);
  float fuera=hw*${(1 + ENSANCHE).toFixed(2)}+bm,k=riel>.5?1.:fuera/(hw+bm),r=riel>.5?9.:hw*k;`;
/** Vértices de un tramo pintado en su ventana. q: metros a lo largo y de lado; m: media calzada dibujada, largo, medida, ensanche. */
const TRAMO = (margen, sirve) => `in vec2 a;in vec4 b;in vec3 g;uniform vec4 uVentana;uniform float uTodas; // 1: también las que van en 3D
out vec2 q;flat out vec4 m;flat out float clase,raya0;flat out int marca;
void main(){
  ${FILO}
  float px=uVentana.z/uVentana.w*1000.,largo=max(length(b.zw-b.xy)*1000.,1e-3);vec2 e=(b.zw-b.xy)*1000./largo,s=vec2(-e.y,e.x);
  float h=r+2.+${margen}*px;q=vec2(mix(-h,largo+h,a.x),a.y*h);m=vec4(r,largo,hw,k);raya0=g.z;
  vec2 c=(b.xy+(e*q.x+s*q.y)/1000.-uVentana.xy)/uVentana.z*2.-1.;gl_Position=${sirve}?vec4(c,0.,1.):vec4(2.,2.,2.,1.);}`;
const ENTRA = 'in vec2 q;flat in vec4 m;flat in float clase,raya0;flat in int marca;uniform vec4 uVentana;out vec4 o;';
/** Cuánta calle hay en cada punto, para la distancia. Rojo: con andén. Verde: calzada. Azul: calzada de la que también va en 3D. Alfa: importancia. */
export const P_VIA = [TRAMO('1.', 'true'), `${ENTRA}
void main(){
  float px=uVentana.z/uVentana.w*1000.,d=length(vec2(q.x-clamp(q.x,0.,m.y),q.y));
  float calzada=clamp((m.x-d)/px+.5,0.,1.),anden=clamp((m.x+2.-d)/px+.5,0.,1.),peso=clase<2.5?1.:clase<4.5?.6:.32;
  // La punta redonda de una vía mayor no alumbra la calle que sigue: de noche quedaba un medio círculo más claro.
  peso=mix(peso,.32,smoothstep(0.,.4*m.x,abs(q.x-clamp(q.x,0.,m.y))));
  // Clase 7: el balasto del tren. Quita el agua de debajo, sin calzada.
  o=clase>6.5?vec4(anden,0.,0.,0.):(marca&16)>0?vec4(0.,0.,calzada,calzada*peso):vec4(anden,calzada,0.,calzada*peso);}`];
/**
 * El trazo exacto, para verla de cerca con las mismas líneas de la vía en 3D (10 bits por canal). Rojo: metros hacia adentro
 * desde el borde de la calzada, de la unión de todas las calles. Verde: distancia al eje con signo. Azul: media calzada medida.
 * Alfa: 0 sin líneas al centro, 1/3 trazo de un sentido, 2/3 y 1 doble sentido sin y con trazo. Donde se cruzan dos manda la mayor.
 */
export const P_TRAZO = [TRAMO('3.', '(i&16)==0||uTodas>.5'), `${ENTRA}
void main(){
  float px=uVentana.z/uVentana.w*1000.,d=length(vec2(q.x-clamp(q.x,0.,m.y),q.y)),r=m.x;
  if(clase>6.5){o=vec4((min(-.6,9.-d)+6.)/16.,.5,0.,0.);gl_FragDepth=.995;return;}
  float t=(raya0+q.x)/9.,corta=clamp((.225-abs(fract(t+.275)-.5))*9./px+.5,0.,1.),libre=r+2.5;
  bool centro=(marca&32)==0&&((marca&64)==0||q.x>libre)&&((marca&128)==0||q.x<m.y-libre);
  o=vec4((r-d+6.)/16.,q.y/m.w/40.+.5,m.z/20.,!centro?0.:(marca&8)>0?corta/3.:(2.+corta)/3.);
  gl_FragDepth=d>r?.5+min(.49,(d-r)/60.):clase*.06+.03*d/r+(q.x<0.||q.x>m.y?.03:0.);}`];
/** En el suelo: la calle pintada encima de `c`. */
export const V3D_CALLE = `
uniform sampler2D tLinea;uniform float uLinea;
// calle: P_VIA ya leída; en3d: 1 donde manda la vía en 3D; cerca: 1 donde hay trazo exacto. Devuelve color y cuánto tapa.
vec4 viaPintada(vec3 p,float ds,vec4 calle,vec2 tf,float cerca,float en3d,float ciudad,float so,float sombra){
  vec4 li=texture(tLinea,tf);vec2 gx=dFdx(p.xz)*1000.,gy=dFdy(p.xz)*1000.;
  float D=li.r*16.-6.,lat=(li.g-.5)*40.,hw=li.b*20.,e=li.a*3.,k=(hw*${(1 + ENSANCHE).toFixed(2)}+.7)/(hw+.7);
  float fpx=fwidth(D)+1e-3,px=fwidth(lat)+1e-3,salto=length(vec2(dFdx(lat),dFdy(lat)));
  float texel=uFina.z*1000./float(textureSize(tLinea,0).x),paso=min(length(gx),length(gy)),nit=uLinea*cerca*(1.-smoothstep(.7,1.6,paso/texel));
  float propia=calle.b*(1.-en3d),banda=mix(.45,1.,smoothstep(.03,.15,ciudad));
  float cal=mix(calle.g,clamp(D/fpx+.5,0.,1.),nit),and=mix(calle.r*banda,clamp((D+2.*banda)/fpx+.5,0.,1.),nit);
  cal=max(cal,propia);float tapa=max(and,cal);if(tapa<.004)return vec4(0.);
  // Sin líneas al centro donde otra calle se mete más hondo, ni donde la lectura salta de una calle a otra.
  float centro=nit*step(D-(hw-abs(lat))*k,.45)*step(salto,1.35*length(vec4(gx,gy)))*step(.5,hw),una=1.-step(1.5,e),peso=calle.a/max(max(calle.g,calle.b),.02);
  vec3 b=viaColor(p.xz,ds,lat,max(hw,1.),px,D/k,fpx/k,una,una>.5?clamp(e,0.,1.):clamp(e-2.,0.,1.),centro,nit*step(D,9.),cal/tapa,smoothstep(.8,.95,peso));
  return vec4(viaLuz(b*(1.-.42*sombra),p.xz,ds,so,clamp(peso,.32,1.)),tapa);}
`;
