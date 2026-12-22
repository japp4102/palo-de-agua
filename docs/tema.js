// El idioma, el tema y el tipo de mapa se fijan antes de pintar, para que la página no parpadee.
(function () {
  var p = new URLSearchParams(location.search);
  var h = document.documentElement;
  var red = navigator.connection || {};
  if (p.get('idioma') === 'en') h.lang = 'en';
  if (p.get('tema') === 'oscuro') h.dataset.theme = 'dark';
  if (p.get('tema') === 'claro') h.dataset.theme = 'light';
  // La decisión completa está en datos-mapa.js (elegirMapa); esta es la misma, sin esperar a los módulos.
  if (!window.WebGL2RenderingContext || p.get('mapa') === 'plano' || (p.get('mapa') !== '3d' && (red.saveData || /2g$/.test(red.effectiveType || '')))) h.dataset.mapa = '2d';
})();
