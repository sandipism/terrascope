/* TerraScope · OpenStreetMap from pre-built static files (see tools/build_osm_data.py).
   Same data as Overpass, but a handful of small cached files instead of a shared, rate-limited
   server. If the files are not published or cannot be read, callers fall back to Overpass.
   Data © OpenStreetMap contributors, available under the ODbL. */
(function (TS) {
  'use strict';

  const M_LAT = 110574, M_LON = 111320;
  /* method.js loads first, so the configured location is known before any lookup runs
     (several lookups start in parallel and must all agree on it). */
  let base = ((TS.method && TS.method.osmData && TS.method.osmData.base) || './data/osm/').replace(/\/?$/, '/');
  let manifestPromise = null;
  const tiles = new Map();
  let facilitiesPromise = null;

  const fallbacks = () => ((TS.method && TS.method.osmData && TS.method.osmData.fallbacks) || []).map(b => b.replace(/\/?$/, '/'));

  /* Reads one file from the main location or, if that refuses or fails, from the fallback copies.
     Only a 404 means "no such file": a 403 or 5xx says nothing about the data. */
  const getJson = async (path, { optional = false } = {}) => {
    let error;
    for (const root of [base, ...fallbacks()]) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      try {
        const res = await fetch(root + path, { cache: 'default', signal: controller.signal });
        if (res.status === 404 && optional) return null;
        if (!res.ok) throw new Error(`osm-local ${res.status}`);
        return await res.json();
      } catch (e) { error = e; } finally { clearTimeout(timer); }
    }
    throw error;
  };

  /* Keeps a promise in a cache, but forgets it if it fails, so one bad download is retried next time. */
  function keep(cache, key, load) {
    if (!cache.has(key)) {
      const p = load();
      cache.set(key, p);
      p.catch(() => { if (cache.get(key) === p) cache.delete(key); });
    }
    return cache.get(key);
  }

  /* Resolves with the manifest, or null when no data is published (then use Overpass). */
  function ready(dataBase) {
    if (dataBase && dataBase !== base) { base = dataBase.replace(/\/?$/, '/'); manifestPromise = null; tiles.clear(); facilitiesPromise = null; }
    if (!manifestPromise) manifestPromise = getJson('manifest.json', { optional: true }).catch(() => { manifestPromise = null; return null; });
    return manifestPromise;
  }

  function tile(ix, iy) {
    const key = `${ix}_${iy}`;
    return keep(tiles, key, () => getJson(`t/${key}.json`, { optional: true }).then(t => (t && t.ways) || []));
  }

  const dist = (lat0, lon0) => {
    const k = Math.cos(lat0 * Math.PI / 180) * M_LON;
    return (lat, lon) => Math.hypot((lon - lon0) * k, (lat - lat0) * M_LAT);
  };

  /* Shortest distance from the origin (0,0) to the polyline, in metres; pts are [x, y]. */
  function polylineDistance(pts) {
    let best = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i];
      if (i === pts.length - 1) { best = Math.min(best, Math.hypot(x1, y1)); break; }
      const [x2, y2] = pts[i + 1];
      const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy;
      const t = len2 ? Math.max(0, Math.min(1, -(x1 * dx + y1 * dy) / len2)) : 0;
      best = Math.min(best, Math.hypot(x1 + t * dx, y1 + t * dy));
    }
    return best;
  }

  /* rules: [{ test(tags) -> bool, radius }]. Returns Overpass-style way elements with geometry. */
  async function lines(lat, lon, rules, dataBase) {
    if (!rules.length || !(await ready(dataBase))) return null;
    const maxR = Math.max(...rules.map(r => r.radius));
    const dLat = maxR / M_LAT, dLon = maxR / (Math.cos(lat * Math.PI / 180) * M_LON);
    const T = 0.1;
    const jobs = [];
    for (let ix = Math.floor((lon - dLon) / T); ix <= Math.floor((lon + dLon) / T); ix++)
      for (let iy = Math.floor((lat - dLat) / T); iy <= Math.floor((lat + dLat) / T); iy++) jobs.push(tile(ix, iy));
    const k = Math.cos(lat * Math.PI / 180) * M_LON;
    const seen = new Set(), elements = [];
    (await Promise.all(jobs)).forEach(ways => ways.forEach(([id, tags, coords]) => {
      if (seen.has(id)) return;
      const rule = rules.find(r => r.test(tags));
      if (!rule) return;
      seen.add(id);
      const local = coords.map(([a, b]) => [(b - lon) * k, (a - lat) * M_LAT]);
      if (polylineDistance(local) > rule.radius) return;
      elements.push({ type: 'way', id, tags, geometry: coords.map(([a, b]) => ({ lat: a, lon: b })) });
    }));
    return elements;
  }

  /* rules: [{ test(tags) -> bool, radius }]. Returns Overpass-style node / way-with-center elements. */
  async function points(lat, lon, rules, dataBase) {
    if (!rules.length || !(await ready(dataBase))) return null;
    if (!facilitiesPromise) facilitiesPromise = getJson('facilities.json').catch(e => { facilitiesPromise = null; throw e; });
    const all = await facilitiesPromise;
    const d = dist(lat, lon);
    const out = [];
    all.forEach(([id, type, la, lo, tags]) => {
      const m = d(la, lo);
      if (!rules.some(r => m <= r.radius && r.test(tags))) return;
      out.push(type === 'n' ? { type: 'node', id, lat: la, lon: lo, tags } : { type: 'way', id, center: { lat: la, lon: lo }, tags });
    });
    return out;
  }

  const landTiles = new Map();
  const inRing = (ring, lat, lon) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [yi, xi] = ring[i], [yj, xj] = ring[j];
      if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };

  /* Tags of every land-use / protected / natural area that contains the point, smallest area first
     (the most specific). Returns null when this build has no land-use files (then use Overpass);
     an empty array means "nothing mapped here". */
  async function landUseAt(lat, lon, dataBase) {
    const meta = await ready(dataBase);
    if (!meta || !meta.landuse) return null;
    const key = `${Math.floor(lon / 0.1)}_${Math.floor(lat / 0.1)}`;
    const hits = [];
    (await keep(landTiles, key, () => getJson(`lu/${key}.json`, { optional: true }).then(t => (t && t.areas) || []))).forEach(([tags, area, polys]) => {
      if (polys.some(([outer, ...holes]) => inRing(outer, lat, lon) && !holes.some(h => inRing(h, lat, lon)))) hits.push({ tags, area });
    });
    return hits.sort((a, b) => a.area - b.area).map(h => h.tags);
  }

  /* Power ('pw') and planned-project ('fp') tiles inside a bounding box {s, w, n, e}. Resolves with a list of
     tile payloads, or null when this build has no such files (then use Overpass). */
  const layerCache = new Map();
  async function layer(kind, b, dataBase) {
    const meta = await ready(dataBase);
    if (!meta || !meta[kind === 'pw' ? 'power' : 'future']) return null;
    const T = 0.1, jobs = [];
    for (let ix = Math.floor(b.w / T); ix <= Math.floor(b.e / T); ix++)
      for (let iy = Math.floor(b.s / T); iy <= Math.floor(b.n / T); iy++) {
        if (jobs.length >= 80) break;
        const key = `${kind}/${ix}_${iy}`;
        jobs.push(keep(layerCache, key, () => getJson(`${key}.json`, { optional: true }).then(t => t || {})));
      }
    return Promise.all(jobs);
  }

  TS.sources = TS.sources || {};
  TS.sources.osmLocal = { ready, lines, points, landUseAt, polylineDistance, layer };
})(window.TerraScope = window.TerraScope || {});
