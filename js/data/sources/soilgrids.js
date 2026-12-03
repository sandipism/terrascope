/* TerraScope · modelled soil properties for all of Nepal from ISRIC SoilGrids 2.0 (250 m, CC-BY 4.0).
   Poggio, L. et al. (2021). SoilGrids 2.0: producing soil information for the globe with quantified
   spatial uncertainty. SOIL 7, 217–240. https://doi.org/10.5194/soil-7-217-2021
   Reads small WCS windows (GeoTIFF) around the site; the service allows browser access (CORS).
   SoilGrids leaves built-up areas, water and ice blank, so for those the nearest modelled cell
   within method.soilgrids.maxDistanceM is used and reported with its distance. */
(function (TS) {
  'use strict';

  // SoilGrids stores integers; divide by `factor` to get `unit`.
  const PROPS = {
    clay: { factor: 10, unit: '%' }, sand: { factor: 10, unit: '%' }, silt: { factor: 10, unit: '%' },
    phh2o: { factor: 10, unit: '' }, soc: { factor: 10, unit: 'g/kg' }, bdod: { factor: 100, unit: 'g/cm³' },
    cfvo: { factor: 10, unit: '% by volume' }, nitrogen: { factor: 100, unit: 'g/kg' }
  };

  async function wcsWindow(service, prop, depth, lat, lon, cfg, signal) {
    const d = cfg.windowDeg, n = cfg.size;
    const url = `${service}?map=/map/${prop}.map&SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID=${prop}_${depth}_mean`
      + `&FORMAT=image/tiff&SUBSET=long(${(lon - d).toFixed(5)},${(lon + d).toFixed(5)})&SUBSET=lat(${(lat - d).toFixed(5)},${(lat + d).toFixed(5)})`
      + '&SUBSETTINGCRS=http://www.opengis.net/def/crs/EPSG/0/4326&OUTPUTCRS=http://www.opengis.net/def/crs/EPSG/0/4326'
      + `&SCALESIZE=long(${n}),lat(${n})`;
    // One retry: with several parallel requests, an occasional one fails briefly.
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetch(url, { signal });
        if (!res.ok) throw new Error(`SoilGrids returned an error (${res.status}).`);
        return await TS.tiff.read(await res.arrayBuffer());
      } catch (err) {
        if (attempt >= 1 || err.name === 'AbortError') throw err;
        await new Promise(r => setTimeout(r, 1200));
      }
    }
  }

  async function fetchSoilGrids(lat, lon, cfg, { timeoutMs = 40000 } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const jobs = [];
      cfg.layers.forEach(l => l.depths.forEach(depth => jobs.push({ prop: l.prop, depth })));
      const rasters = await Promise.all(jobs.map(j => wcsWindow(cfg.service, j.prop, j.depth, lat, lon, cfg, controller.signal)
        .then(r => ({ ...j, r }))));

      // Pick the cell: the site's own cell, or the nearest modelled one, using the first layer.
      const ref = rasters[0].r, n = ref.width, c = (n - 1) / 2;
      const cell = cfg.windowDeg * 2 / n;
      const valid = v => Number.isFinite(v) && v !== 0 && v !== ref.nodata;
      let best = null;
      for (let y = 0; y < ref.height; y++) {
        for (let x = 0; x < n; x++) {
          if (!valid(ref.data[y * n + x])) continue;
          const pLat = lat + (c - y) * cell, pLon = lon + (x - c) * cell;
          const m = TS.geo.toLocal([lat, lon], [pLat, pLon]);
          const dist = Math.hypot(m.x, m.y);
          if (!best || dist < best.dist) best = { x, y, dist, bearing: (Math.atan2(m.x, m.y) * 180 / Math.PI + 360) % 360 };
        }
      }
      if (!best || best.dist > cfg.maxDistanceM) return { covered: false };

      const values = {};
      rasters.forEach(({ prop, depth, r }) => {
        const v = r.data[best.y * r.width + best.x];
        (values[prop] = values[prop] || {})[depth] = valid(v) ? v / PROPS[prop].factor : null;
      });
      const textureAt = depth => (values.clay && values.sand && values.silt && values.clay[depth] != null
        ? TS.sources.soil.textureClass(values.sand[depth], values.silt[depth], values.clay[depth]) : null);
      return {
        covered: true,
        distanceM: best.dist < cell * 111000 / 2 ? 0 : best.dist,
        direction: TS.analysis.terrain.compass(best.bearing),
        values, textureAt, units: PROPS, retrievedAt: new Date().toISOString()
      };
    } catch (err) {
      if (err.name === 'AbortError') throw new Error('SoilGrids took too long to respond.');
      if (err instanceof TypeError) throw new Error('SoilGrids could not be reached.');
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  TS.sources = TS.sources || {};
  TS.sources.soilgrids = { fetchSoilGrids };
})(window.TerraScope = window.TerraScope || {});
