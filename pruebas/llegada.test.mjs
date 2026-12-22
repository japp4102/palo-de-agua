import test from 'node:test';
import assert from 'node:assert/strict';
import { llegada, modeloProximaHora, CONFIANZA } from '../docs/llegada.js';

const ahoraMs = Date.parse('2026-12-22T20:00:00Z'); // 15:00 en Colombia
const punto = { lat: 6.25, lon: -75.57 };
const est = (dKm, mmh, extra = {}) => ({ id: `e${dKm}`, lat: punto.lat + dKm / 111.195, lon: punto.lon, mmh, estado: 'vigente', ...extra });
const modelo = (mm) => ({ time: ['2026-12-22T15:15', '2026-12-22T15:30', '2026-12-22T15:45', '2026-12-22T16:00'], precipitation: [mm, mm, mm, mm] });
const ver = (estaciones, m = modelo(0)) => llegada({ punto, estaciones, modelo15: m, ahoraMs });

test('llueve cuando lo mide un pluviómetro a menos de 3 km', () => {
  const r = ver([est(1, 4)]);
  assert.equal(r.estado, 'llueve');
  assert.equal(r.base, 'medido');
});

test('cerca cuando llueve entre 3 y 15 km, sin minutos ni rumbo', () => {
  const r = ver([est(1, 0), est(10, 6)]);
  assert.equal(r.estado, 'cerca');
  assert.equal(r.confianza, CONFIANZA.cerca);
  assert.equal(r.rangoMin, null);
  assert.equal(r.rumbo, null);
});

test('nada con medición seca cerca; lluvia a más de 15 km no cuenta', () => {
  assert.equal(ver([est(1, 0), est(20, 9)]).estado, 'nada');
  const r = ver([est(1, 0)], modelo(0.5));
  assert.equal(r.motivo, 'seco_modelo_lluvia');
  assert.equal(r.confianza, CONFIANZA.nadaConModelo);
});

test('sin medición vigente cerca no dice nada: no se sabe', () => {
  assert.equal(ver([]).estado, 'no_se_sabe');
  assert.equal(ver([est(8, 0)]).estado, 'no_se_sabe');
  assert.equal(ver([est(1, 0, { estado: 'vieja' })]).estado, 'no_se_sabe');
  assert.equal(ver([est(1, null)]).estado, 'no_se_sabe');
  assert.equal(ver([est(1, 5, { hora: '2026-12-22T13:00:00-05:00' })]).estado, 'no_se_sabe', 'lectura de hace 2 horas');
  assert.equal(ver([], modelo(1)).base, 'modelo');
  assert.equal(llegada({ punto: null, estaciones: [est(1, 4)], ahoraMs }).estado, 'no_se_sabe');
  assert.equal(llegada().estado, 'no_se_sabe');
});

test('nubes y rayos no cambian la respuesta y nunca hay viene ni rango', () => {
  const extra = { punto, estaciones: [est(1, 0)], modelo15: modelo(2), ahoraMs };
  const con = llegada({ ...extra, rayos: { rayos: [[punto.lon, punto.lat, ahoraMs / 1000, 1]] }, nubes: { tMs: ahoraMs, cobertura: new Float32Array([1]) } });
  assert.deepEqual(con, llegada(extra));
  for (const r of [con, ver([est(1, 4)]), ver([est(9, 4)]), ver([])]) {
    assert.notEqual(r.estado, 'viene');
    assert.equal(r.rangoMin, null);
    assert.doesNotMatch(r.por, /alerta|radar|segur/i);
  }
});

test('modelo: suma la próxima hora y con datos incompletos devuelve null', () => {
  assert.equal(modeloProximaHora(modelo(0.25), ahoraMs), 1);
  assert.equal(modeloProximaHora({ time: ['2026-12-22T15:15'], precipitation: [1] }, ahoraMs), null);
  assert.equal(modeloProximaHora(null, ahoraMs), null);
});
