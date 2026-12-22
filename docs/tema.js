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
  // El celular abre con el mapa a pantalla completa. La misma consulta está en portada.js, que la mantiene al girar o cambiar de tamaño.
  if (h.dataset.mapa === '3d' && matchMedia('(max-width: 1079px), (pointer: coarse)').matches) h.dataset.app = 'si';
  // Si la aplicación no carga, queda la página de lectura y no un mapa vacío.
  addEventListener('error', function (e) { if (e.target && e.target.id === 'aplicacion') { h.dataset.mapa = '2d'; delete h.dataset.app; } }, true);
})();
