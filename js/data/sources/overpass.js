/* TerraScope · OpenStreetMap features via the public Overpass API.
   Data © OpenStreetMap contributors, available under the ODbL.
   The public Overpass instance is shared and rate-limited: keep requests few
   and small, and point `endpoint` at your own instance for heavier use. */
(function (TS) {
  'use strict';

  const DEFAULT_ENDPOINT = 'https://overpass-api.de/api/interpreter';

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

  /* Builds one Overpass query for the requested searches. */
  function buildQuery(lat, lon, { roadsR, waterR, openR, facilities }, method) {
    const at = r => `(around:${Math.round(r)},${lat.toFixed(6)},${lon.toFixed(6)})`;
    const lines = ['[out:json][timeout:45];'];
    if (roadsR) {
      lines.push(`(way${at(roadsR)}["highway"~"^(${method.roads.motorable.join('|')})$"];);`, 'out geom tags;');
    }
    if (waterR) {
      const kinds = [].concat(...method.waterways.kinds.map(k => k.osm));
      lines.push(`(way${at(waterR)}["waterway"~"^(${kinds.join('|')})$"];);`, 'out geom tags;');
    }
    if (openR) {
      lines.push(`(${method.openSpace.osm.map(f => `way${at(openR)}${f};`).join('')});`, 'out geom tags;');
    }
    if (facilities.length) {
      const parts = [];
      facilities.forEach(f => f.osm.forEach(filter => parts.push(`nwr${at(f.radius)}${filter};`)));
      lines.push(`(${parts.join('')});`, 'out center tags;');
    }
    return lines.join('\n');
  }

  async function runQuery(query, endpoint, signal) {
    let response;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: 'data=' + encodeURIComponent(query),
        signal
      });
    } catch (err) {
      if (err.name === 'AbortError') throw new Error('OpenStreetMap took too long to respond.');
      throw new Error('OpenStreetMap could not be reached. Check your internet connection.');
    }
    if (response.status === 429) throw new Error('The OpenStreetMap service is busy (too many requests). Try again in a minute.');
    if (response.status === 504) throw new Error('The OpenStreetMap service timed out. Try again shortly.');
    if (!response.ok) throw new Error(`The OpenStreetMap service returned an error (${response.status}).`);
    return response.json();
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
        if (item.match.some(fn => fn(tags))) facilities[item.id].push({ key, tags, name: tags.name || tags['name:en'] || '', coord });
      });
    });
    return { roads, waterways, openSpaces, facilities, osmTimestamp: json.osm3s && json.osm3s.timestamp_osm_base };
  }

  /**
   * Fetches roads, waterways and facilities around a point in up to two passes:
   * a first search at the smaller radii, then one wider search only for what was not found.
   */
  async function fetchContext(lat, lon, method, { endpoint = DEFAULT_ENDPOINT, onPass, timeoutMs = 60000 } = {}) {
    const items = facilityItems(method);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      if (onPass) onPass(1);
      const first = parse(await runQuery(buildQuery(lat, lon, {
        roadsR: method.roads.radii[0],
        waterR: method.waterways.radii[0],
        openR: method.openSpace ? method.openSpace.radii[0] : 0,
        facilities: items.map(i => ({ ...i, radius: i.radii[0] }))
      }, method), endpoint, controller.signal), method, items);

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
        const second = parse(await runQuery(buildQuery(lat, lon, {
          roadsR: needRoads ? method.roads.radii[1] : 0,
          waterR: needWater ? method.waterways.radii[1] : 0,
          openR: needOpen ? method.openSpace.radii[1] : 0,
          facilities: needItems.map(i => ({ ...i, radius: i.radii[1] }))
        }, method), endpoint, controller.signal), method, items);
        if (needRoads) { first.roads = second.roads; searched.roads = method.roads.radii[1]; }
        if (needWater) { first.waterways = second.waterways; searched.waterways = method.waterways.radii[1]; }
        if (needOpen) { first.openSpaces = second.openSpaces.filter(o => o.area >= minOpen); searched.openSpaces = method.openSpace.radii[1]; }
        needItems.forEach(i => { first.facilities[i.id] = second.facilities[i.id]; searched[i.id] = i.radii[1]; });
      }
      return { ...first, items, searched, retrievedAt: new Date().toISOString(), endpoint };
    } finally {
      clearTimeout(timer);
    }
  }

  TS.sources = TS.sources || {};
  TS.sources.overpass = { DEFAULT_ENDPOINT, fetchContext, buildQuery, parse, compileFilter, facilityItems };
})(window.TerraScope = window.TerraScope || {});
