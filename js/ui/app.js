/* ============================================================================
   TerraScope 2.0 · map-first application
   TerraScope.mount(el, { provider }) → fullscreen map, floating controls,
   Analyze site → suitability dashboard → optional downloadable report.
   ========================================================================== */
(function (TS) {
  'use strict';
  const esc = s => TS.util.escapeHtml(s);

  const ICON = {
    search: '<path d="M11 4a7 7 0 1 0 4.4 12.4l4.1 4.1 1.4-1.4-4.1-4.1A7 7 0 0 0 11 4Zm0 2a5 5 0 1 1 0 10 5 5 0 0 1 0-10Z"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-7.2 8.6L12 15.6l7.2-4 1.8 1-9 5-9-5 1.8-1Zm0 4L12 19.6l7.2-4 1.8 1-9 5-9-5 1.8-1Z"/>',
    locate: '<path d="M11 2h2v3.1A7 7 0 0 1 18.9 11H22v2h-3.1A7 7 0 0 1 13 18.9V22h-2v-3.1A7 7 0 0 1 5.1 13H2v-2h3.1A7 7 0 0 1 11 5.1V2Zm1 5a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm0 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4Z"/>',
    draw: '<path d="M5 4h4v2H7.4l9.2 9.2V13h2v4h-4v-2h1.6L7 5.8V8H5V4Zm-1 14h4v2H4v-2Zm12-14h4v4h-2V6h-2V4Z"/>',
    plus: '<path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6V5Z"/>', minus: '<path d="M5 11h14v2H5z"/>'
  };
  const svg = (name, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICON[name]}</svg>`;

  TS.mount = function mount(target, options = {}) {
    const root = typeof target === 'string' ? document.querySelector(target) : target;
    const provider = options.provider || TS.providers.createPublicProvider();
    const cfg = TS.mapConfig;
    root.classList.add('ts');
    root.innerHTML = `
      <div class="ts-map" data-ref="map"></div>
      <form class="ts-search" data-ref="searchForm" role="search">
        <span class="ts-logo" aria-hidden="true"><svg viewBox="0 0 32 32"><path d="M4 23.5 12.7 8l5.1 9.1 3.2-5.6L28 23.5H4Z"/></svg></span>
        <label class="ts-sr" for="ts-q">Search a place or enter coordinates</label>
        <input id="ts-q" data-ref="q" type="search" autocomplete="off" placeholder="Search a place or enter lat, lon" />
        <button type="submit" class="ts-icon-btn" aria-label="Search">${svg('search')}</button>
        <ul class="ts-results" data-ref="results" hidden></ul>
      </form>
      <div class="ts-tools" role="toolbar" aria-label="Map tools">
        <button type="button" class="ts-tool" data-action="layers" aria-label="Layers" aria-expanded="false" title="Layers">${svg('layers')}</button>
        <button type="button" class="ts-tool" data-action="locate" aria-label="Use my location" title="My location">${svg('locate')}</button>
        <button type="button" class="ts-tool" data-action="draw" aria-label="Draw parcel" title="Draw parcel">${svg('draw')}</button>
        <span class="ts-tool-gap"></span>
        <button type="button" class="ts-tool" data-action="zoom-in" aria-label="Zoom in">${svg('plus')}</button>
        <button type="button" class="ts-tool" data-action="zoom-out" aria-label="Zoom out">${svg('minus')}</button>
      </div>
      <div class="ts-layers" data-ref="layers" hidden>
        <p class="ts-kicker">Base map</p>
        <div class="ts-seg">${cfg.basemaps.map((b, i) => `<button type="button" data-basemap="${b.id}" aria-pressed="${i === 0}">${esc(b.label)}</button>`).join('')}</div>
        <p class="ts-kicker">Overlays</p>
        ${cfg.overlays.map(o => `<label class="ts-check${o.needsAnalysis ? ' needs-analysis' : ''}"><input type="checkbox" data-overlay="${o.id}" ${o.kind === 'context' ? 'checked' : ''}><span>${esc(o.label)}${o.needsAnalysis ? '<small>after analysis</small>' : o.minZoom ? '<small>appears when zoomed in</small>' : ''}</span></label>`).join('')}
        <div class="ts-legend" data-ref="legend" hidden></div>
        ${cfg.unavailableOverlays.map(t => `<p class="ts-note">${esc(t)}</p>`).join('')}
      </div>
      <div class="ts-bottom">
        <p class="ts-hint" data-ref="hint">Click the map or search to choose a site</p>
        <div class="ts-sketchbar" data-ref="sketchbar" hidden>
          <span data-ref="sketchText"></span>
          <button type="button" data-action="undo">Undo</button><button type="button" data-action="cancel-draw">Cancel</button><button type="button" class="is-primary" data-action="finish-draw">Finish</button>
        </div>
        <button type="button" class="ts-analyze" data-action="analyze" disabled>Analyze site</button>
      </div>
      <aside class="ts-panel" data-ref="panel" hidden aria-live="polite"></aside>
      <div class="ts-toast" data-ref="toast" role="status"></div>`;
    const ref = n => root.querySelector(`[data-ref="${n}"]`);

    const state = { site: null, outline: null, sketch: null, label: '', busy: false, result: null, assessment: null, analysed: null, selectedUse: null, seq: 0, collapsed: false };

    /* ---------- toast ---------- */
    let tt;
    const toast = msg => { const t = ref('toast'); t.textContent = msg; t.classList.add('is-on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('is-on'), 3200); };

    /* ---------- map ---------- */
    const map = L.map(ref('map'), { zoomControl: false, maxZoom: 20, worldCopyJump: true }).setView(cfg.view.center, cfg.view.zoom);
    map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
    L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);
    ['ts-hazard', 'ts-context', 'ts-parcel', 'ts-site'].forEach((n, i) => { map.createPane(n).style.zIndex = 350 + i * 60; });

    const basemaps = {};
    cfg.basemaps.forEach(b => {
      basemaps[b.id] = L.layerGroup(b.layers.map((l, i) => L.tileLayer(l.url, { maxNativeZoom: l.maxNativeZoom, maxZoom: 20, attribution: i ? '' : b.attribution })));
    });
    let currentBase = cfg.basemaps[0].id;
    basemaps[currentBase].addTo(map);

    const overlayLayers = {};
    cfg.overlays.forEach(o => {
      overlayLayers[o.id] = o.kind === 'tiles'
        ? L.tileLayer(o.url, { pane: 'ts-hazard', opacity: o.opacity, maxNativeZoom: o.maxNativeZoom, maxZoom: 20, attribution: o.attribution, ...(o.tileSize ? { tileSize: o.tileSize, zoomOffset: o.zoomOffset, minNativeZoom: o.minNativeZoom, bounds: [[TS.geo.NEPAL.minLat, TS.geo.NEPAL.minLon], [TS.geo.NEPAL.maxLat, TS.geo.NEPAL.maxLon]] } : {}) })
        : (o.kind === 'infra' || o.kind === 'register') ? L.layerGroup() : L.layerGroup().addTo(map);
    });

    const pin = L.marker([0, 0], { icon: L.divIcon({ className: 'ts-pin', html: '<span></span>', iconSize: [30, 30], iconAnchor: [15, 15] }), draggable: true, pane: 'ts-site', keyboard: true, title: 'Site (drag to adjust)' });
    pin.on('dragend', () => { const p = pin.getLatLng(); setSite(p.lat, p.lng, { keepView: true, label: '' }); });
    let outlineLayer = null;
    const sketchLayer = L.layerGroup().addTo(map);

    function setSite(lat, lon, { keepView = false, label = '', zoom, keepOutline = false } = {}) {
      // A parcel belongs to its site: moving the site out of it would mix distances from two places.
      if (state.outline && !keepOutline && !TS.geo.polygonMetrics(state.outline, [lat, lon]).pinInside) {
        setOutline(null);
        toast('Parcel removed: the new site is outside it.');
      }
      state.site = [+lat.toFixed(6), +lon.toFixed(6)];
      state.label = label;
      pin.setLatLng(state.site);
      if (!map.hasLayer(pin)) pin.addTo(map);
      if (!keepView) map.setView(state.site, zoom || Math.max(map.getZoom(), cfg.view.siteZoom));
      if (!TS.geo.isInNepal(lat, lon)) toast('This point is outside Nepal. TerraScope is designed for sites in Nepal.');
      updateControls();
      markStale();
    }

    function setOutline(vertices) {
      state.outline = vertices;
      if (outlineLayer) outlineLayer.remove();
      outlineLayer = vertices ? L.polygon(vertices, { pane: 'ts-parcel', color: '#ffd166', weight: 2.5, fillColor: '#ffd166', fillOpacity: 0.12 }).addTo(map) : null;
      if (vertices) {
        const m = TS.geo.polygonMetrics(vertices);
        if (!state.site || !TS.geo.polygonMetrics(vertices, state.site).pinInside) setSite(m.centroid[0], m.centroid[1], { keepView: true, keepOutline: true });
        map.fitBounds(outlineLayer.getBounds().pad(0.5), { maxZoom: 19 });
        toast(`Parcel drawn: ${TS.units.describe(m.area, 'ropani')}`);
      }
      markStale();
    }

    /* The panel and the report always describe state.analysed, the site the scores were calculated for.
       The panel is stale when the pin or parcel no longer matches it. */
    function markStale() {
      const a = state.analysed;
      if (!a || ref('panel').dataset.state !== 'ready') return;
      const same = state.site && state.site[0] === a.site.lat && state.site[1] === a.site.lon && state.outline === a.outline;
      ref('panel').classList.toggle('is-stale', !same);
    }

    function updateControls() {
      ref('hint').hidden = !!state.site || !!state.sketch;
      root.querySelector('[data-action="analyze"]').disabled = !state.site || state.busy || !!state.sketch;
      root.querySelector('[data-action="analyze"]').textContent = state.busy ? 'Analyzing…' : (state.assessment ? 'Analyze again' : 'Analyze site');
    }

    /* ---------- map clicks: place pin or add sketch vertex ---------- */
    map.on('click', e => {
      if (state.sketch) { state.sketch.push([e.latlng.lat, e.latlng.lng]); renderSketch(); return; }
      setSite(e.latlng.lat, e.latlng.lng, { keepView: true });
    });

    /* ---------- parcel drawing ---------- */
    function renderSketch() {
      sketchLayer.clearLayers();
      ref('sketchbar').hidden = !state.sketch;
      root.classList.toggle('is-drawing', !!state.sketch);
      if (!state.sketch) { updateControls(); return; }
      const pts = state.sketch;
      if (pts.length > 1) L.polyline(pts.concat(pts.length > 2 ? [pts[0]] : []), { color: '#ffd166', weight: 2.5, dashArray: '6 5', interactive: false }).addTo(sketchLayer);
      pts.forEach((p, i) => {
        const mk = L.circleMarker(p, { radius: i ? 5 : 7, color: '#ffd166', weight: 2.5, fillColor: '#fff', fillOpacity: 1 }).addTo(sketchLayer);
        if (!i) mk.on('click', ev => { L.DomEvent.stopPropagation(ev); finishSketch(); });
      });
      ref('sketchText').textContent = crosses(pts) ? 'The parcel lines cross. Undo a corner, or carry on if the shape is not finished.' : pts.length < 3 ? `Click corner ${pts.length + 1} of the parcel` : `${pts.length} corners · click the first corner or Finish`;
      root.querySelector('[data-action="finish-draw"]').disabled = pts.length < 3;
      updateControls();
    }
    const crosses = pts => pts.length > 3 && TS.geo.polygonMetrics(pts).selfIntersects;
    function finishSketch() {
      if (!state.sketch || state.sketch.length < 3) return;
      // Area and "inside the parcel" have no clear meaning when the outline crosses itself.
      if (crosses(state.sketch)) { toast('The parcel lines cross each other. Undo the last corner and go around the edge in order.'); return; }
      const v = state.sketch; state.sketch = null; renderSketch(); setOutline(v);
    }

    /* ---------- search: place names (OSM Nominatim) or coordinates ---------- */
    async function search(q) {
      const list = ref('results');
      const pair = TS.geo.splitPair(q);
      if (pair) {
        let [lat, lon] = pair;
        if (!TS.geo.isInNepal(lat, lon) && TS.geo.isInNepal(lon, lat)) [lat, lon] = [lon, lat];
        if (Math.abs(lat) > 90 || Math.abs(lon) > 180) { toast('Those coordinates are out of range.'); return; }
        list.hidden = true; setSite(lat, lon); return;
      }
      if (q.trim().length < 2) return;
      list.hidden = false; list.innerHTML = '<li class="ts-muted">Searching…</li>';
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=np&limit=6&accept-language=en&q=${encodeURIComponent(q)}`);
        if (!res.ok) throw new Error();
        const items = await res.json();
        list.innerHTML = items.length
          ? items.map((it, i) => `<li><button type="button" data-result="${i}"><strong>${esc(it.name || it.display_name.split(',')[0])}</strong><small>${esc(it.display_name)}</small></button></li>`).join('')
          : '<li class="ts-muted">No places found in Nepal. Try another name or enter coordinates.</li>';
        list.onclick = ev => {
          const b = ev.target.closest('[data-result]'); if (!b) return;
          const it = items[+b.dataset.result];
          list.hidden = true;
          setSite(+it.lat, +it.lon, { label: it.name || it.display_name.split(',')[0], zoom: 16 });
        };
      } catch (e) { list.innerHTML = '<li class="ts-muted">Search is unavailable right now. Enter coordinates instead.</li>'; }
    }
    ref('searchForm').addEventListener('submit', e => { e.preventDefault(); search(ref('q').value); });
    ref('q').addEventListener('input', () => { if (!ref('q').value) ref('results').hidden = true; });

    /* ---------- context layers from the analysis ---------- */
    const KIND = { health: '#ff6b6b', education: '#ffb84d', emergency: '#5aa9ff', everyday: '#9be564' };
    function drawContext(c) {
      ['roads', 'amenities', 'incidents'].forEach(id => overlayLayers[id].clearLayers());
      if (!c) return;
      (c.lines || []).forEach(l => L.polyline(l.coords, l.kind === 'water'
        ? { pane: 'ts-context', color: '#4fc3f7', weight: 3, opacity: 0.9 }
        : { pane: 'ts-context', color: l.major ? '#ffd166' : '#ffffff', weight: l.major ? 3.5 : 2, opacity: 0.7 })
        .bindTooltip(esc(l.name || (l.kind === 'water' ? 'Waterway' : 'Road')), { sticky: true }).addTo(overlayLayers.roads));
      (c.areas || []).forEach(a => L.polygon(a.ring, { pane: 'ts-context', color: '#7fd17a', weight: 1.5, fillOpacity: 0.25 }).bindTooltip(esc(a.label || 'Open space'), { sticky: true }).addTo(overlayLayers.amenities));
      (c.points || []).forEach(p => {
        if (p.kind === 'incident') {
          L.circleMarker(p.coord, { pane: 'ts-context', radius: 5, color: '#fff', weight: 1.5, fillColor: '#e5484d', fillOpacity: 0.95 }).bindPopup(`<strong>${esc(p.title)}</strong><br>${esc(p.detail)}`).addTo(overlayLayers.incidents);
        } else {
          L.circleMarker(p.coord, { pane: 'ts-context', radius: p.label ? 6 : 4, color: '#111', weight: 1, fillColor: KIND[p.kind] || '#ccc', fillOpacity: 1 })
            .bindTooltip(esc([p.type, p.name].filter(Boolean).join(': ')), { direction: 'top' }).addTo(overlayLayers.amenities);
        }
      });
    }

    /* ---------- power lines, planned projects and the project register (drawn for the visible map) ---------- */
    const kvColor = kv => { const b = TS.method.power.voltageBands.find(([min]) => kv != null && kv >= min); return b ? b[1] : '#adb5bd'; };
    const safeUrl = u => (/^https?:\/\//.test(u || '') ? u : '');
    const infraSeq = {};
    async function refreshInfra(id) {
      const o = cfg.overlays.find(x => x.id === id), group = overlayLayers[id];
      if (!o || !map.hasLayer(group)) return;
      const seq = infraSeq[id] = (infraSeq[id] || 0) + 1;
      if (o.kind === 'register') {
        if (group.getLayers().length) return;
        const reg = await TS.sources.infrastructure.register();
        if (seq !== infraSeq[id]) return;
        (reg.projects || []).forEach(p => {
          const col = p.status === 'proposed' ? '#1c7ed6' : '#e8590c';
          L.circle([p.lat, p.lon], { pane: 'ts-context', radius: (p.radiusKm || 0) * 1000, color: col, weight: 1.5, dashArray: '6 5', fillColor: col, fillOpacity: 0.1, interactive: false }).addTo(group);
          L.circleMarker([p.lat, p.lon], { pane: 'ts-context', radius: 7, color: '#fff', weight: 2, fillColor: col, fillOpacity: 1 })
            .bindPopup(`<strong>${esc(p.name)}</strong><br>${esc(p.status)} · location ${esc(p.precision || 'approximate')}<br>${esc(p.summary)}<br><small>Checked ${esc(p.checked || '')}${safeUrl(p.source) ? ` · <a href="${esc(safeUrl(p.source))}" target="_blank" rel="noopener">source</a>` : ''}</small>`).addTo(group);
        });
        return;
      }
      if (map.getZoom() < o.minZoom) { group.clearLayers(); return; }
      const b = map.getBounds(), bounds = { s: b.getSouth(), w: b.getWest(), n: b.getNorth(), e: b.getEast() };
      let data;
      try { data = await TS.sources.infrastructure.load(o.id === 'power' ? 'power' : 'future', bounds); }
      catch (e) { if (seq === infraSeq[id]) toast(`${o.label}: data could not be loaded right now.`); return; }
      if (seq !== infraSeq[id] || !map.hasLayer(group)) return;
      group.clearLayers();
      if (o.id === 'power') {
        data.lines.forEach(l => L.polyline(l.coords, { pane: 'ts-context', color: kvColor(l.kv), weight: l.kv >= 132 ? 3.5 : l.kind === 'minor_line' ? 1.5 : 2.5, opacity: 0.9, dashArray: l.underground ? '3 5' : null })
          .bindTooltip(esc(`${l.kv == null ? 'Power line' : l.kv + ' kV line'}${l.name ? ' · ' + l.name : ''}${l.operator ? ' · ' + l.operator : ''}`), { sticky: true }).addTo(group));
        data.points.forEach(p => L.circleMarker(p.coord, { pane: 'ts-context', radius: p.kind === 'substation' ? 6 : 5, color: '#111', weight: 1.5, fillColor: p.kind === 'substation' ? '#ffd43b' : '#74c0fc', fillOpacity: 1 })
          .bindTooltip(esc(`${p.kind === 'substation' ? 'Substation' : 'Power plant'}${p.name ? ': ' + p.name : ''}${p.kv ? ' · ' + p.kv + ' kV' : ''}${p.source ? ' · ' + p.source : ''}`), { direction: 'top' }).addTo(group));
      } else {
        const MODE = { road: 'Road', rail: 'Railway', power: 'Power line', aeroway: 'Airport works', area: 'Building site' };
        data.features.forEach(f => {
          const col = f.status === 'proposed' ? '#1c7ed6' : '#e8590c';
          const tip = esc(`${MODE[f.mode] || 'Project'} ${f.status === 'proposed' ? 'proposed' : 'under construction'}${f.what ? ' (' + f.what + ')' : ''}${f.name ? ' · ' + f.name : ''}${f.opening ? ' · due ' + f.opening : ''}`);
          (f.area ? L.polygon(f.coords, { pane: 'ts-context', color: col, weight: 2, dashArray: '4 4', fillColor: col, fillOpacity: 0.18 })
            : L.polyline(f.coords, { pane: 'ts-context', color: col, weight: 4, opacity: 0.9, dashArray: f.status === 'proposed' ? '2 8' : '10 6', lineCap: 'round' })).bindTooltip(tip, { sticky: true }).addTo(group);
        });
      }
    }
    let infraTimer;
    map.on('moveend', () => { clearTimeout(infraTimer); infraTimer = setTimeout(() => cfg.overlays.filter(o => o.kind === 'infra').forEach(o => refreshInfra(o.id)), 350); });

    /* ---------- analysis ---------- */
    async function analyze() {
      if (!state.site || state.busy) return;
      const seq = ++state.seq;
      state.busy = true; state.collapsed = false; updateControls();
      const panel = ref('panel');
      panel.hidden = false; panel.classList.remove('is-stale', 'is-collapsed'); root.classList.add('has-panel');
      const site = { lat: state.site[0], lon: state.site[1] };
      const run = { site, outline: state.outline, label: state.label };
      TS.dashboard.loading(panel, { site, label: run.label, steps: provider.steps, step: 0 });
      try {
        // The place name is only a label: don't hold the results for it, fill it in when it arrives.
        const labelled = run.label ? null : reverseGeocode(site).then(l => {
          if (seq !== state.seq || !l) return;
          run.label = l;
          if (state.analysed === run) renderPanel();
        });
        const result = await provider.screen({
          site, boundary: run.outline ? { vertices: run.outline, isSample: false } : null,
          onProgress: p => { if (seq === state.seq) TS.dashboard.loading(panel, { site, label: run.label, steps: provider.steps, step: p.step, note: p.note }); }
        });
        void labelled;
        if (seq !== state.seq) return;
        state.result = result;
        state.analysed = run;
        state.assessment = TS.suitability.assess(result.profile);
        state.selectedUse = (state.assessment.recommendation.ids[0]) || 'residential';
        drawContext(result.context);
        renderPanel();
      } catch (err) {
        if (seq !== state.seq) return;
        TS.dashboard.error(panel, err && err.message ? err.message : 'Something went wrong.');
      } finally {
        if (seq === state.seq) { state.busy = false; updateControls(); }
      }
    }
    async function reverseGeocode({ lat, lon }) {
      try {
        const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&accept-language=en&lat=${lat}&lon=${lon}`, { signal: AbortSignal.timeout(4000) });
        const j = await r.json();
        const a = j.address || {};
        return [a.suburb || a.village || a.town || a.city_district || a.neighbourhood, a.city || a.municipality || a.county].filter(Boolean).slice(0, 2).join(', ');
      } catch (e) { return ''; }
    }
    function renderPanel() {
      TS.dashboard.render(ref('panel'), {
        ...state.analysed, hasParcel: !!state.outline,
        assessment: state.assessment, result: state.result, selectedUse: state.selectedUse, collapsed: state.collapsed
      });
      markStale();
    }

    /* ---------- events ---------- */
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-action],[data-basemap],[data-use]');
      if (!b) { if (!e.target.closest('.ts-layers,[data-action="layers"]')) closeLayers(); return; }
      if (b.dataset.basemap) {
        map.removeLayer(basemaps[currentBase]); currentBase = b.dataset.basemap; basemaps[currentBase].addTo(map);
        root.querySelectorAll('[data-basemap]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
        return;
      }
      if (b.dataset.use) { state.selectedUse = b.dataset.use; renderPanel(); return; }
      switch (b.dataset.action) {
        case 'analyze': analyze(); break;
        case 'layers': { const l = ref('layers'); l.hidden = !l.hidden; b.setAttribute('aria-expanded', String(!l.hidden)); break; }
        case 'zoom-in': map.zoomIn(); break;
        case 'zoom-out': map.zoomOut(); break;
        case 'locate':
          if (!navigator.geolocation) { toast('Location is not available in this browser.'); break; }
          toast('Finding your location…');
          navigator.geolocation.getCurrentPosition(p => setSite(p.coords.latitude, p.coords.longitude, { label: 'Your location' }),
            () => toast('Location permission was denied or unavailable.'), { enableHighAccuracy: true, timeout: 15000 });
          break;
        case 'draw':
          closeLayers();
          if (state.sketch) { state.sketch = null; renderSketch(); break; }
          if (map.getZoom() < 15) toast('Zoom in close to trace the parcel accurately.');
          state.sketch = []; renderSketch();
          break;
        case 'undo': if (state.sketch) { state.sketch.pop(); renderSketch(); } break;
        case 'cancel-draw': state.sketch = null; renderSketch(); break;
        case 'finish-draw': finishSketch(); break;
        case 'collapse': state.collapsed = !state.collapsed; ref('panel').classList.toggle('is-collapsed', state.collapsed); break;
        case 'close-panel': ref('panel').hidden = true; root.classList.remove('has-panel'); break;
        case 'clear-outline': setOutline(null); if (state.analysed) renderPanel(); toast('Parcel removed.'); break;
        case 'report':
          TS.reportDoc.download({ ...state.analysed, result: state.result, assessment: state.assessment });
          break;
        case 'new-site':
          ref('panel').hidden = true; root.classList.remove('has-panel'); state.assessment = null; state.result = null; state.analysed = null; setOutline(null); drawContext(null);
          map.removeLayer(pin); state.site = null; updateControls(); ref('q').focus();
          break;
        default: break;
      }
    });
    function closeLayers() { ref('layers').hidden = true; root.querySelector('[data-action="layers"]').setAttribute('aria-expanded', 'false'); }

    root.addEventListener('change', e => {
      const id = e.target.dataset && e.target.dataset.overlay; if (!id) return;
      const layer = overlayLayers[id];
      if (e.target.checked) layer.addTo(map); else map.removeLayer(layer);
      const o = cfg.overlays.find(x => x.id === id);
      if (e.target.checked && (o.kind === 'infra' || o.kind === 'register')) {
        if (o.minZoom && map.getZoom() < o.minZoom) toast(`Zoom in to see ${o.label.toLowerCase()} (zoom ${o.minZoom} or closer).`);
        refreshInfra(id);
      }
      // One legend block per ticked overlay that has one.
      const lg = ref('legend');
      const shown = cfg.overlays.filter(x => x.legend && map.hasLayer(overlayLayers[x.id]));
      lg.hidden = !shown.length;
      lg.innerHTML = shown.map(x => `<p>${esc(x.label)}</p>${x.legend.map(([t, c]) => `<span><i style="background:${c}"></i>${esc(t)}</span>`).join('')}`).join('');
    });
    root.addEventListener('keydown', e => {
      if (e.key === 'Escape') { if (state.sketch) { state.sketch = null; renderSketch(); } else closeLayers(); }
    });
    if ('ResizeObserver' in window) new ResizeObserver(() => map.invalidateSize()).observe(root);

    /* ---------- optional ?lat=&lon= deep link ---------- */
    const qp = new URLSearchParams(location.search);
    if (qp.has('lat') && qp.has('lon')) {
      const v = TS.geo.validateLocation(qp.get('lat'), qp.get('lon'));
      if (!v.ok) toast('The coordinates in this link are not valid. Search for a place or click the map.');
      else if (v.warnings.some(w => w.code === 'swapped')) setSite(v.lon, v.lat);
      else setSite(v.lat, v.lon);
    }
    updateControls();
    return { map, analyze, getState: () => state };
  };
})(window.TerraScope = window.TerraScope || {});
