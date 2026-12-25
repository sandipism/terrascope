/* Loads the browser scripts into a fresh context, in the order index.html lists them. */
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');

function load({ fetch } = {}) {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const files = [...html.matchAll(/<script src="\.\/(js\/(?!vendor|ui)[^"?]+)/g)].map(m => m[1]);
  const store = new Map();
  const ctx = vm.createContext({
    console, setTimeout, clearTimeout, AbortController, URL, URLSearchParams,
    fetch: fetch || (() => Promise.reject(new TypeError('no network in tests'))),
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) }
  });
  ctx.window = ctx;
  files.forEach(f => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f }));
  return ctx.TerraScope;
}

/* A safe, well-served, flat farmland site. Tests change only what they are about. */
function profile(change = {}) {
  const fac = d => ({ d, name: '', count2km: 5, searchedM: 8000 });
  return {
    site: { lat: 27.7, lon: 85.3 }, sources: {},
    terrain: { elevation: 1300, slopeMedian: 3, slopeP90: 5, relativeM: 0 },
    landslide: { rain: 0, quake: 0, rainNearby: 0, quakeNearby: 0, classes: ['Very low', 'Low', 'Medium', 'High', 'Very high'] },
    water: { river: null, stream: { d: 900, height: 25, name: '' }, canal: null, searchedM: 1000 },
    floodMap: flood(0, 0),
    roads: { nearest: { d: 400, name: '' }, major: { d: 600, name: '' }, searchedM: 500, majorSearchedM: 500, majorComplete: true },
    facilities: Object.fromEntries(['bus', 'school', 'hospital', 'health_facility', 'market', 'pharmacy', 'bank', 'fire'].map(k => [k, fac(2000)])),
    incidents: null, soil: {}, landuse: { landuse: 'farmland', natural: null, protectedArea: null, mapped: true },
    power: { searchedM: 10000, count: 0, substation: null, hvSubstation: null, corridor: null, caution: null },
    future: { searchedM: 5000, items: [] },
    ...change
  };
}
function flood(site, nearby = site) {
  return { site, nearby, nearbyM: 120, labels: ['none', 'under 0.5 m', '0.5–1 m', '1–2 m', 'over 2 m', 'permanent water'] };
}
module.exports = { load, profile, flood, ROOT };
