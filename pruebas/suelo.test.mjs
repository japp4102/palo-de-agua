// El suelo afinado alrededor de las vías (docs/escena/suelo.js): cose con la malla gruesa, no deja celdas sin reemplazo y nunca tapa la calzada.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { png } from './png.mjs';
import { EXAGERACION, RELIEVE, aX, aZ } from '../docs/escena/geo.js';
import { crearTerreno } from '../docs/escena/relieve.js';
import { leerCuadro, repartir } from '../docs/escena/vias3d.js';
import { LADO, FINOS, ENSANCHE, aMedia, afinar, tramosDe } from '../docs/escena/suelo.js';

const M = EXAGERACION / 1000; const url = (r) => new URL(`../docs/geo/${r}`, import.meta.url);
const img = png(readFileSync(url('relieve.png')));
const mapa = { ancho: img.ancho, alto: img.alto, datos: Float32Array.from({ length: img.ancho * img.alto }, (_, k) => aMedia(((img.rgba[k * img.canales] * 256 + img.rgba[k * img.canales + 1]) / 16000) * EXAGERACION)) };
const indice = JSON.parse(readFileSync(url('vias3d/indice.json'), 'utf8'));
const tiras = Object.keys(indice.cuadros).flatMap((c) => leerCuadro(new Uint8Array(readFileSync(url(`vias3d/${c}.bin`))), indice, c));
const terreno = crearTerreno(); terreno.poner(mapa);
const [PX, PZ] = [RELIEVE.ancho / (mapa.ancho - 1), RELIEVE.alto / (mapa.alto - 1)];
const cerca = new Map();
const cajas = tiras.map((t) => [Math.min(...t.map((q) => q.x)), Math.min(...t.map((q) => q.z)), Math.max(...t.map((q) => q.x)), Math.max(...t.map((q) => q.z))]);
const vecinas = (ci, cj) => {
  const [x0, z0] = [RELIEVE.x0 + ci * LADO * PX - 0.6, RELIEVE.z0 + cj * LADO * PZ - 0.6]; const [x1, z1] = [x0 + LADO * PX + 1.2, z0 + LADO * PZ + 1.2];
  return tiras.filter((_, i) => cajas[i][2] > x0 && cajas[i][0] < x1 && cajas[i][3] > z0 && cajas[i][1] < z1);
};
const largoDe = (t) => t.slice(1).reduce((s, q, i) => s + Math.hypot(q.x - t[i].x, q.z - t[i].z), 0);
const parcela = (s, ci, cj) => { const k = `${s} ${ci} ${cj}`; if (!cerca.has(k)) cerca.set(k, afinar(mapa, s, ci, cj, vecinas(ci, cj), indice.berma)); return cerca.get(k); };
const SITIOS = { 'Las Palmas': [6.2055, -75.5555], 'Las Palmas, puentes': [6.2025, -75.5443], piloto: [6.38, -75.59], 'hueco media': [6.27409, -75.62163], 'hueco liviana 1': [6.11131, -75.69096], 'hueco liviana 2': [6.44783, -75.74123], centro: [6.245, -75.575] };
const parcelasDe = ([lat, lon]) => { const [i, j] = [Math.floor((aX(lon) - RELIEVE.x0) / PX / LADO), Math.floor((aZ(lat) - RELIEVE.z0) / PZ / LADO)]; return [[i, j], [i + 1, j], [i, j + 1], [i - 1, j]]; };

test('media precisión: el mismo redondeo que guarda la textura R16F', () => {
  if (typeof Math.f16round === 'function') for (let v = 0.7; v < 7; v += 0.00137) assert.equal(aMedia(v), Math.f16round(v));
  assert.equal(aMedia(3.001), 3.001953125); assert.equal(aMedia(0), 0);
});

for (const s of [1, 2, 3]) {
  test(`salto ${s}: el borde cose y cada celda gruesa que sale tiene reemplazo`, () => {
    terreno.salto = s; let bordes = 0; let peor = 0;
    for (const sitio of Object.values(SITIOS)) for (const [ci, cj] of parcelasDe(sitio)) {
      const p = parcela(s, ci, cj); if (!p) continue;
      const V = p.vertices; const lados = new Map(); const area = new Map();
      const alto = (o) => (V[o * 7 + 2] < 0 ? terreno.enMalla(RELIEVE.x0 + V[o * 7] * RELIEVE.ancho, RELIEVE.z0 + V[o * 7 + 1] * RELIEVE.alto) : V[o * 7 + 2] + V[o * 7 + 3]);
      const px = (o) => [V[o * 7] * (mapa.ancho - 1), V[o * 7 + 1] * (mapa.alto - 1)];
      for (let t = 0; t < p.indices.length; t += 3) {
        const [a, b, c] = p.indices.subarray(t, t + 3); const [A, B, C] = [px(a), px(b), px(c)];
        const m = [(A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3]; const k = `${Math.floor(m[0] / s)},${Math.floor(m[1] / s)}`;
        const doble = (C[0] - A[0]) * (B[1] - A[1]) - (B[0] - A[0]) * (C[1] - A[1]); // mismo sentido de giro que la malla gruesa
        assert.ok(doble > 0, 'triángulo al revés'); area.set(k, (area.get(k) ?? 0) + doble / 2);
        for (const [u, v] of [[a, b], [b, c], [c, a]]) { const l = u < v ? `${u},${v}` : `${v},${u}`; lados.set(l, (lados.get(l) ?? 0) + 1); }
      }
      assert.equal(area.size, p.celdas.length, 'celda quitada sin reemplazo, o al revés');
      for (const [i, j] of p.celdas) assert.ok(Math.abs(area.get(`${i},${j}`) - (Math.min(mapa.ancho - 1, (i + 1) * s) - i * s) * (Math.min(mapa.alto - 1, (j + 1) * s) - j * s)) < 0.002, 'celda cubierta a medias');
      const [x0, x1, z0, z1] = [ci * LADO, (ci + 1) * LADO, cj * LADO, (cj + 1) * LADO];
      for (const [l, veces] of lados) {
        assert.ok(veces <= 2); if (veces === 2) continue;
        const [u, v] = l.split(',').map(Number); const [U, W] = [px(u), px(v)];
        const orilla = [x0, x1].some((x) => Math.abs(U[0] - x) + Math.abs(W[0] - x) < 1e-3) || [z0, z1].some((z) => Math.abs(U[1] - z) + Math.abs(W[1] - z) < 1e-3);
        if (orilla) { // ahí sigue otra parcela: tiene que dar la misma altura
          const [x, z] = [(U[0] + W[0]) / 2, (U[1] + W[1]) / 2]; const otra = parcela(s, x === x0 || Math.abs(x - x0) < 1e-3 ? ci - 1 : Math.abs(x - x1) < 1e-3 ? ci + 1 : ci, Math.abs(z - z0) < 1e-3 ? cj - 1 : Math.abs(z - z1) < 1e-3 ? cj + 1 : cj);
          for (const [o, Q] of [[u, U], [v, W]]) { const [X, Z] = [RELIEVE.x0 + Q[0] * PX, RELIEVE.z0 + Q[1] * PZ]; const d = Math.abs(alto(o) - (otra ? otra.en(X, Z) : terreno.enMalla(X, Z))) / M; peor = Math.max(peor, d); bordes += 1; }
          continue;
        }
        // Contra la malla gruesa: arista entera, sin puntos en la mitad, y a su altura.
        assert.ok(Math.abs(Math.hypot(U[0] - W[0], U[1] - W[1]) - s) < 1e-3 || Math.max(U[0], W[0]) > mapa.ancho - 1.01 || Math.max(U[1], W[1]) > mapa.alto - 1.01, `arista partida ${U} ${W}`);
        for (const [o, Q] of [[u, U], [v, W]]) { const d = Math.abs(alto(o) - terreno.enMalla(RELIEVE.x0 + Q[0] * PX, RELIEVE.z0 + Q[1] * PZ)) / M; peor = Math.max(peor, d); bordes += 1; }
      }
    }
    assert.ok(bordes > 500, `${bordes}`); assert.ok(peor < 0.05, `peor ${peor.toFixed(3)} m`);
  });

  test(`salto ${s}: el suelo queda siempre por debajo de la calzada`, () => {
    let n = 0; let mal = 0; let peor = -Infinity; let donde = '';
    for (const sitio of Object.values(SITIOS)) for (const [ci, cj] of parcelasDe(sitio)) {
      const p = parcela(s, ci, cj); if (!p) continue;
      const [x0, z0] = [RELIEVE.x0 + ci * LADO * PX, RELIEVE.z0 + cj * LADO * PZ];
      for (const t of vecinas(ci, cj)) for (const [q, p1] of repartir(t, 0.004).map((q, i, l) => [q, l[i - 1]])) {
        // En un túnel no hay calzada a la vista; tampoco en su último punto, que ya trae la bandera de lo que sigue.
        if (q.f & 4 || (p1?.f & 4 && q.s >= largoDe(t) - 1e-9)) continue; const clase = Math.min(5, q.f >> 5); const w = (q.w / 2) * (1 + ENSANCHE) + Math.max(0.7, indice.berma[clase]);
        for (let l = -w; l <= w; l += w / 4) {
          const x = q.x + (q.nx * l) / 1000; const z = q.z + (q.nz * l) / 1000; if (x < x0 || z < z0 || x > x0 + LADO * PX || z > z0 + LADO * PZ) continue;
          const d = p.en(x, z) / M - (q.y + (6 - clase) * 0.04 + (l < 0 ? q.izq : q.der) * Math.abs(l)); n += 1; if (d > -0.1) { mal += 1; } if (d > peor) { peor = d; donde = `${x} ${z}`; }
        }
      }
    }
    assert.ok(n > 50000); assert.ok(mal === 0, `${mal} de ${n}, peor ${peor.toFixed(2)} m en ${donde}`);
  });
}

test('las tres calidades tienen los mismos puentes, y una hondonada de montaña no va en relleno', () => {
  let bajos = 0;
  for (const t of vecinas(...parcelasDe(SITIOS['Las Palmas'])[0])) for (const r of tramosDe(t, mapa)) { assert.ok(r.s1 > r.s0); if (r.modo === 2) bajos += r.s1 - r.s0; }
  assert.ok(bajos > 0.5, `${bajos} km`);
});
