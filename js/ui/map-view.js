/* ============================================================================
   TerraScope · schematic site-plan view
   ----------------------------------------------------------------------------
   A to-scale plan centred on the entered point, with a measuring grid, scale
   bar and the parcel outline. The background is deliberately blank: it shows
   no terrain, roads, rivers or buildings, because none are known for the site.

   To use a real basemap later (e.g. Leaflet or MapLibre), write an adapter that
   exposes the same methods: setSite, setBoundary, fit, startSketch,
   cancelSketch, isSketching, sketchCount. The app only talks to this interface.
   ========================================================================== */
(function (TS) {
  'use strict';
  const SVGNS = 'http://www.w3.org/2000/svg';
  const H = 400;                                // view height in SVG units; width follows container
  const NICE = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];
  const MIN_MPU = 0.05, MAX_MPU = 20;           // metres per SVG unit

  TS.createMapView = function createMapView(el, opts = {}) {
    let W = 700;
    let site = null;            // [lat, lon]
    let boundary = null;        // { vertices, isSample }
    let context = null;         // { lines: [{coords, kind, major}], points: [{coord, kind, label}] }
    let mpu = 1;
    let sketch = null;          // array of [lat, lon] while sketching
    let cursor = null;          // { x, y } SVG units
    const pid = 'tsHatch' + Math.random().toString(36).slice(2, 8);
    const notify = (name, ...args) => { if (typeof opts[name] === 'function') opts[name](...args); };

    el.classList.add('ts-map');
    el.innerHTML = `
      <svg class="ts-map-svg" role="img" aria-label="Schematic site plan centred on the entered point">
        <defs>
          <pattern id="${pid}" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
            <line x1="0" y1="0" x2="0" y2="14" class="ts-map-hatch"></line>
          </pattern>
        </defs>
        <rect class="ts-map-bg" x="0" y="0" height="${H}"></rect>
        <rect class="ts-map-bg-hatch" x="0" y="0" height="${H}" fill="url(#${pid})"></rect>
        <g data-l="grid"></g><g data-l="context"></g><g data-l="parcel"></g><g data-l="pin"></g><g data-l="sketch"></g><g data-l="furniture"></g>
      </svg>
      <div class="ts-map-chip" data-l="chip">Schematic plan · background is not a real map</div>
      <div class="ts-map-legend" data-l="legend" hidden>
        <span><i class="ts-lg-road"></i>Road</span><span><i class="ts-lg-water"></i>Waterway</span><span><i class="ts-lg-open"></i>Open area</span><span><i class="ts-lg-poi"></i>Facility</span><span><i class="ts-lg-inc">×</i>Recorded incident</span><span class="ts-lg-src">© OpenStreetMap · BIPAD</span>
      </div>
      <div class="ts-map-controls" role="group" aria-label="Map zoom">
        <button type="button" data-map="in" aria-label="Zoom in" title="Zoom in">+</button>
        <button type="button" data-map="out" aria-label="Zoom out" title="Zoom out">−</button>
        <button type="button" data-map="fit" aria-label="Fit to site" title="Fit to site">⤢</button>
      </div>
      <div class="ts-map-empty" data-l="empty"><span class="ts-map-empty-icon" aria-hidden="true">⌖</span><strong>No location yet</strong><span>Enter a valid latitude and longitude to place the site point.</span></div>
      <div class="ts-map-sketchbar" data-l="sketchbar" hidden>
        <span data-l="sketchText" aria-live="polite"></span>
        <div><button type="button" data-map="undo">Undo</button><button type="button" data-map="cancel">Cancel</button><button type="button" data-map="finish" class="is-primary">Finish outline</button></div>
      </div>`;

    const svg = el.querySelector('svg');
    const layer = name => el.querySelector(`[data-l="${name}"]`);
    const node = (tag, attrs, parent) => {
      const n = document.createElementNS(SVGNS, tag);
      Object.entries(attrs || {}).forEach(([k, v]) => n.setAttribute(k, v));
      if (parent) parent.appendChild(n);
      return n;
    };

    const cx = () => W / 2;
    const cy = () => H / 2;
    function project(p) {
      const m = TS.geo.toLocal(site, p);
      return { x: cx() + m.x / mpu, y: cy() - m.y / mpu };
    }
    function unproject(x, y) {
      return TS.geo.fromLocal(site, (x - cx()) * mpu, -(y - cy()) * mpu);
    }
    function toSvgPoint(evt) {
      const pt = svg.createSVGPoint();
      pt.x = evt.clientX; pt.y = evt.clientY;
      const ctm = svg.getScreenCTM();
      return ctm ? pt.matrixTransform(ctm.inverse()) : { x: cx(), y: cy() };
    }
    const unitsPerPx = () => H / Math.max(1, el.clientHeight);

    function resize() {
      const w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return;
      W = Math.round(H * (w / h));
      svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      svg.querySelectorAll('.ts-map-bg, .ts-map-bg-hatch').forEach(r => r.setAttribute('width', W));
      render();
    }

    function renderGrid() {
      const g = layer('grid');
      g.textContent = '';
      if (!site) return;
      const step = NICE.find(n => n / mpu >= 40) || NICE[NICE.length - 1];
      const px = step / mpu;
      for (let k = -Math.ceil(cx() / px); k <= Math.ceil(cx() / px); k++) {
        const x = cx() + k * px;
        node('line', { x1: x, y1: 0, x2: x, y2: H, class: k === 0 ? 'ts-grid-axis' : 'ts-grid' }, g);
      }
      for (let k = -Math.ceil(cy() / px); k <= Math.ceil(cy() / px); k++) {
        const y = cy() + k * px;
        node('line', { x1: 0, y1: y, x2: W, y2: y, class: k === 0 ? 'ts-grid-axis' : 'ts-grid' }, g);
      }
      return step;
    }

    /* SVG units per screen pixel, so labels and markers keep a constant on-screen size. */
    const k = () => unitsPerPx();

    function renderFurniture(gridStep) {
      const g = layer('furniture');
      g.textContent = '';
      if (!site) return;
      const u = k();
      // North arrow
      const n = node('g', { transform: `translate(${26 * u} ${64 * u}) scale(${u})`, class: 'ts-north' }, g);
      node('path', { d: 'M0 -18 L7 6 L0 1 L-7 6 Z' }, n);
      node('text', { x: 0, y: 20, 'text-anchor': 'middle' }, n).textContent = 'N';
      // Scale bar
      const len = NICE.find(v => v / mpu >= 70 * u) || NICE[NICE.length - 1];
      const px = len / mpu;
      const x0 = 20 * u, y0 = H - 20 * u;
      const s = node('g', { class: 'ts-scalebar', 'font-size': 11 * u, 'stroke-width': 2 * u }, g);
      node('rect', { x: x0 - 9 * u, y: y0 - 26 * u, width: px + 18 * u + 66 * u, height: 36 * u, rx: 6 * u, class: 'ts-scale-bg' }, s);
      node('path', { d: `M${x0} ${y0 - 5 * u} V${y0} H${x0 + px} V${y0 - 5 * u}` }, s);
      node('text', { x: x0, y: y0 - 10 * u }, s).textContent = `${len} m`;
      node('text', { x: x0 + px + 10 * u, y: y0 - 2 * u, class: 'ts-scale-note' }, s).textContent = `grid ${gridStep} m`;
    }

    function renderContext() {
      const g = layer('context');
      g.textContent = '';
      const has = !!(site && context);
      layer('legend').hidden = !has;
      layer('chip').textContent = has ? 'OpenStreetMap features · no imagery or terrain' : 'Schematic plan · background is not a real map';
      if (!has) return;
      const u = k();
      const margin = 50 * u;
      const visible = p => p.x > -margin && p.x < W + margin && p.y > -margin && p.y < H + margin;
      (context.areas || []).forEach(a => {
        const pts = a.ring.map(project);
        if (!pts.some(visible)) return;
        node('polygon', { points: pts.map(p => `${p.x},${p.y}`).join(' '), class: 'ts-ctx-open', 'stroke-width': 1 * u }, g);
      });
      const sorted = context.lines.slice().sort((a, b) => (a.kind === 'water') - (b.kind === 'water'));
      sorted.forEach(line => {
        const pts = line.coords.map(project);
        if (!pts.some(visible)) return;
        const cls = line.kind === 'water' ? 'ts-ctx-water' : line.major ? 'ts-ctx-road is-major' : 'ts-ctx-road';
        node('polyline', { points: pts.map(p => `${p.x},${p.y}`).join(' '), class: cls, 'stroke-width': (line.kind === 'water' ? 2.5 : line.major ? 5 : 3.2) * u }, g);
      });
      context.points.forEach(pt => {
        const p = project(pt.coord);
        if (!visible(p)) return;
        if (pt.kind === 'incident') {
          const r = 4 * u;
          node('path', { d: `M${p.x - r} ${p.y - r}L${p.x + r} ${p.y + r}M${p.x + r} ${p.y - r}L${p.x - r} ${p.y + r}`, class: 'ts-ctx-incident', 'stroke-width': 2 * u }, g);
          return;
        }
        node('circle', { cx: p.x, cy: p.y, r: 4.5 * u, 'stroke-width': 1.5 * u, class: `ts-ctx-poi is-${pt.kind}` }, g);
        if (pt.label) node('text', { x: p.x + 7 * u, y: p.y + 3.5 * u, 'font-size': 10 * u, 'stroke-width': 3 * u, class: 'ts-ctx-label' }, g).textContent = pt.label;
      });
    }

    function renderPin() {
      const g = layer('pin');
      g.textContent = '';
      if (!site) return;
      const u = k();
      node('circle', { cx: cx(), cy: cy(), r: 14 * u, class: 'ts-pin-halo' }, g);
      node('circle', { cx: cx(), cy: cy(), r: 6 * u, class: 'ts-pin-dot' }, g);
      node('circle', { cx: cx(), cy: cy(), r: 2.4 * u, class: 'ts-pin-core' }, g);
      node('text', { x: cx() + 12 * u, y: cy() - 12 * u, 'font-size': 10 * u, 'stroke-width': 3 * u, class: 'ts-pin-label' }, g).textContent = 'SITE POINT';
    }

    function renderParcel() {
      const g = layer('parcel');
      g.textContent = '';
      if (!site || !boundary) return;
      const pts = boundary.vertices.map(project);
      node('polygon', { points: pts.map(p => `${p.x},${p.y}`).join(' '), class: boundary.isSample ? 'ts-parcel is-sample' : 'ts-parcel' }, g);
      const u = k();
      pts.forEach(p => node('circle', { cx: p.x, cy: p.y, r: 3 * u, 'stroke-width': 1.5 * u, class: 'ts-parcel-vertex' }, g));
      if (boundary.isSample) {
        const minY = Math.min(...pts.map(p => p.y));
        const midX = pts.reduce((s, p) => s + p.x, 0) / pts.length;
        node('text', { x: midX, y: minY - 8, 'text-anchor': 'middle', 'font-size': 10 * u, class: 'ts-parcel-label' }, g).textContent = 'SAMPLE OUTLINE · FICTIONAL';
      }
    }

    function renderSketch() {
      const g = layer('sketch');
      g.textContent = '';
      const bar = layer('sketchbar');
      bar.hidden = !sketch;
      el.classList.toggle('is-sketching', !!sketch);
      if (!sketch || !site) return;
      const pts = sketch.map(project);
      const line = pts.slice();
      if (cursor) line.push(cursor);
      if (line.length > 1) node('polyline', { points: line.map(p => `${p.x},${p.y}`).join(' '), class: 'ts-sketch-line' }, g);
      if (pts.length >= 3 && cursor) {
        node('line', { x1: cursor.x, y1: cursor.y, x2: pts[0].x, y2: pts[0].y, class: 'ts-sketch-close' }, g);
      }
      pts.forEach((p, i) => node('circle', { cx: p.x, cy: p.y, r: (i === 0 ? 7 : 4.5) * k(), 'stroke-width': 2 * k(), class: i === 0 ? 'ts-sketch-pt is-first' : 'ts-sketch-pt' }, g));
      const n = sketch.length;
      layer('sketchText').textContent = n < 3
        ? `Click the map to place corner ${n + 1}.${n === 0 ? ' Start at any corner of the plot.' : ''}`
        : `${n} corners placed. Click the first corner or select Finish to close the outline.`;
      el.querySelector('[data-map="finish"]').disabled = n < 3;
      el.querySelector('[data-map="undo"]').disabled = n === 0;
    }

    function render() {
      layer('empty').hidden = !!site;
      el.classList.toggle('is-empty', !site);
      const step = renderGrid();
      renderContext();
      renderParcel();
      renderPin();
      renderSketch();
      renderFurniture(step);
    }

    function setZoom(next) {
      mpu = Math.min(MAX_MPU, Math.max(MIN_MPU, next));
      render();
    }

    function fit() {
      if (!site) return;
      const pts = (boundary ? boundary.vertices : []).concat(sketch || []);
      if (!pts.length) { setZoom(1); return; }
      let mx = 0, my = 0;
      pts.forEach(p => { const m = TS.geo.toLocal(site, p); mx = Math.max(mx, Math.abs(m.x)); my = Math.max(my, Math.abs(m.y)); });
      setZoom(Math.max(mx / (0.38 * W), my / (0.36 * H), MIN_MPU));
    }

    function finishSketch() {
      if (!sketch || sketch.length < 3) return;
      const vertices = sketch;
      sketch = null; cursor = null;
      render();
      notify('onSketchFinish', vertices);
    }
    function cancelSketch(silent) {
      if (!sketch) return;
      sketch = null; cursor = null;
      render();
      if (!silent) notify('onSketchCancel');
    }

    svg.addEventListener('click', evt => {
      if (!sketch || !site) return;
      const p = toSvgPoint(evt);
      if (sketch.length >= 3) {
        const first = project(sketch[0]);
        if (Math.hypot(p.x - first.x, p.y - first.y) < 14 * unitsPerPx()) { finishSketch(); return; }
      }
      sketch.push(unproject(p.x, p.y));
      render();
      notify('onSketchChange', sketch.length);
    });
    svg.addEventListener('pointermove', evt => {
      if (!sketch) return;
      cursor = toSvgPoint(evt);
      renderSketch();
    });
    svg.addEventListener('pointerleave', () => { if (sketch) { cursor = null; renderSketch(); } });

    el.addEventListener('click', evt => {
      const btn = evt.target.closest('[data-map]');
      if (!btn) return;
      const action = btn.dataset.map;
      if (action === 'in') setZoom(mpu / 2);
      else if (action === 'out') setZoom(mpu * 2);
      else if (action === 'fit') fit();
      else if (action === 'undo' && sketch) { sketch.pop(); render(); notify('onSketchChange', sketch.length); }
      else if (action === 'cancel') cancelSketch();
      else if (action === 'finish') finishSketch();
    });
    el.addEventListener('keydown', evt => {
      if (!sketch) return;
      if (evt.key === 'Escape') { evt.preventDefault(); cancelSketch(); }
      else if ((evt.key === 'Backspace' || evt.key === 'Delete') && !/INPUT|TEXTAREA/.test(evt.target.tagName)) { evt.preventDefault(); sketch.pop(); render(); notify('onSketchChange', sketch.length); }
      else if (evt.key === 'Enter' && sketch.length >= 3 && evt.target.tagName !== 'BUTTON') { evt.preventDefault(); finishSketch(); }
    });

    if ('ResizeObserver' in window) new ResizeObserver(resize).observe(el);
    else window.addEventListener('resize', resize);
    resize();

    return {
      setSite(lat, lon) {
        site = (lat == null || lon == null) ? null : [lat, lon];
        if (!site) cancelSketch(true);
        render();
      },
      setBoundary(b) { boundary = b && b.vertices ? b : null; render(); },
      setContext(c) { context = c && (c.lines.length || c.points.length || (c.areas || []).length) ? c : null; render(); },
      fit,
      startSketch() {
        if (!site) return false;
        sketch = [];
        cursor = null;
        if (mpu > 1) setZoom(0.5); else render();
        el.setAttribute('tabindex', '-1');
        el.focus({ preventScroll: true });
        return true;
      },
      cancelSketch: () => cancelSketch(true),
      isSketching: () => !!sketch,
      sketchCount: () => (sketch ? sketch.length : 0)
    };
  };
})(window.TerraScope = window.TerraScope || {});
