/* TerraScope · static markup for the feature shell. IDs are prefixed with a
   per-instance uid so several instances can live on one page. */
(function (TS) {
  'use strict';
  const esc = s => TS.util.escapeHtml(s);

  const LOGO = '<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M4 23.5 12.7 8l5.1 9.1 3.2-5.6L28 23.5H4Z"/><path d="m9.2 23.5 6.5-11.6 6.5 11.6"/></svg>';

  function field({ uid, key, label, badge, hint, input, wide }) {
    return `
      <div class="ts-field${wide ? ' ts-field--wide' : ''}" data-wrap="${key}">
        <label class="ts-label" for="${uid}-${key}">${label}${badge ? ` <span class="ts-badge-${badge}">${badge}</span>` : ''}</label>
        ${input}
        ${hint ? `<p class="ts-hint" id="${uid}-${key}-hint">${hint}</p>` : ''}
        <p class="ts-field-error" id="${uid}-${key}-error" data-error="${key}"></p>
      </div>`;
  }

  function shell(uid, { uses, units, provider, fileExports = true }) {
    const demo = !provider.isLive;
    const desc = key => `aria-describedby="${uid}-${key}-hint ${uid}-${key}-error"`;
    return `
<div class="ts-app">
  <header class="ts-header">
    <div class="ts-brand"><span class="ts-brand-mark">${LOGO}</span><span><strong>terra<span>scope</span></strong><small>Site screening · Nepal</small></span></div>
    ${demo ? '<span class="ts-mode" title="No live data sources are connected"><i aria-hidden="true"></i>Demo mode · sample content</span>' : '<span class="ts-mode ts-mode--live" title="OpenStreetMap and Terrain Tiles"><i aria-hidden="true"></i>Public data · preliminary</span>'}
  </header>

  <section class="ts-intro">
    <div>
      <p class="ts-eyebrow"><span aria-hidden="true"></span>Preliminary site due diligence</p>
      <h1 class="ts-h1">Understand the land before you commit.</h1>
      <p class="ts-lede">A first look at a plot in Nepal from public data: terrain and slope, drainage, waterways, road access, and nearby health, education, emergency and everyday services, in one report you can share and follow up on.</p>
    </div>
    <aside class="ts-scope-note" aria-label="What this tool does and does not do">
      <strong>A starting point, not a verdict</strong>
      <p>TerraScope does not decide whether land is safe, buildable or suitable. Use it to plan site visits, surveys and professional advice.</p>
    </aside>
  </section>

  <nav aria-label="Screening steps"><ol class="ts-stepper" data-ref="stepper">
    <li data-step="location"><a href="#${uid}-step-location"><span class="ts-step-num">1</span><span>Location &amp; use</span></a></li>
    <li data-step="boundary"><a href="#${uid}-step-boundary"><span class="ts-step-num">2</span><span>Boundary <small>optional</small></span></a></li>
    <li data-step="review"><a href="#${uid}-step-review"><span class="ts-step-num">3</span><span>Review</span></a></li>
    <li data-step="report"><a href="#${uid}-step-report"><span class="ts-step-num">4</span><span>Report</span></a></li>
  </ol></nav>

  <section class="ts-card" id="${uid}-step-location" aria-labelledby="${uid}-loc-title">
    <div class="ts-card-head">
      <span class="ts-step-badge" aria-hidden="true">1</span>
      <div><h2 id="${uid}-loc-title">Site location and intended use</h2><p>Enter coordinates in decimal degrees. Tip: paste “27.65880, 85.30760” into the latitude box to fill both.</p></div>
      <div class="ts-card-actions"><button type="button" class="ts-link-btn" data-action="example">Use example site</button><button type="button" class="ts-link-btn" data-action="reset">Clear</button></div>
    </div>
    <form data-ref="form" novalidate>
      <div class="ts-error-summary" data-ref="errorSummary" tabindex="-1" role="alert" hidden></div>
      <div class="ts-fields">
        ${field({ uid, key: 'name', label: 'Site name', badge: 'optional', wide: true,
          input: `<div class="ts-input"><span class="ts-input-prefix" aria-hidden="true">⌖</span><input id="${uid}-name" data-field="name" type="text" maxlength="80" autocomplete="off" placeholder="e.g. Riverside development plot"></div>` })}
        ${field({ uid, key: 'use', label: 'Intended use', badge: 'required', wide: true,
          input: `<div class="ts-input ts-select"><select id="${uid}-use" data-field="use" ${desc('use')}><option value="">Choose an intended use…</option>${uses.map(u => `<option value="${esc(u.id)}">${esc(u.label)}</option>`).join('')}</select><span aria-hidden="true">⌄</span></div>`,
          hint: 'Shapes the follow-up questions in the report.' })}
        ${field({ uid, key: 'lat', label: 'Latitude', badge: 'required',
          input: `<div class="ts-input"><input id="${uid}-lat" data-field="lat" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" placeholder="27.65880" ${desc('lat')}><span class="ts-unit">° N</span></div>`,
          hint: 'Nepal: about 26.3 to 30.5' })}
        ${field({ uid, key: 'lon', label: 'Longitude', badge: 'required',
          input: `<div class="ts-input"><input id="${uid}-lon" data-field="lon" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" placeholder="85.30760" ${desc('lon')}><span class="ts-unit">° E</span></div>`,
          hint: 'Nepal: about 80.0 to 88.3' })}
        ${field({ uid, key: 'area', label: 'Approximate plot area', badge: 'optional', wide: true,
          input: `<div class="ts-input ts-input--split"><input id="${uid}-area" data-field="area" type="text" inputmode="decimal" autocomplete="off" placeholder="e.g. 8" ${desc('area')}><select data-field="areaUnit" aria-label="Area unit">${units.map(u => `<option value="${u.id}">${esc(u.label)}</option>`).join('')}</select></div>`,
          hint: 'From the lalpurja if you have it. Compared with your boundary, if you add one.' })}
      </div>
      <div class="ts-notes" data-ref="locationNotes" aria-live="polite"></div>
      <button type="submit" class="ts-visually-hidden" tabindex="-1">Generate report</button>
    </form>
  </section>

  <section class="ts-card" id="${uid}-step-boundary" aria-labelledby="${uid}-b-title">
    <div class="ts-card-head">
      <span class="ts-step-badge" aria-hidden="true">2</span>
      <div><h2 id="${uid}-b-title">Parcel boundary <span class="ts-badge-optional">optional</span></h2><p>An outline lets TerraScope calculate the parcel’s size and shape. Without one, the screening describes a single point.</p></div>
    </div>
    <div class="ts-boundary-status" data-ref="boundaryStatus" aria-live="polite"></div>
    <div class="ts-tabs" role="tablist" aria-label="Ways to add a boundary">
      <button type="button" role="tab" id="${uid}-tab-paste" aria-controls="${uid}-panel-paste" data-tab="paste" aria-selected="true">Paste coordinates</button>
      <button type="button" role="tab" id="${uid}-tab-file" aria-controls="${uid}-panel-file" data-tab="file" aria-selected="false" tabindex="-1">Upload GeoJSON</button>
      <button type="button" role="tab" id="${uid}-tab-sketch" aria-controls="${uid}-panel-sketch" data-tab="sketch" aria-selected="false" tabindex="-1">Sketch on map</button>
      <button type="button" role="tab" id="${uid}-tab-sample" aria-controls="${uid}-panel-sample" data-tab="sample" aria-selected="false" tabindex="-1">Sample outline</button>
    </div>
    <div class="ts-tabpanel" role="tabpanel" id="${uid}-panel-paste" aria-labelledby="${uid}-tab-paste" data-panel="paste">
      <label class="ts-label" for="${uid}-paste">Corner coordinates</label>
      <textarea id="${uid}-paste" data-ref="pasteInput" rows="5" spellcheck="false" aria-describedby="${uid}-paste-help ${uid}-paste-error" placeholder="27.65895, 85.30742&#10;27.65901, 85.30788&#10;27.65862, 85.30801&#10;27.65851, 85.30750"></textarea>
      <p class="ts-hint" id="${uid}-paste-help">One corner per line as <em>latitude, longitude</em>, in order around the plot. You can also paste a GeoJSON Polygon. Measured coordinates (from a survey or GPS) give the most useful results.</p>
      <p class="ts-field-error" id="${uid}-paste-error" data-ref="pasteError"></p>
      <div class="ts-row"><button type="button" class="ts-btn ts-btn--secondary" data-action="apply-paste">Add outline</button></div>
    </div>
    <div class="ts-tabpanel" role="tabpanel" id="${uid}-panel-file" aria-labelledby="${uid}-tab-file" data-panel="file" hidden>
      <label class="ts-file">
        <input type="file" data-ref="fileInput" accept=".geojson,.json,application/geo+json,application/json" aria-describedby="${uid}-file-help ${uid}-file-error">
        <span class="ts-file-icon" aria-hidden="true">⇪</span>
        <span><strong>Choose a .geojson or .json file</strong><small id="${uid}-file-help">Must contain a Polygon in WGS84 (longitude, latitude). The file stays in your browser.</small></span>
      </label>
      <p class="ts-field-error" id="${uid}-file-error" data-ref="fileError"></p>
    </div>
    <div class="ts-tabpanel" role="tabpanel" id="${uid}-panel-sketch" aria-labelledby="${uid}-tab-sketch" data-panel="sketch" hidden>
      <p>Click on the map to place each corner of the plot, then select <strong>Finish outline</strong>. Trace the plot on the satellite image as closely as you can; imagery can be offset by a few metres, so a surveyed outline is more reliable.</p>
      <div class="ts-row"><button type="button" class="ts-btn ts-btn--secondary" data-action="start-sketch">Start sketching on the map</button><span class="ts-hint" data-ref="sketchHint"></span></div>
    </div>
    <div class="ts-tabpanel" role="tabpanel" id="${uid}-panel-sample" aria-labelledby="${uid}-tab-sample" data-panel="sample" hidden>
      <p>Adds a fictional 0.18 ha outline around your site point so you can see how parcel checks appear. The parcel figures will describe the sample, <strong>not your plot</strong>, and the report will say so.</p>
      <div class="ts-row"><button type="button" class="ts-btn ts-btn--secondary" data-action="use-sample">Use sample outline</button><span class="ts-hint" data-ref="sampleHint"></span></div>
    </div>
  </section>

  <section class="ts-review" id="${uid}-step-review" aria-label="Review site">
    <div class="ts-card ts-map-card">
      <div class="ts-card-top"><div><p class="ts-kicker">Site map</p><h3 data-ref="mapTitle">Untitled site</h3></div><p class="ts-map-help">Drag the pin to adjust. Use the layers button to switch between satellite and street maps.</p></div>
      <div class="ts-map-host" data-ref="map"></div>
      <div class="ts-map-footer"><span><i class="ts-dot" aria-hidden="true"></i><span data-ref="mapCoords">No coordinates yet</span></span><button type="button" class="ts-link-btn" data-action="copy-coords">Copy coordinates</button></div>
    </div>
    <div class="ts-card ts-ready-card">
      <div class="ts-card-top"><div><p class="ts-kicker">Before you generate</p><h3>Screening readiness</h3></div></div>
      <ul class="ts-readiness" data-ref="readiness"></ul>
      <div class="ts-ready-cats">
        <p class="ts-kicker">Categories in the report</p>
        <ul class="ts-cat-status" data-ref="categoryStatus"></ul>
      </div>
      <div class="ts-ready-foot">
        <button type="button" class="ts-btn ts-btn--primary" data-action="generate"><span data-ref="generateLabel">Generate screening report</span><span class="ts-btn-arrow" aria-hidden="true">↗</span></button>
        <p class="ts-hint" data-ref="generateHint"></p>
      </div>
    </div>
  </section>

  <section class="ts-report-section" id="${uid}-step-report" aria-labelledby="${uid}-r-title">
    <div class="ts-report-toolbar">
      <div><p class="ts-kicker">Step 4</p><h2 id="${uid}-r-title">Screening report</h2><p>Site details, category status, evidence placeholders, uncertainty notes and follow-up questions.</p></div>
      <div class="ts-report-actions">
        ${fileExports ? `<button type="button" class="ts-btn ts-btn--secondary" data-action="print" disabled><span aria-hidden="true">⎙</span> Print / Save as PDF</button>
        <button type="button" class="ts-btn ts-btn--secondary" data-action="download-txt" disabled><span aria-hidden="true">↓</span> Text</button>
        <button type="button" class="ts-btn ts-btn--secondary" data-action="download-json" disabled><span aria-hidden="true">↓</span> JSON</button>` : ''}
        <button type="button" class="ts-btn ts-btn--secondary" data-action="copy-txt" disabled><span aria-hidden="true">⧉</span> Copy as text</button>
      </div>
    </div>
    <div class="ts-alert ts-alert--warn ts-stale" data-ref="stale" hidden>
      <span><strong>Inputs changed.</strong> This report reflects the details as they were when it was generated.</span>
      <button type="button" class="ts-btn ts-btn--secondary" data-action="generate">Regenerate</button>
    </div>
    <div data-ref="reportView" aria-live="polite"></div>
  </section>

  <footer class="ts-footer">
    <span>TerraScope · early concept${window.TERRASCOPE_VERSION ? ` · version ${esc(window.TERRASCOPE_VERSION)}` : ''}</span>
    ${demo ? '<span><i aria-hidden="true"></i>Demo mode: no live hazard, terrain, soil or cadastral data connected</span>' : '<span>Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a> · Elevation: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener noreferrer">Terrain Tiles</a></span>'}
  </footer>
  <div class="ts-toast" data-ref="toast" role="status" aria-live="polite"></div>
</div>`;
  }

  TS.templates = { shell };
})(window.TerraScope = window.TerraScope || {});
