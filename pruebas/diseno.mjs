// Comprobador de diseño y de textos: node pruebas/diseno.mjs. Sale con código 1 si algo falla.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const docs = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const leer = (f) => readFileSync(join(docs, f), 'utf8');
const sinComentarios = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
const fallas = [];
const falla = (donde, que) => fallas.push(`${donde}: ${que}`);

// ---------- estilo.css usa solo roles, espacios y radios
const crudo = leer('estilo.css');
const lineasCrudas = crudo.split('\n');
const css = sinComentarios(crudo);
const TAMANOS = { '0.75rem': ['1rem'], '0.875rem': ['1.25rem'], '1rem': ['1.5rem'], '1.125rem': ['1.75rem'], '1.25rem': ['1.75rem'], '1.5rem': ['2rem'], '1.875rem': ['2.25rem'], '2.25rem': ['2.5rem'], '3rem': ['3rem'], '3.75rem': ['3.75rem'] };
for (const m of css.matchAll(/([a-z-]+)\s*:\s*([^;{}]+)[;}]/g)) {
  const [, prop, val] = m;
  const n = css.slice(0, m.index).split('\n').length;
  const donde = `estilo.css:${n}`;
  if (/#[0-9a-f]{3,8}\b/i.test(val) || /\b(rgb|hsl|oklch)a?\(/.test(val)) falla(donde, `color suelto en ${prop}: ${val}`);
  if (/--core-/.test(val)) falla(donde, `usa un color base y no un rol: ${val}`);
  if (/^(padding|margin|gap|row-gap|column-gap)/.test(prop) && /(?<![\w-])(?!1px\b)\d*\.?\d+px/.test(val)) falla(donde, `espacio suelto en ${prop}: ${val}`);
  if (/radius/.test(prop) && !val.split(/\s+/).every((v) => v === '0' || /^var\(--radius-(0|2|4|6|8|12|16|24|full)\)$/.test(v))) falla(donde, `radio fuera de la lista: ${val}`);
  if (prop === 'font-size' && !TAMANOS[val.trim()]) falla(donde, `tamaño fuera de la escala: ${val}`);
  if (prop === 'font-style' && /italic|oblique/.test(val)) falla(donde, 'cursiva');
  if (prop === 'font-weight' && Number(val) > 700) falla(donde, `peso ${val}`);
  if (/gradient\(/.test(val)) falla(donde, 'degradado');
  if (/^(box|text)-shadow$/.test(prop)) falla(donde, 'sombra');
  if (/^border-(top|right|bottom|left)(-|$)/.test(prop) && !/radius/.test(prop)) falla(donde, 'borde de un solo lado');
  if (/^(width|height|min-width|max-width|min-height|inset|top|bottom)$/.test(prop)) {
    const px = [...val.matchAll(/(\d+)px/g)].map((x) => Number(x[1])).filter((x) => x > 2);
    if (px.length && !/\/\*.*(medida|grosor|máximo).*\*\//.test(lineasCrudas[n - 1]) && !/max-width/.test(prop)) falla(donde, `medida sin explicar en ${prop}: ${val}`);
  }
}
for (const m of css.matchAll(/font-size:\s*([\d.]+rem);\s*line-height:\s*([\d.]+rem)/g)) if (!TAMANOS[m[1]]?.includes(m[2])) falla('estilo.css', `interlineado ${m[2]} para ${m[1]}`);

// ---------- fichas: cada rol apunta a un color base y los pares contrastan
const tokens = sinComentarios(leer('tokens.css'));
const bloque = (sel) => {
  const i = tokens.indexOf(sel);
  if (i < 0) { falla('tokens.css', `falta ${sel}`); return {}; }
  const ini = tokens.indexOf('{', i);
  return Object.fromEntries([...tokens.slice(ini, tokens.indexOf('}', ini)).matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
};
const base = Object.fromEntries([...tokens.matchAll(/(--core-[\w-]+|--spacing-\d+|--radius-\w+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const claro = { ...Object.fromEntries([...tokens.slice(0, tokens.indexOf('@media (prefers-color-scheme: dark)')).matchAll(/(--color-[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()])) };
const oscuro = { ...claro, ...bloque(":root[data-theme='dark']") };
const oscuroAuto = { ...claro, ...bloque(":root:not([data-theme='light'])") };
for (const [k, v] of Object.entries(oscuro)) if (k.startsWith('--color') && oscuroAuto[k] !== v) falla('tokens.css', `${k} difiere entre el tema oscuro elegido y el del sistema`);
for (const [nombre, tema] of [['claro', claro], ['oscuro', oscuro]]) for (const [k, v] of Object.entries(tema)) if (k.startsWith('--color') && !/^var\(--core-[\w-]+\)$/.test(v)) falla('tokens.css', `${k} (${nombre}) no apunta a un color base: ${v}`);

const rgba = (hex) => { const h = hex.slice(1); const n = (h.length < 5 ? [...h].map((c) => c + c) : h.match(/../g)).map((x) => parseInt(x, 16)); return [n[0], n[1], n[2], n.length > 3 ? n[3] / 255 : 1]; };
const color = (tema, rol) => { const v = tema[rol] && base[tema[rol].slice(4, -1)]; if (!v?.startsWith('#')) { falla('tokens.css', `no se pudo leer ${rol}: ${v}`); return [0, 0, 0, 1]; } return rgba(v); };
const sobre = (a, b) => a.slice(0, 3).map((x, i) => x * a[3] + b[i] * (1 - a[3])).concat(1);
const lum = (c) => { const [r, g, b] = c.map((x) => { const s = x / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const PARES = [
  ...['primary', 'secondary', 'tertiary', 'info', 'error'].map((x) => [`text-${x}`, 'surface-primary', 4.5]),
  ...['primary', 'secondary'].flatMap((x) => ['surface-secondary', 'surface-primary-hover', 'surface-primary-selected', 'surface-primary-subtle'].map((s) => [`text-${x}`, s, 4.5])),
  ['text-primary', 'surface-warning-subtle', 4.5], ['text-primary', 'surface-error-subtle', 4.5], ['text-inverted', 'surface-inverted', 4.5],
  ...['action-primary', 'action-primary-hover', 'action-primary-click', 'action-error', 'action-error-hover', 'action-error-click'].map((s) => ['text-on-action', s, 4.5]),
  ...['action-warning', 'action-warning-hover', 'action-warning-click'].map((s) => ['text-on-warning', s, 4.5]),
  ...['action-secondary', 'action-secondary-hover', 'action-secondary-click'].map((s) => ['text-primary', s, 4.5]),
  ['border-focus', 'surface-primary', 3], ['border-tertiary', 'surface-primary', 3], ['border-error', 'surface-primary', 3],
  ['icon-secondary', 'surface-primary', 3], ['icon-default', 'surface-primary', 3], ['icon-subtle', 'surface-primary', 3],
  ['icon-warning', 'surface-warning-subtle', 3], ['icon-error', 'surface-error-subtle', 3],
  ...[1, 2, 3, 4].map((n) => [`surface-rain-${n}`, 'surface-primary', 3]),
];
const tabla = [];
for (const [nombre, tema] of [['claro', claro], ['oscuro', oscuro]]) for (const [a, b, min] of PARES) {
  const fondo0 = color(tema, '--color-surface-primary');
  const fondo = sobre(color(tema, `--color-${b}`), fondo0);
  const l = [lum(sobre(color(tema, `--color-${a}`), fondo)), lum(fondo)].sort((x, y) => y - x);
  const c = (l[0] + 0.05) / (l[1] + 0.05);
  tabla.push([nombre, a, b, c]);
  if (c < min) falla('contraste', `${nombre}, ${a} sobre ${b}: ${c.toFixed(2)} (mínimo ${min})`);
}

// ---------- roles y clases que se usan pero no existen
for (const f of ['estilo.css', 'fundamentos.html', 'fundamentos.js'].filter((x) => existsSync(join(docs, x)))) for (const m of leer(f).matchAll(/var\((--(?:color|spacing|radius)-[\w-]+)\)/g)) if (!(m[1] in claro) && !(m[1] in base)) falla(f, `no existe ${m[1]}`);
const clasesTexto = new Set([...css.matchAll(/^\.((?:heading|title|body|button|caption)-\w+) \{/gm)].map((m) => m[1]));
for (const f of ['index.html', 'app.js', 'portada.js']) for (const m of leer(f).matchAll(/\b(?:heading|title|body|button|caption)-(?:\d|lg|md|sm|xsm)\b/g)) if (!clasesTexto.has(m[0])) falla(f, `estilo de texto que no existe: ${m[0]}`);
for (const f of ['app.js', 'portada.js', 'index.html']) for (const m of leer(f).matchAll(/icono\('([\w-]+)'\)|data-icono="([\w-]+)"/g)) if (!css.includes(`[data-icono='${m[1] ?? m[2]}']`)) falla(f, `ícono sin declarar: ${m[1] ?? m[2]}`);
// Una clase escrita en la portada que nadie define es un estilo que se perdió.
const conocidas = new Set([...css.matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1]));
for (const f of ['index.html', 'app.js', 'portada.js']) for (const m of leer(f).matchAll(/(?:class="|clase: ')([\w -]+)["']/g)) for (const c of m[1].trim().split(/\s+/)) if (c && !c.endsWith('-') && !conocidas.has(c)) falla(f, `clase sin estilo: ${c}`);

// ---------- textos: lo que la página no puede decir
const raya = /[\u2013\u2014\u00ab\u00bb]/;
const emoji = /(?!©)\p{Extended_Pictographic}/u; // © es la forma en que OpenStreetMap pide su crédito
const PROHIBIDAS = /(?<![\p{L}-])(alertas?|segur[oa]s?|sin riesgo|tranquil[oa]s?|tandas?|safe|safety|alerts?|risk-free|calm|el único|el primero)(?![\p{L}-])/iu;
for (const f of [...readdirSync(docs), ...readdirSync(join(docs, 'escena')).map((x) => `escena/${x}`)].filter((x) => /\.(html|js|css)$/.test(x))) {
  leer(f).split('\n').forEach((l, i) => {
    const donde = `${f}:${i + 1}`;
    if (/prueba=/.test(l)) falla(donde, 'el parámetro de prueba no puede estar en la versión pública');
    if (raya.test(l)) falla(donde, 'raya larga o comilla angular');
    if (emoji.test(l)) falla(donde, 'emoji');
    if (/lluvia-medellin/.test(l)) falla(donde, 'nombre anterior del proyecto');
    // En nucleo.js el aviso oficial y los comentarios tienen su propia prueba.
    if (f !== 'nucleo.js' && !/^\s*(\/\/|\/?\*)/.test(l)) {
      const limpio = l.replace(/role="alert"|https?:\/\/\S+/g, '');
      const m = limpio.match(PROHIBIDAS);
      if (m) falla(donde, `palabra que no va: ${m[0]}`);
    }
  });
}

// ---------- los dos idiomas tienen las mismas claves
const { T, METODO } = await import('../docs/textos.js');
for (const k of new Set([...Object.keys(T.es), ...Object.keys(T.en)])) if (typeof T.es[k] !== typeof T.en[k]) falla('textos.js', `${k} no está en los dos idiomas`);
if (METODO.es.length !== METODO.en.length) falla('textos.js', 'el método no tiene las mismas partes en los dos idiomas');

if (process.argv.includes('--tabla')) for (const [t, a, b, c] of tabla) console.log(`${t.padEnd(7)} ${a.padEnd(18)} ${b.padEnd(26)} ${c.toFixed(2)}`);
if (fallas.length) { console.error(fallas.join('\n')); console.error(`\n${fallas.length} fallas de diseño`); process.exitCode = 1; } else console.log(`Diseño: todo cumple (${tabla.length} pares de contraste en los dos temas)`);
