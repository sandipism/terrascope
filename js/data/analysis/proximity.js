/* TerraScope · straight-line distance and direction from a site (point or
   outline) to point and line features. Pure calculation in a local metric frame. */
(function (TS) {
  'use strict';

  function segDist(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    let t = len2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const q = { x: a.x + t * dx, y: a.y + t * dy };
    return { d: Math.hypot(p.x - q.x, p.y - q.y), q };
  }
  function cross(p1, p2, p3, p4) {
    const s = (a, b, c) => (c.x - a.x) * (b.y - a.y) - (b.x - a.x) * (c.y - a.y);
    const d1 = s(p3, p4, p1), d2 = s(p3, p4, p2), d3 = s(p1, p2, p3), d4 = s(p1, p2, p4);
    return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
  }
  function inPoly(p, poly) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) c = !c;
    }
    return c;
  }
  const edges = pts => pts.map((p, i) => [p, pts[(i + 1) % pts.length]]);
  const segs = pts => pts.slice(0, -1).map((p, i) => [p, pts[i + 1]]);

  /**
   * Creates a measurer for one site.
   * site: [lat, lon]; outline: [[lat, lon], ...] | null
   */
  function createMeasurer(site, outline) {
    const L = v => TS.geo.toLocal(site, v);
    const poly = outline ? outline.map(L) : null;
    const origin = { x: 0, y: 0 };

    /* Returns { distance, nearest: {x,y} on the feature, bearing from site point, direction }. */
    function toPoint(coord, fromOutline = !!poly) {
      const p = L(coord);
      let d, q = p;
      if (fromOutline && poly) {
        if (inPoly(p, poly)) d = 0;
        else d = Math.min(...edges(poly).map(([a, b]) => segDist(p, a, b).d));
      } else d = Math.hypot(p.x, p.y);
      return finish(d, q);
    }

    function toLine(coords, fromOutline = !!poly) {
      const line = coords.map(L);
      let best = { d: Infinity, q: line[0] };
      if (fromOutline && poly) {
        for (const [a, b] of segs(line)) {
          if (inPoly(a, poly) || inPoly(b, poly) || edges(poly).some(([c, e]) => cross(a, b, c, e))) return finish(0, a);
        }
        for (const [a, b] of segs(line)) for (const v of poly) { const r = segDist(v, a, b); if (r.d < best.d) best = r; }
        for (const [a, b] of edges(poly)) for (const v of line) { const r = segDist(v, a, b); if (r.d < best.d) best = { d: r.d, q: v }; }
      } else {
        for (const [a, b] of segs(line)) { const r = segDist(origin, a, b); if (r.d < best.d) best = r; }
      }
      return finish(best.d, best.q);
    }

    /* Distance to an area (open ring). 0 if the site point lies inside it. */
    function toArea(ring, fromOutline = !!poly) {
      const local = ring.map(L);
      if (inPoly(origin, local)) return finish(0, origin);
      if (fromOutline && poly && poly.some(v => inPoly(v, local))) return finish(0, poly[0]);
      return toLine(ring.concat([ring[0]]), fromOutline);
    }

    function finish(d, q) {
      const bearing = (Math.atan2(q.x, q.y) * 180 / Math.PI + 360) % 360;
      return { distance: d, point: TS.geo.fromLocal(site, q.x, q.y), bearing, direction: TS.analysis.terrain.compass(bearing) };
    }

    /* Nearest of a list; getGeom(feature) returns { coord } or { coords }. */
    function nearest(features, opts = {}) {
      let best = null;
      features.forEach(f => {
        const r = f.coords ? toLine(f.coords, opts.fromOutline) : toPoint(f.coord, opts.fromOutline);
        if (!best || r.distance < best.distance) best = { ...r, feature: f };
      });
      return best;
    }

    return { toPoint, toLine, toArea, nearest };
  }

  function formatDistance(m) {
    if (m < 1) return 'touches or crosses the site';
    if (m < 1000) return `${Math.round(m / (m < 100 ? 5 : 10)) * (m < 100 ? 5 : 10)} m`;
    return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
  }

  TS.analysis = TS.analysis || {};
  TS.analysis.proximity = { createMeasurer, formatDistance };
})(window.TerraScope = window.TerraScope || {});
