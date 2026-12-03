/* TerraScope · terrain statistics from an elevation sampler.
   Pure calculation: give it elevationAt(lat, lon), the site and the method. */
(function (TS) {
  'use strict';

  const DIRS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  const compass = bearing => DIRS[Math.round(((bearing % 360) + 360) % 360 / 45) % 8];

  function percentile(sorted, p) {
    if (!sorted.length) return NaN;
    const i = (sorted.length - 1) * p;
    const lo = Math.floor(i), hi = Math.ceil(i);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
  }

  /**
   * @param {function} elevationAt (lat, lon) => metres
   * @param {[number, number]} site [lat, lon]
   * @param {number[][]|null} outline [[lat, lon], ...] or null
   * @param {object} m TS.method.terrain
   */
  function analyse(elevationAt, site, outline, m) {
    const z = (x, y) => elevationAt(...TS.geo.fromLocal(site, x, y));
    const k = m.slopeKernelM;

    /* Horn's method on a 3×3 stencil with spacing k. x = east, y = north. */
    function slopeAspect(x, y) {
      const a = z(x - k, y + k), b = z(x, y + k), c = z(x + k, y + k);
      const d = z(x - k, y), f = z(x + k, y);
      const g = z(x - k, y - k), h = z(x, y - k), i = z(x + k, y - k);
      const dzdx = ((c + 2 * f + i) - (a + 2 * d + g)) / (8 * k);
      const dzdy = ((a + 2 * b + c) - (g + 2 * h + i)) / (8 * k);
      const slope = Math.atan(Math.hypot(dzdx, dzdy)) * 180 / Math.PI;
      const downslope = (Math.atan2(-dzdx, -dzdy) * 180 / Math.PI + 360) % 360; // bearing water would run
      return { slope, downslope, dzdx, dzdy };
    }

    /* Sample points in the area of interest (outline, or circle around the point). */
    let poly = null;
    let areaM2;
    if (outline) {
      poly = outline.map(v => TS.geo.toLocal(site, v));
      areaM2 = TS.geo.polygonMetrics(outline).area;
    } else {
      areaM2 = Math.PI * m.pointRadiusM ** 2;
    }
    const inside = (x, y) => {
      if (!poly) return Math.hypot(x, y) <= m.pointRadiusM;
      let c = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const p = poly[i], q = poly[j];
        if ((p.y > y) !== (q.y > y) && x < (q.x - p.x) * (y - p.y) / (q.y - p.y) + p.x) c = !c;
      }
      return c;
    };
    const xs = poly ? poly.map(p => p.x) : [-m.pointRadiusM, m.pointRadiusM];
    const ys = poly ? poly.map(p => p.y) : [-m.pointRadiusM, m.pointRadiusM];
    let step = m.sampleSpacingM;
    while (((Math.max(...xs) - Math.min(...xs)) / step) * ((Math.max(...ys) - Math.min(...ys)) / step) > 2500) step *= 1.5;
    const pts = [];
    for (let x = Math.min(...xs); x <= Math.max(...xs); x += step) {
      for (let y = Math.min(...ys); y <= Math.max(...ys); y += step) if (inside(x, y)) pts.push([x, y]);
    }
    if (!pts.length) {
      const c = poly ? TS.geo.toLocal(site, TS.geo.polygonMetrics(outline).centroid) : { x: 0, y: 0 };
      pts.push([c.x, c.y]);
    }

    const elev = [], slopes = [];
    let vx = 0, vy = 0;
    pts.forEach(([x, y]) => {
      const e = z(x, y);
      const s = slopeAspect(x, y);
      if (!Number.isFinite(e) || !Number.isFinite(s.slope)) return;
      elev.push(e);
      slopes.push(s.slope);
      vx -= s.dzdx; vy -= s.dzdy; // accumulate downslope vector
    });
    if (!elev.length) throw new Error('No elevation values were available for this location.');

    const sortedSlopes = slopes.slice().sort((p, q) => p - q);
    const bands = m.slopeBands.map((band, i) => {
      const min = i ? m.slopeBands[i - 1].max : 0;
      const share = slopes.filter(s => s >= min && (s < band.max || (band.max === 90 && s <= 90))).length / slopes.length;
      return { label: band.label, min, max: band.max, share };
    });
    const sitePoint = slopeAspect(0, 0);

    /* Surroundings: grid within contextRadiusM for relative position. */
    const R = m.contextRadiusM, gs = 30;
    const ring = [];
    for (let x = -R; x <= R; x += gs) {
      for (let y = -R; y <= R; y += gs) {
        if (Math.hypot(x, y) > R) continue;
        const e = z(x, y);
        if (Number.isFinite(e)) ring.push({ x, y, e });
      }
    }
    const siteElev = z(0, 0);
    const meanArea = elev.reduce((s, e) => s + e, 0) / elev.length;
    const meanRing = ring.reduce((s, p) => s + p.e, 0) / ring.length;
    const higherShare = ring.filter(p => p.e > meanArea).length / ring.length;
    const lowest = ring.reduce((a, b) => (b.e < a.e ? b : a));
    const highest = ring.reduce((a, b) => (b.e > a.e ? b : a));
    const bearing = p => (Math.atan2(p.x, p.y) * 180 / Math.PI + 360) % 360;
    const rel = meanArea - meanRing;
    const relClass = m.relativePosition.find(c => rel <= c.max);
    const downBearing = (Math.atan2(vx, vy) * 180 / Math.PI + 360) % 360;
    const sortedElev = elev.slice().sort((p, q) => p - q);

    return {
      areaSource: outline ? 'outline' : 'circle',
      areaM2,
      samples: elev.length,
      sourceCells: areaM2 / 900,
      siteElevation: siteElev,
      elevation: { min: sortedElev[0], max: sortedElev[sortedElev.length - 1], mean: meanArea },
      relief: sortedElev[sortedElev.length - 1] - sortedElev[0],
      slope: { median: percentile(sortedSlopes, 0.5), p90: percentile(sortedSlopes, 0.9), atPoint: sitePoint.slope },
      bands,
      downslope: { bearing: downBearing, direction: compass(downBearing), flat: Math.hypot(vx, vy) / elev.length < 0.02 },
      context: {
        radiusM: R,
        meanElevation: meanRing,
        relativeM: rel,
        relativeClass: relClass,
        higherShare,
        lowest: { e: lowest.e, dist: Math.hypot(lowest.x, lowest.y), direction: compass(bearing(lowest)) },
        highest: { e: highest.e, dist: Math.hypot(highest.x, highest.y), direction: compass(bearing(highest)) }
      }
    };
  }

  TS.analysis = TS.analysis || {};
  TS.analysis.terrain = { analyse, compass };
})(window.TerraScope = window.TerraScope || {});
