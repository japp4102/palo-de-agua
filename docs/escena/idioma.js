// Los pocos textos que dibuja la escena.
const hora = (ms, idioma) => new Date(ms).toLocaleTimeString(idioma === 'en' ? 'en-GB' : 'es-CO', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Bogota' });
const TEXTOS = {
  es: {
    simulada: 'Tormenta simulada',
    sol: 'Sol', luna: (p) => `Luna ${p} %`,
    rayo: (ms, min) => `Rayo a las ${hora(ms, 'es')}, hace ${min} min`,
    rayoCorto: (min) => `${min} min`,
    rol: 'mapa en 3D',
    teclas: 'Flechas para mover el mapa, Mayús con flechas para girar e inclinar, más y menos para acercar o alejar, Enter para elegir el centro, N para poner el norte arriba, S para mirar el sol, L para la luna, Inicio para ver todo el valle.',
    lienzo: ({ hora: h, miden, llueve, modelo, nubes, rayos }) => `Mapa en 3D del Valle de Aburrá. A las ${h}, ${miden ? `${miden === 1 ? '1 estación mide' : `${miden} estaciones miden`} y en ${llueve || 'ninguna'} llueve.` : 'no hay lectura vigente de estaciones.'} ${modelo ? `El modelo estima lluvia en ${modelo} ${modelo === 1 ? 'punto' : 'puntos'}.` : ''} ${nubes ? 'Nubes del satélite.' : 'Sin imagen vigente de nubes.'} ${rayos ? `${rayos} ${rayos === 1 ? 'rayo registrado' : 'rayos registrados'} en la última hora.` : ''}`,
    metro: (nombre, sale) => [nombre, ...sale.map((q, i) => `${i ? '' : 'programado: '}${q.hacia} ${hora(q.ms, 'es')}`)].join('  ·  '),
    lienzoSimulado: 'Tormenta simulada sobre el Valle de Aburrá en 3D. No son datos reales.',
  },
  en: {
    simulada: 'Simulated storm',
    sol: 'Sun', luna: (p) => `Moon ${p}%`,
    rayo: (ms, min) => `Lightning at ${hora(ms, 'en')}, ${min} min ago`,
    rayoCorto: (min) => `${min} min`,
    rol: '3D map',
    teclas: 'Arrows to move the map, Shift with arrows to turn and tilt, plus and minus to zoom, Enter to pick the center, N to put north up, S to look at the sun, L for the moon, Home to see the whole valley.',
    lienzo: ({ hora: h, miden, llueve, modelo, nubes, rayos }) => `3D map of the Aburrá Valley. At ${h}, ${miden ? `${miden} ${miden === 1 ? 'station is' : 'stations are'} measuring and ${llueve || 'none'} ${llueve === 1 ? 'reports' : 'report'} rain.` : 'there are no current station readings.'} ${modelo ? `The model estimates rain at ${modelo} ${modelo === 1 ? 'point' : 'points'}.` : ''} ${nubes ? 'Clouds from satellite.' : 'No current cloud image.'} ${rayos ? `${rayos} lightning ${rayos === 1 ? 'flash' : 'flashes'} in the last hour.` : ''}`,
    metro: (nombre, sale) => [nombre, ...sale.map((q, i) => `${i ? '' : 'scheduled: '}${q.hacia} ${hora(q.ms, 'en')}`)].join('  ·  '),
    lienzoSimulado: 'Simulated storm over the Aburrá Valley in 3D. This is not real data.',
  },
};
export const textosDe = (idioma) => TEXTOS[idioma === 'en' ? 'en' : 'es'];
export const horaDe = hora;
