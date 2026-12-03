const form = document.querySelector('#screeningForm');
const reportOutput = document.querySelector('#reportOutput');
const reportPlaceholder = document.querySelector('#reportPlaceholder');
const boundaryDialog = document.querySelector('#boundaryDialog');
const toast = document.querySelector('#toast');
let boundaryAdded = false;
let toastTimer;

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2600);
}

function formatCoord(value, hemi) {
  const n = Number(value);
  if (!Number.isFinite(n)) return `—° ${hemi}`;
  return `${Math.abs(n).toFixed(4)}° ${n < 0 ? (hemi === 'N' ? 'S' : 'W') : hemi}`;
}

function getSite() {
  const name = document.querySelector('#siteName').value.trim() || 'Untitled site';
  const lat = document.querySelector('#latitude').value;
  const lon = document.querySelector('#longitude').value;
  const use = document.querySelector('#useType').value;
  const area = document.querySelector('#plotArea').value;
  return { name, lat, lon, use, area };
}

function syncLocation() {
  const { name, lat, lon } = getSite();
  document.querySelector('#mapSiteName').textContent = name;
  document.querySelector('#mapCoordinates').textContent = `${formatCoord(lat, 'N')}, ${formatCoord(lon, 'E')}`;
}

function finding(icon, title, text, confidence = 'DEMO ONLY') {
  return `<div class="finding"><span class="finding-mark">${icon}</span><div><strong>${title}</strong><p>${text}</p></div><span class="confidence">${confidence}</span></div>`;
}

function generateDemoReport() {
  const { name, lat, lon, use, area } = getSite();
  const areaLine = area ? ` · Approx. ${escapeHtml(area)} ropani` : '';
  const boundaryText = boundaryAdded ? 'Illustrative sample boundary included' : 'Boundary not supplied';
  reportPlaceholder.classList.add('hidden');
  reportOutput.classList.remove('hidden');
  reportOutput.innerHTML = `
    <article class="report-block wide">
      <div class="report-block-heading"><h3>${escapeHtml(name)} <span style="font-weight:400;color:#8a968e">· ${escapeHtml(use)}</span></h3><span class="source-label">${formatCoord(lat, 'N')} · ${formatCoord(lon, 'E')}${areaLine}</span></div>
      <div class="method-note"><strong>Illustrative demo only.</strong> The findings below are fictional examples to demonstrate the report layout. They were not calculated from the coordinates, boundary, or live hazard datasets. Do not use them to make a land, construction, investment, or safety decision.</div>
    </article>
    <article class="report-block">
      <div class="report-block-heading"><h3>Mapped context to review</h3><span class="source-label">DATA CONNECTION NEEDED</span></div>
      ${finding('≈','Flood and drainage context','Example prompt: compare the plot with locally available flood hazard layers, waterways, and low-lying drainage areas.')}
      ${finding('⌁','Terrain and slope','Example prompt: calculate terrain variation from an elevation model, then verify against a detailed site survey.')}
      ${finding('◉','Soil information','Example prompt: show the nearest mapped soil estimates and their spatial resolution. Soil mapping is not a geotechnical investigation.')}
      ${finding('↗','Recorded hazard history','Example prompt: search documented flood, landslide, and other hazard events nearby. Absence of a record is not proof of no past event.')}
    </article>
    <article class="report-block">
      <div class="report-block-heading"><h3>Suggested due diligence</h3><span class="source-label">NEXT STEPS</span></div>
      <ul class="next-list">
        <li><span>1</span>Confirm the cadastral parcel boundary and site area with the owner or authorized survey documents.</li>
        <li><span>2</span>Review official local hazard maps and ask the municipality about recorded flood or slope incidents.</li>
        <li><span>3</span>Arrange a site visit to inspect drainage paths, retaining works, ground conditions, and access.</li>
        <li><span>4</span>For development decisions, obtain project-specific input from qualified survey, geotechnical, and engineering professionals.</li>
      </ul>
    </article>
    <article class="report-block wide">
      <div class="report-block-heading"><h3>Coverage and confidence</h3><span class="source-label">TRANSPARENCY</span></div>
      ${finding('⌖','Location basis',`${boundaryText}. A coordinate identifies a point, not the full shape or internal variation of a parcel.`)}
      ${finding('i','Live evidence status','No Nepal hazard, cadastral, terrain, soil, or historical-event dataset is connected in this prototype.')}
      <div class="method-note"><strong>Intended product behavior:</strong> show the source, date, geographic resolution, and coverage for every real dataset. Keep estimates separate from verified parcel records and site investigations.</div>
    </article>`;
  document.querySelector('#summaryScore strong').textContent = 'N/A';
  document.querySelector('.score-copy strong').textContent = 'No live risk score';
  document.querySelector('.score-copy p').textContent = 'This demo does not analyze the entered location. A real score requires validated data and a defined method.';
  document.querySelectorAll('.risk-tag').forEach(tag => { tag.textContent = 'DEMO'; tag.className = 'risk-tag tag-neutral'; });
  document.querySelector('.summary-foot').innerHTML = `<span class="info-dot">i</span> ${boundaryAdded ? 'Sample boundary · illustrative only' : 'No parcel boundary · point location only'}`;
  document.querySelector('.report-version').textContent = 'DEMO · NOT A SITE ASSESSMENT';
  document.querySelector('.report-section').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

form.addEventListener('submit', event => {
  event.preventDefault();
  const lat = Number(document.querySelector('#latitude').value);
  const lon = Number(document.querySelector('#longitude').value);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
    showToast('Enter valid latitude and longitude values.');
    return;
  }
  syncLocation();
  generateDemoReport();
});

document.querySelector('#siteName').addEventListener('input', syncLocation);
document.querySelector('#latitude').addEventListener('input', syncLocation);
document.querySelector('#longitude').addEventListener('input', syncLocation);

document.querySelector('#drawBoundary').addEventListener('click', () => boundaryDialog.showModal());
document.querySelector('#closeModal').addEventListener('click', () => boundaryDialog.close());
document.querySelector('#cancelBoundary').addEventListener('click', () => boundaryDialog.close());
document.querySelector('#confirmBoundary').addEventListener('click', () => {
  boundaryAdded = true;
  document.querySelector('#boundaryLabel').textContent = 'Sample boundary added';
  document.querySelector('#parcelPath').classList.remove('hidden-parcel');
  document.querySelector('#parcelPath').classList.add('parcel-active');
  boundaryDialog.close();
  showToast('Illustrative boundary added to the demo map.');
  if (!reportOutput.classList.contains('hidden')) generateDemoReport();
});

document.querySelector('#copyCoordinates').addEventListener('click', async () => {
  const { lat, lon } = getSite();
  const value = `${lat}, ${lon}`;
  try { await navigator.clipboard.writeText(value); showToast('Coordinates copied.'); }
  catch { showToast(value); }
});

document.querySelector('#downloadReport').addEventListener('click', () => {
  if (reportOutput.classList.contains('hidden')) { showToast('Generate a screening first to export the demo report.'); return; }
  const { name, lat, lon, use, area } = getSite();
  const report = [
    'TERRASCOPE — DEMONSTRATION SCREENING',
    'NOT A SITE ASSESSMENT · ILLUSTRATIVE CONTENT ONLY',
    '',
    `Site: ${name}`, `Coordinates: ${lat}, ${lon}`, `Intended use: ${use}`, `Approximate area: ${area ? `${area} ropani` : 'Not supplied'}`, `Boundary: ${boundaryAdded ? 'Illustrative sample boundary' : 'Not supplied'}`,
    '',
    'IMPORTANT: This report uses fictional examples to demonstrate the product. Findings were not calculated from the coordinates or live datasets. Do not use for land, construction, investment, or safety decisions.',
    '',
    'SCREENING CATEGORIES',
    'Flood and drainage: connect locally available hazard maps, waterways, and terrain context.',
    'Terrain and slope: derive from an elevation model and verify against a site survey.',
    'Soil: provide mapped estimates with source, date, resolution, and uncertainty; not a geotechnical investigation.',
    'Recorded hazard history: search documented events; absence of a record does not establish that no event occurred.',
    '',
    'SUGGESTED DUE DILIGENCE',
    '1. Confirm the cadastral boundary and site area.',
    '2. Review official local hazard maps and ask the municipality about recorded events.',
    '3. Arrange a site visit to inspect drainage, retaining works, ground conditions, and access.',
    '4. Obtain project-specific input from qualified professionals before development decisions.',
    '',
    'No Nepal hazard, cadastral, terrain, soil, or historical-event dataset is connected in this prototype.'
  ].join('\n');
  const blob = new Blob([report], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'site'}-demo-screening.txt`;
  link.click();
  URL.revokeObjectURL(url);
  showToast('Demo report exported.');
});

document.querySelector('#navNew').addEventListener('click', () => { window.scrollTo({ top: 0, behavior: 'smooth' }); document.querySelector('#siteName').focus(); });
document.querySelector('#navReports').addEventListener('click', () => document.querySelector('#reportSection').scrollIntoView({ behavior: 'smooth' }));
document.querySelector('#menuToggle').addEventListener('click', () => document.querySelector('#sidebar').classList.toggle('open'));

let zoom = 1;
document.querySelectorAll('.map-zoom button').forEach((button, index) => button.addEventListener('click', () => {
  zoom = Math.max(.9, Math.min(1.3, zoom + (index === 0 ? .1 : -.1)));
  document.querySelector('.map-drawing').style.transform = `scale(${zoom})`;
  document.querySelector('.map-drawing').style.transformOrigin = '50% 50%';
}));

document.querySelectorAll('.consideration-row').forEach(row => row.addEventListener('click', () => showToast('Connect verified local datasets to see evidence for this indicator.')));
syncLocation();
