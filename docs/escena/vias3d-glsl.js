// Trozos de GLSL de las vías en 3D que usan los sombreadores del suelo y de los árboles (sombreadores.js).
// tZona (ventana vista desde arriba): rojo borra la calle pintada, verde es la sombra del puente, azul es donde no nace
// nada y alfa es donde el suelo se abre: ahí van la calzada, las cunetas y los taludes de vias3d.js. tLejos (toda la caja): rojo vía principal y verde túnel.
export const V3D_SUELO = `
uniform sampler2D tZona,tLejos;uniform vec4 uV3d;
float v3dBorde(vec2 u){return 1.-smoothstep(.40,.48,max(abs(u.x-.5),abs(u.y-.5)));}
vec4 v3dZona(vec2 p){
  if(uV3d.w<.5)return vec4(0.);vec2 u=(p-uV3d.xy)/uV3d.z;
  return max(abs(u.x-.5),abs(u.y-.5))<.5?vec4(texture(tZona,u).rgb*v3dBorde(u),v3dBorde(u)):vec4(0.);}
bool v3dHueco(vec2 p){
  if(uV3d.w<.5)return false;vec2 u=(p-uV3d.xy)/uV3d.z;
  return max(abs(u.x-.5),abs(u.y-.5))<.47&&textureLod(tZona,u,0.).a>.5;}
`;

export const V3D_ARBOL = `
uniform sampler2D tZona;uniform vec4 uV3d;
bool v3dTapa(vec2 p){
  if(uV3d.w<.5)return false;vec2 u=(p-uV3d.xy)/uV3d.z;
  return max(abs(u.x-.5),abs(u.y-.5))<.46&&textureLod(tZona,u,0.).b>.5;}
bool v3dEnLaVia(vec2 p){
  if(uV3d.w<.5)return false;vec2 u=(p-uV3d.xy)/uV3d.z;
  return max(abs(u.x-.5),abs(u.y-.5))<.46&&textureLod(tZona,u,0.).a>.5;}
`;
