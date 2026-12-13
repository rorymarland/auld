import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'auld-routes-'));

const { stitch, simplify, parseOverpass, routesPayload, lineLength, _test } = await import('../src/sources/routes.js');
const { demoVehiclesLive } = await import('../src/sources/demo.js');

const P = (lon, lat) => [lon, lat];
// ~110 m per 0.001° of latitude here
const A = [P(-3.2, 55.94), P(-3.2, 55.941)];
const B = [P(-3.2, 55.941), P(-3.199, 55.942)];
const C = [P(-3.198, 55.943), P(-3.199, 55.942)]; // stored backwards

test('stitch: joins ways in order, flipping reversed ones', () => {
  const lines = stitch([A, B, C]);
  assert.equal(lines.length, 1);
  assert.deepEqual(lines[0][0], A[0]);
  assert.deepEqual(lines[0].at(-1), C[0]);
});

test('stitch: flips the first way when it was stored backwards', () => {
  const lines = stitch([A.slice().reverse(), B]);
  assert.equal(lines.length, 1);
  assert.deepEqual(lines[0][0], A[0]);
  assert.deepEqual(lines[0].at(-1), B.at(-1));
});

test('stitch: bridges small gaps, breaks on big ones, skips roundabouts', () => {
  const near = [P(-3.1989, 55.9421), P(-3.1979, 55.9431)]; // ~12 m from B's end
  const far = [P(-3.15, 55.95), P(-3.149, 55.951)];
  const roundabout = [P(-3.1, 55.9), P(-3.1001, 55.9001), P(-3.1, 55.9)];
  const lines = stitch([A, B, roundabout, near, far]);
  assert.equal(lines.length, 2);
  assert.deepEqual(lines[1], far);
});

test('simplify: drops near-collinear points, keeps corners', () => {
  const pts = [P(-3.2, 55.94), P(-3.2, 55.9405), P(-3.2, 55.941), P(-3.199, 55.941)];
  const s = simplify(pts, 3);
  assert.equal(s.length, 3);
  assert.deepEqual(s[1], P(-3.2, 55.941));
});

test('parseOverpass: services, modes, platforms ignored, short bits dropped', () => {
  const g = (pts) => pts.map(([lon, lat]) => ({ lon, lat }));
  const long = [P(-3.2, 55.94), P(-3.2, 55.945), P(-3.195, 55.947)];
  const doc = {
    elements: [
      { type: 'relation', id: 1, tags: { route: 'bus', ref: '23', name: 'Bus 23: Trinity => Morningside' }, members: [
        { type: 'way', role: '', geometry: g(long) },
        { type: 'way', role: 'platform', geometry: g([P(-3.3, 55.9), P(-3.31, 55.91)]) },
        { type: 'node', role: 'stop', lat: 55.94, lon: -3.2 },
      ] },
      { type: 'relation', id: 2, tags: { route: 'tram', ref: 'T50' }, members: [{ type: 'way', role: '', geometry: g(long) }] },
      { type: 'relation', id: 3, tags: { route: 'bus', ref: '99' }, members: [{ type: 'way', role: '', geometry: g([P(-3.2, 55.94), P(-3.2, 55.9401)]) }] },
    ],
  };
  const routes = parseOverpass(doc);
  assert.deepEqual(routes.map((r) => [r.service, r.mode]), [['23', 'bus'], ['T50', 'tram']]);
  assert.equal(routes[0].lines.length, 1);
  assert.ok(lineLength(routes[0].lines[0]) > 600);
  _test.setRoutes(routes);
  const payload = routesPayload();
  assert.deepEqual(Object.keys(payload.services).sort(), ['23', 'TRAM']);
});

test('demo: with real routes loaded, demo vehicles drive along them', () => {
  // a curving 6 km route
  const line = [];
  for (let i = 0; i <= 60; i++) line.push(P(-3.25 + i * 0.0015, 55.93 + Math.sin(i / 8) * 0.006));
  _test.setRoutes([{ id: 9, service: '23', mode: 'bus', lines: [line] }]);
  const vs = demoVehiclesLive(Date.now());
  assert.ok(vs.length >= 2);
  for (const v of vs) {
    // every vehicle sits on (very near) the route
    const near = line.some((p, i) => i && Math.abs(v.lon - p[0]) < 0.002 && Math.abs(v.lat - p[1]) < 0.01);
    assert.ok(near, `vehicle ${v.id} is off the route`);
    assert.equal(v.service, '23');
  }
});
