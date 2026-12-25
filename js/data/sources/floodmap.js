/* TerraScope · modelled river-flood depth (METEOR / Fathom, 1-in-100-year, ~90 m).
   Read from tiles kept with the app (data/flood, see its README), so it does not depend on METEOR's server.
   A tile's palette colour gives the depth class. Dry on this map does not mean safe: small streams,
   flash floods, debris flows and urban drainage are not in the model. */
(function (TS) {
  'use strict';

  /* Class index (0 dry … 5 permanent water) of one RGBA pixel. */
  function classOf(rgba, classes) {
    if (!rgba || rgba[3] < 20) return 0;
    let best = 0, bestD = Infinity;
    classes.forEach((c, i) => {
      if (!c.rgb) return;
      const d = Math.hypot(rgba[0] - c.rgb[0], rgba[1] - c.rgb[1], rgba[2] - c.rgb[2]);
      if (d < bestD) { bestD = d; best = i; }
    });
    return best;
  }

  /* rgbaAt(lat, lon) → pixel. points: positions that belong to the site (the pin, or samples of the parcel).
     Permanent water counts as the deepest class for the site and its surroundings. */
  function summarise(rgbaAt, points, nearbyM, classes) {
    let site = 0, nearby = 0;
    points.forEach(p => {
      site = Math.max(site, classOf(rgbaAt(p[0], p[1]), classes));
      for (let x = -nearbyM; x <= nearbyM; x += nearbyM / 2) {
        for (let y = -nearbyM; y <= nearbyM; y += nearbyM / 2) {
          if (Math.hypot(x, y) > nearbyM) continue;
          nearby = Math.max(nearby, classOf(rgbaAt(...TS.geo.fromLocal(p, x, y)), classes));
        }
      }
    });
    return { site, nearby };
  }

  /* The pin, plus the corners, edges and inside of the parcel about every 40 m. */
  function sitePoints(site, outline) {
    if (!outline) return [site];
    const pts = outline.map(v => TS.geo.toLocal(site, v)), out = [];
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const step = Math.max(40, Math.sqrt((x1 - x0) * (y1 - y0) / 900));
    pts.forEach((p, i) => {
      const q = pts[(i + 1) % pts.length], n = Math.max(1, Math.min(100, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / step)));
      for (let k = 0; k < n; k++) out.push([p.x + (q.x - p.x) * k / n, p.y + (q.y - p.y) * k / n]);
    });
    for (let x = x0; x <= x1; x += step) for (let y = y0; y <= y1; y += step) if (TS.geo.pointInPolygon({ x, y }, pts)) out.push([x, y]);
    return out.map(([x, y]) => TS.geo.fromLocal(site, x, y));
  }

  async function read(lat, lon, outline, cfg, { timeoutMs = 15000 } = {}) {
    const points = sitePoints([lat, lon], outline);
    const reach = Math.max(...points.map(p => { const q = TS.geo.toLocal([lat, lon], p); return Math.hypot(q.x, q.y); })) + cfg.nearbyM * 1.5;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const { rgbaAt, tileCount } = await TS.sources.landslide.loadTiles(cfg.tiles, lat, lon, reach, cfg.maxZoom, controller.signal, { size: cfg.tileSize });
      if (!tileCount) return { covered: false }; // no tile at all: outside the map, not "dry"
      return { covered: true, ...summarise(rgbaAt, points, cfg.nearbyM, cfg.classes) };
    } catch (err) {
      if (err.name === 'AbortError') throw new Error('The flood map took too long to load.');
      throw new Error('The flood map could not be read.');
    } finally { clearTimeout(timer); }
  }

  TS.sources = TS.sources || {};
  TS.sources.floodMap = { read, summarise, classOf, sitePoints };
})(window.TerraScope = window.TerraScope || {});
