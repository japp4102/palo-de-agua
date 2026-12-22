// Arma la muestra con lo que de verdad hay en las hojas de estilo: si una ficha cambia, aquí cambia.
(function () {
  const raiz = document.documentElement;
  const nuevo = (etq, clase, txt) => { const e = document.createElement(etq); if (clase) e.className = clase; if (txt) e.textContent = txt; return e; };
  const reglas = [...document.styleSheets].flatMap((h) => [...h.cssRules]);
  const claro = reglas.filter((r) => r.selectorText === ':root').flatMap((r) => [...r.style].map((n) => [n, r.style.getPropertyValue(n).trim()]));
  const fila = (izq, der) => { const li = nuevo('li', 'fila'); li.append(izq, der); return li; };

  const de = (sel) => Object.fromEntries(reglas.filter((r) => r.selectorText?.replace(/["']/g, '') === sel).flatMap((r) => [...r.style].filter((n) => n.startsWith('--color-')).map((n) => [n, r.style.getPropertyValue(n).trim()])));
  const TEMAS = [['Claro', 'light', de(':root')], ['Oscuro', 'dark', { ...de(':root'), ...de(':root[data-theme=dark]') }]];
  /** Pinta lo mismo en claro y en oscuro, lado a lado: cada columna lleva puestos los roles de su tema. */
  function lado(id, arma) {
    const caja = document.getElementById(id);
    caja.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:var(--spacing-300)';
    for (const [nombre, esquema, roles] of TEMAS) {
      const col = nuevo('div', 'parte');
      col.style.cssText = `color-scheme:${esquema};background:var(--color-surface-primary);color:var(--color-text-primary);padding:var(--spacing-300);border-radius:var(--radius-12)`;
      for (const [n, v] of Object.entries(roles)) col.style.setProperty(n, v);
      col.append(nuevo('h3', 'heading-6', nombre));
      arma(col, roles);
      caja.append(col);
    }
  }
  const muestra = (color, ancho = 'var(--spacing-400)') => { const m = nuevo('span'); m.style.cssText = `display:block;flex:none;width:${ancho};height:var(--spacing-400);border-radius:var(--radius-4);background:${color}`; return m; };

  // Paletas base, con todos sus pasos en el orden del archivo
  const paletas = {};
  for (const [n, v] of claro.filter(([k]) => k.startsWith('--core-'))) {
    const [, familia, paso] = n.match(/^--core-(.+)-([\w]+)$/);
    (paletas[familia] ??= []).push([paso, n, v]);
  }
  const cajaPaletas = document.getElementById('paletas');
  for (const [familia, pasos] of Object.entries(paletas)) {
    const tira = nuevo('ul', 'acciones');
    tira.style.gap = 'var(--spacing-100)';
    for (const [paso, n, v] of pasos) {
      const li = nuevo('li', 'caption-5 cifras');
      li.title = `${n}: ${v}`;
      li.append(muestra(v), document.createTextNode(paso));
      tira.append(li);
    }
    cajaPaletas.append(nuevo('h3', 'heading-6', familia), tira);
  }

  // Roles, con la paleta a la que apunta cada uno en cada tema
  lado('colores', (col, roles) => {
    for (const [grupo, titulo] of [['surface', 'Superficie'], ['text', 'Texto'], ['icon', 'Ícono'], ['border', 'Borde'], ['action', 'Acción'], ['overlay', 'Velo']]) {
      const ul = nuevo('ul', 'filas');
      for (const [n, v] of Object.entries(roles).filter(([k]) => k.startsWith(`--color-${grupo}-`))) {
        const izq = nuevo('span', 'caption-3', `${n.slice(8)} → ${v.replace(/^var\(--|\)$/g, '')}`);
        izq.style.overflowWrap = 'anywhere';
        ul.append(fila(izq, muestra(`var(${n})`, 'var(--spacing-800)')));
      }
      col.append(nuevo('h4', 'title-4', titulo), ul);
    }
  });

  const textos = document.getElementById('textos');
  for (const r of reglas) if (/^\.(heading|title|body|button|caption)-\w+$/.test(r.selectorText ?? '')) {
    const c = r.selectorText.slice(1);
    const m = nuevo('span', c, 'Lluvia');
    const li = fila(nuevo('span', 'body-6', c), m);
    textos.append(li);
    const s = getComputedStyle(m);
    li.firstChild.textContent = `${c}: ${parseFloat(s.fontSize)}/${parseFloat(s.lineHeight)}, peso ${s.fontWeight}`;
  }

  const medidas = document.getElementById('medidas');
  for (const [n, v] of claro.filter(([k]) => /^--(spacing|radius)-/.test(k))) {
    const m = nuevo('span', 'hueso');
    m.style.cssText = n.includes('spacing') ? `display:block;animation:none;width:var(${n})` : `display:block;animation:none;width:var(--spacing-800);height:var(--spacing-500);border-radius:var(${n})`;
    medidas.append(fila(nuevo('span', 'body-6', `${n}: ${v}`), m));
  }

  lado('botones', (botones) => {
  for (const [tipo, txt] of [['primario', 'Primario'], ['secundario', 'Secundario'], ['terciario', 'Terciario'], ['error', 'Error'], ['atencion', 'Atención']]) {
    const f = nuevo('div', 'acciones');
    for (const [estado, rot] of [['', 'normal'], ['es-hover', 'encima'], ['es-presionado', 'presionado'], ['es-foco', 'foco'], ['off', 'apagado']]) {
      const b = nuevo('button', `boton boton-${tipo} button-sm ${estado}`, `${txt}, ${rot}`);
      b.type = 'button';
      b.disabled = estado === 'off';
      f.append(b);
    }
    botones.append(f);
  }
  });

  lado('campos', (campos) => {
  for (const [rot, pon] of [['Normal', () => {}], ['Encima', (i) => i.classList.add('es-hover')], ['Foco', (i) => i.classList.add('es-foco')], ['Lleno', (i) => { i.value = 'Aranjuez'; }], ['Error', (i) => { i.value = 'xyz'; i.setAttribute('aria-invalid', 'true'); }], ['Apagado', (i) => { i.disabled = true; }]]) {
    const caja = nuevo('label', 'buscar title-4', rot);
    const campo = nuevo('span', 'campo');
    const ic = nuevo('span', 'icono');
    ic.dataset.icono = 'magnifying-glass';
    const i = nuevo('input', 'body-3');
    i.placeholder = 'Por ejemplo, Aranjuez';
    pon(i);
    campo.append(ic, i);
    caja.append(campo);
    campos.append(caja);
  }
  });

  lado('sobremapa', (col) => {
    const panel = nuevo('div', 'panel');
    const uno = nuevo('div', 'renglon');
    uno.append(nuevo('h4', 'title-4', 'Qué viene'), nuevo('p', 'body-6', 'Un renglón de la respuesta.'));
    panel.append(uno);
    for (const [rot, off] of [['Hora del mapa', false], ['Hora del mapa, apagada', true]]) {
      const l = nuevo('label', 'title-4', rot);
      const r = nuevo('input', 'hora-rango');
      r.type = 'range'; r.max = 18; r.value = 6; r.disabled = off;
      l.append(r);
      panel.append(l);
    }
    const capas = nuevo('div', 'acciones');
    for (const [txt, si] of [['Lluvia', true], ['Nubes', false]]) {
      const b = nuevo('button', 'opcion button-sm', txt);
      b.type = 'button';
      b.setAttribute('aria-pressed', si);
      capas.append(b);
    }
    const op = nuevo('button', 'boton boton-secundario button-sm opcion-lugar', 'Carrera 70 #44-50, Laureles-Estadio, Medellín');
    op.type = 'button';
    panel.append(capas, op);
    col.append(panel);
  });

  lado('senales', (col) => {
    const f = nuevo('div', 'acciones');
    for (const [clase, icono, txt] of [['', 'warning-circle', 'Sin señal'], ['senal-atencion', 'warning-circle', 'Señal de atención'], ['senal-alta', 'warning', 'Señal alta']]) {
      const p = nuevo('p', `senal ${clase} body-5`);
      const ic = nuevo('span', 'icono');
      ic.dataset.icono = icono;
      p.append(ic, document.createTextNode(txt));
      f.append(p);
    }
    const e = nuevo('div', 'esqueleto');
    e.setAttribute('aria-hidden', 'true');
    e.append(nuevo('div', 'hueso'), nuevo('div', 'hueso hueso-medio'));
    col.append(f, e);
  });

  document.getElementById('tema').addEventListener('click', () => {
    const oscuro = raiz.dataset.theme ? raiz.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    raiz.dataset.theme = oscuro ? 'light' : 'dark';
  });
})();
