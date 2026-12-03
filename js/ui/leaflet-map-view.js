/* ============================================================================
   TerraScope · Leaflet map view (satellite / street basemap + TerraScope overlays)
   Same interface as the schematic map-view.js, plus:
     opts.onSiteMove(lat, lon)  called when the user drags the pin or places it on the map
   ========================================================================== */
(function (TS) {
  'use strict';

  TS.createLeafletMapView = function createLeafletMapView(el, opts = {}) {
    const L = window.L;
    const cfg = TS.mapConfig;
    const esc = s => TS.util.escapeHtml(s);
    const notify = (name, ...args) => { if (typeof opts[name] === 'function') opts[name](...args); };

    el.classList.add('ts-map', 'ts-lmap');
    el.innerHTML = `
      <div class="ts-lmap-canvas" data-l="canvas"></div>
      <div class="ts-lmap-hint" data-l="hint">Enter coordinates, or select <strong>Place point</strong> and click the site on the map.</div>
      <div class="ts-map-sketchbar" data-l="sketchbar" hidden>
        <span data-l="sketchText" aria-live="polite"></span>
        <div><button type="button" data-map="undo">Undo</button><button type="button" data-map="cancel">Cancel</button><button type="button" data-map="finish" class="is-primary">Finish outline</button></div>
      </div>`;
    const layer = name => el.querySelector(`[data-l="${name}"]`);

    const map = L.map(layer('canvas'), { zoomControl: true, attributionControl: true, maxZoom: 20 }).setView([28.2, 84.1], 7);
    map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
    L.control.scale({ imperial: false }).addTo(map);

    /* Panes keep overlays in a fixed order above the basemap. */
    [['ts-context', 420], ['ts-parcel', 440], ['ts-sketch', 460], ['ts-site', 620]].forEach(([n, z]) => {
      map.createPane(n).style.zIndex = z;
    });

    /* ---------- basemaps ---------- */
    const basemaps = {};
    Object.entries(cfg.basemaps).forEach(([id, b]) => {
      basemaps[b.label] = L.layerGroup(b.layers.map((l, i) => L.tileLayer(l.url, {
        maxNativeZoom: l.maxNativeZoom, maxZoom: 20, attribution: i === 0 ? b.attribution : ''
      })));
      if (id === cfg.defaultBasemap) basemaps[b.label].addTo(map);
    });
    if (cfg.googleMapsKey) addGoogle(basemaps);

    /* ---------- overlays: TerraScope's own features on top of the basemap ---------- */
    const overlays = {};
    const contextGroup = L.layerGroup().addTo(map);
    overlays['Roads, waterways, open areas, facilities (OpenStreetMap)'] = contextGroup;
    const incidentGroup = L.layerGroup().addTo(map);
    overlays['Recorded incidents (BIPAD)'] = incidentGroup;
    L.control.layers(basemaps, overlays, { collapsed: true, position: 'topright' }).addTo(map);

    /* "Place point" control */
    const PlaceControl = L.Control.extend({
      options: { position: 'topleft' },
      onAdd() {
        const div = L.DomUtil.create('div', 'leaflet-bar ts-lmap-tools');
        div.innerHTML = '<a href="#" role="button" data-map="place" title="Place the site point by clicking the map">⌖ Place point</a><a href="#" role="button" data-map="fit" title="Zoom to site">⤢ Site</a>';
        L.DomEvent.disableClickPropagation(div);
        return div;
      }
    });
    map.addControl(new PlaceControl());

    /* ---------- state ---------- */
    let site = null, siteMarker = null, boundaryLayer = null, sketch = null, sketchLayer = L.layerGroup().addTo(map);
    let placing = false, cursor = null, hasZoomedToSite = false;

    const pinIcon = L.divIcon({ className: 'ts-lpin', html: '<span></span>', iconSize: [26, 26], iconAnchor: [13, 13] });

    function setSite(lat, lon) {
      if (lat == null || lon == null) {
        site = null;
        if (siteMarker) { siteMarker.remove(); siteMarker = null; }
        cancelSketch(true);
        layer('hint').hidden = false;
        return;
      }
      const moved = !site || site[0] !== lat || site[1] !== lon;
      site = [lat, lon];
      layer('hint').hidden = true;
      if (!siteMarker) {
        siteMarker = L.marker(site, { icon: pinIcon, draggable: true, pane: 'ts-site', title: 'Site point (drag to adjust)', keyboard: true }).addTo(map);
        siteMarker.on('dragend', () => { const p = siteMarker.getLatLng(); notify('onSiteMove', +p.lat.toFixed(6), +p.lng.toFixed(6)); });
      } else if (moved) siteMarker.setLatLng(site);
      if (!hasZoomedToSite || (moved && !map.getBounds().pad(-0.1).contains(site))) {
        map.setView(site, Math.max(map.getZoom(), 17));
        hasZoomedToSite = true;
      }
    }

    function setBoundary(b) {
      if (boundaryLayer) { boundaryLayer.remove(); boundaryLayer = null; }
      if (!b || !b.vertices) return;
      boundaryLayer = L.polygon(b.vertices, {
        pane: 'ts-parcel', color: b.isSample ? '#e0a64a' : '#3fe0a0', weight: 3, dashArray: b.isSample ? '8 5' : null,
        fillColor: b.isSample ? '#e0a64a' : '#3fe0a0', fillOpacity: 0.15
      }).addTo(map);
      boundaryLayer.bindTooltip(b.isSample ? 'Sample outline (fictional)' : 'Your outline', { sticky: true });
    }

    function setContext(c) {
      contextGroup.clearLayers();
      incidentGroup.clearLayers();
      if (!c) return;
      (c.areas || []).forEach(a => L.polygon(a.ring, { pane: 'ts-context', color: '#7fd17a', weight: 1.5, fillColor: '#7fd17a', fillOpacity: 0.25 })
        .bindTooltip(esc(a.label || 'Open area'), { sticky: true }).addTo(contextGroup));
      (c.lines || []).forEach(l => L.polyline(l.coords, l.kind === 'water'
        ? { pane: 'ts-context', color: '#4fc3f7', weight: 3, opacity: 0.9 }
        : { pane: 'ts-context', color: l.major ? '#ffd166' : '#ffffff', weight: l.major ? 3.5 : 2, opacity: 0.75 })
        .bindTooltip(esc(l.name || (l.kind === 'water' ? 'Waterway' : 'Road')), { sticky: true }).addTo(contextGroup));
      (c.points || []).forEach(p => {
        if (p.kind === 'incident') {
          L.circleMarker(p.coord, { pane: 'ts-context', radius: 5, color: '#fff', weight: 1.5, fillColor: '#d64545', fillOpacity: 0.95 })
            .bindPopup(`<strong>${esc(p.title || 'Incident')}</strong><br>${esc(p.detail || '')}`).addTo(incidentGroup);
          return;
        }
        L.circleMarker(p.coord, { pane: 'ts-context', radius: p.label ? 7 : 5, color: '#fff', weight: 2, fillColor: KIND_COLOR[p.kind] || '#555', fillOpacity: 1 })
          .bindTooltip(esc([p.label, p.name].filter(Boolean).join(': ') || p.type || 'Facility'), { permanent: !!p.label, direction: 'right', className: 'ts-ltip' })
          .addTo(contextGroup);
      });
    }
    const KIND_COLOR = { health: '#d64545', education: '#b9822c', emergency: '#3f7fd6', everyday: '#6b8e23' };

    function fit() {
      if (boundaryLayer) map.fitBounds(boundaryLayer.getBounds().pad(0.6), { maxZoom: 19 });
      else if (site) map.setView(site, 17);
    }

    /* ---------- placing the site point ---------- */
    function setPlacing(on) {
      placing = on;
      el.classList.toggle('is-placing', on);
      const btn = el.querySelector('[data-map="place"]');
      if (btn) btn.classList.toggle('is-active', on);
    }

    /* ---------- sketching ---------- */
    function renderSketch() {
      sketchLayer.clearLayers();
      layer('sketchbar').hidden = !sketch;
      el.classList.toggle('is-sketching', !!sketch);
      if (!sketch) return;
      const line = sketch.slice();
      if (cursor) line.push(cursor);
      if (line.length > 1) L.polyline(line, { pane: 'ts-sketch', color: '#ffd166', weight: 2.5, dashArray: '6 5', interactive: false }).addTo(sketchLayer);
      if (sketch.length >= 3 && cursor) L.polyline([cursor, sketch[0]], { pane: 'ts-sketch', color: '#ffd166', weight: 1.5, dashArray: '2 6', interactive: false }).addTo(sketchLayer);
      sketch.forEach((p, i) => {
        const m = L.circleMarker(p, { pane: 'ts-sketch', radius: i === 0 ? 8 : 5, color: '#ffd166', weight: 2.5, fillColor: '#fff', fillOpacity: 1 }).addTo(sketchLayer);
        if (i === 0) m.on('click', e => { L.DomEvent.stopPropagation(e); if (sketch.length >= 3) finishSketch(); });
      });
      const n = sketch.length;
      layer('sketchText').textContent = n < 3
        ? `Click the map to place corner ${n + 1}.${n === 0 ? ' Start at any corner of the plot.' : ''}`
        : `${n} corners placed. Click the first corner or select Finish to close the outline.`;
      el.querySelector('[data-map="finish"]').disabled = n < 3;
      el.querySelector('[data-map="undo"]').disabled = n === 0;
    }
    function finishSketch() {
      if (!sketch || sketch.length < 3) return;
      const v = sketch; sketch = null; cursor = null; renderSketch();
      notify('onSketchFinish', v);
    }
    function cancelSketch(silent) {
      if (!sketch) return;
      sketch = null; cursor = null; renderSketch();
      if (!silent) notify('onSketchCancel');
    }

    map.on('click', e => {
      const p = [+e.latlng.lat.toFixed(7), +e.latlng.lng.toFixed(7)];
      if (placing) { setPlacing(false); notify('onSiteMove', +p[0].toFixed(6), +p[1].toFixed(6)); return; }
      if (sketch) { sketch.push(p); renderSketch(); notify('onSketchChange', sketch.length); }
    });
    map.on('mousemove', e => { if (sketch) { cursor = [e.latlng.lat, e.latlng.lng]; renderSketch(); } });

    el.addEventListener('click', evt => {
      const btn = evt.target.closest('[data-map]');
      if (!btn) return;
      evt.preventDefault();
      const a = btn.dataset.map;
      if (a === 'place') { cancelSketch(); setPlacing(!placing); if (placing) notify('onMessage', 'Click the site on the map to place the point.'); }
      else if (a === 'fit') fit();
      else if (a === 'undo' && sketch) { sketch.pop(); renderSketch(); notify('onSketchChange', sketch.length); }
      else if (a === 'cancel') cancelSketch();
      else if (a === 'finish') finishSketch();
    });
    el.addEventListener('keydown', evt => {
      if (evt.key === 'Escape' && placing) { setPlacing(false); return; }
      if (!sketch) return;
      if (evt.key === 'Escape') { evt.preventDefault(); cancelSketch(); }
      else if ((evt.key === 'Backspace' || evt.key === 'Delete') && !/INPUT|TEXTAREA/.test(evt.target.tagName)) { evt.preventDefault(); sketch.pop(); renderSketch(); }
      else if (evt.key === 'Enter' && sketch.length >= 3 && evt.target.tagName !== 'BUTTON') { evt.preventDefault(); finishSketch(); }
    });

    if ('ResizeObserver' in window) new ResizeObserver(() => map.invalidateSize()).observe(el);

    /* ---------- Google (official Map Tiles API, only with your key) ---------- */
    function addGoogle(target) {
      const group = L.layerGroup();
      target['Google satellite with labels'] = group;
      let ready = false;
      group.on('add', async () => {
        if (ready) return;
        try {
          const res = await fetch(`https://tile.googleapis.com/v1/createSession?key=${encodeURIComponent(cfg.googleMapsKey)}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mapType: 'satellite', language: 'en-US', region: 'NP', layerTypes: ['layerRoadmap'] })
          });
          if (!res.ok) throw new Error(`Google Map Tiles API error ${res.status}`);
          const { session } = await res.json();
          L.tileLayer(`https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?session=${session}&key=${encodeURIComponent(cfg.googleMapsKey)}`, {
            maxZoom: 20, attribution: 'Map data © Google'
          }).addTo(group);
          ready = true;
        } catch (err) {
          notify('onMessage', 'Google imagery could not be loaded. Check the API key and that the Map Tiles API is enabled.');
          console.error(err);
        }
      });
    }

    return {
      setSite, setBoundary, setContext, fit,
      startSketch() {
        if (!site) return false;
        setPlacing(false);
        sketch = []; cursor = null;
        if (map.getZoom() < 17) map.setView(site, 18);
        renderSketch();
        el.setAttribute('tabindex', '-1');
        el.focus({ preventScroll: true });
        return true;
      },
      cancelSketch: () => cancelSketch(true),
      isSketching: () => !!sketch,
      sketchCount: () => (sketch ? sketch.length : 0),
      leaflet: map
    };
  };
})(window.TerraScope = window.TerraScope || {});
