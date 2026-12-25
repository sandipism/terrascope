/* TerraScope 2.0 · downloadable report: one self-contained, printable HTML file. */
(function (TS) {
  'use strict';
  const esc = s => TS.util.escapeHtml(s);

  /* Site map drawn from the analysis (no external tiles): features within ~600 m, to scale. */
  function siteMap(site, outline, context) {
    const W = 640, H = 360, R = 600, k = Math.min(W, H) / (2 * R);
    const P = c => { const m = TS.geo.toLocal([site.lat, site.lon], c); return [W / 2 + m.x * k, H / 2 - m.y * k]; };
    const path = cs => cs.map(P).map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('');
    const near = cs => cs.some(c => { const m = TS.geo.toLocal([site.lat, site.lon], c); return Math.abs(m.x) < R * 1.2 && Math.abs(m.y) < R; });
    let g = '';
    if (context) {
      (context.areas || []).filter(a => near(a.ring)).forEach(a => { g += `<path d="${path(a.ring)}Z" fill="#cfe8c6" stroke="#8bbf7a" stroke-width="1"/>`; });
      (context.lines || []).filter(l => near(l.coords)).forEach(l => {
        g += l.kind === 'water' ? `<path d="${path(l.coords)}" fill="none" stroke="#4a9fd0" stroke-width="3"/>`
          : `<path d="${path(l.coords)}" fill="none" stroke="${l.major ? '#d9a441' : '#9aa3a0'}" stroke-width="${l.major ? 4 : 2.2}" stroke-linecap="round"/>`;
      });
      (context.points || []).filter(p => near([p.coord])).forEach(p => {
        const [x, y] = P(p.coord);
        g += p.kind === 'incident' ? `<circle cx="${x}" cy="${y}" r="4" fill="#d64545"/>` : `<circle cx="${x}" cy="${y}" r="3.5" fill="#fff" stroke="#555"/>`;
      });
    }
    if (context && context.power) context.power.filter(l => near(l.coords)).forEach(l => { g += `<path d="${path(l.coords)}" fill="none" stroke="#7048e8" stroke-width="2" stroke-dasharray="7 4"/>`; });
    if (context && context.future) context.future.filter(f => near(f.coords)).forEach(f => { g += `<path d="${path(f.coords)}${f.area ? 'Z' : ''}" fill="${f.area ? 'rgba(232,89,12,.15)' : 'none'}" stroke="${f.status === 'proposed' ? '#1c7ed6' : '#e8590c'}" stroke-width="3" stroke-dasharray="2 5" stroke-linecap="round"/>`; });
    if (outline) g += `<path d="${path(outline)}Z" fill="rgba(230,170,40,.18)" stroke="#c98a12" stroke-width="2.5"/>`;
    const bar = 200 * k;
    return `<svg viewBox="0 0 ${W} ${H}" class="map" role="img" aria-label="Site map">
      <rect width="${W}" height="${H}" fill="#f3f5f1"/>${g}
      <circle cx="${W / 2}" cy="${H / 2}" r="7" fill="#e4572e" stroke="#fff" stroke-width="2.5"/>
      <g transform="translate(20 ${H - 22})"><path d="M0 -5V0H${bar}V-5" stroke="#333" fill="none" stroke-width="2"/><text x="0" y="-9" font-size="11">200 m</text></g>
      <g transform="translate(${W - 26} 34)"><path d="M0 -16L6 4L0 0L-6 4Z" fill="#333"/><text y="18" text-anchor="middle" font-size="11">N</text></g>
    </svg>
    <p class="cap">Roads (grey, main roads amber), waterways (blue), open spaces (green), facilities (white), recorded disasters (red), power lines (purple dashes), planned or under-construction projects (orange, proposed in blue; dotted) from the analysis. © OpenStreetMap contributors, BIPAD.</p>`;
  }

  function facts(cat) {
    const r = cat.result || cat;
    const rows = (r.facts || []).map(f => `<tr><th>${esc(f.label)}</th><td>${esc(f.value)}${f.note ? `<div class="note">${esc(f.note)}</div>` : ''}</td></tr>`).join('');
    return `${r.summary ? `<p>${esc(r.summary)}</p>` : ''}${rows ? `<table class="kv">${rows}</table>` : ''}${(r.observations || []).map(o => `<p class="obs">${esc(o)}</p>`).join('')}`;
  }

  function build({ site, label, outline, result, assessment: A }) {
    const M = TS.suitabilityModel, C = result.categories;
    const title = label || TS.geo.formatPoint(site.lat, site.lon);
    const defs = Object.fromEntries(TS.categories.list().map(c => [c.id, c]));
    const sec = (ids) => ids.filter(id => C[id]).map(id => `<h4>${esc(defs[id] ? defs[id].title : id)}</h4>${facts(C[id])}`).join('');
    const sources = [];
    Object.values(C).forEach(r => (r.evidence || []).forEach(e => { if (!sources.find(s => s.label === e.label)) sources.push(e); }));
    const date = new Date();

    const useTable = M.uses.map(u => {
      const s = A.uses[u.id];
      return `<tr><th>${esc(u.long)}</th><td class="num tone-${s.cls ? s.cls.tone : 'none'}">${s.score ?? '–'}</td><td>${esc(s.cls ? s.cls.label : 'No data')}</td><td>${esc(s.confidenceLabel)} (${s.confidence}%)</td><td>${s.caps.length ? esc(s.caps.map(c => c.reason).join('; ')) + ` (raw ${s.raw})` : '—'}</td></tr>`;
    }).join('');

    const breakdown = M.uses.map(u => {
      const s = A.uses[u.id];
      return `<h4>${esc(u.long)}: ${s.score ?? '–'}</h4><table class="grid"><thead><tr><th>Factor</th><th>Weight</th><th>Score</th><th>Indicators</th></tr></thead><tbody>
        ${Object.values(s.factors).map(f => `<tr><td>${esc(f.label)}</td><td class="num">${f.weight}%</td><td class="num">${f.score == null ? 'no data' : Math.round(f.score)}</td>
          <td>${f.indicators.map(i => `${esc(i.label)}: <b>${Math.round(i.score)}</b> <span class="note">${esc(i.text)}</span>`).join('<br>') || '<span class="note">No data: weight redistributed</span>'}</td></tr>`).join('')}
      </tbody></table>`;
    }).join('');

    const weights = `<table class="grid"><thead><tr><th>Factor</th>${M.uses.map(u => `<th>${esc(u.label)}</th>`).join('')}</tr></thead><tbody>
      ${Object.keys(M.factorLabels).map(f => `<tr><td>${esc(M.factorLabels[f])}</td>${M.uses.map(u => `<td class="num">${M.weights[u.id][f]}%</td>`).join('')}</tr>`).join('')}</tbody></table>`;

    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>TerraScope report · ${esc(title)}</title>
<style>
  body{font:14px/1.5 "Segoe UI",Roboto,Arial,sans-serif;color:#1c2722;max-width:900px;margin:0 auto;padding:32px 24px;background:#fff}
  h1{font-size:24px;margin:0 0 4px}h2{font-size:17px;margin:30px 0 10px;padding-bottom:6px;border-bottom:2px solid #e3e8e4}h4{margin:18px 0 6px;font-size:14px}
  .meta{color:#5d6b64;margin:0}.banner{background:#fbf5e8;border-left:4px solid #c9954d;padding:10px 14px;margin:18px 0;font-size:13px}
  table{border-collapse:collapse;width:100%;margin:6px 0 10px}th,td{text-align:left;vertical-align:top;padding:6px 8px;border-bottom:1px solid #e6ebe7}
  .grid thead th{background:#f3f6f4;font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:#5d6b64}.kv th{width:38%;font-weight:600}
  .num{text-align:right;font-variant-numeric:tabular-nums;font-weight:700;white-space:nowrap}.note{color:#6b7872;font-size:12px}.obs{background:#fbf5e8;padding:6px 10px;border-radius:4px}
  .reco{font-size:18px;font-weight:700;margin:6px 0}.warn li.critical{color:#a3271f;font-weight:600}.map{width:100%;border:1px solid #dfe5e1;border-radius:6px}.cap{font-size:12px;color:#6b7872}
  .tone-vhigh{color:#1f7a4f}.tone-high{color:#4c8a24}.tone-mid{color:#a8780a}.tone-low{color:#c05a16}.tone-vlow{color:#b3261e}
  footer{margin-top:36px;font-size:12px;color:#6b7872;border-top:1px solid #e3e8e4;padding-top:10px}
  @media print{body{padding:0}h2{break-after:avoid}table,svg{break-inside:avoid}}
</style></head><body>
<h1>TerraScope land suitability screening</h1>
<p class="meta">${esc(title)} · ${esc(TS.geo.formatPoint(site.lat, site.lon))}${outline ? ` · parcel ${esc(TS.units.describe(TS.geo.polygonMetrics(outline).area, 'ropani'))}` : ''}</p>
<p class="meta">Generated ${esc(TS.util.formatDateTime(date))} · model ${esc(A.modelVersion)} · overall confidence ${esc(A.confidenceLabel)} (${A.confidence}%)</p>
<div class="banner"><strong>Preliminary screening, not a certification.</strong> Scores come from public data of limited resolution and completeness. They are not an engineering assessment, site investigation, legal opinion or regulatory approval. Verify on site and with official records before any decision.</div>

<h2>1. Result</h2>
<p class="reco">Most suitable for: ${esc(A.recommendation.text)}</p>
<table class="grid"><thead><tr><th>Use</th><th>Score</th><th>Class</th><th>Confidence</th><th>Constraints applied</th></tr></thead><tbody>${useTable}</tbody></table>
<ul class="warn">${A.warnings.map(w => `<li class="${w.level}">${esc(w.text)}</li>`).join('')}</ul>

<h2>2. Site map</h2>${siteMap(site, outline, result.context)}

<h2>3. Hazard findings</h2>${sec(['landslide', 'waterways', 'hazards', 'drainage', 'power', 'future'])}

<h2>4. Score breakdown</h2>${breakdown}

<h2>5. Detailed parameters</h2>${sec(['terrain', 'parcel', 'soil', 'roads', 'health', 'education', 'emergency', 'openspace', 'everyday'])}

<h2>6. Methodology</h2>
<p>Weighted multi-criteria screening. Each indicator is converted to a 0–100 score with documented curves (distance decay, slope classes, hazard classes, soil ranges), combined into five factors, then weighted per use:</p>${weights}
<p>Hazard safety combines landslide and flood indicators so the worse hazard dominates (½ minimum + ½ mean). Constraints cap the final score: score ≤ hazard safety + 20 (industrial + 15, agriculture + 30); very high landslide susceptibility, a site at a mapped channel, modelled 1-in-100-year flooding over 1 m deep, protected areas, slopes over 35°, inside a transmission-line right-of-way or on a planned project's footprint, water bodies, (for agriculture) existing built-up land and (for industry) mapped residential areas each impose fixed caps; missing hazard data caps the score at 59, or at 79 if only landslide or only flood data is missing. Factors without data are left out and their weight redistributed, which lowers confidence. Confidence = weighted average of each factor's data coverage × source quality. Full details: github.com/sandipism/terrascope/blob/main/docs/METHODOLOGY.md</p>

<h2>7. Data sources</h2><table class="grid"><tbody>${sources.map(s => `<tr><td><b>${esc(s.label)}</b><div class="note">${esc(s.detail || '')}</div></td><td>${s.connected ? 'Used' : 'Not available'}</td></tr>`).join('')}</tbody></table>

<h2>8. Limitations</h2><ul>
<li>Flood exposure is the worse of two estimates: distance and height above mapped rivers and streams (30 m elevation data), and the METEOR 1-in-100-year river flood model (2019, about 90 m). Neither covers flash floods, debris flows, glacial lake outbursts or urban drainage flooding. "No flooding modelled" does not mean safe.</li>
<li>Landslide susceptibility takes the worse of two regional models: rainfall-triggered (Durham University, Kincey et al. 2024, about 60 m here; METEOR 2020 where it has no data) and earthquake-triggered (METEOR 2020, about 90 m). TerraScope set the class limits; neither source publishes them as numbers. The maps show where slides are more likely to start, not where debris may travel.</li>
<li>Seismic hazard is not differentiated: all of Nepal is high-seismic. Build to the National Building Code (NBC 105).</li>
<li>OpenStreetMap coverage varies; a missing road or facility may be unmapped. Distances are straight-line, not travel time.</li>
<li>Soil data are modelled (SoilGrids 250 m) or cropland-only (NARC). They do not replace a geotechnical investigation.</li>
<li>Legal title, zoning, setbacks and protected-area rules are not verified. Check with the municipality, Land Revenue Office and Survey Office.</li>
<li>Weights and thresholds are provisional and should be reviewed for the intended application.</li></ul>
<footer>TerraScope ${esc(window.TERRASCOPE_VERSION || '')} · Data © OpenStreetMap contributors (ODbL), METEOR (ODbL), Kincey et al. 2024 (CC BY 4.0), ISRIC SoilGrids (CC-BY 4.0), NARC, BIPAD, Esri/AWS Terrain Tiles.</footer>
</body></html>`;
  }

  function download(data) {
    const name = `terrascope-${(data.label || 'site').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'site'}-${new Date().toISOString().slice(0, 10)}.html`;
    TS.util.downloadFile(name, build(data), 'text/html;charset=utf-8');
  }

  TS.reportDoc = { build, download };
})(window.TerraScope = window.TerraScope || {});
