/* TerraScope · recorded disaster incidents from the BIPAD portal
   (Government of Nepal, Disaster Information Management System).
   The public API has no radius filter, so the browser finds the districts whose
   extent overlaps the search circle, fetches those districts' incidents for the
   selected hazard types, and keeps those within the radius. */
(function (TS) {
  'use strict';

  let districtCache = null;
  let hazardCache = null;

  const parseMaybe = v => (typeof v === 'string' ? JSON.parse(v.replace(/'/g, '"')) : v);

  async function getJson(url, signal) {
    let res;
    try { res = await fetch(url, { signal }); } catch (err) {
      if (err.name === 'AbortError') throw new Error('The BIPAD portal took too long to respond.');
      throw new Error('The BIPAD portal could not be reached.');
    }
    if (!res.ok) throw new Error(`The BIPAD portal returned an error (${res.status}).`);
    return res.json();
  }

  async function districts(api, signal) {
    if (!districtCache) {
      const json = await getJson(`${api}/district/?format=json&limit=200`, signal);
      districtCache = (json.results || json).map(d => ({ id: d.id, title: d.title, bbox: parseMaybe(d.bbox) }));
    }
    return districtCache;
  }
  async function hazards(api, signal) {
    if (!hazardCache) {
      const json = await getJson(`${api}/hazard/?format=json&limit=200`, signal);
      hazardCache = {};
      (json.results || json).forEach(h => { hazardCache[h.id] = h.title; });
    }
    return hazardCache;
  }

  /* Responses are kept per URL for the session, so re-analysing a site in the same districts is instant. */
  const pageCache = new Map();
  async function getPage(url, signal) {
    if (pageCache.has(url)) return pageCache.get(url);
    const json = await getJson(url, signal);
    pageCache.set(url, json);
    if (pageCache.size > 200) pageCache.delete(pageCache.keys().next().value);
    return json;
  }

  /* softMs: stop requesting further (older) pages after this long and use what has arrived,
     flagged as truncated. timeoutMs: hard stop for requests still running. */
  async function fetchIncidents(lat, lon, cfg, { timeoutMs = cfg.timeoutMs || 25000, softMs = cfg.softTimeoutMs || 12000 } = {}) {
    const controller = new AbortController();
    const started = Date.now();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const [ds, hz] = await Promise.all([districts(cfg.api, controller.signal), hazards(cfg.api, controller.signal)]);
      const sw = TS.geo.fromLocal([lat, lon], -cfg.radiusM, -cfg.radiusM), ne = TS.geo.fromLocal([lat, lon], cfg.radiusM, cfg.radiusM);
      const near = ds.filter(d => Array.isArray(d.bbox) && d.bbox[0] <= ne[1] && d.bbox[2] >= sw[1] && d.bbox[1] <= ne[0] && d.bbox[3] >= sw[0]);
      if (!near.length) return { incidents: [], districts: [], hazards: hz, truncated: false, retrievedAt: new Date().toISOString() };

      let truncated = false;
      const all = [];
      await Promise.all(near.map(async d => {
        let url = `${cfg.api}/incident/?format=json&limit=500&expand=loss&ordering=-incident_on&district=${d.id}&hazard=${cfg.hazards.join(',')}`;
        for (let page = 0; url && page < cfg.maxPagesPerDistrict; page++) {
          if (page > 0 && Date.now() - started > softMs) break;
          let json;
          try { json = await getPage(url, controller.signal); } catch (err) {
            // A later page that times out keeps the newer records already received.
            if (page > 0) break;
            throw err;
          }
          (json.results || []).forEach(x => all.push(x));
          url = json.next ? json.next.replace(/^http:/, 'https:') : null;
        }
        if (url) truncated = true;
      }));

      const seen = new Set();
      const incidents = [];
      all.forEach(x => {
        if (seen.has(x.id) || !x.point || !Array.isArray(x.point.coordinates)) return;
        seen.add(x.id);
        const coord = [x.point.coordinates[1], x.point.coordinates[0]];
        const p = TS.geo.toLocal([lat, lon], coord);
        const distance = Math.hypot(p.x, p.y);
        if (distance > cfg.radiusM) return;
        const loss = x.loss && typeof x.loss === 'object' ? x.loss : {};
        incidents.push({
          id: x.id, title: x.title || '', hazardId: x.hazard, hazard: hz[x.hazard] || `Hazard ${x.hazard}`,
          date: (x.incidentOn || x.reportedOn || '').slice(0, 10), coord, distance,
          direction: TS.analysis.terrain.compass((Math.atan2(p.x, p.y) * 180 / Math.PI + 360) % 360),
          verified: !!x.verified, deaths: loss.peopleDeathCount || 0, missing: loss.peopleMissingCount || 0,
          injured: loss.peopleInjuredCount || 0, key: `${coord[0].toFixed(5)},${coord[1].toFixed(5)}`
        });
      });
      // Flag points shared by many incidents: these are usually area centroids, not exact locations.
      const shared = {};
      all.forEach(x => { if (x.point) { const k = `${x.point.coordinates[1].toFixed(5)},${x.point.coordinates[0].toFixed(5)}`; shared[k] = (shared[k] || 0) + 1; } });
      incidents.forEach(i => { i.approximate = (shared[i.key] || 0) > cfg.sharedPointThreshold; });
      incidents.sort((a, b) => (b.date > a.date ? 1 : -1));
      return { incidents, districts: near.map(d => d.title), hazards: hz, truncated, retrievedAt: new Date().toISOString() };
    } finally {
      clearTimeout(timer);
    }
  }

  TS.sources = TS.sources || {};
  TS.sources.bipad = { fetchIncidents };
})(window.TerraScope = window.TerraScope || {});
