/* TerraScope 2.0 · suitability dashboard (compact; detail only on request). */
(function (TS) {
  'use strict';
  const esc = s => TS.util.escapeHtml(s);

  function head({ site, label, outline }) {
    const area = outline ? ` · parcel ${TS.units.describe(TS.geo.polygonMetrics(outline).area, 'ropani')}` : '';
    return `<header class="ts-panel-head">
        <div class="ts-panel-title"><h2>${esc(label || 'Selected site')}</h2><p>${esc(TS.geo.formatPoint(site.lat, site.lon))}${esc(area)}</p></div>
        <button type="button" class="ts-icon-btn" data-action="collapse" aria-label="Collapse or expand panel" title="Collapse">▾</button>
        <button type="button" class="ts-icon-btn" data-action="close-panel" aria-label="Close panel" title="Close">✕</button>
      </header>`;
  }

  function ring(score, tone, size = 64) {
    const r = size / 2 - 5, c = 2 * Math.PI * r, v = score == null ? 0 : score / 100;
    return `<svg class="ts-ring tone-${tone || 'none'}" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="ts-ring-bg"/>
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="ts-ring-fg" stroke-dasharray="${(v * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
      <text x="50%" y="52%" dominant-baseline="middle" text-anchor="middle">${score == null ? '–' : score}</text></svg>`;
  }

  function loading(panel, { site, label, steps, step, note }) {
    panel.dataset.state = 'loading';
    panel.innerHTML = `${head({ site, label })}
      <div class="ts-panel-body">
        <div class="ts-loading"><span class="ts-spinner"></span><div><strong>Analyzing site…</strong>
          <ol>${steps.map((s, i) => `<li class="${i < step ? 'done' : i === step ? 'now' : ''}">${esc(s)}</li>`).join('')}</ol>
          ${note ? `<p class="ts-note">${esc(note)}</p>` : ''}<p class="ts-note">Usually 15–60 seconds; public data services can be slow.</p></div></div>
      </div>`;
  }

  function error(panel, msg) {
    panel.dataset.state = 'error';
    panel.querySelector('.ts-panel-body').innerHTML = `<div class="ts-error"><strong>Analysis failed</strong><p>${esc(msg)}</p><button type="button" class="ts-btn" data-action="analyze">Try again</button></div>`;
  }

  /* Short "what is nearby" notes for power lines and planned projects. */
  function infra(result) {
    const C = (result && result.categories) || {};
    const rows = [['power', 'Power lines'], ['future', 'Planned projects']].filter(([id]) => C[id] && (C[id].status === 'available' || C[id].status === 'none-found'))
      .map(([id, label]) => `<li><strong>${label}</strong><small>${esc(C[id].summary)}</small></li>`);
    return rows.length ? `<ul class="ts-infra">${rows.join('')}</ul>` : '';
  }

  function render(panel, d) {
    const A = d.assessment, M = TS.suitabilityModel;
    const sel = A.uses[d.selectedUse];
    const recoTone = A.recommendation.ids.length ? A.uses[A.recommendation.ids[0]].cls.tone : 'vlow';
    // Switching use redraws the panel: keep opened sections and the scroll position.
    const again = panel.dataset.state === 'ready';
    const opened = again ? [...panel.querySelectorAll('details')].map(x => x.open) : [];
    const scrolled = again ? panel.querySelector('.ts-panel-body').scrollTop : 0;
    panel.dataset.state = 'ready';
    panel.classList.toggle('is-collapsed', !!d.collapsed);
    const item = (i, good) => `<li class="${good ? 'good' : 'bad'}"><span aria-hidden="true">${good ? '✓' : '!'}</span><div><strong>${esc(i.label)}</strong><small>${esc(i.text)}</small></div></li>`;
    panel.innerHTML = `${head(d)}
      <div class="ts-scores" role="tablist" aria-label="Suitability by land use">
        ${M.uses.map(u => { const s = A.uses[u.id]; return `<button type="button" role="tab" data-use="${u.id}" aria-selected="${u.id === d.selectedUse}" class="ts-score">
          ${ring(s.score, s.cls && s.cls.tone)}<strong>${esc(u.label)}</strong><small>${esc(s.cls ? s.cls.label : 'No data')}</small></button>`; }).join('')}
      </div>
      <div class="ts-panel-body">
        <div class="ts-stale-note">The site changed since this analysis. <button type="button" class="ts-btn" data-action="analyze">Analyze again</button></div>
        <section class="ts-reco tone-${recoTone}">
          <p class="ts-kicker">Most suitable for</p>
          <h3>${esc(A.recommendation.text)}</h3>
          <span class="ts-conf conf-${A.confidenceLabel.toLowerCase()}" title="How complete and reliable the data behind these scores is">${esc(A.confidenceLabel)} confidence · ${A.confidence}%</span>
        </section>
        ${A.warnings.filter(w => w.level !== 'info').length ? `<ul class="ts-warnings">${A.warnings.filter(w => w.level !== 'info').map(w => `<li class="${w.level}">${esc(w.text)}</li>`).join('')}</ul>` : ''}
        ${infra(d.result)}
        <section class="ts-why">
          <p class="ts-kicker">Why: ${esc(sel.label.toLowerCase())} ${sel.score == null ? '' : `scores ${sel.score}`}</p>
          ${sel.caps.length ? `<p class="ts-cap">Score capped at ${sel.score} (raw ${sel.raw}): ${esc(sel.caps.map(c => c.reason).join('; '))}</p>` : ''}
          <ul class="ts-factors-list">${sel.favorable.map(i => item(i, true)).join('')}${sel.limiting.map(i => item(i, false)).join('')}</ul>
        </section>
        <details class="ts-more"><summary>Factor breakdown</summary>
          ${Object.values(sel.factors).map(f => `<div class="ts-bar">
            <div class="ts-bar-row"><span>${esc(f.label)} <small>${f.weight}%</small></span><b>${f.score == null ? 'no data' : Math.round(f.score)}</b></div>
            <div class="ts-bar-track"><i style="width:${f.score == null ? 0 : Math.round(f.score)}%" class="tone-${f.score == null ? 'none' : M.classes.find(k => f.score >= k.min).tone}"></i></div>
            ${f.indicators.length ? `<ul>${f.indicators.map(i => `<li><span>${esc(i.label)}</span><span>${Math.round(i.score)}</span><small>${esc(i.text)}</small></li>`).join('')}</ul>` : '<p class="ts-note">No data for this factor: weight redistributed, confidence reduced.</p>'}
          </div>`).join('')}
        </details>
        <details class="ts-more"><summary>Data, method &amp; limitations</summary>
          <ul class="ts-coverage">${A.coverage.map(c => `<li class="st-${c.status}"><i></i><span>${esc(c.label)}${c.note ? `<small>${esc(c.note)}</small>` : ''}</span></li>`).join('')}</ul>
          <p class="ts-note">Weighted multi-criteria screening (model ${esc(A.modelVersion)}). Factor scores 0–100 from distance, slope, hazard-class and soil curves, combined with use-specific weights. Severe hazards (including deep modelled flooding), protected areas and missing hazard data cap the score, so good access cannot offset them. Confidence reflects data coverage and resolution.</p>
          <p class="ts-note">Flood exposure combines distance and height above mapped rivers with a regional 1-in-100-year river flood model (METEOR, ~90 m); flash floods, debris flows, small streams and urban drainage are not modelled. Not assessed: seismic hazard (all of Nepal is high-seismic), groundwater, legal title and zoning. Landslide susceptibility takes the worse of a rainfall map (Durham University 2024, METEOR where it has no data) and an earthquake map (METEOR 2020).</p>
          <p class="ts-note"><a href="https://github.com/sandipism/terrascope/blob/main/docs/METHODOLOGY.md" target="_blank" rel="noopener">Full methodology, weights and thresholds</a></p>
        </details>
        <div class="ts-actions">
          <button type="button" class="ts-btn is-primary" data-action="report">Download report</button>
          <button type="button" class="ts-btn" data-action="new-site">New site</button>
          ${d.hasParcel ? '<button type="button" class="ts-btn" data-action="clear-outline">Remove parcel</button>' : ''}
        </div>
        <p class="ts-disclaimer">Preliminary suitability screening from public data. Not an engineering certification, site investigation or regulatory approval.</p>
      </div>`;
    panel.querySelectorAll('details').forEach((x, i) => { x.open = !!opened[i]; });
    panel.querySelector('.ts-panel-body').scrollTop = scrolled;
  }

  TS.dashboard = { render, loading, error, ring };
})(window.TerraScope = window.TerraScope || {});
