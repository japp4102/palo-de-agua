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
