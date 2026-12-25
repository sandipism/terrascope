const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const { load, ROOT } = require('./helpers');
const LAT = 27.75, LON = 85.35, M_LAT = 110574;
const north = m => LAT + m / M_LAT;
const way = (id, tags, m) => [id, tags, [[north(m), LON - 0.002], [north(m), LON + 0.002]]];
const reply = (status, body) => ({ ok: status < 400, status, json: async () => JSON.parse(JSON.stringify(body)) });
const FAC = [[1, 'n', north(300), LON, { amenity: 'school', name: 'A' }]];

/* A pretend file host + Overpass. files: path → body. refuse(url) → status to answer with instead. */
function host({ files, refuse = () => 0, overpass = () => reply(504, {}) }) {
  const log = [];
  const fetch = async (url, opt = {}) => {
    log.push(url);
    if (/interpreter$/.test(url)) return overpass(decodeURIComponent(opt.body.slice(5)));
    const bad = refuse(url); if (bad) return reply(bad, {});
    const f = Object.keys(files).find(k => url.endsWith('/data/osm/' + k));
    return f ? reply(200, files[f]) : reply(404, {});
  };
  return { fetch, log };
}
const files = ways => ({ 'manifest.json': { built: '2026-01-01', landuse: true, power: true, future: true }, 'facilities.json': FAC, 't/853_277.json': { ways } });
const RIVER = way(10, { waterway: 'river' }, 200), TRACK = way(11, { highway: 'track' }, 100);
const context = TS => TS.sources.overpass.fetchContext(LAT, LON, TS.method, { endpoints: ['https://o.test/api/interpreter'] });

/* 1. main roads */
for (const [d, searched] of [[400, 500], [2000, 3000], [4500, 10000]]) {
  test(`a track nearby does not end the search for a main road ${d} m away`, async () => {
    const h = host({ files: files([RIVER, TRACK, way(12, { highway: 'secondary' }, d)]) });
    const o = await context(load({ fetch: h.fetch }));
    assert.equal(o.roads.filter(r => r.highway === 'secondary').length, 1);
    assert.equal(o.searched.majorRoads, searched);
    assert.equal(o.majorComplete, true);
  });
}
test('no main road at all: searched to 10 km, minor roads outside 500 m not pulled in', async () => {
  const h = host({ files: files([RIVER, TRACK, way(13, { highway: 'residential' }, 2500)]) });
  const o = await context(load({ fetch: h.fetch }));
  assert.equal(o.searched.majorRoads, 10000);
  assert.deepEqual(Array.from(o.roads, r => r.highway), ['track']);
});
test('Overpass: a failed wider main-road search keeps the roads and marks the distance unknown', async () => {
  const TS = load({ fetch: host({ files: {}, overpass: q => {
    const el = (id, tags, m) => ({ type: 'way', id, tags, geometry: way(id, tags, m)[2].map(([lat, lon]) => ({ lat, lon })) });
    if (/around:3000,[^)]*\)\["highway"~"\^\(motorway\|trunk\|primary\|secondary\|tertiary\|motorway_link/.test(q) && !/waterway/.test(q)) return reply(504, {});
    if (/waterway/.test(q)) return reply(200, { elements: [el(1, { highway: 'track' }, 100), el(2, { waterway: 'river' }, 200), el(3, { leisure: 'park' }, 300)] });
    return reply(200, { elements: [] });
  } }).fetch });
  TS.method.openSpace = null; TS.method.osmData.fallbacks = [];
  const o = await context(TS);
  assert.equal(o.roads.length, 1);
  assert.equal(o.waterways.length, 1);
  assert.equal(o.majorComplete, false);
});

/* 5. data hosting */
test('a file the CDN refuses is read from the fallback copy, without Overpass', async () => {
  const h = host({ files: files([RIVER, way(12, { highway: 'primary' }, 300)]), refuse: u => (/jsdelivr/.test(u) && /facilities/.test(u) ? 403 : 0) });
  const o = await context(load({ fetch: h.fetch }));
  assert.equal(o.facilities.school.length, 1);
  assert.ok(h.log.some(u => /raw\.githubusercontent.*facilities/.test(u)));
  assert.ok(!h.log.some(u => /interpreter/.test(u)));
});
test('losing the facilities keeps roads and rivers', async () => {
  const h = host({ files: files([RIVER, way(12, { highway: 'primary' }, 300)]), refuse: u => (/facilities/.test(u) ? 403 : 0) });
  const o = await context(load({ fetch: h.fetch }));
  assert.equal(o.facilities, null);
  assert.ok(o.facilitiesError);
  assert.equal(o.waterways.length, 1);
  assert.equal(o.roads.length, 1);
});
test('losing roads and rivers keeps the facilities', async () => {
  const h = host({ files: files([]), refuse: u => (/\/t\//.test(u) ? 503 : 0) });
  const o = await context(load({ fetch: h.fetch }));
  assert.equal(o.roads, null);
  assert.equal(o.facilities.school.length, 1);
});
test('a failed download is retried by the next analysis', async () => {
  let down = true;
  const h = host({ files: files([RIVER]), refuse: () => (down ? 503 : 0) });
  const TS = load({ fetch: h.fetch }), L = TS.sources.osmLocal, rule = [{ radius: 500, test: () => true }];
  assert.equal(await L.lines(LAT, LON, rule), null);
  down = false;
  assert.equal((await L.lines(LAT, LON, rule)).length, 1);
});

/* 3. flood map */
test('flood classes are read from the tile colours; clear means dry', () => {
  const TS = load(), C = TS.method.floodMap.classes, F = TS.sources.floodMap;
  C.forEach((c, i) => { if (c.rgb) assert.equal(F.classOf([...c.rgb, 255], C), i); });
  assert.equal(F.classOf([0, 0, 0, 0], C), 0);
  assert.equal(F.classOf(null, C), 0);
});
test('a parcel is flooded if any part of it is, even when the pin is dry', () => {
  const TS = load(), F = TS.sources.floodMap, C = TS.method.floodMap.classes, at = (x, y) => Array.from(TS.geo.fromLocal([LAT, LON], x, y));
  const wetEast = (la, lo) => (TS.geo.toLocal([LAT, LON], [la, lo]).x > 300 ? [...C[3].rgb, 255] : [0, 0, 0, 0]);
  const parcel = [at(-50, -50), at(400, -50), at(400, 50), at(-50, 50)];
  assert.equal(F.summarise(wetEast, F.sitePoints([LAT, LON], null), 120, C).site, 0);
  assert.equal(F.summarise(wetEast, F.sitePoints([LAT, LON], parcel), 120, C).site, 3);
});
test('flood tiles for the whole of Nepal are in the repository', () => {
  const T = load().sources.terrainTiles.tileCoords;
  [[27.64, 85.285], [26.6, 87.9], [28.9, 80.3], [27.8, 86.7], [29.9, 82.0]].forEach(([la, lo]) => {
    const t = T(la, lo, 10);
    assert.ok(fs.existsSync(path.join(ROOT, `data/flood/10/${Math.floor(t.x)}/${Math.floor(t.y)}.png`)), `${la},${lo}`);
  });
});

/* landslide maps: Durham first, METEOR rainfall only in its gaps */
test('rainfall landslide class: Durham where it has data, METEOR where it has none or fails', () => {
  const TS = load(), r = (classIndex, highestIndex) => ({ classIndex, highestIndex });
  const mix = (...a) => TS.providers.combineLandslide(...a, TS.method);
  let L = mix(r(1, 2), r(4, 4), r(2, 3));
  assert.deepEqual([L.rain, L.rainNearby, L.rainSource, L.quake, L.quakeNearby], [1, 2, 'Durham', 2, 3]);
  L = mix(r(-1, 3), r(0, 4), r(0, 0)); // flat plot, slope nearby
  assert.deepEqual([L.rain, L.rainNearby, L.rainSource], [0, 3, 'METEOR']);
  L = mix(null, r(1, 4), null);        // Durham could not be read
  assert.deepEqual([L.rain, L.rainNearby, L.rainSource, L.quake], [1, 4, 'METEOR', null]);
  assert.equal(mix(r(-1, -1), r(-1, -1), null), null);
});
test('stray pixels do not count as a nearby class, but larger or combined areas do', () => {
  const h = load().sources.landslide.highestClass;
  assert.equal(h([50, 20, 3, 2, 0], 100, 0.03), 3 - 1);
  assert.equal(h([50, 20, 3, 2, 1], 100, 0.03), 3);   // high + very high together reach 3%
  assert.equal(h([50, 20, 3, 0, 1], 100), 4);         // METEOR: any pixel counts
  assert.equal(h([0, 1, 0, 0, 0], 100, 0.03), 1);
  assert.equal(h([0, 0, 0, 0, 0], 100, 0.03), -1);
});

test('a named project mapped in pieces is listed once at its nearest piece; unnamed ones stay separate', () => {
  const { nearestOfEach } = load().providers;
  const it = (d, name, more) => ({ source: 'osm', mode: 'highway', status: 'construction', name, d, ...more });
  const out = nearestOfEach([it(200, ''), it(300, ''), it(2000, 'Expressway'), it(2010, 'expressway '), it(2500, 'Expressway', { status: 'proposed' }), it(3000, '', { ref: 'F1' }), it(3100, '', { ref: 'F1' })]);
  assert.deepEqual(Array.from(out, i => i.d), [200, 300, 2000, 2500, 3000]);
});
