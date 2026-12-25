/* The app in a real browser, with a stand-in data provider and no outside network.
   Needs: npm install && npx playwright install chromium */
const test = require('node:test'), assert = require('node:assert/strict'), http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const { profile, ROOT } = require('./helpers');
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };

let server, browser, base;
test.before(async () => {
  server = http.createServer((q, r) => {
    const f = path.join(ROOT, path.normalize(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'content-type': TYPE[path.extname(f)] || 'text/plain' }); r.end(e ? '' : d); });
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  base = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch();
});
test.after(async () => { await browser.close(); server.close(); });

async function open(t, delay = 0, query = '?lat=27.64&lon=85.285') {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  t.after(() => page.close());
  await page.route(u => !u.href.startsWith(base), r => r.abort());
  await page.route('**/js/data/public-provider.js*', r => r.fulfill({ contentType: 'text/javascript', body: `
    TerraScope.providers = { createPublicProvider: () => ({ steps: ['Loading'], screen: async q => {
      (window.asked = window.asked || []).push(q);
      await new Promise(ok => setTimeout(ok, ${delay}));
      return { profile: ${JSON.stringify(profile())}, categories: {}, context: null };
    } }) };` }));
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  await page.goto(base + query);
  return page;
}
const analyse = async p => { await p.click('.ts-analyze'); await p.waitForSelector('[data-state="ready"]'); };
const shown = p => p.textContent('.ts-panel-title p');
const stale = p => p.$eval('.ts-panel', e => e.classList.contains('is-stale'));
const drawParcel = async (p, pts) => { await p.click('[data-action="draw"]'); for (const [x, y] of pts) await p.mouse.click(x, y); await p.click('[data-action="finish-draw"]'); };
const SITE = /27\.64000° N, 85\.28500° E/;

test('after the pin moves, scores and report keep the analysed coordinates', async t => {
  const p = await open(t); await analyse(p);
  assert.equal(await stale(p), false);
  await p.mouse.click(300, 250);
  assert.equal(await stale(p), true);
  await p.click('[data-use="agricultural"]');
  assert.match(await shown(p), SITE);
  assert.equal(await stale(p), true);
  const [d] = await Promise.all([p.waitForEvent('download'), p.click('[data-action="report"]')]);
  assert.match(fs.readFileSync(await d.path(), 'utf8'), SITE);
});
test('a pin moved during the analysis does not relabel the result', async t => {
  const p = await open(t, 600);
  await p.click('.ts-analyze'); await p.mouse.click(300, 250);
  await p.waitForSelector('[data-state="ready"]');
  assert.match(await shown(p), SITE);
  assert.equal(await stale(p), true);
  await analyse(p); await p.waitForFunction(() => window.asked.length === 2 && !document.querySelector('.ts-panel').classList.contains('is-stale'));
  assert.doesNotMatch(await shown(p), SITE);
});
test('a parcel is dropped when the site moves out of it, and kept when it moves inside', async t => {
  const p = await open(t);
  await drawParcel(p, [[560, 320], [720, 320], [720, 480], [560, 480]]);
  await p.waitForTimeout(500);
  const box = await p.$eval('.ts-ts-parcel-pane path, .leaflet-ts-parcel-pane path', e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  await p.mouse.click(box.x + box.w * 0.25, box.y + box.h * 0.25); await analyse(p);
  assert.equal(await p.evaluate(() => window.asked[0].boundary.vertices.length), 4);
  await p.mouse.click(Math.max(20, box.x - 60), box.y + box.h / 2);
  assert.equal(await stale(p), true);
  await p.click('.ts-analyze'); await p.waitForFunction(() => window.asked.length === 2);
  assert.equal(await p.evaluate(() => window.asked[1].boundary), null);
});
test('the stored landslide maps give the published class at known places, with no outside network', async t => {
  const p = await open(t);
  const read = (lat, lon) => p.evaluate(async ([la, lo]) => {
    const maps = await TerraScope.sources.landslide.screen(la, lo, TerraScope.method.landslide);
    return maps.map(m => (m.status === 'ok' ? m.result.classIndex : m.status));
  }, [lat, lon]);
  // [Durham rainfall, METEOR rainfall, METEOR earthquake]: 0 very low … 4 very high, from the source rasters (index values in brackets)
  assert.deepEqual(await read(28.38, 82.65), [2, 4, 4]);   // Rolpa (0.251, 0.904, 0.818)
  assert.deepEqual(await read(27.704, 85.31), [1, 1, 0]);  // Kathmandu, New Road (0.203, 0.398, 0.258)
  assert.deepEqual(await read(27.95, 84.85), [2, 3, 2]);   // Dhading (0.291, 0.703, 0.582)
  assert.deepEqual(await read(26.0, 84.0), [-1, -1, -1]);   // India: no data
  const [durham, meteor] = await read(27.69, 85.302);  // Teku: flat, only METEOR has data
  assert.equal(durham, -1); assert.ok(meteor >= 0);
});

test('links with bad coordinates explain themselves instead of crashing; reversed ones are put right', async t => {
  await Promise.all(['?lat=abc&lon=85.3', '?lat=&lon=', '?lat=95&lon=85.3'].map(async q => {
    const p = await open(t, 0, q);
    assert.deepEqual(p.errors, [], q);
    assert.match(await p.textContent('.ts-toast'), /not valid/, q);
    assert.equal(await p.isDisabled('[data-action="analyze"]'), true, q);
    await p.mouse.click(300, 250); await analyse(p); // the app still works
  }));
  const p = await open(t, 0, '?lat=85.285&lon=27.64'); await analyse(p);
  assert.match(await shown(p), SITE);
});
test('opened sections and scroll position survive a change of use, and reset for a new analysis', async t => {
  const p = await open(t); await analyse(p);
  await p.click('.ts-more >> nth=0 >> summary');
  await p.$eval('.ts-panel-body', e => { e.scrollTop = 150; });
  await p.click('[data-use="agricultural"]');
  assert.deepEqual(await p.$$eval('.ts-more', x => x.map(e => e.open)), [true, false]);
  assert.equal(await p.$eval('.ts-panel-body', e => e.scrollTop), 150);
  await p.mouse.click(300, 250);
  await p.click('.ts-analyze'); await p.waitForFunction(() => window.asked.length === 2 && document.querySelector('[data-state="ready"]'));
  assert.deepEqual(await p.$$eval('.ts-more', x => x.map(e => e.open)), [false, false]);
});
test('a parcel with crossing lines cannot be finished until it is corrected', async t => {
  const p = await open(t);
  await drawParcel(p, [[560, 320], [720, 480], [720, 320], [560, 480]]); // bow tie
  assert.match(await p.textContent('.ts-toast'), /cross/);
  assert.equal(await p.isVisible('[data-action="finish-draw"]'), true);
  await p.click('[data-action="undo"]'); await p.click('[data-action="finish-draw"]');
  await p.waitForSelector('[data-action="finish-draw"]', { state: 'hidden' });
  await analyse(p);
  assert.equal(await p.evaluate(() => window.asked[0].boundary.vertices.length), 3);
});
