/* TerraScope · transmission lines and planned / under-construction projects.
   Existing power lines and substations: OpenStreetMap power=*. Planned and under-construction
   roads, railways, power lines, airports and building sites: OpenStreetMap lifecycle tags
   (highway=construction, railway=proposed, ...). Both come from the pre-built tiles when they are
   published (pw/ and fp/, see tools/build_osm_data.py) and from Overpass otherwise.
   A small hand-kept register (data/projects.json) covers major projects OSM does not map.
   Data © OpenStreetMap contributors (ODbL). */
(function (TS) {
  'use strict';
  const M_LAT = 110574, M_LON = 111320;

  const boundsAround = (lat, lon, r) => ({ s: lat - r / M_LAT, n: lat + r / M_LAT, w: lon - r / (Math.cos(lat * Math.PI / 180) * M_LON), e: lon + r / (Math.cos(lat * Math.PI / 180) * M_LON) });
  const coordsOf = geom => geom.map(g => [g.lat, g.lon]);
  const centre = pts => { const la = pts.map(p => p[0]), lo = pts.map(p => p[1]); return [(Math.min(...la) + Math.max(...la)) / 2, (Math.min(...lo) + Math.max(...lo)) / 2]; };

  /* "132000", "132000;33000", "66" -> highest voltage in kV, or null. */
  function kvOf(v) {
    if (!v) return null;
    const list = String(v).split(/[;,]/).map(x => parseFloat(x)).filter(Number.isFinite).map(x => (x >= 1000 ? x / 1000 : x));
    return list.length ? Math.max(...list) : null;
  }

  /* Raw records from either source -> { lines, points }.  Raw: { ways: [{id, tags, coords}], nodes: [{id, coord, tags}] } */
  function normalisePower(raw) {
    const lines = [], points = [];
    raw.ways.forEach(w => {
      const t = w.tags || {};
      if (t.power === 'substation' || t.power === 'plant') { points.push({ id: w.id, coord: centre(w.coords), kind: t.power, name: t['name:en'] || t.name || '', kv: kvOf(t.voltage), source: t['plant:source'] || '', output: t['plant:output:electricity'] || '' }); return; }
      lines.push({ id: w.id, coords: w.coords, kind: t.power, kv: kvOf(t.voltage), name: t['name:en'] || t.name || '', operator: t.operator || '', circuits: t.circuits || '', underground: /underground|underwater/.test(t.location || '') });
    });
    raw.nodes.forEach(n => { const t = n.tags || {}; points.push({ id: n.id, coord: n.coord, kind: t.power, name: t['name:en'] || t.name || '', kv: kvOf(t.voltage), source: t['plant:source'] || '', output: t['plant:output:electricity'] || '' }); });
    return { lines, points };
  }

  const MODE = { highway: 'road', railway: 'rail', power: 'power', aeroway: 'aeroway' };
  function lifecycle(t) {
    for (const key of Object.keys(MODE)) if (t[key] === 'construction' || t[key] === 'proposed') return { status: t[key], mode: MODE[key], what: t[t[key]] || '' };
    if (t.landuse === 'construction') return { status: 'construction', mode: 'area', what: t.construction || '' };
    return null;
  }
  function normaliseFuture(raw) {
    const out = [];
    raw.ways.forEach(w => {
      const lc = lifecycle(w.tags || {});
      if (!lc) return;
      const t = w.tags;
      const closed = w.coords.length > 3 && w.coords[0][0] === w.coords[w.coords.length - 1][0] && w.coords[0][1] === w.coords[w.coords.length - 1][1];
      out.push({ id: w.id, ...lc, name: t['name:en'] || t.name || '', ref: t.ref || '', opening: t.opening_date || t.start_date || '', kv: kvOf(t.voltage), operator: t.operator || '',
        area: lc.mode === 'area' && closed, coords: w.coords });
    });
    return out;
  }

  const fromTiles = (tiles, keys) => {
    const seen = new Set(), ways = [], nodes = [];
    tiles.forEach(t => {
      keys.forEach(k => (t[k] || []).forEach(rec => {
        if (k === 'points') { if (!seen.has('n' + rec[0])) { seen.add('n' + rec[0]); nodes.push({ id: rec[0], coord: [rec[1], rec[2]], tags: rec[3] }); } return; }
        if (seen.has('w' + rec[0])) return;
        seen.add('w' + rec[0]); ways.push({ id: rec[0], tags: rec[1], coords: rec[2] });
      }));
    });
    return { ways, nodes };
  };
  const fromOverpass = els => ({
    ways: els.filter(e => e.type === 'way' && e.geometry).map(e => ({ id: e.id, tags: e.tags || {}, coords: coordsOf(e.geometry) })),
    nodes: els.filter(e => e.type === 'node').map(e => ({ id: e.id, coord: [e.lat, e.lon], tags: e.tags || {} }))
  });

  const bb = b => `(${b.s.toFixed(5)},${b.w.toFixed(5)},${b.n.toFixed(5)},${b.e.toFixed(5)})`;
  function overpassQuery(layer, b, method) {
    const head = '[out:json][timeout:25][maxsize:67108864];';
    if (layer === 'power') {
      const pw = method.power;
      return `${head}(way["power"~"^(${pw.lineKinds.join('|')})$"]${bb(b)};node["power"~"^(${pw.pointKinds.join('|')})$"]${bb(b)};way["power"~"^(${pw.pointKinds.join('|')})$"]${bb(b)};);out geom tags;`;
    }
    return `${head}(${method.future.osm.map(f => `way${f}${bb(b)};`).join('')});out geom tags;`;
  }

  const memo = new Map();
  /* Loads one layer ('power' | 'future') inside a bounding box. Never throws for "no data": returns empty results. */
  async function load(layer, b, { method = TS.method, onStatus } = {}) {
    const key = `${layer}|${[b.s, b.w, b.n, b.e].map(x => x.toFixed(3)).join(',')}`;
    if (memo.has(key)) return memo.get(key);
    const p = (async () => {
      let raw = null, via = 'tiles';
      if (TS.sources.osmLocal) {
        try {
          const tiles = await TS.sources.osmLocal.layer(layer === 'power' ? 'pw' : 'fp', b);
          if (tiles) raw = fromTiles(tiles, layer === 'power' ? ['lines', 'points'] : ['lines', 'areas']);
        } catch (e) { raw = null; }
      }
      if (!raw) {
        via = 'overpass';
        const { json, endpoint } = await TS.sources.overpass.runQuery(overpassQuery(layer, b, method), TS.sources.overpass.DEFAULT_ENDPOINTS, onStatus, { budgetMs: 30000 });
        raw = fromOverpass(json.elements || []);
        via = `overpass (${endpoint.replace(/^https?:\/\/([^/]+).*$/, '$1')})`;
      }
      return { via, ...(layer === 'power' ? normalisePower(raw) : { features: normaliseFuture(raw) }) };
    })();
    memo.set(key, p);
    p.catch(() => memo.delete(key));
    if (memo.size > 30) memo.delete(memo.keys().next().value);
    return p;
  }

  let registerPromise = null;
  function register(method = TS.method) {
    if (!registerPromise) registerPromise = fetch(method.future.registerUrl, { cache: 'default' }).then(r => (r.ok ? r.json() : { projects: [] })).catch(() => ({ projects: [] }));
    return registerPromise;
  }

  TS.sources = TS.sources || {};
  TS.sources.infrastructure = { load, register, boundsAround, kvOf, lifecycle, normalisePower, normaliseFuture, overpassQuery };
})(window.TerraScope = window.TerraScope || {});
