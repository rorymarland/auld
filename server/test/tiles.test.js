import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'auld-tiles-'));
process.env.DATA_DIR = dir;
process.env.LOCAL_TILES = 'false';

const { serveTiles, tilesState, TILE_FILE } = await import('../src/sources/tiles.js');

// minimal Hono-like context
const ctx = (method, range) => ({
  req: { method, header: (h) => (h.toLowerCase() === 'range' ? range : undefined) },
  json: (body, status) => new Response(JSON.stringify(body), { status }),
});

test('tiles: 404 until the archive exists', async () => {
  const res = serveTiles(ctx('GET'));
  assert.equal(res.status, 404);
  assert.equal(tilesState().ready, false);
});

test('tiles: serves byte ranges', async () => {
  mkdirSync(join(dir, 'tiles'), { recursive: true });
  const body = Buffer.alloc(4096, 0);
  body.write('PMTiles', 0);
  body.write('END', 4093);
  writeFileSync(TILE_FILE(), body);

  const head = serveTiles(ctx('HEAD'));
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-length'), '4096');
  assert.equal(head.headers.get('accept-ranges'), 'bytes');

  const first = serveTiles(ctx('GET', 'bytes=0-6'));
  assert.equal(first.status, 206);
  assert.equal(first.headers.get('content-range'), 'bytes 0-6/4096');
  assert.equal(Buffer.from(await first.arrayBuffer()).toString(), 'PMTiles');

  const suffix = serveTiles(ctx('GET', 'bytes=-3'));
  assert.equal(Buffer.from(await suffix.arrayBuffer()).toString(), 'END');

  const open = serveTiles(ctx('GET', 'bytes=4090-'));
  assert.equal(open.headers.get('content-range'), 'bytes 4090-4095/4096');

  assert.equal(serveTiles(ctx('GET', 'bytes=9000-9999')).status, 416);
  assert.equal(serveTiles(ctx('GET', 'nonsense')).status, 416);
  assert.equal(tilesState().ready, true);
});

test('tiles: the map area takes in every route', async () => {
  const { wantedBbox } = await import('../src/sources/tiles.js');
  const { _test } = await import('../src/sources/routes.js');
  _test.setRoutes([{ service: 'X7', mode: 'bus', lines: [[[-3.2, 55.95], [-2.52, 55.998]]] }, { service: '72', mode: 'bus', lines: [[[-3.705, 55.83], [-3.4, 55.9]]] }]);
  const [w, s, e, n] = wantedBbox();
  assert.ok(w <= -3.73 && e >= -2.49 && s <= 55.8 && n >= 56.06);
  _test.setRoutes([{ service: 'far', mode: 'bus', lines: [[[-6, 50], [0, 60]]] }]);
  assert.deepEqual(wantedBbox(), [-4.2, 55.55, -2.1, 56.35]);
});
