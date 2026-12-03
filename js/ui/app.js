/* ============================================================================
   TerraScope · app controller
   ----------------------------------------------------------------------------
   Public API:
     const app = TerraScope.mount(elementOrSelector, {
       provider,          // defaults to TerraScope.providers.demo
       initialSite,       // { name, lat, lon, use, area, areaUnit } (optional)
       onReport(report),  // called after each successful report
       simulateFailure,   // demo only: first generate attempt fails, to show the error state
       fileExports        // default true; false hides Print/PDF and file downloads (e.g. in sandboxed frames)
     });
     app.getReport(); app.getState();
   ========================================================================== */
(function (TS) {
  'use strict';
  const esc = s => TS.util.escapeHtml(s);
  let instances = 0;

  const EXAMPLE = { name: 'Bhaisepati hillside plot', lat: '27.65880', lon: '85.30760', use: 'residential', area: '8', areaUnit: 'ropani' };
  const BOUNDARY_LABEL = { sketch: 'Sketched outline (approximate)', pasted: 'Outline from pasted coordinates', file: 'Outline from uploaded file', sample: 'Sample outline (fictional)' };

  TS.mount = function mount(target, options = {}) {
    const root = typeof target === 'string' ? document.querySelector(target) : target;
    if (!root) throw new Error(`TerraScope.mount: element not found (${target})`);
    const uid = `ts${++instances}`;
    const provider = options.provider || (TS.providers.createPublicProvider ? TS.providers.createPublicProvider() : TS.providers.demo);
    let failNext = !!options.simulateFailure;

    root.classList.add('ts');
    root.innerHTML = TS.templates.shell(uid, { uses: TS.categories.uses(), units: TS.units.list(), provider, fileExports: options.fileExports !== false });

    const ref = name => root.querySelector(`[data-ref="${name}"]`);
    const field = name => root.querySelector(`[data-field="${name}"]`);

    const state = {
      site: null, boundary: null, touched: {}, submitted: false,
      status: 'idle', progress: null, error: null, report: null, reportKey: null, seq: 0, contextKey: null
    };

    /* ---------- toast ---------- */
    let toastTimer;
    function toast(message) {
      const t = ref('toast');
      t.textContent = message;
      t.classList.add('is-visible');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => t.classList.remove('is-visible'), 3200);
    }

    /* ---------- map ---------- */
    const useLeaflet = options.map !== 'schematic' && window.L && TS.createLeafletMapView;
    const map = (useLeaflet ? TS.createLeafletMapView : TS.createMapView)(ref('map'), {
      onSiteMove(lat, lon) {
        field('lat').value = String(lat);
        field('lon').value = String(lon);
        state.touched.lat = state.touched.lon = true;
        update();
        toast(`Site point set to ${TS.geo.formatPoint(lat, lon)}.`);
      },
      onMessage: msg => toast(msg),
      onSketchFinish(vertices) {
        setBoundary({ vertices, source: 'sketch', isSample: false, notes: [useLeaflet ? 'The outline was traced on satellite imagery, which can be offset by a few metres. Treat its size as approximate.' : 'The outline was sketched over a schematic background, so its position and size are approximate.'] });
        const m = TS.geo.polygonMetrics(vertices);
        toast(m.selfIntersects ? 'Outline added, but its edges cross. Check the corner order.' : 'Outline added from your sketch.');
      },
      onSketchCancel() { renderBoundary(); renderReadiness(); toast('Sketch cancelled.'); },
      onSketchChange() { renderBoundary(); }
    });

    /* ---------- reading and validating input ---------- */
    function readSite() {
      const loc = TS.geo.validateLocation(field('lat').value, field('lon').value);
      const name = field('name').value.trim();
      const use = field('use').value;
      const errors = { ...loc.errors };
      if (!use) errors.use = 'Choose an intended use so the follow-up questions fit your plans.';
      let area = null;
      const areaRaw = field('area').value.trim().replace(/,/g, '');
      if (areaRaw) {
        const v = Number(areaRaw);
        if (!Number.isFinite(v) || v <= 0) errors.area = 'Enter the area as a positive number, or leave it blank.';
        else area = { value: v, unit: field('areaUnit').value, m2: TS.units.toM2(v, field('areaUnit').value) };
      }
      return {
        name, displayName: name || 'Untitled site', use, useLabel: TS.categories.useLabel(use),
        lat: loc.lat, lon: loc.lon, locationOk: loc.ok, area, warnings: loc.warnings, errors
      };
    }

    const FIELD_NAMES = { lat: 'Latitude', lon: 'Longitude', use: 'Intended use', area: 'Plot area' };

    function renderFieldErrors(site) {
      ['lat', 'lon', 'use', 'area'].forEach(key => {
        const show = (state.submitted || state.touched[key]) && site.errors[key];
        const wrap = root.querySelector(`[data-wrap="${key}"]`);
        wrap.classList.toggle('is-invalid', !!show);
        const input = field(key);
        if (show) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
        root.querySelector(`[data-error="${key}"]`).textContent = show ? site.errors[key] : '';
      });
    }

    function renderErrorSummary(site, { focus } = {}) {
      const box = ref('errorSummary');
      const entries = Object.entries(site.errors);
      if (!state.submitted || !entries.length) { box.hidden = true; box.innerHTML = ''; return; }
      box.hidden = false;
      box.innerHTML = `<strong>${entries.length === 1 ? 'One detail needs attention' : `${entries.length} details need attention`} before the report can be generated</strong>
        <ul>${entries.map(([k, msg]) => `<li><a href="#${uid}-${k}" data-focus="${k}">${esc(FIELD_NAMES[k])}:</a> ${esc(msg)}</li>`).join('')}</ul>`;
      if (focus) {
        box.scrollIntoView({ behavior: 'smooth', block: 'center' });
        box.focus({ preventScroll: true });
      }
    }

    function renderLocationNotes(site) {
      const box = ref('locationNotes');
      if (!site.locationOk || !site.warnings.length) { box.innerHTML = ''; return; }
      box.innerHTML = site.warnings.map(w => `
        <div class="ts-alert ${w.code === 'precision' ? 'ts-alert--info' : 'ts-alert--warn'}">
          <span>${esc(w.message)}</span>
          ${w.code === 'swapped' ? '<button type="button" class="ts-btn ts-btn--secondary" data-action="swap">Swap values</button>' : ''}
        </div>`).join('');
    }

    /* ---------- boundary ---------- */
    function setBoundary(b) {
      state.boundary = b;
      map.setBoundary(b);
      if (b) map.fit();
      update();
    }

    function renderBoundary() {
      const box = ref('boundaryStatus');
      const site = state.site;
      if (map.isSketching()) {
        const n = map.sketchCount();
        box.className = 'ts-boundary-status is-active';
        box.innerHTML = `<span class="ts-bstat-icon" aria-hidden="true">✎</span><div><strong>Sketching on the map</strong><p>${n} corner${n === 1 ? '' : 's'} placed. Use the bar on the map to undo, cancel or finish.</p></div>`;
      } else if (state.boundary) {
        const b = state.boundary;
        const m = TS.geo.polygonMetrics(b.vertices, site && site.locationOk ? [site.lat, site.lon] : null);
        const warn = [];
        if (m.selfIntersects) warn.push('The edges cross each other. Check the corner order.');
        if (site && site.locationOk && !b.isSample && m.pinInside === false && m.pinToCentroid > 250) {
          warn.push(`The outline is about ${TS.units.format(m.pinToCentroid / (m.pinToCentroid > 2000 ? 1000 : 1), 1)} ${m.pinToCentroid > 2000 ? 'km' : 'm'} from your site point. Check both refer to the same plot.`);
        }
        box.className = `ts-boundary-status ${b.isSample ? 'is-sample' : 'is-set'}`;
        box.innerHTML = `
          <span class="ts-bstat-icon" aria-hidden="true">⬡</span>
          <div>
            <strong>${esc(BOUNDARY_LABEL[b.source])}${b.fileName ? ` · ${esc(b.fileName)}` : ''}</strong>
            <p>${m.vertexCount} corners · ${esc(TS.units.describe(m.area, site && site.area ? site.area.unit : 'ropani'))}</p>
            ${(b.notes || []).concat(warn).map(n => `<p class="ts-bstat-note">${esc(n)}</p>`).join('')}
          </div>
          <div class="ts-bstat-actions"><button type="button" class="ts-link-btn" data-action="fit-map">Show on map</button><button type="button" class="ts-link-btn ts-danger" data-action="remove-boundary">Remove</button></div>`;
      } else {
        box.className = 'ts-boundary-status';
        box.innerHTML = '<span class="ts-bstat-icon" aria-hidden="true">○</span><div><strong>No boundary added</strong><p>The report will describe a single point and skip parcel size and shape checks.</p></div>';
      }
      const noLoc = !(site && site.locationOk);
      ref('sketchHint').textContent = noLoc ? 'Enter a valid location first. The sketch is placed around your site point.' : '';
      ref('sampleHint').textContent = noLoc ? 'Enter a valid location first.' : '';
    }

    function applyBoundaryText(text, source, errorRef, extra = {}) {
      const errEl = ref(errorRef);
      try {
        const { vertices, notes } = TS.geo.parseBoundaryText(text);
        errEl.textContent = '';
        setBoundary({ vertices, source, isSample: false, notes, ...extra });
        toast('Outline added. Check its shape on the site plan.');
        if (!(state.site && state.site.locationOk)) toast('Outline added. Enter the site coordinates to see it on the plan.');
        return true;
      } catch (err) {
        errEl.textContent = err.userFacing ? err.message : 'That outline could not be read.';
        return false;
      }
    }

    /* ---------- readiness panel & stepper ---------- */
    function renderReadiness() {
      const site = state.site;
      const items = [];
      const locErr = site.errors.lat || site.errors.lon;
      const locWarn = site.warnings.find(w => w.code !== 'precision');
      items.push(locErr
        ? { s: 'missing', t: 'Location', d: 'Add a valid latitude and longitude' }
        : { s: locWarn ? 'warn' : 'ok', t: 'Location', d: TS.geo.formatPoint(site.lat, site.lon) + (locWarn ? ' · check the note above' : '') });
      items.push(site.use ? { s: 'ok', t: 'Intended use', d: site.useLabel } : { s: 'missing', t: 'Intended use', d: 'Choose an intended use' });
      items.push(site.errors.area ? { s: 'missing', t: 'Plot area', d: 'Fix the area value or clear it' }
        : site.area ? { s: 'ok', t: 'Plot area', d: `${TS.units.format(site.area.value, 2)} ${TS.units.get(site.area.unit).label}` }
          : { s: 'optional', t: 'Plot area', d: 'Optional · not given' });
      const b = state.boundary;
      items.push(map.isSketching() ? { s: 'warn', t: 'Boundary', d: 'Sketch in progress: finish or cancel it' }
        : !b ? { s: 'optional', t: 'Boundary', d: 'Optional · parcel checks will be skipped' }
          : b.isSample ? { s: 'warn', t: 'Boundary', d: 'Sample outline: figures won’t describe your plot' }
            : { s: 'ok', t: 'Boundary', d: BOUNDARY_LABEL[b.source] });
      items.push(provider.isLive ? { s: 'ok', t: 'Data', d: `${provider.label}. Soil and flood hazard maps are not connected yet.` }
        : { s: 'warn', t: 'Data', d: 'Demo mode: category content will be illustrative' });

      const ICON = { ok: '✓', warn: '!', missing: '✕', optional: '○' };
      ref('readiness').innerHTML = items.map(i => `
        <li class="is-${i.s}"><span class="ts-ready-icon" aria-hidden="true">${ICON[i.s]}</span><span><strong>${esc(i.t)}</strong><small>${esc(i.d)}</small></span><span class="ts-visually-hidden">${i.s === 'ok' ? 'complete' : i.s === 'missing' ? 'missing' : i.s === 'warn' ? 'check' : 'optional'}</span></li>`).join('');

      const report = state.status === 'ready' ? state.report : null;
      const groupTitle = {};
      TS.categories.groups().forEach(g => { groupTitle[g.id] = g.title; });
      let lastGroup = null;
      ref('categoryStatus').innerHTML = TS.categories.list().map(c => {
        const heading = c.group !== lastGroup ? `<li class="ts-cat-group">${esc(groupTitle[c.group] || '')}</li>` : '';
        lastGroup = c.group;
        let key = 'pending';
        if (report) key = report.categories.find(r => r.id === c.id).result.status;
        const st = TS.report.status(key);
        return `${heading}<li><button type="button" data-cat="${c.id}">
          <span class="ts-cat-icon ts-tone-${c.tone}" aria-hidden="true">${esc(c.icon)}</span>
          <span class="ts-cat-text"><strong>${esc(c.title)}</strong><small>${esc(c.summary)}</small></span>
          <span class="ts-chip ts-chip--${st.tone}">${esc(st.label)}</span>
        </button></li>`;
      }).join('');

      const hint = ref('generateHint');
      const missing = ['lat', 'lon', 'use'].filter(k => site.errors[k]).map(k => FIELD_NAMES[k].toLowerCase());
      if (state.status === 'loading') hint.textContent = 'Generating…';
      else if (missing.length) hint.textContent = `Still needed: ${missing.join(', ')}.`;
      else if (map.isSketching()) hint.textContent = 'Finish or cancel the boundary sketch first.';
      else hint.textContent = provider.isLive ? 'Ready. Usually takes 10–60 seconds while public data loads.' : 'Ready. Takes a few seconds; category content is illustrative in demo mode.';
      ref('generateLabel').textContent = state.report ? 'Regenerate report' : 'Generate screening report';
    }

    function renderStepper() {
      const site = state.site;
      const locDone = !site.errors.lat && !site.errors.lon && !site.errors.use && !site.errors.area;
      const reportDone = state.status === 'ready' && !isStale();
      const done = { location: locDone, boundary: !!state.boundary && !state.boundary.isSample, review: locDone, report: reportDone };
      const order = ['location', 'review', 'report'];
      const current = order.find(k => !done[k]);
      root.querySelectorAll('[data-step]').forEach(li => {
        const k = li.dataset.step;
        li.classList.toggle('is-done', !!done[k]);
        li.classList.toggle('is-current', k === current);
        const a = li.querySelector('a');
        if (k === current) a.setAttribute('aria-current', 'step'); else a.removeAttribute('aria-current');
      });
    }

    /* ---------- report states ---------- */
    function reportKey() {
      const s = state.site;
      return JSON.stringify([s.name, s.lat, s.lon, s.use, s.area, state.boundary && state.boundary.vertices]);
    }
    const isStale = () => !!state.report && state.reportKey !== reportKey();

    function setExportEnabled(on) {
      ['print', 'download-txt', 'download-json', 'copy-txt'].forEach(a => { const b = root.querySelector(`[data-action="${a}"]`); if (b) b.disabled = !on; });
    }

    function renderReport() {
      const view = ref('reportView');
      view.setAttribute('aria-busy', state.status === 'loading' ? 'true' : 'false');
      ref('stale').hidden = !(state.status === 'ready' && isStale());
      setExportEnabled(state.status === 'ready');

      if (state.status === 'idle') {
        view.innerHTML = `
          <div class="ts-empty">
            <span class="ts-empty-mark" aria-hidden="true">▤</span>
            <div><strong>Your screening report will appear here</strong>
            <p>Complete step 1, optionally add a boundary, then generate. The report lists what to check for each category, where evidence would come from, how reliable it is, and the questions to ask next.</p></div>
            <button type="button" class="ts-btn ts-btn--primary" data-action="generate">Generate report</button>
          </div>`;
      } else if (state.status === 'loading') {
        const steps = provider.steps || ['Working'];
        const cur = state.progress ? state.progress.step : 0;
        view.innerHTML = `
          <div class="ts-loading">
            <div class="ts-spinner" aria-hidden="true"></div>
            <div><strong>Preparing your screening…</strong>
              <ol class="ts-progress">${steps.map((s, i) => `<li class="${i < cur ? 'is-done' : i === cur ? 'is-current' : ''}">${esc(s)}</li>`).join('')}</ol>
              ${state.progress && state.progress.note ? `<p class="ts-progress-note">${esc(state.progress.note)}</p>` : ''}
            </div>
          </div>
          <div class="ts-skeleton" aria-hidden="true"><span></span><span></span><span></span></div>`;
      } else if (state.status === 'error') {
        view.innerHTML = `
          <div class="ts-alert ts-alert--error ts-error-state" role="alert">
            <div><strong>The report couldn’t be generated</strong>
            <p>${esc(state.error && state.error.message ? state.error.message : 'Something went wrong.')}</p>
            <p>Your inputs and boundary are still here. Try again, and if it keeps failing, check your connection.</p></div>
            <button type="button" class="ts-btn ts-btn--primary" data-action="generate">Try again</button>
          </div>`;
      } else if (state.status === 'ready') {
        view.innerHTML = TS.report.renderHTML(state.report, { uid, stale: isStale() });
      }
    }

    /* ---------- main update ---------- */
    function update() {
      const site = readSite();
      state.site = site;
      renderFieldErrors(site);
      if (!ref('errorSummary').hidden) renderErrorSummary(site);
      renderLocationNotes(site);
      if (site.locationOk) {
        map.setSite(site.lat, site.lon);
        if (state.boundary && state.boundary.isSample) {
          state.boundary.vertices = TS.geo.sampleOutline(site.lat, site.lon);
          map.setBoundary(state.boundary);
        }
        ref('mapCoords').textContent = TS.geo.formatPoint(site.lat, site.lon);
        if (state.contextKey && state.contextKey !== `${site.lat},${site.lon}`) { map.setContext(null); state.contextKey = null; }
      } else {
        map.setSite(null);
        ref('mapCoords').textContent = 'No valid coordinates yet';
      }
      ref('mapTitle').textContent = site.displayName;
      renderBoundary();
      renderReadiness();
      renderStepper();
      if (state.status === 'ready') ref('stale').hidden = !isStale();
    }

    /* ---------- generate ---------- */
    async function generate() {
      state.submitted = true;
      const site = readSite();
      state.site = site;
      renderFieldErrors(site);
      if (Object.keys(site.errors).length) {
        renderErrorSummary(site, { focus: true });
        renderReadiness();
        return;
      }
      renderErrorSummary(site);
      if (map.isSketching()) {
        toast('Finish or cancel the boundary sketch before generating the report.');
        ref('map').scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }

      const seq = ++state.seq;
      state.status = 'loading';
      state.progress = null;
      state.error = null;
      root.querySelectorAll('[data-action="generate"]').forEach(b => { b.disabled = true; });
      renderReport();
      renderReadiness();
      root.querySelector(`#${uid}-step-report`).scrollIntoView({ behavior: 'smooth', block: 'start' });

      const boundary = state.boundary;
      try {
        const result = await provider.screen({
          site: { lat: site.lat, lon: site.lon, use: site.use, area: site.area },
          boundary: boundary ? { vertices: boundary.vertices.map(v => v.slice()), isSample: !!boundary.isSample } : null,
          onProgress: p => { if (seq === state.seq) { state.progress = p; renderReport(); } },
          options: { simulateFailure: failNext }
        });
        if (seq !== state.seq) return;
        state.report = TS.report.build({ site, boundary, providerResult: result });
        map.setContext(result.context || null);
        state.contextKey = result.context ? `${site.lat},${site.lon}` : null;
        state.reportKey = reportKey();
        state.status = 'ready';
        renderReport();
        toast('Report ready. Review it below, then print or download.');
        if (typeof options.onReport === 'function') {
          try { options.onReport(state.report); } catch (e) { console.error('TerraScope onReport handler failed', e); }
        }
      } catch (err) {
        if (seq !== state.seq) return;
        state.status = 'error';
        state.error = err;
        renderReport();
      } finally {
        failNext = false;
        if (seq === state.seq) {
          root.querySelectorAll('[data-action="generate"]').forEach(b => { b.disabled = false; });
          renderReadiness();
          renderStepper();
        }
      }
    }

    /* ---------- export ---------- */
    function fileBase() {
      const d = new Date(state.report.generatedAt);
      const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      return `${TS.util.slugify(state.report.site.name)}-terrascope-${state.report.mode === 'demo' ? 'demo-' : ''}${stamp}`;
    }
    function exportGuard() {
      if (state.status !== 'ready') { toast('Generate a report first.'); return false; }
      if (isStale()) toast('Note: inputs changed after this report was generated.');
      return true;
    }

    function onBeforePrint() {
      if (state.status === 'ready') {
        document.documentElement.classList.add('ts-print-mode');
        root.classList.add('ts-print-target');
      }
    }
    function onAfterPrint() {
      document.documentElement.classList.remove('ts-print-mode');
      root.classList.remove('ts-print-target');
    }
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);

    /* ---------- events ---------- */
    function fill(values) {
      field('name').value = values.name || '';
      field('lat').value = values.lat || '';
      field('lon').value = values.lon || '';
      field('use').value = values.use || '';
      field('area').value = values.area || '';
      field('areaUnit').value = values.areaUnit || 'ropani';
    }

    function selectTab(name, focus) {
      root.querySelectorAll('[role="tab"]').forEach(t => {
        const on = t.dataset.tab === name;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
        if (on && focus) t.focus();
      });
      root.querySelectorAll('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== name; });
    }

    root.addEventListener('input', evt => {
      const key = evt.target.dataset && evt.target.dataset.field;
      if (!key) return;
      update();
    });
    root.addEventListener('change', evt => {
      const key = evt.target.dataset && evt.target.dataset.field;
      if (key) { state.touched[key] = true; update(); }
    });
    root.addEventListener('focusout', evt => {
      const key = evt.target.dataset && evt.target.dataset.field;
      if (key && evt.target.value.trim() !== '') { state.touched[key] = true; update(); }
    });

    /* Paste "lat, lon" into either coordinate box to fill both. */
    ['lat', 'lon'].forEach(key => field(key).addEventListener('paste', evt => {
      const text = (evt.clipboardData || window.clipboardData).getData('text');
      const pair = TS.geo.splitPair(text);
      if (!pair) return;
      evt.preventDefault();
      field('lat').value = String(pair[0]);
      field('lon').value = String(pair[1]);
      state.touched.lat = state.touched.lon = true;
      update();
      toast('Filled latitude and longitude from the pasted pair.');
    }));

    ref('form').addEventListener('submit', evt => { evt.preventDefault(); generate(); });

    ref('fileInput').addEventListener('change', evt => {
      const file = evt.target.files && evt.target.files[0];
      if (!file) return;
      const errEl = ref('fileError');
      if (file.size > 2 * 1024 * 1024) { errEl.textContent = 'That file is larger than 2 MB. Export only the plot polygon and try again.'; evt.target.value = ''; return; }
      const reader = new FileReader();
      reader.onload = () => {
        const text = String(reader.result || '').trim();
        if (text[0] !== '{') { errEl.textContent = 'This file doesn’t look like GeoJSON. It should start with “{”.'; return; }
        applyBoundaryText(text, 'file', 'fileError', { fileName: file.name });
        evt.target.value = '';
      };
      reader.onerror = () => { errEl.textContent = 'The file could not be read.'; };
      reader.readAsText(file);
    });

    root.querySelector('[role="tablist"]').addEventListener('keydown', evt => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(evt.key)) return;
      const tabs = [...root.querySelectorAll('[role="tab"]')];
      const i = tabs.findIndex(t => t.getAttribute('aria-selected') === 'true');
      let n = evt.key === 'ArrowRight' ? i + 1 : evt.key === 'ArrowLeft' ? i - 1 : evt.key === 'Home' ? 0 : tabs.length - 1;
      n = (n + tabs.length) % tabs.length;
      evt.preventDefault();
      selectTab(tabs[n].dataset.tab, true);
    });

    root.addEventListener('click', async evt => {
      const tab = evt.target.closest('[role="tab"]');
      if (tab) { selectTab(tab.dataset.tab); return; }

      const focusLink = evt.target.closest('[data-focus]');
      if (focusLink) { evt.preventDefault(); field(focusLink.dataset.focus).focus(); return; }

      const catBtn = evt.target.closest('[data-cat]');
      if (catBtn) {
        const card = root.querySelector(`#${uid}-cat-${catBtn.dataset.cat}`);
        if (card && state.status === 'ready') card.scrollIntoView({ behavior: 'smooth', block: 'start' });
        else toast('Generate the report to see this section.');
        return;
      }

      const btn = evt.target.closest('[data-action]');
      if (!btn || btn.disabled) return;
      const site = state.site;
      switch (btn.dataset.action) {
        case 'generate': generate(); break;
        case 'example':
          fill(EXAMPLE);
          state.touched = {};
          update();
          toast('Example site filled in. Its report content will still be illustrative.');
          break;
        case 'reset':
          fill({});
          state.touched = {}; state.submitted = false;
          map.cancelSketch();
          setBoundary(null);
          renderErrorSummary(readSite());
          field('name').focus();
          break;
        case 'swap': {
          const a = field('lat').value; field('lat').value = field('lon').value; field('lon').value = a;
          update(); toast('Latitude and longitude swapped.');
          break;
        }
        case 'apply-paste': applyBoundaryText(ref('pasteInput').value, 'pasted', 'pasteError'); break;
        case 'start-sketch':
          if (!site.locationOk) { toast('Enter a valid latitude and longitude first.'); field(site.errors.lat ? 'lat' : 'lon').focus(); break; }
          if (state.boundary) { setBoundary(null); toast('Previous outline removed. Sketch the new one on the map.'); }
          map.startSketch();
          ref('map').scrollIntoView({ behavior: 'smooth', block: 'center' });
          renderBoundary(); renderReadiness();
          break;
        case 'use-sample':
          if (!site.locationOk) { toast('Enter a valid latitude and longitude first.'); break; }
          map.cancelSketch();
          setBoundary({ vertices: TS.geo.sampleOutline(site.lat, site.lon), source: 'sample', isSample: true, notes: ['Fictional outline for demonstration. It is not your parcel.'] });
          toast('Sample outline added. It is fictional and labelled as such.');
          break;
        case 'remove-boundary': setBoundary(null); toast('Outline removed.'); break;
        case 'fit-map': map.fit(); ref('map').scrollIntoView({ behavior: 'smooth', block: 'center' }); break;
        case 'copy-coords': {
          if (!site.locationOk) { toast('Enter valid coordinates first.'); break; }
          const value = `${site.lat}, ${site.lon}`;
          try { await navigator.clipboard.writeText(value); toast('Coordinates copied.'); } catch (e) { toast(`Copy this: ${value}`); }
          break;
        }
        case 'print':
          if (!exportGuard()) break;
          onBeforePrint(); window.print();
          break;
        case 'download-txt':
          if (!exportGuard()) break;
          TS.util.downloadFile(`${fileBase()}.txt`, TS.report.renderText(state.report), 'text/plain;charset=utf-8');
          toast('Text report downloaded.');
          break;
        case 'copy-txt': {
          if (!exportGuard()) break;
          const text = TS.report.renderText(state.report);
          try { await navigator.clipboard.writeText(text); toast('Report copied as plain text.'); }
          catch (e) {
            const ta = document.createElement('textarea');
            ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
            document.body.appendChild(ta); ta.select();
            let ok = false; try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
            ta.remove();
            toast(ok ? 'Report copied as plain text.' : 'Copying is blocked here. Use the download option instead.');
          }
          break;
        }
        case 'download-json':
          if (!exportGuard()) break;
          TS.util.downloadFile(`${fileBase()}.json`, JSON.stringify(state.report, null, 2), 'application/json');
          toast('JSON report downloaded.');
          break;
        default: break;
      }
    });

    /* ---------- init ---------- */
    if (options.initialSite) fill(options.initialSite);
    update();
    renderReport();

    return {
      getReport: () => state.report,
      getState: () => ({ site: state.site, boundary: state.boundary, status: state.status }),
      generate
    };
  };
})(window.TerraScope = window.TerraScope || {});
