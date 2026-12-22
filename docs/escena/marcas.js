// Segunda capa, en 2D: nombres, estaciones, pin, rayos con su edad, señales del sol y la luna y el rótulo de tormenta simulada.
import { aLat, aLon, aX, aZ, limitar } from './geo.js';
import { LUGARES, acomodar } from './etiquetas.js';
import { mide } from './campo.js';
import { NUBE } from './sombreadores.js';
import { DURACION_RAYO_S, brillo } from './simulada.js';

const FONDO = 'rgb(11 14 22 / .74)';
const AMARILLO = '#ffe27a';
const AZUL = '#2f6bff';
const LETRA = "500 12px Geist, system-ui, sans-serif";
const LETRA_FUERTE = "600 12px Geist, system-ui, sans-serif";
/** El sensor de rayos ubica cada uno con varios kilómetros de error (su celda mide unos 8): se marca una zona, no un sitio. */
export const RADIO_ZONA_RAYO_KM = 4;
const RADIO_TOQUE = 22; // 44 puntos de diámetro
const VUELTA = Math.PI * 2;

export function crearMarcas({ lienzo, camara, terreno, textos }) {
  const c = lienzo.getContext('2d');
  const anchos = new Map();
  const visto = new Map(); // id -> opacidad, para que las etiquetas entren y salgan sin saltos
  let previas = new Map();
  let toques = [];
  let astrosEn = [];

  const medir = (texto, letra = LETRA) => {
    const k = letra + texto;
    if (!anchos.has(k)) { c.font = letra; anchos.set(k, c.measureText(texto).width); }
    return anchos.get(k);
  };
  const enMapa = (lat, lon, alza = 0) => camara.proyectar(aX(lon), terreno.altura(lat, lon) + alza, aZ(lat));

  /** true si una montaña se interpone entre la cámara y el punto. */
  function tapado(x, y, z) {
    const { ojo } = camara.vista;
    const d = [ojo[0] - x, ojo[1] - y, ojo[2] - z];
    for (let t = 0.015; t < 0.95; t += 0.03 + t * 0.03) {
      const h = y + d[1] * t;
      if (h > 5.6) return false;
      if (h < terreno.altura(aLat(z + d[2] * t), aLon(x + d[0] * t)) - 0.03) return true;
    }
    return false;
  }
  function cieloTapado(d) {
    const { ojo } = camara.vista;
    for (let t = 0.5; t < 60; t += 0.6) {
      const y = ojo[1] + d[1] * t;
      if (y > 5.6) return false;
      if (y < terreno.altura(aLat(ojo[2] + d[2] * t), aLon(ojo[0] + d[0] * t))) return true;
    }
    return d[1] < -0.01;
  }

  function pastilla(x, y, ancho, alto, fondo) {
    c.fillStyle = fondo;
    c.beginPath();
    c.roundRect(x, y, ancho, alto, 4);
    c.fill();
  }
  /** Zona aproximada de un rayo, pegada al terreno y con borde punteado. */
  function zona(r, vida) {
    const [x, z] = [aX(r.lon), aZ(r.lat)];
    c.beginPath();
    for (let i = 0; i < 36; i += 1) {
      const a = (i / 36) * VUELTA;
      const [qx, qz] = [x + Math.cos(a) * RADIO_ZONA_RAYO_KM, z + Math.sin(a) * RADIO_ZONA_RAYO_KM];
      const p = camara.proyectar(qx, terreno.altura(aLat(qz), aLon(qx)) + 0.04, qz);
      if (p[2] < 0.3) return; // la cámara está dentro de la zona: no hay borde que mostrar
      c[i ? 'lineTo' : 'moveTo'](p[0], p[1]);
    }
    c.closePath();
    c.fillStyle = `rgb(255 226 122 / ${0.05 + 0.07 * vida})`;
    c.fill();
    c.strokeStyle = `rgb(255 226 122 / ${0.35 + 0.4 * vida})`;
    c.lineWidth = 1.5;
    c.setLineDash([3, 5]);
    c.stroke();
    c.setLineDash([]);
  }
  function rayito(x, y, s) {
    c.beginPath();
    for (const [i, [a, b]] of [[0.18, -1], [-0.62, 0.14], [-0.06, 0.14], [-0.2, 1], [0.62, -0.2], [0.06, -0.2]].entries()) c[i ? 'lineTo' : 'moveTo'](x + a * s, y + b * s);
    c.closePath();
    c.fill();
  }
  function lunita(x, y, r, luna, giro) {
    c.save();
    c.translate(x, y);
    c.rotate(giro);
    c.fillStyle = '#3a4257';
    c.beginPath();
    c.arc(0, 0, r, 0, VUELTA);
    c.fill();
    c.fillStyle = '#f1f0e6';
    c.beginPath();
    c.arc(0, 0, r, -Math.PI / 2, Math.PI / 2);
    c.ellipse(0, 0, r * Math.abs(2 * luna.iluminada - 1), r, 0, Math.PI / 2, -Math.PI / 2, luna.iluminada < 0.5);
    c.fill();
    c.restore();
  }

  const pinEn = ({ lat, lon }, dist) => ({ g: enMapa(lat, lon), n: enMapa(lat, lon, 1.05 * Math.min(1, dist / 26)) });
  /** onda: de 0 a 1, cuánto se ha abierto el aro del suelo; sin ella no hay aro. */
  function dibujarPin({ g, n }, onda = null) {
    c.lineWidth = 2;
    if (onda !== null) {
      c.strokeStyle = `rgb(255 255 255 / ${0.9 * (1 - onda)})`;
      c.beginPath();
      c.ellipse(g[0], g[1], 7 + onda * 24, 3 + onda * 10, 0, 0, VUELTA);
      c.stroke();
    }
    c.strokeStyle = 'rgb(11 14 22 / .55)';
    c.lineWidth = 4;
    c.beginPath(); c.moveTo(g[0], g[1]); c.lineTo(n[0], n[1]); c.stroke();
    c.strokeStyle = '#fff';
    c.lineWidth = 2;
    c.stroke();
    c.fillStyle = '#fff';
    c.shadowColor = 'rgb(0 0 0 / .5)';
    c.shadowBlur = 8;
    c.beginPath(); c.arc(n[0], n[1], 9, 0, VUELTA); c.fill();
    c.shadowBlur = 0;
    c.fillStyle = AZUL;
    c.beginPath(); c.arc(n[0], n[1], 5, 0, VUELTA); c.fill();
  }

  return {
    get toques() { return toques; },
    get astros() { return astrosEn; },
    olvidar() { visto.clear(); previas = new Map(); },
    pintar(e) {
      const { W, H, densidad, t, dt, quieto, libre, ocupadas, nivel, cielo, punto, tentativo = null, estaciones, rayos, tormenta, verDatos, capas, dist, ahoraMs, mira, calles = [], paradas = [] } = e;
      c.setTransform(densidad, 0, 0, densidad, 0, 0);
      c.clearRect(0, 0, W, H);
      c.textBaseline = 'middle';
      c.lineJoin = 'round';
      toques = [];
      astrosEn = [];
      const bloqueadas = [...ocupadas];
      const dentro = (x, y) => x > libre.x && y > libre.y && x < libre.x + libre.ancho && y < libre.y + libre.alto
        && !ocupadas.some((o) => x > o.x && x < o.x + o.ancho && y > o.y && y < o.y + o.alto);

      // Rótulo fijo: lo pinta la propia escena para que nunca falte.
      if (tormenta) {
        const texto = textos().simulada;
        const w = medir(texto, LETRA_FUERTE) + 16;
        const x = libre.x + libre.ancho / 2 - w / 2;
        const y = libre.y + 8;
        pastilla(x, y, w, 24, AMARILLO);
        c.font = LETRA_FUERTE;
        c.textAlign = 'center';
        c.fillStyle = '#131209';
        c.fillText(texto, x + w / 2, y + 12.5);
        bloqueadas.push({ x, y, ancho: w, alto: 24 });
      }

      // La mira del teclado reserva su sitio: las etiquetas se acomodan alrededor.
      if (mira) bloqueadas.push({ x: mira[0] - 20, y: mira[1] - 20, ancho: 40, alto: 40 });

      // El pin también: la ficha del sol o de la luna no le cae encima.
      const pin = punto && pinEn(punto, dist);
      if (pin && pin.g[2] > 0.05) {
        const arriba = Math.min(pin.n[1], pin.g[1]) - 12;
        bloqueadas.push({ x: pin.n[0] - 14, y: arriba, ancho: 28, alto: Math.max(pin.n[1], pin.g[1]) + 8 - arriba });
      }

      // Sol y luna: si se ven, se pueden arrastrar; si quedaron fuera de cuadro o tras la montaña, una ficha en el borde lleva a ellos.
      for (const cual of ['sol', 'luna']) {
        const a = cielo[cual];
        if (a.altura < -1.5) continue;
        const [x, y, z] = camara.proyectarDir(a.dir);
        const enCuadro = z > 0 && x > 0 && y > 0 && x < W && y < H;
        if (enCuadro && !cieloTapado(a.dir)) { astrosEn.push({ cual, x, y }); continue; }
        if (a.altura < 0) continue;
        const v = camara.vista;
        const px = (a.dir[0] * v.X[0] + a.dir[1] * v.X[1] + a.dir[2] * v.X[2]) / Math.hypot(...v.X);
        const py = -(a.dir[0] * v.Y[0] + a.dir[1] * v.Y[1] + a.dir[2] * v.Y[2]) / Math.hypot(...v.Y);
        const l = Math.hypot(px, py) || 1;
        // La parte clara de la lunita apunta hacia donde está el sol, como en el cielo.
        const s = cielo.sol.dir;
        const haciaSol = Math.atan2(-((s[0] - a.dir[0]) * v.Y[0] + (s[1] - a.dir[1]) * v.Y[1] + (s[2] - a.dir[2]) * v.Y[2]), (s[0] - a.dir[0]) * v.X[0] + (s[1] - a.dir[1]) * v.X[1] + (s[2] - a.dir[2]) * v.X[2]);
        const texto = cual === 'sol' ? textos().sol : textos().luna(Math.round(a.iluminada * 100));
        const w = medir(texto) + 58;
        const [mx, my] = [libre.ancho / 2 - w / 2 - 8, libre.alto / 2 - 26];
        const k = Math.min(mx / Math.max(1e-3, Math.abs(px / l)), my / Math.max(1e-3, Math.abs(py / l)));
        const caja = { x: libre.x + libre.ancho / 2 + (px / l) * k - w / 2, y: libre.y + libre.alto / 2 + (py / l) * k - 16, ancho: w, alto: 32 };
        if (tormenta && caja.y < libre.y + 40) caja.y = libre.y + 40;
        for (const o of bloqueadas) if (caja.x < o.x + o.ancho && o.x < caja.x + caja.ancho && caja.y < o.y + o.alto && o.y < caja.y + caja.alto) caja.y = o.y + o.alto + 8;
        caja.ficha = true;
        bloqueadas.push(caja);
        toques.push({ tipo: 'astro', cual, x: caja.x + w / 2, y: caja.y + 16, caja });
        c.fillStyle = FONDO;
        c.beginPath();
        c.roundRect(caja.x, caja.y, w, 32, 8);
        c.fill();
        if (cual === 'sol') {
          c.fillStyle = AMARILLO;
          c.beginPath();
          c.arc(caja.x + 18, caja.y + 16, 7, 0, VUELTA);
          c.fill();
        } else lunita(caja.x + 18, caja.y + 16, 8, a, haciaSol);
        c.font = LETRA;
        c.textAlign = 'left';
        c.fillStyle = '#fff';
        c.fillText(texto, caja.x + 32, caja.y + 16.5);
        // La flecha dice hacia dónde está: la ficha no marca el lugar del astro.
        c.save();
        c.translate(caja.x + w - 14, caja.y + 16);
        c.rotate(Math.atan2(py, px));
        // Con asta: un triángulo solo, de lados casi iguales, no deja saber cuál punta manda.
        c.strokeStyle = '#fff';
        c.lineWidth = 2;
        c.lineCap = 'round';
        c.lineJoin = 'round';
        c.beginPath(); c.moveTo(-6, 0); c.lineTo(6, 0); c.moveTo(1.5, -4.5); c.lineTo(6, 0); c.lineTo(1.5, 4.5); c.stroke();
        c.restore();
      }

      // Pin del punto elegido. El de un toque que aún puede ser doble va atenuado y sin onda.
      if (pin && pin.g[2] > 0.05 && pin.n[1] > libre.y - 20) dibujarPin(pin, quieto ? 0.35 : (t % 2.6) / 2.6);
      if (tentativo) {
        const p = pinEn(tentativo, dist);
        if (p.g[2] > 0.05) { c.globalAlpha = 0.65; dibujarPin(p); c.globalAlpha = 1; }
      }

      const candidatas = [];
      const evitar = [];
      // Posiciones alternas de una etiqueta alrededor de su marca: derecha, izquierda, arriba y abajo.
      const alrededor = ([x, y], r, w) => [[x + r, y - 10], [x - r - w, y - 10], [x - w / 2, y - r - 20], [x - w / 2, y + r]];

      // Rayos recibidos: una marca con reloj que se va vaciando en una hora. Nada destella, porque no cae ahora.
      if (verDatos && capas.rayos && !tormenta) {
        const lista = rayos.map((r) => ({ ...r, min: (ahoraMs - r.ms) / 6e4 })).filter((r) => r.min >= 0 && r.min <= 60).sort((a, b) => a.min - b.min);
        let textosPuestos = 0;
        for (const r of lista.slice(0, 12)) zona(r, 1 - r.min / 60);
        for (const r of lista.slice(0, 60)) {
          const p = enMapa(r.lat, r.lon, 0.3);
          if (p[2] < 0.5 || !dentro(p[0], p[1])) continue;
          const caja = { x: p[0] - 13, y: p[1] - 13, ancho: 26, alto: 26 };
          if (bloqueadas.some((o) => o.rayo && Math.hypot(o.x - caja.x, o.y - caja.y) < 20)) continue;
          const vida = 1 - r.min / 60;
          c.globalAlpha = 0.45 + 0.55 * vida;
          c.fillStyle = FONDO;
          c.beginPath(); c.arc(p[0], p[1], 12, 0, VUELTA); c.fill();
          c.strokeStyle = 'rgb(255 255 255 / .28)';
          c.lineWidth = 2;
          c.beginPath(); c.arc(p[0], p[1], 11, 0, VUELTA); c.stroke();
          c.strokeStyle = AMARILLO;
          c.beginPath(); c.arc(p[0], p[1], 11, -Math.PI / 2, -Math.PI / 2 + VUELTA * vida); c.stroke();
          c.fillStyle = AMARILLO;
          rayito(p[0], p[1], 6.5);
          c.globalAlpha = 1;
          bloqueadas.push({ ...caja, rayo: true });
          if (textosPuestos < 5) {
            const m = Math.max(1, Math.round(r.min));
            const texto = textosPuestos === 0 ? textos().rayo(r.ms, m) : textos().rayoCorto(m);
            const w = medir(texto) + 12;
            candidatas.push({ id: `r${r.ms}`, texto, x: p[0] + 17, y: p[1] - 10, ancho: w, alto: 20, color: AMARILLO, dato: true, otras: alrededor(p, 17, w) });
            textosPuestos += 1;
          }
        }
      }

      // Estaciones: disco azul donde llueve, punto blanco donde mide seco, aro vacío donde no hay lectura vigente.
      if (verDatos && capas.estaciones && !tormenta) {
        for (const s of [...estaciones].sort((a, b) => (b.mmh ?? 0) - (a.mmh ?? 0))) {
          const viva = mide(s);
          const llueve = viva && s.mmh >= 0.1;
          if (!llueve && dist > (viva ? 40 : 15)) continue;
          const p = enMapa(s.lat, s.lon, 0.04);
          if (p[2] < 0.1 || !dentro(p[0], p[1]) || tapado(aX(s.lon), terreno.altura(s.lat, s.lon) + 0.1, aZ(s.lat))) continue;
          if (!llueve && bloqueadas.some((o) => o.ficha && p[0] > o.x - 4 && p[0] < o.x + o.ancho + 4 && p[1] > o.y - 4 && p[1] < o.y + o.alto + 4)) continue;
          const grande = limitar(26 / dist, 0.75, 1.5);
          const r = (llueve ? 5 + Math.min(4, Math.log2(1 + s.mmh)) * 0.9 : 3) * grande;
          c.beginPath();
          c.arc(p[0], p[1], r, 0, VUELTA);
          c.lineWidth = 1.5;
          if (viva) {
            c.fillStyle = llueve ? AZUL : '#fff';
            c.fill();
            c.strokeStyle = llueve ? '#fff' : 'rgb(11 14 22 / .8)';
          } else {
            c.fillStyle = 'rgb(11 14 22 / .5)';
            c.fill();
            c.strokeStyle = '#b6b9c2';
          }
          c.stroke();
          toques.push({ tipo: 'estacion', id: s.id, lat: s.lat, lon: s.lon, x: p[0], y: p[1] });
          (llueve ? bloqueadas : evitar).push({ x: p[0] - r, y: p[1] - r, ancho: r * 2, alto: r * 2 });
          if (llueve && dist < 26) {
            const texto = `${s.mmh.toLocaleString(e.idioma === 'en' ? 'en-US' : 'es-CO', { maximumFractionDigits: 1 })} mm/h`;
            const w = medir(texto) + 12;
            candidatas.push({ id: `e${s.id}`, texto, x: p[0] - w / 2, y: p[1] + r + 4, ancho: w, alto: 20, color: '#bcd8ff', dato: true, otras: alrededor(p, r + 4, w) });
          }
        }
      }

      if (capas.nombres) {
        for (const l of LUGARES) {
          if (dist > l.hasta || dist < l.desde) continue;
          const y = terreno.altura(l.lat, l.lon);
          const p = camara.proyectar(aX(l.lon), y + 0.05, aZ(l.lat));
          if (p[2] < 0.4 || tapado(aX(l.lon), y + 0.18, aZ(l.lat))) continue;
          const w = medir(l.nombre) + 12;
          candidatas.push({ id: `l${l.nombre}`, texto: l.nombre, x: p[0] - w / 2, y: p[1] - 30, ancho: w, alto: 20, color: '#fff', pie: [p[0], p[1]], otras: [[p[0] - w / 2, p[1] - 44], [p[0] - w + 10, p[1] - 30], [p[0] - 10, p[1] - 30]] });
        }
        for (const l of paradas) {
          const y = terreno.altura(l.lat, l.lon);
          const p = camara.proyectar(l.x, y + 0.045, l.z);
          if (p[2] < 0.3 || tapado(l.x, y + 0.14, l.z)) continue;
          const texto = textos().metro(l.nombre, l.proximos);
          const w = medir(texto) + 22;
          candidatas.push({ id: `m${l.clave}`, texto, x: p[0] - w / 2, y: p[1] - 30, ancho: w, alto: 20, color: '#fff', dato: l.proximos.length > 0, borde: l.color, pie: [p[0], p[1]], otras: [[p[0] - w / 2, p[1] - 54]] });
        }
        for (const l of calles) {
          const y = terreno.altura(l.lat, l.lon);
          const p = camara.proyectar(l.x, y + 0.02, l.z);
          if (p[2] < 0.3 || tapado(l.x, y + 0.12, l.z)) continue;
          const w = medir(l.nombre) + 12;
          candidatas.push({ id: `v${l.nombre}`, texto: l.nombre, x: p[0] - w / 2, y: p[1] - 10, ancho: w, alto: 20, color: '#ffe9b0', otras: [[p[0] - w / 2, p[1] - 34], [p[0] - w / 2, p[1] + 8]] });
        }
      }

      const puestas = acomodar(candidatas, { libre, ocupadas: bloqueadas, evitar, previas }).slice(0, nivel.etiquetas + 8);
      previas = new Map(puestas.map((p) => [p.id, p.lugar]));
      const paso = quieto ? 1 : dt * 5;
      const actuales = new Map(puestas.map((p) => [p.id, p]));
      for (const id of visto.keys()) if (!actuales.has(id)) visto.delete(id);
      c.font = LETRA;
      c.textAlign = 'center';
      for (const p of puestas) {
        const o = Math.min(1, (visto.get(p.id) ?? 0) + paso);
        visto.set(p.id, o);
        c.globalAlpha = o;
        if (p.pie) {
          c.strokeStyle = 'rgb(255 255 255 / .7)';
          c.lineWidth = 1;
          c.beginPath(); c.moveTo(p.pie[0], p.pie[1]); c.lineTo(p.pie[0], p.y + p.alto); c.stroke();
        }
        pastilla(p.x, p.y, p.ancho, p.alto, FONDO);
        if (p.borde) { c.fillStyle = p.borde; c.beginPath(); c.arc(p.x + 8, p.y + p.alto / 2, 3, 0, VUELTA); c.fill(); }
        c.fillStyle = p.color;
        c.fillText(p.texto, p.x + (p.ancho + (p.borde ? 8 : 0)) / 2, p.y + p.alto / 2 + 0.5);
        c.globalAlpha = 1;
      }

      // Rayos inventados, solo en la tormenta simulada.
      if (tormenta && capas.rayos) {
        for (const r of tormenta) {
          const edad = t - r.t;
          const b = brillo(edad);
          if (quieto || edad > DURACION_RAYO_S || b <= 0) continue;
          const s = enMapa(r.lat, r.lon);
          const n = camara.proyectar(r.x, NUBE.base + 0.5, r.z);
          if (s[2] < 0.5) continue;
          const l = s[1] - n[1];
          c.save();
          c.shadowColor = '#a9b8ff';
          c.shadowBlur = 22;
          for (const { v, grosor } of r.ramas) {
            c.beginPath();
            v.forEach(([x, y], i) => c[i ? 'lineTo' : 'moveTo'](s[0] + x * l, s[1] + y * l));
            c.strokeStyle = `rgb(255 252 238 / ${b})`;
            c.lineWidth = grosor;
            c.stroke();
          }
          c.restore();
        }
      }

      // Mira del centro, solo al usar el teclado.
      if (mira) {
        const [x, y] = mira;
        for (const [color, w] of [['rgb(11 14 22 / .7)', 4], ['#fff', 2]]) {
          c.strokeStyle = color;
          c.lineWidth = w;
          c.beginPath();
          c.arc(x, y, 12, 0, VUELTA);
          c.moveTo(x - 18, y); c.lineTo(x - 7, y); c.moveTo(x + 7, y); c.lineTo(x + 18, y);
          c.moveTo(x, y - 18); c.lineTo(x, y - 7); c.moveTo(x, y + 7); c.lineTo(x, y + 18);
          c.stroke();
        }
      }
    },
    /** Qué hay bajo el dedo: ficha de astro, astro visible o estación. */
    buscar(x, y) {
      const ficha = toques.find((q) => q.caja && x > q.caja.x - 6 && x < q.caja.x + q.caja.ancho + 6 && y > q.caja.y - 6 && y < q.caja.y + q.caja.alto + 6);
      if (ficha) return ficha;
      const a = astrosEn.find((q) => Math.hypot(q.x - x, q.y - y) < RADIO_TOQUE + 8);
      if (a) return { tipo: 'cielo', ...a };
      let mejor = null;
      let menor = RADIO_TOQUE;
      for (const q of toques) if (q.tipo === 'estacion') { const d = Math.hypot(q.x - x, q.y - y); if (d < menor) [menor, mejor] = [d, q]; }
      return mejor;
    },
  };
}
