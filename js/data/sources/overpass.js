/* TerraScope · OpenStreetMap features via the public Overpass API.
   Data © OpenStreetMap contributors, available under the ODbL.
   The public Overpass instance is shared and rate-limited: keep requests few
   and small, and point `endpoint` at your own instance for heavier use. */
(function (TS) {
  'use strict';

  /* Public Overpass instances, tried in order. A busy, failing or slow one is skipped. */
  const DEFAULT_ENDPOINTS = [
    'https://overpass-api.de/api/interpreter',
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    'https://overpass.private.coffee/api/interpreter'
  ];
  const DEFAULT_ENDPOINT = DEFAULT_ENDPOINTS[0];
  const ATTEMPT_TIMEOUT_MS = 35000;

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
  function buildQueries(lat, lon, { roadsR, waterR, openR, facilities }, method) {
    const at = r => `(around:${Math.round(r)},${lat.toFixed(6)},${lon.toFixed(6)})`;
    const head = '[out:json][timeout:25][maxsize:67108864];';
    const queries = [];
    const ways = [];
    if (roadsR) ways.push(`way${at(roadsR)}["highway"~"^(${method.roads.motorable.join('|')})$"];`);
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

  /* Servers that failed recently are tried last for a few minutes, so one outage
     doesn't slow down every query. */
  const recentFailures = new Map();
  const FAILURE_MEMORY_MS = 5 * 60 * 1000;
  function orderEndpoints(endpoints) {
    const now = Date.now();
    const ok = [], failed = [];
    endpoints.forEach(e => ((now - (recentFailures.get(e) || 0)) < FAILURE_MEMORY_MS ? failed : ok).push(e));
    return ok.concat(failed);
  }

  async function attempt(query, endpoint) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);
    let response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: 'data=' + encodeURIComponent(query),
        signal: controller.signal
      });
    } catch (err) {
      // Overpass error responses (busy, overloaded) often lack CORS headers, so the browser
      // reports them as a network failure. Treat as "server unavailable", not "you are offline".
      throw new AttemptError(err.name === 'AbortError' ? 'timed out' : 'unavailable or busy');
    } finally {
      clearTimeout(timer);
    }
    if (response.status === 429) throw new AttemptError('busy (too many requests)');
    if (!response.ok) throw new AttemptError(`error ${response.status}`);
    let json;
    try { json = await response.json(); } catch (e) { throw new AttemptError('returned an unreadable response'); }
    if (json.remark && /runtime error|timed out|out of memory/i.test(json.remark)) throw new AttemptError('too busy to finish the query');
    return json;
  }

  /* Runs one query, trying each endpoint in turn until one succeeds. */
  async function runQuery(query, endpoints, onStatus) {
    const failures = [];
    for (let round = 0; round < 2; round++) {
      if (round) {
        if (onStatus) onStatus('All OpenStreetMap servers were busy; retrying in a few seconds…');
        await new Promise(r => setTimeout(r, 5000));
      }
      for (const endpoint of orderEndpoints(endpoints)) {
        try {
          const json = await attempt(query, endpoint);
          recentFailures.delete(endpoint);
          return { json, endpoint };
        } catch (err) {
          recentFailures.set(endpoint, Date.now());
          const host = endpoint.replace(/^https?:\/\/([^/]+).*$/, '$1');
          failures.push(`${host}: ${err.message}`);
          if (onStatus) onStatus(`OpenStreetMap server ${host} ${err.message}; trying another…`);
        }
      }
    }
    const e = new Error(`All OpenStreetMap servers were busy or unavailable (${failures.join('; ')}). This is common at peak times; try again in a few minutes.`);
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
   * Fetches roads, waterways and facilities around a point in up to two passes:
   * a first search at the smaller radii, then one wider search only for what was not found.
   */
  async function fetchContext(lat, lon, method, { endpoint, endpoints, onPass, onStatus } = {}) {
    const items = facilityItems(method);
    const list = endpoints || (endpoint ? [endpoint].concat(DEFAULT_ENDPOINTS.filter(e => e !== endpoint)) : DEFAULT_ENDPOINTS);
    const used = new Set();
    async function run(queries) {
      // Sequential on purpose: public servers allow only a couple of parallel requests per user.
      const merged = { elements: [], osm3s: null };
      for (const q of queries) {
        const { json, endpoint: ep } = await runQuery(q, list, onStatus);
        used.add(ep.replace(/^https?:\/\/([^/]+).*$/, '$1'));
        merged.elements.push(...(json.elements || []));
        merged.osm3s = merged.osm3s || json.osm3s;
      }
      return merged;
    }
    {
      if (onPass) onPass(1);
      const first = parse(await run(buildQueries(lat, lon, {
        roadsR: method.roads.radii[0],
        waterR: method.waterways.radii[0],
        openR: method.openSpace ? method.openSpace.radii[0] : 0,
        facilities: items.map(i => ({ ...i, radius: i.radii[0] }))
      }, method)), method, items);

      const minOpen = method.openSpace ? method.openSpace.minAreaM2 : 0;
      first.openSpaces = first.openSpaces.filter(o => o.area >= minOpen);
      const searched = { roads: method.roads.radii[0], waterways: method.waterways.radii[0], openSpaces: method.openSpace ? method.openSpace.radii[0] : 0 };
      items.forEach(i => { searched[i.id] = i.radii[0]; });

      const needRoads = !first.roads.length && method.roads.radii[1];
      const needWater = !first.waterways.length && method.waterways.radii[1];
      const needItems = items.filter(i => !first.facilities[i.id].length && i.radii[1]);
      const needOpen = method.openSpace && !first.openSpaces.length && method.openSpace.radii[1];
      if (needRoads || needWater || needOpen || needItems.length) {
        if (onPass) onPass(2);
        const second = parse(await run(buildQueries(lat, lon, {
          roadsR: needRoads ? method.roads.radii[1] : 0,
          waterR: needWater ? method.waterways.radii[1] : 0,
          openR: needOpen ? method.openSpace.radii[1] : 0,
          facilities: needItems.map(i => ({ ...i, radius: i.radii[1] }))
        }, method)), method, items);
        if (needRoads) { first.roads = second.roads; searched.roads = method.roads.radii[1]; }
        if (needWater) { first.waterways = second.waterways; searched.waterways = method.waterways.radii[1]; }
        if (needOpen) { first.openSpaces = second.openSpaces.filter(o => o.area >= minOpen); searched.openSpaces = method.openSpace.radii[1]; }
        needItems.forEach(i => { first.facilities[i.id] = second.facilities[i.id]; searched[i.id] = i.radii[1]; });
      }
      return { ...first, items, searched, retrievedAt: new Date().toISOString(), servers: [...used] };
    }
  }

  /* Land use and protected areas that contain the site point (OSM areas). Needs a server with
     an area database; overpass.private.coffee is tried first because it has one. An empty
     answer means "nothing mapped", not "no restriction". */
  async function fetchLandUse(lat, lon, { endpoints, onStatus } = {}) {
    const q = `[out:json][timeout:20];is_in(${lat.toFixed(6)},${lon.toFixed(6)})->.a;(`
      + 'area.a["landuse"];area.a["boundary"~"^(protected_area|national_park)$"];area.a["leisure"="nature_reserve"];'
      + 'area.a["natural"~"^(water|wetland|wood|glacier|scrub|grassland|bare_rock)$"];);out tags;';
    const list = endpoints || ['https://overpass.private.coffee/api/interpreter'].concat(DEFAULT_ENDPOINTS.filter(e => !/private\.coffee/.test(e)));
    const { json } = await runQuery(q, list, onStatus);
    const els = (json.elements || []).map(e => e.tags || {});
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
  TS.sources.overpass = { fetchLandUse, mergeFilters, DEFAULT_ENDPOINT, DEFAULT_ENDPOINTS, fetchContext, buildQuery, buildQueries, parse, compileFilter, facilityItems };
})(window.TerraScope = window.TerraScope || {});
