/* TerraScope · OpenStreetMap features via the public Overpass API.
   Data © OpenStreetMap contributors, available under the ODbL.
   The public Overpass instance is shared and rate-limited: keep requests few
   and small, and point `endpoint` at your own instance for heavier use. */
(function (TS) {
  'use strict';

  /* Public Overpass instances, tried in order. A busy, failing or slow one is skipped. */
  const DEFAULT_ENDPOINTS = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    'https://overpass.private.coffee/api/interpreter'
  ];
  const DEFAULT_ENDPOINT = DEFAULT_ENDPOINTS[0];

  /* Parses filters like ["amenity"="hospital"] or ["leisure"~"^(park|pitch)$"] into a predicate on tags. */
  function compileFilter(filter) {
    const m = filter.match(/^\["([^"]+)"(=|~)"([^"]*)"\]$/);
    if (!m) throw new Error(`Unsupported Overpass filter: ${filter}`);
    const [, key, op, value] = m;
    if (op === '=') return tags => tags[key] === value;
    const re = new RegExp(value);
    return tags => tags[key] != null && re.test(tags[key]);
  }

  function facilityItems(method) {
    const out = [];
    Object.entries(method.facilities).forEach(([group, items]) => items.forEach(item => {
      out.push({ ...item, group, match: item.osm.map(compileFilter) });
    }));
    return out;
  }

  /* Builds small Overpass queries for the requested searches: one for lines and areas
     (roads, waterways, open spaces, with geometry) and one for facilities (points).
     Small queries with a short time budget are far more likely to be accepted by a busy server. */
  function buildQueries(lat, lon, { roadsR, majorR, waterR, openR, facilities }, method) {
    const at = r => `(around:${Math.round(r)},${lat.toFixed(6)},${lon.toFixed(6)})`;
    const head = '[out:json][timeout:18][maxsize:67108864];';
    const queries = [];
    const ways = [];
    if (roadsR) ways.push(`way${at(roadsR)}["highway"~"^(${method.roads.motorable.join('|')})$"];`);
    if (majorR) ways.push(`way${at(majorR)}["highway"~"^(${method.roads.major.join('|')})$"];`);
    if (waterR) {
      const kinds = [].concat(...method.waterways.kinds.map(k => k.osm));
      ways.push(`way${at(waterR)}["waterway"~"^(${kinds.join('|')})$"];`);
    }
    if (openR) method.openSpace.osm.forEach(f => ways.push(`way${at(openR)}${f};`));
    if (ways.length) queries.push(`${head}(${ways.join('')});out geom tags;`);
    if (facilities.length) {
      queries.push(`${head}(${mergeFilters(facilities).map(c => `nwr${at(c.radius)}${c.filter};`).join('')});out center tags;`);
    }
    return queries;
  }
  /* Merges facility filters that share a search radius and tag key into one clause,
     e.g. ["amenity"="police"] and ["amenity"~"^(clinic|doctors)$"] at 3 km become
     ["amenity"~"^(police|clinic|doctors)$"]. Fewer clauses = cheaper query. */
  function mergeFilters(facilities) {
    const groups = new Map();
    facilities.forEach(f => f.osm.forEach(filter => {
      const m = filter.match(/^\["([^"]+)"(=|~)"([^"]*)"\]$/);
      if (!m) return;
      const [, key, op, value] = m;
      const alts = op === '=' ? [value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')] : value.replace(/^\^\(/, '').replace(/\)\$$/, '').split('|');
      const k = `${Math.round(f.radius)}|${key}`;
      if (!groups.has(k)) groups.set(k, { radius: f.radius, key, alts: new Set() });
      alts.forEach(a => groups.get(k).alts.add(a));
    }));
    return [...groups.values()].map(g => {
      const alts = [...g.alts];
      return { radius: g.radius, filter: alts.length === 1 && /^[\w:-]+$/.test(alts[0]) ? `["${g.key}"="${alts[0]}"]` : `["${g.key}"~"^(${alts.join('|')})$"]` };
    });
  }

  // Kept for compatibility with earlier code and tests.
  const buildQuery = (lat, lon, opts, method) => buildQueries(lat, lon, opts, method).join('\n');

  class AttemptError extends Error {}

  /* Timing. A slow public server used to hold the whole analysis for up to 35 s per server and
     two rounds per query. Now the next server is started in parallel ("hedged") if the current
     one has not answered after HEDGE_MS, the first good answer wins and the others are
     cancelled, and every query stops at an overall budget. */
  const ATTEMPT_TIMEOUT_MS = 20000;
  const HEDGE_MS = 3500;
  const QUERY_BUDGET_MS = 40000;

  /* Answers are kept for a while, so analysing the same site again (or a nearby re-run with the
     same query) does not wait for the servers again. */
  const CACHE_MS = 15 * 60 * 1000;
  const cache = new Map();
  /* A second, longer-lived copy in localStorage survives reloads and new tabs. OSM roads, health posts
     and rivers change slowly, so a few hours old is fine for a screening. Failures to store (private
     mode, quota) are ignored. */
  const STORE_MS = 6 * 60 * 60 * 1000;
  const STORE_PREFIX = 'ts.ovp.';
  const STORE_MAX = 12;
  const hashKey = q => { let h = 2166136261; for (let i = 0; i < q.length; i++) { h ^= q.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36) + q.length.toString(36); };
  function stored(query) {
    try {
      const raw = localStorage.getItem(STORE_PREFIX + hashKey(query));
      if (!raw) return null;
      const hit = JSON.parse(raw);
      if (hit.q === query && Date.now() - hit.at < STORE_MS) return hit.value;
      localStorage.removeItem(STORE_PREFIX + hashKey(query));
    } catch (e) { /* storage unavailable or corrupt */ }
    return null;
  }
  function store(query, value) {
    try {
      const mine = Object.keys(localStorage).filter(k => k.startsWith(STORE_PREFIX));
      if (mine.length >= STORE_MAX) {
        mine.map(k => { try { return [k, JSON.parse(localStorage.getItem(k)).at]; } catch (e) { return [k, 0]; } })
          .sort((a, b) => a[1] - b[1]).slice(0, mine.length - STORE_MAX + 1).forEach(([k]) => localStorage.removeItem(k));
      }
      localStorage.setItem(STORE_PREFIX + hashKey(query), JSON.stringify({ q: query, at: Date.now(), value }));
    } catch (e) { /* quota or private mode: memory cache still works */ }
  }
  function cached(query) {
    const hit = cache.get(query);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
    if (hit) cache.delete(query);
    const old = stored(query);
    if (old) { cache.set(query, { at: Date.now(), value: old }); return old; }
    return null;
  }
  function remember(query, value) {
    cache.set(query, { at: Date.now(), value });
    if (cache.size > 40) cache.delete(cache.keys().next().value);
    store(query, value);
  }

  /* Servers that failed recently are tried last for a few minutes, so one outage
     doesn't slow down every query. */
  const recentFailures = new Map();
  const FAILURE_MEMORY_MS = 5 * 60 * 1000;
  function orderEndpoints(endpoints, offset = 0) {
    const now = Date.now();
    const ok = [], failed = [];
    endpoints.forEach(e => ((now - (recentFailures.get(e) || 0)) < FAILURE_MEMORY_MS ? failed : ok).push(e));
    // Spread parallel queries across servers: query n starts on the n-th healthy server.
    const k = ok.length ? offset % ok.length : 0;
    return ok.slice(k).concat(ok.slice(0, k), failed);
  }

  async function attempt(query, endpoint, timeoutMs, outer) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const cancel = () => controller.abort();
    if (outer) outer.addEventListener('abort', cancel);
    let response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: 'data=' + encodeURIComponent(query),
        signal: controller.signal
      });
      if (response.status === 429) throw new AttemptError('busy (too many requests)');
      if (!response.ok) throw new AttemptError(`error ${response.status}`);
      let json;
      try { json = await response.json(); } catch (e) {
        if (controller.signal.aborted) throw new AttemptError(outer && outer.aborted ? 'cancelled' : 'timed out');
        throw new AttemptError('returned an unreadable response');
      }
      if (json.remark && /runtime error|timed out|out of memory/i.test(json.remark)) throw new AttemptError('too busy to finish the query');
      return json;
    } catch (err) {
      if (err instanceof AttemptError) throw err;
      // Overpass error responses (busy, overloaded) often lack CORS headers, so the browser
      // reports them as a network failure. Treat as "server unavailable", not "you are offline".
      throw new AttemptError(err.name === 'AbortError' ? (outer && outer.aborted ? 'cancelled' : 'timed out') : 'unavailable or busy');
    } finally {
      clearTimeout(timer);
      if (outer) outer.removeEventListener('abort', cancel);
    }
  }

  const hostOf = endpoint => endpoint.replace(/^https?:\/\/([^/]+).*$/, '$1');

  /* One hedged round: starts the first server, adds the next one every HEDGE_MS (or at once when
     one fails), and resolves with the first success. Rejects with the list of failures. */
  function race(query, order, deadline, onStatus, failures) {
    return new Promise((resolve, reject) => {
      const stop = new AbortController();
      let next = 0, running = 0, done = false, hedgeTimer = null;
      const finish = () => { done = true; clearTimeout(hedgeTimer); stop.abort(); };
      const launch = () => {
        if (done || next >= order.length) return;
        const endpoint = order[next++];
        const left = deadline - Date.now();
        if (left < 1500) { if (!running) { finish(); reject(new Error('budget')); } return; }
        running++;
        attempt(query, endpoint, Math.min(ATTEMPT_TIMEOUT_MS, left), stop.signal).then(json => {
          if (done) return;
          recentFailures.delete(endpoint);
          finish();
          resolve({ json, endpoint });
        }, err => {
          running--;
          if (done) return;
          recentFailures.set(endpoint, Date.now());
          failures.push(`${hostOf(endpoint)}: ${err.message}`);
          if (onStatus) onStatus(`OpenStreetMap server ${hostOf(endpoint)} ${err.message}; trying another…`);
          if (next < order.length) { clearTimeout(hedgeTimer); launch(); schedule(); }
          else if (!running) { finish(); reject(new Error('all failed')); }
        });
      };
      const schedule = () => {
        clearTimeout(hedgeTimer);
        if (next < order.length) hedgeTimer = setTimeout(() => { launch(); schedule(); }, HEDGE_MS);
      };
      launch();
      schedule();
    });
  }

  /* Runs one query against the servers (hedged), with one quick retry if time allows. */
  async function runQuery(query, endpoints, onStatus, { offset = 0, budgetMs = QUERY_BUDGET_MS } = {}) {
    const hit = cached(query);
    if (hit) return hit;
    const deadline = Date.now() + budgetMs;
    const failures = [];
    for (let round = 0; round < 2; round++) {
      if (round) {
        if (deadline - Date.now() < 10000) break;
        if (onStatus) onStatus('All OpenStreetMap servers were busy; retrying…');
        await new Promise(r => setTimeout(r, 2000));
      }
      try {
        const result = await race(query, orderEndpoints(endpoints, offset), deadline, onStatus, failures);
        remember(query, result);
        return result;
      } catch (e) { /* next round */ }
    }
    const e = new Error(`All OpenStreetMap servers were busy or unavailable${failures.length ? ` (${failures.join('; ')})` : ''}. This is common at peak times; try again in a few minutes.`);
    e.userFacing = true;
    throw e;
  }

  /* Turns Overpass elements into { kind, tags, name, coords|coord } features. */
  function parse(json, method, items) {
    const motorable = new Set(method.roads.motorable);
    const waterKind = {};
    method.waterways.kinds.forEach(k => k.osm.forEach(v => { waterKind[v] = k.id; }));
    const roads = [], waterways = [], openSpaces = [], facilities = {};
    const openMatch = method.openSpace ? method.openSpace.osm.map(compileFilter) : [];
    items.forEach(i => { facilities[i.id] = []; });
    const seen = new Set();

    (json.elements || []).forEach(el => {
      const tags = el.tags || {};
      const key = `${el.type}/${el.id}`;
      if (el.type === 'way' && Array.isArray(el.geometry)) {
        const coords = el.geometry.filter(Boolean).map(p => [p.lat, p.lon]);
        if (coords.length < 2) return;
        if (tags.highway && motorable.has(tags.highway)) roads.push({ key, tags, name: tags.name || tags.ref || '', coords, highway: tags.highway });
        else if (tags.waterway && waterKind[tags.waterway]) waterways.push({ key, tags, name: tags.name || '', coords, kind: waterKind[tags.waterway] });
        else if (openMatch.some(fn => fn(tags))) {
          const closed = coords.length > 3 && coords[0][0] === coords[coords.length - 1][0] && coords[0][1] === coords[coords.length - 1][1];
          if (closed && !seen.has(key)) {
            seen.add(key);
            const ring = coords.slice(0, -1);
            const type = tags.leisure || tags.landuse || (tags.amenity === 'school' ? 'school' : 'open');
            openSpaces.push({ key, tags, name: tags.name || tags['name:en'] || '', ring, type, area: TS.geo.polygonMetrics(ring).area });
          }
        }
        if (!(el.center && items.some(item => item.match.some(fn => fn(tags))))) return;
      }
      const coord = el.type === 'node' ? [el.lat, el.lon] : el.center ? [el.center.lat, el.center.lon] : null;
      if (!coord || seen.has(key)) return;
      seen.add(key);
      items.forEach(item => {
        const name = tags['name:en'] && tags.name && tags['name:en'] !== tags.name ? `${tags['name:en']} (${tags.name})` : (tags['name:en'] || tags.name || '');
        if (item.match.some(fn => fn(tags))) facilities[item.id].push({ key, tags, name, coord });
      });
    });
    return { roads, waterways, openSpaces, facilities, osmTimestamp: json.osm3s && json.osm3s.timestamp_osm_base };
  }

  /**
   * Fetches roads, waterways and facilities around a point. Two independent branches run in
   * parallel (lines and areas; facility points). Each does a first search at the smaller radii and,
   * only for what it did not find, one wider search that starts as soon as ITS first answer arrives,
   * without waiting for the other branch.
   */
  async function fetchContext(lat, lon, method, { endpoint, endpoints, onPass, onStatus } = {}) {
    const items = facilityItems(method);
    const list = endpoints || (endpoint ? [endpoint].concat(DEFAULT_ENDPOINTS.filter(e => e !== endpoint)) : DEFAULT_ENDPOINTS);
    const used = new Set();
    let announced2 = false;
    const pass2 = () => { if (!announced2) { announced2 = true; if (onPass) onPass(2); } };
    // Each branch starts on a different server, so no server gets more than the couple of
    // simultaneous requests public instances allow per user.
    /* Reads the pre-built static OSM files when they are published; null means "use Overpass". */
    const localSource = TS.sources.osmLocal;
    let localMeta;
    async function viaLocal(kind, o) {
      if (!localSource || localSource.disabled) return null;
      try {
        localMeta = localMeta || await localSource.ready(method.osmData && method.osmData.base);
        if (!localMeta) return null;
        let elements;
        if (kind === 'lines') {
          const rules = [];
          if (o.majorR) { const ok = new Set(method.roads.major); rules.push({ radius: o.majorR, test: t => ok.has(t.highway) }); }
          if (o.roadsR) { const ok = new Set(method.roads.motorable); rules.push({ radius: o.roadsR, test: t => ok.has(t.highway) }); }
          if (o.waterR) { const ok = new Set([].concat(...method.waterways.kinds.map(k => k.osm))); rules.push({ radius: o.waterR, test: t => ok.has(t.waterway) }); }
          if (o.openR) { const fs = method.openSpace.osm.map(compileFilter); rules.push({ radius: o.openR, test: t => fs.some(fn => fn(t)) }); }
          elements = await localSource.lines(lat, lon, rules);
        } else {
          elements = await localSource.points(lat, lon, o.facilities.map(f => ({ radius: f.radius, test: t => f.match.some(fn => fn(t)) })));
        }
        if (!elements) return null;
        const ts = localMeta.osmTimestamp && !/^1970/.test(localMeta.osmTimestamp) ? localMeta.osmTimestamp : localMeta.built;
        return { json: { elements, osm3s: { timestamp_osm_base: ts } }, endpoint: 'https://terrascope-static-data/' };
      } catch (e) { return null; }
    }
    async function run(kind, o, offset, budgetMs = QUERY_BUDGET_MS) {
      const local = await viaLocal(kind, o);
      if (local) { used.add('static OSM extract'); return parse(local.json, method, items); }
      const query = buildQueries(lat, lon, o, method)[0];
      if (!query) return parse({ elements: [] }, method, items);
      const { json, endpoint: ep } = await runQuery(query, list, onStatus, { offset, budgetMs });
      used.add(hostOf(ep));
      return parse(json, method, items);
    }
    const none = { roadsR: 0, waterR: 0, openR: 0, facilities: [] };
    const hasOpen = !!method.openSpace;
    const minOpen = hasOpen ? method.openSpace.minAreaM2 : 0;

    async function linesBranch() {
      const first = await run('lines', { ...none, roadsR: method.roads.radii[0], waterR: method.waterways.radii[0], openR: hasOpen ? method.openSpace.radii[0] : 0 }, 0);
      first.openSpaces = first.openSpaces.filter(o => o.area >= minOpen);
      const searched = { roads: method.roads.radii[0], waterways: method.waterways.radii[0], openSpaces: hasOpen ? method.openSpace.radii[0] : 0 };
      const needRoads = !first.roads.length && method.roads.radii[1];
      const needWater = !first.waterways.length && method.waterways.radii[1];
      const needOpen = hasOpen && !first.openSpaces.length && method.openSpace.radii[1];
      if (needRoads || needWater || needOpen) {
        pass2();
        const second = await run('lines', {
          ...none, roadsR: needRoads ? method.roads.radii[1] : 0, waterR: needWater ? method.waterways.radii[1] : 0, openR: needOpen ? method.openSpace.radii[1] : 0
        }, 0, 25000);
        if (needRoads) { first.roads = second.roads; searched.roads = method.roads.radii[1]; }
        if (needWater) { first.waterways = second.waterways; searched.waterways = method.waterways.radii[1]; }
        if (needOpen) { first.openSpaces = second.openSpaces.filter(o => o.area >= minOpen); searched.openSpaces = method.openSpace.radii[1]; }
      }
      // Main roads: widen on their own until one is found. If a wider search fails, the distance is
      // unknown (majorComplete = false) and must not be scored from the short radius already searched.
      const isMajor = new Set(method.roads.major);
      const hasMajor = () => first.roads.some(r => isMajor.has(r.highway));
      searched.majorRoads = searched.roads;
      first.majorComplete = true;
      for (const r of method.roads.majorRadii || []) {
        if (hasMajor()) break;
        if (r <= searched.majorRoads) continue;
        pass2();
        try {
          first.roads = first.roads.concat((await run('lines', { ...none, majorR: r }, 0, 20000)).roads);
          searched.majorRoads = r;
        } catch (e) { first.majorComplete = false; break; }
      }
      return { first, searched };
    }

    async function facilitiesBranch() {
      const first = await run('points', { ...none, facilities: items.map(i => ({ ...i, radius: i.radii[0] })) }, 1);
      const searched = {};
      items.forEach(i => { searched[i.id] = i.radii[0]; });
      const needItems = items.filter(i => !first.facilities[i.id].length && i.radii[1]);
      if (needItems.length) {
        pass2();
        const second = await run('points', { ...none, facilities: needItems.map(i => ({ ...i, radius: i.radii[1] })) }, 1, 25000);
        needItems.forEach(i => { first.facilities[i.id] = second.facilities[i.id]; searched[i.id] = i.radii[1]; });
      }
      return { first, searched };
    }

    if (onPass) onPass(1);
    // One half can fail without losing the other: roads and rivers are still used when facilities fail.
    const [linesRes, facRes] = await Promise.allSettled([linesBranch(), facilitiesBranch()]);
    if (linesRes.status === 'rejected' && facRes.status === 'rejected') throw linesRes.reason;
    const lines = linesRes.value || null, fac = facRes.value || null;
    return {
      roads: lines && lines.first.roads, waterways: lines && lines.first.waterways, openSpaces: lines && lines.first.openSpaces,
      majorComplete: !!lines && lines.first.majorComplete,
      linesError: linesRes.reason || null, facilitiesError: facRes.reason || null,
      facilities: fac && fac.first.facilities, items, searched: { ...(lines && lines.searched), ...(fac && fac.searched) },
      osmTimestamp: (lines && lines.first.osmTimestamp) || (fac && fac.first.osmTimestamp),
      retrievedAt: new Date().toISOString(), servers: [...used]
    };
  }

  /* Land use and protected areas that contain the site point (OSM areas). Needs a server with
     an area database; overpass.private.coffee is tried first because it has one. An empty
     answer means "nothing mapped", not "no restriction". */
  async function fetchLandUse(lat, lon, { endpoints, onStatus } = {}) {
    let els = null;
    if (TS.sources.osmLocal) { try { els = await TS.sources.osmLocal.landUseAt(lat, lon); } catch (e) { els = null; } }
    if (!els) {
      const q = `[out:json][timeout:15];is_in(${lat.toFixed(6)},${lon.toFixed(6)})->.a;(`
        + 'area.a["landuse"];area.a["boundary"~"^(protected_area|national_park)$"];area.a["leisure"="nature_reserve"];'
        + 'area.a["natural"~"^(water|wetland|wood|glacier|scrub|grassland|bare_rock)$"];);out tags;';
      const list = endpoints || ['https://overpass.private.coffee/api/interpreter'].concat(DEFAULT_ENDPOINTS.filter(e => !/private\.coffee/.test(e)));
      const { json } = await runQuery(q, list, onStatus, { budgetMs: 25000 });
      els = (json.elements || []).map(e => e.tags || {});
    }
    const protectedArea = els.find(t => /^(protected_area|national_park)$/.test(t.boundary || '') || t.leisure === 'nature_reserve');
    const lu = els.find(t => t.landuse);
    const nat = els.find(t => t.natural);
    return {
      landuse: lu ? lu.landuse : null,
      natural: nat ? nat.natural : null,
      protectedArea: protectedArea ? {
        name: protectedArea['name:en'] || protectedArea.int_name || protectedArea.name || 'Protected area',
        kind: protectedArea.boundary || protectedArea.leisure, protectClass: protectedArea.protect_class || null
      } : null,
      mapped: els.length > 0
    };
  }

  TS.sources = TS.sources || {};
  TS.sources.overpass = { runQuery, fetchLandUse, mergeFilters, DEFAULT_ENDPOINT, DEFAULT_ENDPOINTS, fetchContext, buildQuery, buildQueries, parse, compileFilter, facilityItems };
})(window.TerraScope = window.TerraScope || {});
