/* TerraScope · turns a report object into HTML (screen + print) and plain text. */
(function (TS) {
  'use strict';
  const esc = s => TS.util.escapeHtml(s);

  /* Escapes text, then highlights ‹placeholders› so sample wording can't be mistaken for a finding. */
  const withPlaceholders = text => esc(text).replace(/‹([^›]+)›/g, '<span class="ts-ph">$1</span>');

  function chip(statusKey) {
    const s = TS.report.status(statusKey);
    return `<span class="ts-chip ts-chip--${s.tone}">${esc(s.label)}</span>`;
  }

  function metaItem(label, value) {
    return `<div><dt>${esc(label)}</dt><dd>${value}</dd></div>`;
  }

  function areaText(report) {
    const a = report.site.statedArea;
    return a ? `${esc(TS.units.format(a.value, 2))} ${esc(TS.units.get(a.unit).label)}` : 'Not given';
  }

  function categoryCard(cat, uid) {
    const r = cat.result;
    let body = '';
    if (r.status === 'illustrative') {
      body += `<div class="ts-sample"><span class="ts-sample-tag">Sample wording · not a finding</span><p>${withPlaceholders(r.sampleWording || '')}</p><small>Shows how a finding would be phrased once real data is connected. Highlighted terms are placeholders.</small></div>`;
    } else if (r.summary) {
      body += `<p class="ts-cat-summary${r.status === 'unavailable' ? ' ts-text-error' : ''}">${esc(r.summary)}</p>`;
    }
    if (r.facts && r.facts.length) {
      body += `<dl class="ts-facts">${r.facts.map(f => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}${f.note ? `<small>${esc(f.note)}</small>` : ''}</dd></div>`).join('')}</dl>`;
    }
    if (r.observations && r.observations.length) {
      body += `<ul class="ts-observations">${r.observations.map(o => `<li>${esc(o)}</li>`).join('')}</ul>`;
    }

    const evidence = (r.evidence || []).length
      ? `<ul class="ts-evidence">${r.evidence.map(e => `<li><span><strong>${e.url ? `<a href="${esc(e.url)}" target="_blank" rel="noopener noreferrer">${esc(e.label)}</a>` : esc(e.label)}</strong><small>${withPlaceholders(e.detail || '')}</small></span>${e.connected ? '<span class="ts-chip ts-chip--green">Live source</span>' : '<span class="ts-chip ts-chip--neutral">Not connected</span>'}</li>`).join('')}</ul>`
      : `<p class="ts-muted">${cat.id === 'parcel' ? 'Your boundary input. No external dataset.' : 'No sources listed.'}</p>`;

    return `
      <article class="ts-cat" id="${uid}-cat-${cat.id}">
        <header class="ts-cat-head">
          <span class="ts-cat-icon ts-tone-${cat.tone}" aria-hidden="true">${esc(cat.icon)}</span>
          <h4>${esc(cat.title)}</h4>
          ${chip(r.status)}
        </header>
        <p class="ts-cat-checks"><strong>What this covers.</strong> ${esc(cat.checks)}</p>
        ${body}
        <div class="ts-cat-grid">
          <section><h5>Evidence and sources</h5>${evidence}</section>
          <section><h5>Resolution and uncertainty</h5>${r.resolution ? `<p><strong>Data resolution:</strong> ${esc(r.resolution)}</p>` : ''}<p>${esc(cat.uncertainty)}</p></section>
        </div>
        <section class="ts-cat-questions"><h5>Questions to ask</h5><ul>${cat.questions.map(q => `<li>${esc(q)}</li>`).join('')}</ul></section>
      </article>`;
  }

  function renderHTML(report, { uid = 'ts', stale = false } = {}) {
    const demo = report.mode === 'demo';
    const s = report.site;
    const b = report.boundary;

    const liveBanner = `
      <div class="ts-banner ts-banner--live" role="note">
        <strong>Preliminary screening from public data — not a site assessment.</strong>
        Results come from OpenStreetMap and global elevation data, which can be incomplete, coarse or out of date at plot scale. Sections marked “Not connected” contain no findings. Verify everything on site and with official records before any land, construction, investment or safety decision.
      </div>`;
    const banner = !demo ? liveBanner : `
      <div class="ts-banner" role="note">
        <strong>Illustrative demonstration — not a site assessment.</strong>
        Only the site details and parcel figures come from your input. Every other section uses sample wording and was not calculated for this location. Do not use this report for land, construction, investment or safety decisions.
      </div>`;

    const groups = report.groups || [{ id: undefined, title: '' }];
    const inGroup = g => report.categories.filter(c => g.id === undefined || c.group === g.id);
    const glanceRow = c => `
      <tr>
        <th scope="row"><a href="#${uid}-cat-${c.id}">${esc(c.title)}</a></th>
        <td>${chip(c.result.status)}</td>
        <td>${esc(c.result.basis || TS.report.status(c.result.status).basis)}</td>
      </tr>`;
    const glanceRows = groups.map(g => `${g.title ? `<tr class="ts-glance-group"><th colspan="3" scope="colgroup">${esc(g.title)}</th></tr>` : ''}${inGroup(g).map(glanceRow).join('')}`).join('');

    const notes = [...s.locationNotes, ...(b ? b.notes : [])];

    return `
      <div class="ts-report-doc">
        ${stale ? '<div class="ts-alert ts-alert--warn ts-print-only">Inputs were changed after this report was generated.</div>' : ''}
        ${banner}
        <header class="ts-report-head">
          <div>
            <p class="ts-kicker">TerraScope preliminary screening${demo ? ' · demo' : ''}</p>
            <h3>${esc(s.name)}</h3>
            <p class="ts-report-use">${esc(s.intendedUseLabel)}</p>
          </div>
          <dl class="ts-meta">
            ${metaItem('Coordinates', esc(TS.geo.formatPoint(s.lat, s.lon)))}
            ${metaItem('Stated area', areaText(report))}
            ${metaItem('Boundary', b ? esc(b.sourceLabel) : 'Not supplied · point only')}
            ${metaItem('Generated', esc(TS.util.formatDateTime(report.generatedAt)))}
            ${metaItem('Report ID', esc(report.id))}
            ${metaItem('Data', esc(report.provider.label) + (demo ? ' · no live data' : ''))}
            ${report.provider.methodVersion ? metaItem('Method', `v${esc(report.provider.methodVersion)}${report.provider.methodReviewedBy ? '' : ' · not yet reviewed'}`) : ''}
          </dl>
        </header>
        ${notes.length ? `<div class="ts-alert ts-alert--info"><strong>Input notes</strong><ul>${notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}

        <section class="ts-report-block">
          <h4 class="ts-block-title">At a glance</h4>
          <p class="ts-muted">Status shows where each section’s content comes from. TerraScope does not give a risk score or a safe/unsafe verdict.</p>
          <div class="ts-table-wrap">
            <table class="ts-glance">
              <thead><tr><th scope="col">Category</th><th scope="col">Status</th><th scope="col">Based on</th></tr></thead>
              <tbody>${glanceRows}</tbody>
            </table>
          </div>
        </section>

        <section class="ts-report-block">
          <h4 class="ts-block-title">Screening categories</h4>
          ${groups.map(g => `${g.title ? `<h5 class="ts-group-title">${esc(g.title)}</h5>` : ''}<div class="ts-cats">${inGroup(g).map(c => categoryCard(c, uid)).join('')}</div>`).join('')}
        </section>

        <section class="ts-report-block">
          <h4 class="ts-block-title">Follow-up checklist</h4>
          <p class="ts-muted">Practical next steps before relying on any conclusion about this land.</p>
          <div class="ts-followups">
            ${report.followUps.map(g => `<section><h5>${esc(g.title)}</h5><ul class="ts-checklist">${g.items.map(i => `<li><span class="ts-box" aria-hidden="true"></span>${esc(i)}</li>`).join('')}</ul></section>`).join('')}
          </div>
        </section>

        <section class="ts-report-block ts-limits">
          <h4 class="ts-block-title">Method and limitations</h4>
          <ul>${report.limitations.map(l => `<li>${esc(l)}</li>`).join('')}</ul>
        </section>
      </div>`;
  }

  function renderText(report) {
    const s = report.site;
    const b = report.boundary;
    const rule = '-'.repeat(64);
    const out = [];
    out.push('TERRASCOPE — PRELIMINARY SITE SCREENING');
    if (report.mode === 'demo') {
      out.push('ILLUSTRATIVE DEMONSTRATION · NOT A SITE ASSESSMENT');
      out.push('Only site details and parcel figures come from your input. Category content is sample wording, not analysis of this location.');
    } else {
      out.push('PRELIMINARY SCREENING FROM PUBLIC DATA · NOT A SITE ASSESSMENT');
      out.push('Data © OpenStreetMap contributors (ODbL); elevation from Terrain Tiles (AWS Open Data). Verify on site and with official records.');
    }
    out.push(rule);
    out.push(`Site:          ${s.name}`);
    out.push(`Intended use:  ${s.intendedUseLabel}`);
    out.push(`Coordinates:   ${TS.geo.formatPoint(s.lat, s.lon)}  (${s.lat}, ${s.lon})`);
    out.push(`Stated area:   ${s.statedArea ? `${s.statedArea.value} ${TS.units.get(s.statedArea.unit).label}` : 'Not given'}`);
    out.push(`Boundary:      ${b ? b.sourceLabel : 'Not supplied (point only)'}`);
    out.push(`Generated:     ${TS.util.formatDateTime(report.generatedAt)}`);
    out.push(`Report ID:     ${report.id}`);
    out.push(`Data:          ${report.provider.label}${report.mode === 'demo' ? ' (no live data connected)' : ''}`);
    if (report.provider.methodVersion) out.push(`Method:        v${report.provider.methodVersion}${report.provider.methodReviewedBy ? `, reviewed by ${report.provider.methodReviewedBy}` : ' (not yet reviewed)'}`);
    const notes = [...s.locationNotes, ...(b ? b.notes : [])];
    if (notes.length) { out.push('', 'INPUT NOTES'); notes.forEach(n => out.push(`- ${n}`)); }

    out.push('', 'AT A GLANCE');
    report.categories.forEach(c => out.push(`- ${c.title}: ${TS.report.status(c.result.status).label}`));

    out.push('', 'SCREENING CATEGORIES');
    report.categories.forEach(c => {
      const r = c.result;
      out.push('', `${c.title.toUpperCase()}  [${TS.report.status(r.status).label}]`);
      out.push(`What this covers: ${c.checks}`);
      if (r.status === 'illustrative') out.push(`Sample wording (not a finding): ${(r.sampleWording || '').replace(/‹([^›]+)›/g, '[$1]')}`);
      else if (r.summary) out.push(r.summary);
      (r.facts || []).forEach(f => out.push(`  ${f.label}: ${f.value}${f.note ? ` (${f.note})` : ''}`));
      (r.observations || []).forEach(o => out.push(`  ! ${o}`));
      (r.evidence || []).forEach(e => out.push(`  Source: ${e.label} — ${(e.detail || '').replace(/‹([^›]+)›/g, '[$1]')}${e.url ? ` <${e.url}>` : ''} (${e.connected ? 'live' : 'not connected'})`));
      if (r.resolution) out.push(`Data resolution: ${r.resolution}`);
      out.push(`Uncertainty: ${c.uncertainty}`);
      out.push('Questions to ask:');
      c.questions.forEach(q => out.push(`  - ${q}`));
    });

    out.push('', 'FOLLOW-UP CHECKLIST');
    report.followUps.forEach(g => { out.push('', g.title); g.items.forEach(i => out.push(`  [ ] ${i}`)); });

    out.push('', 'METHOD AND LIMITATIONS');
    report.limitations.forEach(l => out.push(`- ${l}`));
    return out.join('\n');
  }

  TS.report = TS.report || {};
  TS.report.renderHTML = renderHTML;
  TS.report.renderText = renderText;
})(window.TerraScope = window.TerraScope || {});
