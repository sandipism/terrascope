const test = require('node:test'), assert = require('node:assert/strict');
const { load, profile, flood } = require('./helpers');
const TS = load();
const assess = change => TS.suitability.assess(profile(change));
const indicator = (a, use, factor, id) => a.uses[use].factors[factor].indicators.find(i => i.id === id);
const texts = a => a.warnings.map(w => w.text).join('\n');
const roads = (d, searched, complete = true) => ({ nearest: { d: 400, name: '' }, major: d == null ? null : { d, name: '' }, searchedM: 500, majorSearchedM: searched, majorComplete: complete });

/* 1. main roads */
test('no main road within 10 km scores low, not from the 500 m search radius', () => {
  const a = assess({ roads: roads(null, 10000) });
  assert.equal(indicator(a, 'industrial', 'access', 'majorRoad').score, 10);
  assert.match(indicator(a, 'industrial', 'access', 'majorRoad').text, /within 10 km/);
});
test('a missing main road never beats a real one, and a farther one never beats a nearer one', () => {
  const s = [600, 3000, 8000].map(d => assess({ roads: roads(d, 10000) }).uses.industrial.raw);
  const none = assess({ roads: roads(null, 10000) }).uses.industrial.raw;
  assert.ok(s[0] > s[1] && s[1] > s[2] && s[2] >= none, `${s} ${none}`);
});
test('when the wider main-road search failed the indicator is unknown and confidence drops', () => {
  const a = assess({ roads: roads(null, 500, false) });
  assert.equal(indicator(a, 'industrial', 'access', 'majorRoad'), undefined);
  assert.ok(a.uses.industrial.confidence < assess({ roads: roads(600, 500) }).uses.industrial.confidence);
});

/* 3. flood */
test('a stream far below the site does not hide a river at the same level', () => {
  const river = { d: 150, height: 1, name: '' };
  const alone = assess({ water: { river, stream: null, canal: null, searchedM: 1000 } });
  const both = assess({ water: { river, stream: { d: 140, height: 25, name: '' }, canal: null, searchedM: 1000 } });
  assert.equal(both.shared.flood.score, alone.shared.flood.score);
  assert.match(both.shared.flood.text, /^River/);
});
test('the channel cap applies whichever channel crosses the site', () => {
  const a = assess({ water: { river: { d: 40, height: 0, name: '' }, stream: { d: 0, height: 0.5, name: '' }, canal: null, searchedM: 1000 } });
  assert.ok(a.uses.residential.score <= 10);
});
test('missing flood data is warned about and cannot be "highly suitable"', () => {
  const a = assess({ water: null, floodMap: null });
  assert.equal(a.shared.flood, null);
  assert.match(texts(a), /flood hazard was not assessed/);
  Object.values(a.uses).forEach(u => assert.ok(u.score <= 79, `${u.id} ${u.score}`));
});
test('flood map only (rivers failed): assessed, with a warning', () => {
  const a = assess({ water: null });
  assert.ok(a.shared.flood.score <= 80);
  assert.match(texts(a), /regional flood map only/);
});
test('deeper modelled flooding never scores better', () => {
  const s = [0, 1, 2, 3, 4].map(c => assess({ floodMap: flood(c) }).uses.residential.score);
  s.slice(1).forEach((v, i) => assert.ok(v <= s[i], s.join()));
  assert.ok(s[4] <= 30);
});
test('inside a modelled flood is a critical warning, even with good access', () => {
  const a = assess({ floodMap: flood(2, 4) });
  assert.ok(a.warnings.some(w => w.level === 'critical' && /1-in-100-year river flood area \(0.5–1 m deep\)/.test(w.text)));
  assert.ok(a.uses.residential.score < 60, String(a.uses.residential.score));
});
test('"dry" on the flood map never raises the score of the river estimate', () => {
  const water = { river: { d: 40, height: 1, name: '' }, stream: null, canal: null, searchedM: 1000 };
  assert.equal(assess({ water }).shared.flood.score, assess({ water, floodMap: null }).shared.flood.score);
});

/* 4. substations */
const sub = d => ({ searchedM: 10000, count: 1, substation: { d, kv: 132, name: '' }, hvSubstation: { d, kv: 132, name: '' }, corridor: null, caution: null });
test('a distant substation changes nothing for housing', () => {
  const a = assess(), b = assess({ power: sub(6000) });
  assert.equal(b.uses.residential.raw, a.uses.residential.raw);
  assert.equal(b.uses.residential.confidence, a.uses.residential.confidence);
  assert.equal(indicator(b, 'residential', 'access', 'grid'), undefined);
});
test('no substation distance ever raises the housing score; very close lowers it', () => {
  for (const near of [400, 3000]) { // good and poor road access
    const r = { nearest: { d: near, name: '' }, major: null, searchedM: 3000, majorSearchedM: 10000, majorComplete: true };
    const none = assess({ roads: r }).uses.residential.raw;
    [50, 200, 400, 700, 9000].forEach(d => assert.ok(assess({ roads: r, power: sub(d) }).uses.residential.raw <= none, `${near} ${d}`));
  }
  assert.ok(assess({ power: sub(50) }).uses.residential.raw < assess().uses.residential.raw);
});
test('a nearby substation still helps industry', () => {
  assert.ok(assess({ power: sub(1000) }).uses.industrial.raw > assess().uses.industrial.raw);
});

/* 6. landslide map down */
test('the slope estimate is announced when the landslide map is down', () => {
  const a = assess({ landslide: null });
  assert.equal(a.shared.landslide.proxy, true);
  assert.ok(a.warnings.some(w => w.level === 'caution' && /Landslide map unavailable/.test(w.text)));
  assert.doesNotMatch(texts(assess()), /Landslide map unavailable/);
});
test('no hazard data at all: capped at 59 and nothing recommended', () => {
  const a = assess({ landslide: null, terrain: null, water: null, floodMap: null });
  Object.values(a.uses).forEach(u => assert.ok(u.score <= 59));
  assert.equal(a.recommendation.ids.length, 0);
});

test('model configuration is consistent', () => {
  const m = TS.suitabilityModel;
  Object.values(m.weights).forEach(w => assert.equal(Object.values(w).reduce((a, b) => a + b, 0), 100));
  assert.equal(m.curves.floodMapClass.length, TS.method.floodMap.classes.length);
  // "None found" is scored at the last radius, so the search must reach the end of the curve.
  assert.ok(TS.method.roads.majorRadii.at(-1) >= m.curves.majorRoad.at(-1)[0]);
});
