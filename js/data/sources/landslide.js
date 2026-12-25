/* TerraScope · landslide susceptibility from classed, coloured XYZ tiles.
   Works for any map published as coloured tiles. The METEOR maps are read from data/landslide.
   - Class: the tile colour at the site, matched to the map's legend colours (publisher's classes).
   - Value: optional WMS GetFeatureInfo, where the service offers it.
   - Relay: optional, for map servers that browsers may not read directly. Local tiles never use it. */
(function (TS) {
  'use strict';

  let RELAY = null; // set from method.landslide.relay; prefix to which the target URL is appended
  const via = url => (RELAY && /^https?:/.test(url) ? RELAY + encodeURIComponent(url) : url);

  async function featureValue(fi, lat, lon, signal) {
    const d = 0.0005;
    const url = `${fi.service}?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetFeatureInfo&LAYERS=${fi.layer}&QUERY_LAYERS=${fi.layer}`
      + `&STYLES=&SRS=EPSG:4326&BBOX=${(lon - d).toFixed(6)},${(lat - d).toFixed(6)},${(lon + d).toFixed(6)},${(lat + d).toFixed(6)}`
      + '&WIDTH=101&HEIGHT=101&X=50&Y=50&INFO_FORMAT=application/json';
    const res = await fetch(via(url), { signal });
    if (!res.ok) throw new Error(`map service error ${res.status}`);
    const json = await res.json();
    const f = json.features && json.features[0];
    const v = f && f.properties && parseFloat(f.properties['Band 1']);
    return Number.isFinite(v) ? v : null;
  }

  async function loadTiles(template, lat, lon, radiusM, zoom, signal, { size: SIZE = 256 } = {}) {
    const tc = TS.sources.terrainTiles.tileCoords;
    const a = TS.geo.fromLocal([lat, lon], -radiusM, radiusM), b = TS.geo.fromLocal([lat, lon], radiusM, -radiusM);
    const p = tc(a[0], a[1], zoom), q = tc(b[0], b[1], zoom);
    const tiles = new Map();
    const jobs = [];
    for (let x = Math.floor(p.x); x <= Math.floor(q.x); x++) {
      for (let y = Math.floor(p.y); y <= Math.floor(q.y); y++) {
        const url = template.replace('{z}', zoom).replace('{x}', x).replace('{y}', y);
        jobs.push(fetch(via(url), { signal }).then(async res => {
          if (res.status === 404) return; // no tile = no data here
          if (!res.ok) throw new Error(`tile request failed (${res.status})`);
          const bitmap = await createImageBitmap(await res.blob());
          let ctx;
          if (typeof OffscreenCanvas !== 'undefined') ctx = new OffscreenCanvas(SIZE, SIZE).getContext('2d');
          else { const c = document.createElement('canvas'); c.width = c.height = SIZE; ctx = c.getContext('2d'); }
          ctx.drawImage(bitmap, 0, 0);
          tiles.set(`${x}/${y}`, ctx.getImageData(0, 0, SIZE, SIZE).data);
        }));
      }
    }
    await Promise.all(jobs);
    const rgbaAt = (la, lo) => {
      const t = tc(la, lo, zoom);
      const tx = Math.floor(t.x), ty = Math.floor(t.y);
      const data = tiles.get(`${tx}/${ty}`);
      if (!data) return null;
      const px = Math.min(SIZE - 1, Math.floor((t.x - tx) * SIZE)), py = Math.min(SIZE - 1, Math.floor((t.y - ty) * SIZE));
      const i = (py * SIZE + px) * 4;
      return [data[i], data[i + 1], data[i + 2], data[i + 3]];
    };
    return { rgbaAt, tileCount: tiles.size };
  }

  function classify(rgba, classes) {
    if (!rgba || rgba[3] < 20) return -1;
    let best = -1, bestD = Infinity;
    classes.forEach((c, i) => {
      const d = Math.hypot(rgba[0] - c.rgb[0], rgba[1] - c.rgb[1], rgba[2] - c.rgb[2]);
      if (d < bestD) { bestD = d; best = i; }
    });
    return bestD < 40 ? best : -1;
  }

  /* Highest class that, together with any higher ones, covers at least minShare of the surroundings.
     Where nothing reaches that share, the lowest class present; -1 = no data. */
  function highestClass(counts, area, minShare = 0) {
    let sum = 0;
    for (let i = counts.length - 1; i >= 0; i--) {
      sum += counts[i];
      if (sum && sum >= minShare * area) return i;
    }
    return counts.findIndex(n => n > 0);
  }

  async function readMap(m, lat, lon, radiusM, signal) {
    const [value, { rgbaAt }] = await Promise.all([
      m.featureInfo ? featureValue(m.featureInfo, lat, lon, signal) : Promise.resolve(null),
      loadTiles(m.tiles, lat, lon, radiusM, m.maxZoom, signal, { size: m.tileSize || 256 })
    ]);
    const classIndex = classify(rgbaAt(lat, lon), m.classes);
    const counts = m.classes.map(() => 0);
    let total = 0, area = 0;
    for (let x = -radiusM; x <= radiusM; x += 25) {
      for (let y = -radiusM; y <= radiusM; y += 25) {
        if (Math.hypot(x, y) > radiusM) continue;
        area++;
        const c = classify(rgbaAt(...TS.geo.fromLocal([lat, lon], x, y)), m.classes);
        if (c >= 0) { counts[c]++; total++; }
      }
    }
    const highestIndex = highestClass(counts, area, m.minNearbyShare);
    return { value, classIndex, shares: counts.map(n => (total ? n / total : 0)), highestIndex, samples: total };
  }

  /* Returns one entry per configured map: { map, status: 'ok'|'not-connected'|'error', result?, error? } */
  async function screen(lat, lon, cfg, { timeoutMs = 25000 } = {}) {
    RELAY = cfg.relay || null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await Promise.all(cfg.maps.map(async m => {
        if (!m.tiles) return { map: m, status: 'not-connected' };
        try {
          return { map: m, status: 'ok', result: await readMap(m, lat, lon, cfg.surroundingsRadiusM, controller.signal) };
        } catch (err) {
          const blocked = err instanceof TypeError;
          return {
            map: m, status: 'error',
            error: err.name === 'AbortError' ? 'took too long to respond'
              : blocked ? 'could not be read from this page (the server blocks access from other websites, or is offline)'
                : err.message
          };
        }
      }));
    } finally {
      clearTimeout(timer);
    }
  }

  TS.sources = TS.sources || {};
  TS.sources.landslide = { screen, classify, loadTiles, highestClass };
})(window.TerraScope = window.TerraScope || {});
