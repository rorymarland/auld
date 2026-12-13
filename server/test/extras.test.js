import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'auld-extras-'));
process.env.SMTP2GO_API_KEY = 'api-TESTKEY';
process.env.SMTP2GO_SENDER = 'Auld <auld@example.com>';
process.env.SMTP2GO_TO = 'me@example.com, partner@example.com';
process.env.PLACES_ENABLED = 'false';

const { nearby, shorten, _test: places } = await import('../src/sources/places.js');
const { terrainAllowed } = await import('../src/sources/tiles.js');
const { notify, channels, emailHtml } = await import('../src/notify.js');
const { saveSettings, getSettings } = await import('../src/db.js');

const realFetch = globalThis.fetch;
let calls = [];
beforeEach(() => {
  calls = [];
  globalThis.fetch = realFetch;
});

test('places: nearest unseen place with a summary', async () => {
  places.setIndex([
    { id: 1, title: 'St Giles’ Cathedral', lat: 55.9495, lon: -3.1908 },
    { id: 2, title: 'Edinburgh City Chambers', lat: 55.9502, lon: -3.1905 },
    { id: 3, title: 'Far Away Hall', lat: 55.99, lon: -3.3 },
  ]);
  places.clear();
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    const id = Number(new URL(url).searchParams.get('pageids'));
    return new Response(JSON.stringify({ query: { pages: [{ pageid: id, title: 'x', extract: `Place ${id} (built 1120) is a historic church on the Royal Mile. It is very old indeed. More text follows here.`, description: 'church', thumbnail: { source: 'https://upload.wikimedia.org/x.jpg' } }] } }));
  };
  const here = { lat: 55.9494, lon: -3.1909 };
  const a = await nearby({ ...here });
  assert.equal(a.id, 1);
  assert.match(a.text, /^Place 1 is a historic church/); // brackets trimmed
  assert.equal(a.url, 'https://en.wikipedia.org/?curid=1');
  const b = await nearby({ ...here, exclude: ['1'] });
  assert.equal(b.id, 2);
  assert.equal(await nearby({ ...here, exclude: ['1', '2'] }), null);
  // cached: no new request for one we've already summarised
  const before = calls.length;
  await nearby({ ...here });
  assert.equal(calls.length, before);
});

test('places: shorten keeps whole sentences', () => {
  const t = 'One sentence here. '.repeat(30);
  const s = shorten(t, 100);
  assert.ok(s.length <= 100 && s.endsWith('.'));
});

test('terrain: only the Lothians at street zooms', () => {
  // z14 tile over Edinburgh city centre
  const n = 2 ** 14;
  const x = Math.floor(((-3.19 + 180) / 360) * n);
  const latR = (55.95 * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2) * n);
  assert.ok(terrainAllowed(14, x, y));
  assert.ok(!terrainAllowed(14, 0, 0));
  assert.ok(terrainAllowed(5, 15, 9));
  assert.ok(!terrainAllowed(15, x * 2, y * 2));
  assert.ok(!terrainAllowed(14, 1.5, 2));
});

test('email: SMTP2GO request shape, key in header', async () => {
  assert.equal(channels().email, true);
  globalThis.fetch = async (url, opts) => {
    calls.push({ url: String(url), opts });
    if (String(url).includes('smtp2go')) return new Response(JSON.stringify({ data: { succeeded: 2, failed: 0 } }));
    return new Response('ok');
  };
  const r = await notify({ title: 'Your Edinburgh week', message: 'Picks:\n• A gig <loud>\n• A talk', speak: false });
  assert.equal(r.email, 'sent');
  const call = calls.find((c) => c.url.includes('smtp2go'));
  assert.equal(call.url, 'https://api.smtp2go.com/v3/email/send');
  assert.equal(call.opts.headers['X-Smtp2go-Api-Key'], 'api-TESTKEY');
  const body = JSON.parse(call.opts.body);
  assert.deepEqual(body.to, ['me@example.com', 'partner@example.com']);
  assert.equal(body.sender, 'Auld <auld@example.com>');
  assert.equal(body.subject, 'Your Edinburgh week');
  assert.ok(!JSON.stringify(body).includes('api-TESTKEY'));
  assert.match(body.html_body, /<li>A gig &lt;loud&gt;<\/li>/);
});

test('email: reports SMTP2GO failures', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ data: { succeeded: 0, failed: 1, failures: ['sender not verified'] } }), { status: 400 });
  const r = await notify({ title: 't', message: 'm', speak: false });
  assert.match(r.email, /sender not verified/);
});

test('email html escapes', () => {
  assert.ok(!emailHtml('<b>', 'x', null).includes('<b>'));
});

test('settings: live choices, lighting and music are sanitised', () => {
  saveSettings({ live: { trails: false, radar: true, colourMode: 'speed', junk: 1, stops: 'yes' }, skyLight: 'notwilight', music: { style: 'nightbus', volume: 4 } });
  const s = getSettings();
  assert.equal(s.live.trails, false);
  assert.equal(s.live.radar, true);
  assert.equal(s.live.colourMode, 'speed');
  assert.equal(s.live.stops, true);
  assert.equal(s.live.junk, undefined);
  assert.equal(s.skyLight, 'notwilight');
  assert.deepEqual(s.music, { style: 'nightbus', volume: 1 });
  saveSettings({ skyLight: 'disco', music: { style: 'polka' } });
  assert.equal(getSettings().skyLight, 'sun');
  assert.equal(getSettings().music.style, 'drift');
});
