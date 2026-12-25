/* TerraScope · coordinate validation and parcel geometry.
   Everything here is real calculation on the user's own input. No external data is used.
   Distances use a local flat-earth approximation, which is accurate to well under 1% at plot scale. */
(function (TS) {
  'use strict';

  /* Approximate bounding box of Nepal, used only to warn about likely input mistakes. */
  const NEPAL = { minLat: 26.3, maxLat: 30.5, minLon: 80.0, maxLon: 88.3 };
  const M_PER_DEG_LAT = 110574;
  const mPerDegLon = lat => 111320 * Math.cos(lat * Math.PI / 180);

  function isInNepal(lat, lon) {
    return lat >= NEPAL.minLat && lat <= NEPAL.maxLat && lon >= NEPAL.minLon && lon <= NEPAL.maxLon;
  }

  /* Accepts "27.6588", "27.6588°", "27.6588 N", "85.3 E". Returns { value, decimals } or flags. */
  function parseCoordinate(raw, axis) {
    let text = String(raw == null ? '' : raw).trim();
    if (!text) return { empty: true, value: NaN };
    text = text.replace(/°/g, '').trim();
    let sign = 1;
    const hemi = text.match(/\s*([NSEW])$/i);
    if (hemi) {
      const h = hemi[1].toUpperCase();
      if ((axis === 'lat' && 'EW'.includes(h)) || (axis === 'lon' && 'NS'.includes(h))) {
        return { value: NaN, hemiMismatch: true };
      }
      if (h === 'S' || h === 'W') sign = -1;
      text = text.slice(0, hemi.index).trim();
    }
    if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(text)) return { value: NaN };
    return { value: sign * Number(text), decimals: (text.split('.')[1] || '').length };
  }

  /* "27.65880, 85.30760" or "27.6588 85.3076" -> [27.6588, 85.3076] */
  function splitPair(text) {
    const m = String(text).trim().match(/^([-+]?\d+(?:\.\d+)?)\s*°?\s*[NS]?\s*(?:,|;|\s)\s*([-+]?\d+(?:\.\d+)?)\s*°?\s*[EW]?$/i);
    return m ? [Number(m[1]), Number(m[2])] : null;
  }

  function precisionNote(decimals) {
    if (decimals >= 4) return null;
    const approx = decimals <= 1 ? 'about 10 km' : decimals === 2 ? 'about 1 km' : 'about 100 m';
    return `With ${decimals} decimal place${decimals === 1 ? '' : 's'}, these coordinates are only precise to ${approx}. Five decimal places locate a point to about 1 m.`;
  }

  function validateLocation(latRaw, lonRaw) {
    const errors = {};
    const warnings = [];
    const la = parseCoordinate(latRaw, 'lat');
    const lo = parseCoordinate(lonRaw, 'lon');

    if (la.empty) errors.lat = 'Enter a latitude in decimal degrees, for example 27.6588.';
    else if (la.hemiMismatch) errors.lat = 'Latitude uses N or S, not E or W.';
    else if (!Number.isFinite(la.value)) errors.lat = 'Latitude must be a decimal number such as 27.6588. Degrees–minutes–seconds is not supported yet.';
    else if (Math.abs(la.value) > 90) errors.lat = 'Latitude must be between −90 and 90.';

    if (lo.empty) errors.lon = 'Enter a longitude in decimal degrees, for example 85.3076.';
    else if (lo.hemiMismatch) errors.lon = 'Longitude uses E or W, not N or S.';
    else if (!Number.isFinite(lo.value)) errors.lon = 'Longitude must be a decimal number such as 85.3076. Degrees–minutes–seconds is not supported yet.';
    else if (Math.abs(lo.value) > 180) errors.lon = 'Longitude must be between −180 and 180.';

    if (errors.lat || errors.lon) return { ok: false, errors, warnings, lat: NaN, lon: NaN };

    const lat = la.value;
    const lon = lo.value;
    if (!isInNepal(lat, lon)) {
      if (isInNepal(lon, lat)) {
        warnings.push({ code: 'swapped', message: 'These values look reversed. In Nepal, latitude is about 26–31 and longitude about 80–88.' });
      } else {
        warnings.push({ code: 'outside', message: 'This point appears to be outside Nepal. TerraScope is designed for sites in Nepal, so its categories and questions may not fit.' });
      }
    }
    const note = precisionNote(Math.min(la.decimals, lo.decimals));
    if (note) warnings.push({ code: 'precision', message: note });
    return { ok: true, errors, warnings, lat, lon };
  }

  function formatCoord(value, axis, digits = 5) {
    const pos = axis === 'lat' ? 'N' : 'E';
    const neg = axis === 'lat' ? 'S' : 'W';
    return `${Math.abs(value).toFixed(digits)}° ${value < 0 ? neg : pos}`;
  }
  const formatPoint = (lat, lon, digits = 5) => `${formatCoord(lat, 'lat', digits)}, ${formatCoord(lon, 'lon', digits)}`;

  /* Local metric frame: x = metres east, y = metres north of origin [lat, lon]. */
  function toLocal(origin, point) {
    return {
      x: (point[1] - origin[1]) * mPerDegLon(origin[0]),
      y: (point[0] - origin[0]) * M_PER_DEG_LAT
    };
  }
  function fromLocal(origin, x, y) {
    return [origin[0] + y / M_PER_DEG_LAT, origin[1] + x / mPerDegLon(origin[0])];
  }

  function segmentsCross(p1, p2, p3, p4) {
    const side = (a, b, c) => (c.x - a.x) * (b.y - a.y) - (b.x - a.x) * (c.y - a.y);
    const d1 = side(p3, p4, p1), d2 = side(p3, p4, p2), d3 = side(p1, p2, p3), d4 = side(p1, p2, p4);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
  }

  function pointInPolygon(pt, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < (b.x - a.x) * (pt.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  }

  /* vertices: [[lat, lon], ...] (open ring). pin: optional [lat, lon]. */
  function polygonMetrics(vertices, pin) {
    const n = vertices.length;
    const origin = [
      vertices.reduce((s, v) => s + v[0], 0) / n,
      vertices.reduce((s, v) => s + v[1], 0) / n
    ];
    const pts = vertices.map(v => toLocal(origin, v));
    let twiceArea = 0, cx = 0, cy = 0, perimeter = 0;
    const sides = [];
    for (let i = 0; i < n; i++) {
      const p = pts[i], q = pts[(i + 1) % n];
      const cross = p.x * q.y - q.x * p.y;
      twiceArea += cross;
      cx += (p.x + q.x) * cross;
      cy += (p.y + q.y) * cross;
      const len = Math.hypot(q.x - p.x, q.y - p.y);
      sides.push(len);
      perimeter += len;
    }
    const area = Math.abs(twiceArea) / 2;
    const c = twiceArea !== 0 ? { x: cx / (3 * twiceArea), y: cy / (3 * twiceArea) } : { x: 0, y: 0 };

    let selfIntersects = false;
    for (let i = 0; i < n && !selfIntersects; i++) {
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue; // adjacent through the closing edge
        if (segmentsCross(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) { selfIntersects = true; break; }
      }
    }

    const result = {
      area,
      perimeter,
      vertexCount: n,
      compactness: perimeter > 0 ? (4 * Math.PI * area) / (perimeter * perimeter) : 0,
      longestSide: Math.max(...sides),
      shortestSide: Math.min(...sides),
      centroid: fromLocal(origin, c.x, c.y),
      selfIntersects
    };
    if (pin) {
      const pp = toLocal(origin, pin);
      result.pinInside = pointInPolygon(pp, pts);
      result.pinToCentroid = Math.hypot(pp.x - c.x, pp.y - c.y);
    }
    return result;
  }

  function boundaryError(message) {
    const err = new Error(message);
    err.userFacing = true;
    return err;
  }

  function ringFromGeoJSON(obj, notes) {
    if (!obj || typeof obj !== 'object') throw boundaryError('The file is not valid GeoJSON.');
    if (obj.type === 'FeatureCollection') {
      const feats = (obj.features || []).filter(f => f && f.geometry && /Polygon$/.test(f.geometry.type));
      if (!feats.length) throw boundaryError('No polygon found in this GeoJSON. TerraScope needs a Polygon that outlines the plot.');
      if (feats.length > 1) notes.push(`The file contains ${feats.length} polygons; only the first was used.`);
      return ringFromGeoJSON(feats[0].geometry, notes);
    }
    if (obj.type === 'Feature') return ringFromGeoJSON(obj.geometry, notes);
    if (obj.type === 'Polygon') {
      if ((obj.coordinates || []).length > 1) notes.push('Holes inside the polygon were ignored.');
      return (obj.coordinates || [])[0];
    }
    if (obj.type === 'MultiPolygon') {
      if ((obj.coordinates || []).length > 1) notes.push('Only the first part of the multi-part polygon was used.');
      return ((obj.coordinates || [])[0] || [])[0];
    }
    throw boundaryError(`GeoJSON type "${obj.type}" isn't supported. Use a Polygon, a Feature, or a FeatureCollection containing a polygon.`);
  }

  /* Parses pasted "lat, lon" lines or a GeoJSON object. Returns { vertices, notes }. */
  function parseBoundaryText(text) {
    const t = String(text || '').trim();
    const notes = [];
    if (!t) throw boundaryError('Paste at least three corner points, one per line, as "latitude, longitude".');

    let pts;
    if (t[0] === '{') {
      let obj;
      try { obj = JSON.parse(t); } catch (e) {
        throw boundaryError('This looks like JSON but could not be read. Check that the GeoJSON is complete.');
      }
      const ring = ringFromGeoJSON(obj, notes);
      if (!Array.isArray(ring)) throw boundaryError('The polygon has no coordinates.');
      pts = ring.map((c, i) => {
        if (!Array.isArray(c) || !Number.isFinite(Number(c[0])) || !Number.isFinite(Number(c[1]))) {
          throw boundaryError(`Coordinate ${i + 1} in the GeoJSON is not a valid [longitude, latitude] pair.`);
        }
        return [Number(c[1]), Number(c[0])]; // GeoJSON order is [lon, lat]
      });
    } else {
      const lines = t.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      pts = lines.map((line, i) => {
        const p = splitPair(line);
        if (!p) throw boundaryError(`Line ${i + 1} ("${line.slice(0, 40)}") isn't a coordinate pair. Use "latitude, longitude", for example 27.65881, 85.30755.`);
        return p;
      });
      const looksSwapped = pts.every(p => isInNepal(p[1], p[0])) && !pts.every(p => isInNepal(p[0], p[1]));
      if (looksSwapped) {
        pts = pts.map(p => [p[1], p[0]]);
        notes.push('The values looked like "longitude, latitude", so they were swapped.');
      }
    }

    const original = pts;
    pts = original.filter((p, i) => i === 0 || p[0] !== original[i - 1][0] || p[1] !== original[i - 1][1]);
    if (pts.length > 1) {
      const f = pts[0], l = pts[pts.length - 1];
      if (f[0] === l[0] && f[1] === l[1]) pts.pop();
    }
    pts.forEach((p, i) => {
      if (Math.abs(p[0]) > 90 || Math.abs(p[1]) > 180) throw boundaryError(`Point ${i + 1} is out of range for latitude and longitude.`);
    });
    if (pts.length < 3) throw boundaryError(`An outline needs at least three different corners; ${pts.length} found.`);
    if (pts.length > 500) throw boundaryError('That outline has more than 500 points. Simplify it before adding it here.');
    if (!pts.every(p => isInNepal(p[0], p[1]))) notes.push('Some points fall outside Nepal. Check the coordinate order and values.');
    return { vertices: pts, notes };
  }

  /* A fictional outline (based on the original prototype's sample parcel) scaled to targetM2 around a point. */
  const SAMPLE_SHAPE = [[-37, -22], [22, -35], [42, -1], [25, 35], [-24, 28], [-45, 1]];
  function sampleOutline(lat, lon, targetM2 = 1800) {
    const origin = [lat, lon];
    const raw = SAMPLE_SHAPE.map(([x, y]) => fromLocal(origin, x, -y));
    const k = Math.sqrt(targetM2 / polygonMetrics(raw).area);
    return SAMPLE_SHAPE.map(([x, y]) => fromLocal(origin, x * k, -y * k));
  }

  function toGeoJSON(vertices, properties = {}) {
    const ring = vertices.map(v => [Number(v[1].toFixed(7)), Number(v[0].toFixed(7))]);
    ring.push(ring[0].slice());
    return { type: 'Feature', properties, geometry: { type: 'Polygon', coordinates: [ring] } };
  }

  TS.geo = {
    NEPAL, isInNepal, parseCoordinate, splitPair, validateLocation, formatCoord, formatPoint,
    toLocal, fromLocal, polygonMetrics, pointInPolygon, parseBoundaryText, sampleOutline, toGeoJSON
  };
})(window.TerraScope = window.TerraScope || {});
