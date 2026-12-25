/* ============================================================================
   TerraScope · PUBLIC DATA PROVIDER (live)
   ----------------------------------------------------------------------------
   Runs in the browser. Uses:
     - Terrain Tiles (AWS Open Data) for elevation, slope and relative position
     - OpenStreetMap via Overpass for roads, waterways and facilities
   Thresholds, radii and wording come from js/data/method.js.
   Categories without a source (landslide susceptibility, soil, event records)
   are returned as "not-connected". Each source can fail independently; the
   rest of the report is still produced.
   ========================================================================== */
(function (TS) {
  'use strict';
  const fmtD = m => TS.analysis.proximity.formatDistance(m);
  const r0 = n => Math.round(n);

  function osmEvidence(osm, extra) {
    const date = osm && osm.osmTimestamp ? osm.osmTimestamp.slice(0, 10) : '';
    return [{
      label: 'OpenStreetMap',
      detail: `© OpenStreetMap contributors (ODbL), via the Overpass API${osm && osm.servers && osm.servers.length ? ` (${osm.servers.join(', ')})` : ''}${date ? ` · map data as of ${date}` : ''}${extra ? ` · ${extra}` : ''}`,
      url: 'https://www.openstreetmap.org/copyright',
      connected: true
    }];
  }
  function demEvidence(dem) {
    const src = dem && dem.sources.length ? dem.sources.join(', ') : 'not reported';
    return [{
      label: 'Terrain Tiles (elevation)',
      detail: `AWS Open Data, Terrarium tiles at zoom ${dem ? dem.zoom : '—'} · underlying sources: ${src}`,
      url: 'https://registry.opendata.aws/terrain-tiles/',
      connected: true
    }];
  }
  const unavailable = (err, what) => ({
    status: 'unavailable',
    summary: `${what} could not be loaded: ${err && err.message ? err.message : 'unknown error'}${err && err.permanent ? '' : ' Try generating the report again.'}`,
    facts: [], observations: [], evidence: [], resolution: 'No result.'
  });
  const notConnected = (label, note) => ({
    status: 'not-connected',
    summary: `No data source is connected for this section yet (${label}). ${note || ''}`.trim(),
    facts: [], observations: [],
    evidence: [{ label, detail: 'Not connected', connected: false }],
    resolution: 'Not applicable.'
  });

  function terrainResult(t, dem, method) {
    const mt = method.terrain;
    const area = t.areaSource === 'outline' ? 'inside your outline' : `within ${mt.pointRadiusM} m of the site point`;
    const facts = [
      { label: 'Elevation at site point', value: `${r0(t.siteElevation).toLocaleString('en-US')} m above sea level` },
      { label: 'Typical slope', value: `${t.slope.median.toFixed(1)}°`, note: `Median ${area}.` },
      { label: 'Steeper parts', value: `${t.slope.p90.toFixed(1)}°`, note: '90th percentile: one tenth of the area is steeper than this.' },
      { label: 'Height difference across the area', value: `${t.relief.toFixed(0)} m` },
      { label: 'Slope classes', value: t.bands.filter(b => b.share > 0.005).map(b => `${b.label} ${Math.round(b.share * 100)}%`).join(' · '), note: `Bands: ${mt.slopeBands.map((b, i) => `${b.label} ${i ? mt.slopeBands[i - 1].max : 0}–${b.max}°`).join(', ')}.` },
      { label: 'Ground generally slopes towards', value: t.downslope.flat ? 'No clear direction (near flat)' : t.downslope.direction }
    ];
    const observations = [];
    if (t.sourceCells < mt.smallPlotCells) observations.push(`The analysed area covers only about ${Math.max(1, Math.round(t.sourceCells))} cell${t.sourceCells < 1.5 ? '' : 's'} of the ~30 m source data. Treat these values as describing the wider hillside, not this plot.`);
    const dominant = t.bands.reduce((a, b) => (b.share > a.share ? b : a));
    return {
      status: 'available',
      basis: 'Terrain Tiles elevation',
      summary: `Mostly ${dominant.label.toLowerCase()} ground ${area} (typical slope ${t.slope.median.toFixed(1)}°), at about ${r0(t.siteElevation).toLocaleString('en-US')} m elevation.`,
      facts, observations,
      evidence: demEvidence(dem),
      resolution: `Tile pixels are about ${dem.pixelM.toFixed(0)} m, but the source data for Nepal is roughly 30 m or coarser. Slope is computed over ${mt.slopeKernelM * 2} m.`
    };
  }

  function drainageResult(t, dem, method) {
    const c = t.context;
    const rel = c.relativeM;
    const facts = [
      { label: 'Position relative to surroundings', value: c.relativeClass.label, note: `Area mean is ${Math.abs(rel).toFixed(1)} m ${rel < 0 ? 'below' : 'above'} the mean ground level within ${c.radiusM} m.` },
      { label: `Ground within ${c.radiusM} m that is higher`, value: `${Math.round(c.higherShare * 100)}%` },
      { label: `Lowest point within ${c.radiusM} m`, value: `${(t.elevation.mean - c.lowest.e).toFixed(0)} m lower, ${fmtD(c.lowest.dist)} to the ${c.lowest.direction}` },
      { label: `Highest point within ${c.radiusM} m`, value: `${(c.highest.e - t.elevation.mean).toFixed(0)} m higher, ${fmtD(c.highest.dist)} to the ${c.highest.direction}` },
      { label: 'Surface water would tend to flow', value: t.downslope.flat ? 'No clear direction (near flat)' : `towards the ${t.downslope.direction}` }
    ];
    return {
      status: 'available',
      basis: 'Terrain Tiles elevation',
      summary: `${c.relativeClass.label}. ${c.relativeClass.note || ''}`.trim(),
      facts, observations: [],
      evidence: demEvidence(dem),
      resolution: 'Indicative only. Roads, walls, drains and culverts that redirect water are not in the elevation data.'
    };
  }

  const floodValue = (c, method) => (c === 0 ? 'No river flooding modelled' : c === 5 ? 'Permanent water' : `Flooded, ${method.floodMap.classes[c].label} deep`);
  function floodMapFacts(floodRes, method) {
    const f = floodRes.status === 'fulfilled' ? floodRes.value : null;
    if (!f || !f.covered) return [{ label: 'Modelled river flood, 1-in-100-year (METEOR)', value: 'Not available', note: f ? 'The map does not cover this place.' : (floodRes.reason && floodRes.reason.message) || '' }];
    return [
      { label: 'Modelled river flood, 1-in-100-year (METEOR)', value: floodValue(f.site, method), note: 'Regional model on a grid of about 90 m. It leaves out small streams, flash floods, debris flows and urban drainage, so "none" does not mean safe.' },
      { label: `Deepest modelled flood within ${method.floodMap.nearbyM} m`, value: floodValue(f.nearby, method) }
    ];
  }
  const floodEvidence = ok => ({
    label: 'METEOR river flood map', detail: 'METEOR Project (Fathom framework), 2019 · 1-in-100-year depth, about 90 m · ODbL · tiles prepared by the Khola project (doi:10.5281/zenodo.25592973)',
    url: 'https://maps.meteor-project.org/map/flood-npl/', connected: ok
  });

  function waterResult(osm, measure, dem, method, floodRes) {
    const facts = [];
    let nearestAll = null;
    method.waterways.kinds.forEach(kind => {
      const list = osm.waterways.filter(w => w.kind === kind.id);
      const n = list.length ? measure.nearest(list) : null;
      if (n && (!nearestAll || n.distance < nearestAll.distance)) nearestAll = { ...n, kind };
      facts.push({
        label: `Nearest ${kind.label.toLowerCase()}`,
        value: n ? `${fmtD(n.distance)}${n.distance >= 1 ? ` to the ${n.direction}` : ''}${n.feature.name ? ` · ${n.feature.name}` : ''}` : `None mapped within ${fmtD(osm.searched.waterways)}`
      });
    });
    const observations = [];
    if (nearestAll && dem) {
      const we = dem.elevationAt(...nearestAll.point);
      const site = dem.siteElevation;
      if (Number.isFinite(we) && Number.isFinite(site)) {
        const dh = site - we;
        facts.push({
          label: 'Height relative to nearest mapped waterway',
          value: Math.abs(dh) < 1 ? 'about the same level' : `about ${Math.abs(dh).toFixed(0)} m ${dh > 0 ? 'above' : 'below'} it`,
          note: 'Site point elevation compared with the nearest point on that waterway, both from ~30 m data.' + (dh < 0 ? ' A site below a nearby channel can happen on slopes or where the line is mapped imprecisely; check on site.' : '')
        });
      }
    }
    if (nearestAll && nearestAll.distance < 1) observations.push('A mapped waterway touches or crosses the site.');
    facts.push(...floodMapFacts(floodRes, method));
    const fm = floodRes.status === 'fulfilled' && floodRes.value.covered ? floodRes.value : null;
    if (fm && fm.site) observations.push(`The site is inside the modelled 1-in-100-year river flood area (${floodValue(fm.site, method).toLowerCase()}).`);
    return {
      status: nearestAll ? 'available' : 'none-found',
      basis: 'OpenStreetMap waterways',
      summary: nearestAll
        ? `The nearest mapped waterway is a ${nearestAll.kind.label.toLowerCase()}${nearestAll.feature.name ? ` (${nearestAll.feature.name})` : ''}, ${fmtD(nearestAll.distance)}${nearestAll.distance >= 1 ? ` to the ${nearestAll.direction}` : ''} (straight line${measure.fromOutline ? ' from the outline' : ''}).`
        : `No river, stream, canal or drain is mapped within ${fmtD(osm.searched.waterways)}. Small streams and drains are often unmapped.`,
      facts, observations,
      evidence: osmEvidence(osm, 'waterway=river, stream, canal, drain, ditch').concat([floodEvidence(!!fm)]),
      resolution: 'Waterway lines are approximate centrelines; river banks and seasonal channel width are not represented.'
    };
  }

  function roadResult(osm, measure, method) {
    const roads = osm.roads;
    const any = roads.length ? measure.nearest(roads) : null;
    const majorSet = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link']);
    const major = roads.filter(r => majorSet.has(r.highway));
    const nMajor = major.length ? measure.nearest(major) : null;
    const label = r => method.roads.classLabels[r.highway] || r.highway;
    const facts = [];
    if (any) {
      const t = any.feature.tags;
      facts.push({ label: 'Nearest mapped road', value: `${fmtD(any.distance)}${any.distance >= 1 ? ` to the ${any.direction}` : ''} · ${label(any.feature)}${any.feature.name ? ` (${any.feature.name})` : ''}` });
      facts.push({ label: 'Surface (as mapped)', value: t.surface ? t.surface.replace(/_/g, ' ') : 'Not recorded' });
      if (t.width || t.lanes) facts.push({ label: 'Width / lanes (as mapped)', value: [t.width && `${t.width} m`, t.lanes && `${t.lanes} lanes`].filter(Boolean).join(' · ') });
    } else {
      facts.push({ label: 'Nearest mapped road', value: `None within ${fmtD(osm.searched.roads)}` });
    }
    facts.push({ label: 'Nearest tertiary or larger road', value: nMajor ? `${fmtD(nMajor.distance)} · ${label(nMajor.feature)}${nMajor.feature.name ? ` (${nMajor.feature.name})` : ''}` : osm.majorComplete ? `None within ${fmtD(osm.searched.majorRoads)}` : `None within ${fmtD(osm.searched.majorRoads)}; the wider search failed` });
    return {
      status: any ? 'available' : 'none-found',
      basis: 'OpenStreetMap roads',
      summary: any
        ? `The nearest mapped road is a ${label(any.feature).toLowerCase()}, ${fmtD(any.distance)} away (straight line). This does not confirm legal access.`
        : `No motorable road is mapped within ${fmtD(osm.searched.roads)}.`,
      facts, observations: [],
      evidence: osmEvidence(osm, 'highway=motorable classes in method.js'),
      resolution: 'Road position is approximate. Width, surface and condition are often unrecorded.'
    };
  }

  function facilityResult(group, osm, measure, title) {
    const items = osm.items.filter(i => i.group === group);
    const facts = [];
    const foundLabels = [], missingLabels = [];
    items.forEach(item => {
      const list = osm.facilities[item.id] || [];
      const n = list.length ? measure.nearest(list, { fromOutline: false }) : null;
      (n ? foundLabels : missingLabels).push(item.label.split(' (')[0].toLowerCase());
      facts.push({
        label: item.label,
        value: n ? `${fmtD(n.distance)} to the ${n.direction}${n.feature.name ? ` · ${n.feature.name}` : ' · unnamed'}` : `None mapped within ${fmtD(osm.searched[item.id])}`,
        note: n && list.length > 1 ? `${list.length} mapped within ${fmtD(osm.searched[item.id])}.` : ''
      });
    });
    return {
      status: foundLabels.length ? 'available' : 'none-found',
      basis: 'OpenStreetMap',
      summary: foundLabels.length
        ? `Mapped within the search area: ${foundLabels.join(', ')}.${missingLabels.length ? ` Not found on the map: ${missingLabels.join(', ')}.` : ''} Distances are straight-line from the site point.`
        : `None of the ${title.toLowerCase()} searched for are mapped nearby. They may exist but be unmapped.`,
      facts, observations: [],
      evidence: osmEvidence(osm),
      resolution: 'Point locations; facility status, capacity and opening hours are not verified.'
    };
  }

  function landslideResult(ls, method) {
    const cfg = method.landslide;
    const R = cfg.surroundingsRadiusM;
    const facts = [], observations = [], evidence = [];
    let lead = null;
    const durham = ls.find(e => e.map.id === 'durham-rain');
    const durhamHere = !!(durham && durham.status === 'ok' && durham.result.classIndex >= 0);
    ls.forEach(entry => {
      const m = entry.map;
      const cls = i => (i >= 0 ? m.classes[i].label : 'No data');
      evidence.push({
        label: m.label,
        detail: `${m.citation} · resolution: ${m.resolution} · licence: ${m.licence}`,
        url: m.url,
        connected: entry.status === 'ok'
      });
      if (entry.status === 'not-connected') {
        facts.push({ label: m.label, value: 'Not connected yet', note: `View the map at ${m.url}. A hosted copy of the data is needed to read it here.` });
        return;
      }
      if (entry.status === 'error') {
        facts.push({ label: m.label, value: 'Could not be read', note: `The map service ${entry.error}.` });
        return;
      }
      const r = entry.result;
      const spare = m.id === 'meteor-rain' && durhamHere; // shown for comparison only
      if (!lead && r.classIndex >= 0) lead = { m, r };
      facts.push({
        label: `${m.label} at the site`,
        value: `${cls(r.classIndex)}${r.value != null ? ` (model value ${r.value.toFixed(3)})` : ''}`,
        note: spare ? 'For comparison only: the Durham map covers this place and is used for the score.'
          : m.id === 'durham-rain' ? (r.classIndex >= 0 ? 'Classes set by TerraScope from how often landslides were mapped at each model value.' : 'This map leaves out some flat ground; the METEOR map is used instead.')
            : 'Class limits estimated from the published map.'
      });
      const shares = r.shares.map((sh, i) => ({ sh, i })).filter(x => x.sh >= 0.01).reverse();
      facts.push({ label: `${m.shortLabel} within ${R} m`, value: shares.length ? shares.map(x => `${m.classes[x.i].label} ${Math.round(x.sh * 100)}%`).join(' · ') : 'No data' });
      if (!spare && r.highestIndex > r.classIndex && r.classIndex >= 0) {
        observations.push(`On the ${m.shortLabel} map, ground within ${R} m includes a higher class (${cls(r.highestIndex)}) than the site itself. Check the slopes above and below the plot.`);
      }
    });
    const anyOk = ls.some(e => e.status === 'ok');
    const anyError = ls.some(e => e.status === 'error');
    return {
      status: lead ? 'available' : anyOk ? 'none-found' : anyError ? 'unavailable' : 'not-connected',
      basis: lead ? lead.m.shortLabel : 'Landslide susceptibility maps',
      summary: lead
        ? `${lead.m.label}: the site is mapped as ${lead.m.classes[lead.r.classIndex].label}.`
        : anyOk ? 'The connected susceptibility maps have no data at this location.'
          : 'No landslide susceptibility map could be read for this report. The maps can be viewed on their own websites (links below).',
      facts, observations, evidence,
      resolution: 'Regional models. Classes are relative and do not account for local cuts, retaining walls or drainage.'
    };
  }

  /* Soil: NARC (cropland, measured-based fertility) and SoilGrids (all of Nepal, modelled). */
  function soilResult(narcRes, sgRes) {
    const narc = narcRes.status === 'fulfilled' ? narcRes.value : null;
    const sg = sgRes.status === 'fulfilled' ? sgRes.value : null;
    const facts = [], observations = [], evidence = [];
    const r = x => (x.rating ? `${x.value} (${x.rating})` : x.value);
    const f1 = v => (v == null ? '—' : v.toFixed(1));
    let summary = '';

    if (narc && narc.covered) {
      facts.push(
        { label: 'Topsoil texture (NARC)', value: narc.texture || 'Not classified', note: `Sand ${narc.sand.toFixed(0)}% · silt ${narc.silt.toFixed(0)}% · clay ${narc.clay.toFixed(0)}%.` },
        { label: 'Parent material (NARC)', value: narc.parent || 'Not recorded' },
        { label: 'pH (NARC)', value: r(narc.ph) },
        { label: 'Organic matter (NARC)', value: r(narc.organicMatter) },
        { label: 'Nitrogen / P₂O₅ / potassium (NARC)', value: `${r(narc.nitrogen)} · ${r(narc.phosphorus)} · ${r(narc.potassium)}` },
        { label: 'Boron / zinc (NARC)', value: `${r(narc.boron)} / ${r(narc.zinc)}` }
      );
      summary = `NARC maps ${narc.texture ? narc.texture.toLowerCase() + ' ' : ''}topsoil${narc.parent ? ` on ${narc.parent.toLowerCase()} parent material` : ''}, pH ${r(narc.ph)}.`;
    }
    if (narc) {
      evidence.push({ label: 'NARC soil map', detail: `National Soil Science Research Centre, NARC · cropland only${narc.covered ? '' : ' · no data at this location (not cropland)'} · retrieved ${narc.retrievedAt.slice(0, 10)}`, url: 'https://soil.narc.gov.np/soil/soilapidoc/', connected: true });
    } else {
      evidence.push({ label: 'NARC soil map', detail: `Could not be loaded: ${narcRes.reason && narcRes.reason.message}`, url: 'https://soil.narc.gov.np/soil/soilapidoc/', connected: false });
    }

    if (sg && sg.covered) {
      const v = sg.values;
      const top = sg.textureAt('0-5cm'), sub = sg.textureAt('60-100cm');
      facts.push(
        { label: 'Topsoil texture, 0–5 cm (SoilGrids)', value: top || '—', note: `Sand ${f1(v.sand['0-5cm'])}% · silt ${f1(v.silt['0-5cm'])}% · clay ${f1(v.clay['0-5cm'])}%.` },
        { label: 'Subsoil texture, 60–100 cm (SoilGrids)', value: sub || '—', note: `Sand ${f1(v.sand['60-100cm'])}% · silt ${f1(v.silt['60-100cm'])}% · clay ${f1(v.clay['60-100cm'])}%.` },
        { label: 'pH, 0–5 cm (SoilGrids)', value: f1(v.phh2o['0-5cm']) },
        { label: 'Organic carbon, 0–5 cm (SoilGrids)', value: `${f1(v.soc['0-5cm'])} g/kg` },
        { label: 'Bulk density, 15–30 / 60–100 cm (SoilGrids)', value: `${v.bdod['15-30cm'] == null ? '—' : v.bdod['15-30cm'].toFixed(2)} / ${v.bdod['60-100cm'] == null ? '—' : v.bdod['60-100cm'].toFixed(2)} g/cm³` },
        { label: 'Gravel and stones, 15–30 / 60–100 cm (SoilGrids)', value: `${f1(v.cfvo['15-30cm'])} / ${f1(v.cfvo['60-100cm'])} % by volume` }
      );
      if (sg.distanceM > 0) observations.push(`SoilGrids leaves built-up areas blank, so these values come from the nearest modelled cell, about ${fmtD(sg.distanceM)} to the ${sg.direction}.`);
      if (!summary) summary = `SoilGrids estimates ${top ? top.toLowerCase() : 'unclassified'} topsoil and ${sub ? sub.toLowerCase() : 'unclassified'} subsoil (60–100 cm), pH ${f1(v.phh2o['0-5cm'])}.`;
      else summary += ` SoilGrids estimates ${sub ? sub.toLowerCase() : 'unclassified'} subsoil at 60–100 cm.`;
    }
    evidence.push(sg
      ? { label: 'SoilGrids 2.0', detail: `ISRIC – World Soil Information · modelled, 250 m · Poggio et al. (2021) · CC-BY 4.0${sg.covered ? '' : ' · no modelled cell within 1.5 km'} · retrieved ${sg.retrievedAt ? sg.retrievedAt.slice(0, 10) : ''}`, url: 'https://soilgrids.org', connected: true }
      : { label: 'SoilGrids 2.0', detail: `Could not be loaded: ${sgRes.reason && sgRes.reason.message}`, url: 'https://soilgrids.org', connected: false });

    const any = (narc && narc.covered) || (sg && sg.covered);
    if (!any) {
      const failed = !sg; // SoilGrids covers all of Nepal, so no result from it means it failed
      return {
        status: failed ? 'unavailable' : 'no-coverage', basis: 'NARC and SoilGrids',
        summary: failed
          ? `Soil data could not be loaded: ${sgRes.reason && sgRes.reason.message ? sgRes.reason.message : 'SoilGrids did not respond.'} Try generating the report again.`
          : 'Neither soil source has data within 1.5 km (the area may be densely built-up, water or ice).',
        facts, observations, evidence, resolution: '—'
      };
    }
    return {
      status: 'available',
      basis: narc && narc.covered ? 'NARC soil map and SoilGrids' : 'SoilGrids (modelled)',
      summary: `${summary} Soil maps are not a geotechnical assessment.`,
      facts, observations, evidence,
      resolution: 'NARC: cropland estimates. SoilGrids: modelled 250 m grid with wide uncertainty at plot scale.'
    };
  }

  function incidentResult(inc, method) {
    const cfg = method.incidents;
    const list = inc.incidents;
    const R = fmtD(cfg.radiusM);
    const byHazard = {};
    list.forEach(i => { (byHazard[i.hazard] = byHazard[i.hazard] || []).push(i); });
    const facts = Object.entries(byHazard).sort((a, b) => b[1].length - a[1].length).map(([h, items]) => ({
      label: h,
      value: `${items.length} record${items.length === 1 ? '' : 's'} · latest ${items[0].date || 'undated'}`,
      note: `Nearest ${fmtD(Math.min(...items.map(i => i.distance)))} away.`
    }));
    const deaths = list.reduce((s, i) => s + i.deaths, 0), missing = list.reduce((s, i) => s + i.missing, 0);
    if (list.length) facts.push({ label: 'People killed / missing (recorded)', value: `${deaths} / ${missing}` });
    list.slice(0, cfg.listCount).forEach(i => facts.push({
      label: `${i.date || 'Undated'} · ${i.hazard}`,
      value: `${fmtD(i.distance)} to the ${i.direction}${i.approximate ? ' (approximate location)' : ''}`,
      note: i.title
    }));
    const approx = list.filter(i => i.approximate).length;
    const observations = [];
    if (approx) observations.push(`${approx} of ${list.length} records share their exact coordinates with many other records, so they are probably placed at a ward or municipality centre, not where the event happened.`);
    if (inc.truncated) observations.push('Some districts have more records than TerraScope fetches. The newest records are included; some older ones may be missing.');
    return {
      status: list.length ? 'available' : 'none-found',
      basis: 'BIPAD incident records',
      summary: list.length
        ? `${list.length} incident${list.length === 1 ? '' : 's'} of the selected hazard types ${list.length === 1 ? 'is' : 'are'} recorded within ${R} of the site.`
        : `No incidents of the selected hazard types are recorded within ${R}. This does not mean none occurred.`,
      facts, observations,
      evidence: [{
        label: 'BIPAD portal incident records',
        detail: `Government of Nepal disaster information system · districts searched: ${inc.districts.join(', ') || 'none'} · retrieved ${inc.retrievedAt.slice(0, 10)}`,
        url: 'https://bipadportal.gov.np/',
        connected: true
      }],
      resolution: 'Point locations of varying precision; many are ward or municipality centres.'
    };
  }

  function openSpaceResult(osm, measure, method) {
    const cfg = method.openSpace;
    const items = osm.openSpaces.map(o => ({ ...o, m: measure.toArea(o.ring) })).sort((a, b) => a.m.distance - b.m.distance);
    const label = o => cfg.typeLabels[o.type] || 'Open area';
    const facts = items.slice(0, cfg.listCount).map(o => ({
      label: `${label(o)}${o.name ? ` · ${o.name}` : ''}`,
      value: `${TS.units.format(o.area, 0)} m² · ${o.m.distance < 1 ? 'adjoins the site' : `${fmtD(o.m.distance)} to the ${o.m.direction}`}`
    }));
    const large = items.filter(o => o.area >= cfg.largeAreaM2);
    const R = fmtD(osm.searched.openSpaces);
    if (items.length) facts.push({ label: `Open areas within ${R}`, value: `${items.length} mapped, ${large.length} of at least ${TS.units.format(cfg.largeAreaM2, 0)} m²`, note: `Total mapped area ${TS.units.format(items.reduce((s, o) => s + o.area, 0), 0)} m².` });
    return {
      status: items.length ? 'available' : 'none-found',
      basis: 'OpenStreetMap areas',
      summary: items.length
        ? `The nearest mapped open area is a ${label(items[0]).toLowerCase()} of about ${TS.units.format(items[0].area, 0)} m², ${items[0].m.distance < 1 ? 'adjoining the site' : `${fmtD(items[0].m.distance)} away`}.${large.length ? ` The nearest of at least ${TS.units.format(cfg.largeAreaM2, 0)} m² is ${fmtD(large[0].m.distance)} away.` : ''}`
        : `No open areas of at least ${cfg.minAreaM2} m² are mapped within ${R}. Open land may exist but be unmapped.`,
      facts, observations: [],
      evidence: osmEvidence(osm, 'parks, playgrounds, sports grounds, school grounds, grass and meadow areas'),
      resolution: 'Areas as drawn by mappers; boundaries and access are not verified.'
    };
  }

  /* ---------- transmission lines and planned projects ---------- */
  const corridorHalf = (method, kv) => {
    if (kv == null) return method.power.unknownKvHalfWidthM;
    return (method.power.corridorHalfWidthM.find(([min]) => kv >= min) || [0, method.power.unknownKvHalfWidthM])[1];
  };
  const kvLabel = kv => (kv == null ? 'voltage not mapped' : `${kv % 1 ? kv.toFixed(1) : kv} kV`);
  const MODE_LABEL = { road: 'Road', rail: 'Railway', power: 'Transmission line', aeroway: 'Airport works', area: 'Building site', airport: 'Airport', hydropower: 'Hydropower project' };
  const STATUS_LABEL = { construction: 'under construction', proposed: 'proposed' };
  const haversineM = (a, b) => {
    const R = 6371000, rad = x => x * Math.PI / 180, dLat = rad(b[0] - a[0]), dLon = rad(b[1] - a[1]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };

  /* Measures every mapped power line and substation against the site. */
  function analysePower(pw, measure, method) {
    const cfg = method.power;
    const lines = pw.lines.map(l => ({ ...l, m: measure.toLine(l.coords) })).filter(l => l.m.distance <= cfg.searchM).sort((a, b) => a.m.distance - b.m.distance);
    const trans = lines.filter(l => cfg.transmissionKinds.includes(l.kind) && !l.underground);
    const inside = trans.filter(l => l.m.distance <= corridorHalf(method, l.kv));
    const corr = inside.sort((a, b) => (b.kv || 0) - (a.kv || 0))[0] || null;
    const caution = trans.find(l => l.m.distance <= cfg.cautionM && (l.kv == null || l.kv >= cfg.cautionMinKv)) || null;
    const pts = pw.points.map(p => ({ ...p, m: measure.toPoint(p.coord, false) })).filter(p => p.m.distance <= cfg.searchM);
    const subs = pts.filter(p => p.kind === 'substation').sort((a, b) => a.m.distance - b.m.distance);
    const plants = pts.filter(p => p.kind === 'plant').sort((a, b) => a.m.distance - b.m.distance);
    const pick = l => l && ({ d: l.m.distance, kv: l.kv, name: l.name, direction: l.m.direction, kind: l.kind, halfWidthM: corridorHalf(method, l.kv) });
    return {
      lines, trans, subs, plants,
      profile: {
        searchedM: cfg.searchM, count: lines.length,
        nearest: pick(lines[0]), nearestTransmission: pick(trans[0]),
        corridor: pick(corr), caution: corr ? null : pick(caution),
        substation: subs[0] ? { d: subs[0].m.distance, name: subs[0].name, kv: subs[0].kv } : null,
        hvSubstation: (() => { const h = subs.find(x => x.kv != null && x.kv >= 33); return h ? { d: h.m.distance, name: h.name, kv: h.kv } : null; })()
      }
    };
  }

  function powerResult(a, pw, method) {
    const cfg = method.power, p = a.profile;
    const lineText = l => `${fmtD(l.m.distance)}${l.m.distance >= 1 ? ` to the ${l.m.direction}` : ''} · ${kvLabel(l.kv)}${l.kind === 'minor_line' ? ' distribution line' : l.kind === 'cable' ? ' cable' : ''}${l.name ? ` · ${l.name}` : ''}`;
    const facts = [];
    facts.push({ label: 'Nearest transmission line', value: a.trans[0] ? lineText(a.trans[0]) : `None mapped within ${fmtD(cfg.searchM)}`, note: a.trans[0] ? `Right-of-way assumed ${corridorHalf(method, a.trans[0].kv) * 2} m wide (${corridorHalf(method, a.trans[0].kv)} m each side of the line), provisional: confirm with the Nepal Electricity Authority.` : '' });
    const dist = a.lines.find(l => !a.trans.includes(l));
    facts.push({ label: 'Nearest distribution line or cable', value: dist ? lineText(dist) : `None mapped within ${fmtD(cfg.searchM)}` });
    facts.push({ label: 'Nearest substation', value: a.subs[0] ? `${fmtD(a.subs[0].m.distance)} to the ${a.subs[0].m.direction}${a.subs[0].kv ? ` · ${kvLabel(a.subs[0].kv)}` : ''}${a.subs[0].name ? ` · ${a.subs[0].name}` : ''}` : `None mapped within ${fmtD(cfg.searchM)}` });
    if (a.plants[0]) facts.push({ label: 'Nearest power plant', value: `${fmtD(a.plants[0].m.distance)} to the ${a.plants[0].m.direction}${a.plants[0].source ? ` · ${a.plants[0].source}` : ''}${a.plants[0].name ? ` · ${a.plants[0].name}` : ''}` });
    const observations = [];
    if (p.corridor) observations.push(`The site is inside the assumed right-of-way of a ${kvLabel(p.corridor.kv)} line${p.corridor.name ? ` (${p.corridor.name})` : ''}: building is normally restricted here.`);
    else if (p.caution) observations.push(`A ${kvLabel(p.caution.kv)} line passes ${fmtD(p.caution.d)} away. Outside the right-of-way, but check safety clearances, noise and resale effects.`);
    return {
      status: lines0(a) ? 'available' : 'none-found',
      basis: 'OpenStreetMap power lines',
      summary: p.corridor ? `The site lies within the right-of-way of a ${kvLabel(p.corridor.kv)} transmission line.`
        : a.trans[0] ? `The nearest mapped transmission line is ${fmtD(a.trans[0].m.distance)} away (${kvLabel(a.trans[0].kv)}).`
        : `No transmission line is mapped within ${fmtD(cfg.searchM)}.${a.lines.length ? ' Distribution lines are mapped nearby.' : ''}`,
      facts, observations,
      evidence: [{ label: 'OpenStreetMap power lines', detail: `© OpenStreetMap contributors (ODbL), power=line, minor_line, cable, substation, plant · loaded via ${pw.via}`, url: 'https://www.openstreetmap.org/copyright', connected: true }],
      resolution: 'Line positions are approximate and many lines (especially distribution) are unmapped. Voltage is often missing; unknown-voltage lines use a 132 kV-width corridor. The right-of-way widths are provisional.'
    };
  }
  const lines0 = a => a.lines.length || a.subs.length || a.plants.length;

  /* A long road or railway is mapped in several pieces: list a named project once, at its nearest piece.
     Unnamed features stay separate, since they may be different projects. items: sorted by distance. */
  function nearestOfEach(items) {
    const seen = new Set();
    return items.filter(i => {
      const name = i.name || i.ref;
      if (!name) return true;
      const key = [i.source, i.mode, i.status, name.trim().toLowerCase()].join('|');
      return !seen.has(key) && !!seen.add(key);
    });
  }

  /* Planned / under-construction features (OSM) and the national register, measured against the site. */
  function analyseFuture(fut, reg, site, measure, method) {
    const cfg = method.future;
    const items = [];
    fut.features.forEach(f => {
      let m;
      if (f.area) m = measure.toArea(f.coords.slice(0, -1));
      else if (f.coords.length > 1) m = measure.toLine(f.coords);
      else return;
      if (m.distance > cfg.searchM) return;
      const foot = cfg.footprintM[f.mode] != null ? cfg.footprintM[f.mode] : 0;
      items.push({ source: 'osm', mode: f.mode, status: f.status, what: f.what, name: f.name, ref: f.ref, opening: f.opening, d: m.distance, direction: m.direction, inFootprint: m.distance <= foot, footprintM: foot });
    });
    const registered = (reg.projects || []).map(p => {
      const d = haversineM(site, [p.lat, p.lon]);
      return { source: 'register', mode: p.type, status: p.status, what: '', name: p.name, d, direction: TS.analysis.terrain.compass((Math.atan2((p.lon - site[1]) * Math.cos(site[0] * Math.PI / 180), p.lat - site[0]) * 180 / Math.PI + 360) % 360), summary: p.summary, url: p.source, checked: p.checked, radiusKm: p.radiusKm || 0, inFootprint: false, inInfluence: d <= (p.radiusKm || 0) * 1000, precision: p.precision };
    }).filter(p => p.d <= cfg.registerAlertKm * 1000 || p.inInfluence);
    return nearestOfEach(items.concat(registered).sort((a, b) => a.d - b.d));
  }
  const futureLabel = i => (i.source === 'register' ? i.name : `${MODE_LABEL[i.mode] || 'Project'} ${STATUS_LABEL[i.status] || i.status}${i.what ? ` (${i.what})` : ''}${i.name ? ` · ${i.name}` : i.ref ? ` · ${i.ref}` : ''}`);

  function futureResult(items, fut, method) {
    const facts = items.slice(0, 10).map(i => ({
      label: futureLabel(i),
      value: `${i.inFootprint ? 'within the footprint' : i.inInfluence ? `inside its likely area of influence (${fmtD(i.d)} to the ${i.direction})` : `${fmtD(i.d)} to the ${i.direction}`}${i.opening ? ` · due ${i.opening}` : ''}`,
      note: i.source === 'register' ? `${i.summary} Location approximate; status checked ${i.checked || 'unknown'}.` : (i.status === 'proposed' ? 'Proposed in OpenStreetMap: may never be built.' : '')
    }));
    return {
      status: items.length ? 'available' : 'none-found',
      basis: 'OpenStreetMap lifecycle tags and the TerraScope project register',
      summary: items.length
        ? `${items.length} planned or under-construction item${items.length > 1 ? 's' : ''} found nearby; the closest is ${futureLabel(items[0]).toLowerCase()}, ${items[0].inFootprint ? 'covering the site' : `${fmtD(items[0].d)} away`}.`
        : `No planned or under-construction project is mapped within ${fmtD(method.future.searchM)} (national register: ${method.future.registerAlertKm} km). Absence does not mean nothing is planned: most plans are not mapped.`,
      facts, observations: [],
      evidence: [
        { label: 'OpenStreetMap planned and under-construction features', detail: `© OpenStreetMap contributors (ODbL), highway/railway/power/aeroway=construction|proposed, landuse=construction · loaded via ${fut.via}`, url: 'https://www.openstreetmap.org/copyright', connected: true },
        { label: 'TerraScope project register', detail: 'Hand-kept list of major projects (data/projects.json); locations approximate, statuses change often.', connected: true }
      ],
      resolution: 'OpenStreetMap only shows projects a mapper has drawn; the register covers a few major ones. Confirm any plan with the municipality, Department of Roads or the project office.'
    };
  }

  function mapContext(osm, measure, inc, method) {
    if (!osm && !inc) return null;
    const points = [];
    if (inc) inc.incidents.forEach(i => points.push({ coord: i.coord, kind: 'incident', label: '', title: `${i.hazard}, ${i.date || 'undated'}`, detail: `${i.title}${i.approximate ? ' (approximate location)' : ''}` }));
    if (!osm) return { lines: [], areas: [], points };
    if (osm.facilities) osm.items.forEach(item => {
      const list = osm.facilities[item.id] || [];
      const n = list.length ? measure.nearest(list, { fromOutline: false }) : null;
      list.slice(0, 60).forEach(f => points.push({ coord: f.coord, kind: item.group, label: n && n.feature === f ? item.label : '', name: f.name, type: item.label }));
    });
    return {
      areas: (osm.openSpaces || []).map(o => ({ ring: o.ring, label: `${method.openSpace.typeLabels[o.type] || 'Open area'}${o.name ? ` · ${o.name}` : ''} · ${TS.units.format(o.area, 0)} m²` })),
      lines: (osm.roads || []).map(r => ({ coords: r.coords, kind: 'road', name: r.name, major: /^(motorway|trunk|primary|secondary|tertiary)/.test(r.highway) }))
        .concat((osm.waterways || []).map(w => ({ coords: w.coords, kind: 'water', name: w.name }))),
      points
    };
  }

  /* ---------------------------------------------------------------------------
     Site profile: the raw measurements the suitability model scores. Every field is
     null when its source failed or has no data, so missing data is never read as safe.
     --------------------------------------------------------------------------- */
  /* Rainfall: Durham, or METEOR where Durham has no value. Surroundings follow Durham wherever it has any data nearby. */
  function combineLandslide(durham, meteor, quake, method) {
    const at = r => (r && r.classIndex >= 0 ? r.classIndex : null);
    const around = r => (r && r.highestIndex >= 0 ? r.highestIndex : null);
    const filled = at(durham) == null && at(meteor) != null;
    const rain = filled ? at(meteor) : at(durham);
    if (rain == null && at(quake) == null) return null;
    return {
      rain, quake: at(quake),
      rainNearby: around(durham) == null ? around(meteor) : Math.max(around(durham), rain ?? -1),
      quakeNearby: around(quake),
      rainSource: rain == null ? null : filled ? 'METEOR' : 'Durham',
      classes: method.landslide.maps[0].classes.map(c => c.label)
    };
  }

  function buildProfile({ site, outline, terrain, dem, osm, measure, settled, method }) {
    const ok = k => settled[k].status === 'fulfilled';
    const val = k => (ok(k) ? settled[k].value : null);
    const P = {
      site: { lat: site[0], lon: site[1] },
      areaM2: outline ? TS.geo.polygonMetrics(outline).area : null,
      sources: Object.fromEntries(Object.keys(settled).map(k => [k, ok(k) ? 'ok' : (settled[k].reason && settled[k].reason.message) || 'failed']))
    };

    P.terrain = terrain ? {
      elevation: terrain.siteElevation, slopeMedian: terrain.slope.median, slopeP90: terrain.slope.p90,
      relief: terrain.relief, relativeM: terrain.context.relativeM, relativeLabel: terrain.context.relativeClass.label,
      smallArea: terrain.sourceCells < method.terrain.smallPlotCells
    } : null;

    const ls = val('landslide');
    if (ls && ls.length && ls.every(e => e.status === 'error')) P.sources.landslide = `Map could not be read: ${ls[0].error}`;
    if (ls) {
      const get = id => { const e = ls.find(x => x.map.id === id); return e && e.status === 'ok' ? e.result : null; };
      P.landslide = combineLandslide(get('durham-rain'), get('meteor-rain'), get('meteor-eq'), method);
    } else P.landslide = null;

    /* One OpenStreetMap download can fail while the other works: report them separately. */
    P.sources.amenities = P.sources.osm;
    if (osm && osm.linesError) P.sources.osm = osm.linesError.message || 'failed';
    if (osm && osm.facilitiesError) P.sources.amenities = osm.facilitiesError.message || 'failed';

    const fm = val('floodmap');
    P.floodMap = fm && fm.covered ? { site: fm.site, nearby: fm.nearby, nearbyM: method.floodMap.nearbyM, labels: method.floodMap.classes.map(c => c.label) } : null;

    P.water = null; P.roads = null; P.facilities = null; P.openSpace = null;
    if (osm && osm.roads) {
      const water = {};
      method.waterways.kinds.forEach(kind => {
        const list = osm.waterways.filter(w => w.kind === kind.id);
        const n = list.length ? measure.nearest(list) : null;
        let height = null;
        if (n && dem && terrain) { const we = dem.elevationAt(...n.point); if (Number.isFinite(we)) height = terrain.siteElevation - we; }
        water[kind.id] = n ? { d: n.distance, height, name: n.feature.name, direction: n.direction } : null;
      });
      P.water = { ...water, searchedM: osm.searched.waterways };
      const major = osm.roads.filter(r => /^(motorway|trunk|primary|secondary|tertiary)/.test(r.highway));
      const nr = osm.roads.length ? measure.nearest(osm.roads) : null, nm = major.length ? measure.nearest(major) : null;
      P.roads = {
        nearest: nr ? { d: nr.distance, cls: nr.feature.highway, surface: nr.feature.tags.surface || null, name: nr.feature.name } : null,
        major: nm ? { d: nm.distance, cls: nm.feature.highway, name: nm.feature.name } : null,
        searchedM: osm.searched.roads,
        majorSearchedM: osm.searched.majorRoads,
        majorComplete: osm.majorComplete // false: the wider search failed, so "none found" means "unknown"
      };
      const os = osm.openSpaces.map(o => ({ area: o.area, d: measure.toArea(o.ring).distance })).sort((a, b) => a.d - b.d);
      P.openSpace = { nearest: os[0] || null, nearestLarge: os.find(o => o.area >= method.openSpace.largeAreaM2) || null, searchedM: osm.searched.openSpaces };
    }
    if (osm && osm.facilities) {
      P.facilities = {};
      osm.items.forEach(item => {
        const list = osm.facilities[item.id] || [];
        const n = list.length ? measure.nearest(list, { fromOutline: false }) : null;
        const within2km = list.filter(f => measure.toPoint(f.coord, false).distance <= 2000).length;
        P.facilities[item.id] = { d: n ? n.distance : null, name: n ? n.feature.name : null, count2km: within2km, searchedM: osm.searched[item.id] };
      });
    }

    const inc = val('incidents');
    if (inc) {
      const by = {};
      inc.incidents.forEach(i => {
        const b = (by[i.hazard] = by[i.hazard] || { n: 0, precise1km: 0, nearestPrecise: null, latest: null });
        b.n++;
        if (!i.approximate && i.distance <= 1000) b.precise1km++;
        if (!i.approximate && (b.nearestPrecise == null || i.distance < b.nearestPrecise)) b.nearestPrecise = i.distance;
        if (!b.latest || i.date > b.latest) b.latest = i.date;
      });
      P.incidents = { radiusM: method.incidents.radiusM, byHazard: by, total: inc.incidents.length, deaths: inc.incidents.reduce((s, i) => s + i.deaths, 0) };
    } else P.incidents = null;

    const narc = val('narc'), sg = val('soilgrids');
    P.soil = {
      narc: narc && narc.covered ? { ph: parseFloat(narc.ph.value), phRating: narc.ph.rating, omRating: narc.organicMatter.rating, texture: narc.texture, parent: narc.parent } : null,
      cropland: narc ? !!narc.covered : null,
      sg: sg && sg.covered ? {
        textureTop: sg.textureAt('0-5cm'), textureSub: sg.textureAt('60-100cm'),
        ph: sg.values.phh2o['0-5cm'], soc: sg.values.soc['0-5cm'],
        clayTop: sg.values.clay['0-5cm'], claySub: sg.values.clay['60-100cm'],
        gravel: sg.values.cfvo['15-30cm'], bulk: sg.values.bdod['15-30cm'], distanceM: sg.distanceM
      } : null,
      sgMasked: sg ? (!sg.covered || sg.distanceM > 0) : null
    };
    P.landuse = val('landuse');
    return P;
  }

  TS.providers = TS.providers || {};
  TS.providers.combineLandslide = combineLandslide;
  TS.providers.nearestOfEach = nearestOfEach;
  TS.providers.createPublicProvider = function createPublicProvider(opts = {}) {
    const method = opts.method || TS.method;
    const steps = ['Locating the site', 'Loading terrain, hazard, soil and map data', 'Searching a wider area', 'Measuring distances and slopes', 'Scoring suitability'];
    const label = 'Public data: OpenStreetMap (incl. power lines and planned projects), Terrain Tiles, landslide maps, BIPAD, NARC soil, SoilGrids';
    return {
      id: 'public', label, isLive: true, steps, method,
      async screen(request) {
        const progress = request.onProgress || (() => {});
        const site = [request.site.lat, request.site.lon];
        const outline = request.boundary ? request.boundary.vertices : null;
        progress({ step: 0, total: steps.length, label: steps[0] });

        let radius = method.terrain.contextRadiusM + method.terrain.slopeKernelM * 2;
        if (outline) {
          const far = Math.max(...outline.map(v => { const p = TS.geo.toLocal(site, v); return Math.hypot(p.x, p.y); }));
          radius = Math.max(radius, far + method.terrain.slopeKernelM * 2);
        }
        progress({ step: 1, total: steps.length, label: steps[1] });
        let pass2 = false;
        const infra = TS.sources.infrastructure;
        const [demRes, osmRes, lsRes, incRes, soilRes, sgRes, luRes, powerRes, futureRes, regRes, floodRes] = await Promise.allSettled([
          radius > 3000 ? Promise.reject(new Error('The outline is too far from the site point for terrain analysis.'))
            : TS.sources.terrainTiles.loadDem(site[0], site[1], radius, { zoom: method.terrain.tileZoom, url: opts.terrainUrl }),
          TS.sources.overpass.fetchContext(site[0], site[1], method, {
            endpoint: opts.overpassEndpoint,
            endpoints: opts.overpassEndpoints,
            onPass: pass => { if (pass === 2) { pass2 = true; } if (pass === 2) progress({ step: 2, total: steps.length, label: steps[2] }); },
            onStatus: note => progress({ step: pass2 ? 2 : 1, total: steps.length, label: steps[pass2 ? 2 : 1], note })
          }),
          method.landslide ? TS.sources.landslide.screen(site[0], site[1], method.landslide) : Promise.reject(new Error('Not configured.')),
          method.incidents ? TS.sources.bipad.fetchIncidents(site[0], site[1], method.incidents) : Promise.reject(new Error('Not configured.')),
          method.soil ? TS.sources.soil.fetchSoil(site[0], site[1], method.soil) : Promise.reject(new Error('Not configured.')),
          method.soilgrids ? TS.sources.soilgrids.fetchSoilGrids(site[0], site[1], method.soilgrids) : Promise.reject(new Error('Not configured.')),
          TS.sources.overpass.fetchLandUse(site[0], site[1]),
          infra.load('power', infra.boundsAround(site[0], site[1], method.power.searchM)),
          infra.load('future', infra.boundsAround(site[0], site[1], method.future.searchM)),
          infra.register(),
          TS.sources.floodMap.read(site[0], site[1], outline, method.floodMap)
        ]);
        progress({ step: 3, total: steps.length, label: steps[3] });

        const dem = demRes.status === 'fulfilled' ? demRes.value : null;
        const osm = osmRes.status === 'fulfilled' ? osmRes.value : null;
        const categories = {};
        let terrain = null, terrainErr = demRes.reason;
        if (dem) {
          try {
            terrain = TS.analysis.terrain.analyse(dem.elevationAt, site, outline, method.terrain);
            dem.siteElevation = terrain.siteElevation;
          } catch (e) { terrainErr = e; }
        }
        categories.terrain = terrain ? terrainResult(terrain, dem, method) : unavailable(terrainErr, 'Elevation data');
        categories.drainage = terrain ? drainageResult(terrain, dem, method) : unavailable(terrainErr, 'Elevation data');

        const measure = TS.analysis.proximity.createMeasurer(site, outline);
        measure.fromOutline = !!outline;
        const linesOk = !!(osm && osm.roads), facilitiesOk = !!(osm && osm.facilities);
        if (linesOk) {
          categories.waterways = waterResult(osm, measure, terrain ? dem : null, method, floodRes);
          categories.roads = roadResult(osm, measure, method);
          categories.openspace = openSpaceResult(osm, measure, method);
        } else {
          ['waterways', 'roads', 'openspace'].forEach(id => { categories[id] = unavailable(osm ? osm.linesError : osmRes.reason, 'OpenStreetMap data'); });
          categories.waterways.facts = floodMapFacts(floodRes, method);
          categories.waterways.evidence = [floodEvidence(floodRes.status === 'fulfilled' && floodRes.value.covered)];
        }
        if (facilitiesOk) {
          categories.health = facilityResult('health', osm, measure, 'Health facilities');
          categories.education = facilityResult('education', osm, measure, 'Schools and colleges');
          categories.emergency = facilityResult('emergency', osm, measure, 'Emergency services');
          categories.everyday = facilityResult('everyday', osm, measure, 'Everyday services');
        } else {
          ['health', 'education', 'emergency', 'everyday'].forEach(id => { categories[id] = unavailable(osm ? osm.facilitiesError : osmRes.reason, 'OpenStreetMap data'); });
        }
        const inc = incRes.status === 'fulfilled' ? incRes.value : null;
        categories.landslide = lsRes.status === 'fulfilled' ? landslideResult(lsRes.value, method) : unavailable(lsRes.reason, 'The landslide susceptibility map');
        categories.hazards = inc ? incidentResult(inc, method) : unavailable(incRes.reason, 'BIPAD incident records');
        categories.soil = soilResult(soilRes, sgRes);

        let powerA = null, futureItems = null;
        if (powerRes.status === 'fulfilled') {
          powerA = analysePower(powerRes.value, measure, method);
          categories.power = powerResult(powerA, powerRes.value, method);
        } else categories.power = unavailable(powerRes.reason, 'Power line data');
        if (futureRes.status === 'fulfilled') {
          futureItems = analyseFuture(futureRes.value, regRes.status === 'fulfilled' ? regRes.value : { projects: [] }, site, measure, method);
          categories.future = futureResult(futureItems, futureRes.value, method);
        } else categories.future = unavailable(futureRes.reason, 'Planned project data');

        progress({ step: 4, total: steps.length, label: steps[4] });
        const settled = { dem: demRes, osm: osmRes, landslide: lsRes, incidents: incRes, narc: soilRes, soilgrids: sgRes, landuse: luRes, power: powerRes, future: futureRes, floodmap: floodRes };
        return {
          provider: { id: 'public', label, isLive: true, methodVersion: method.version, methodReviewedBy: method.reviewedBy },
          categories,
          profile: Object.assign(buildProfile({ site, outline, terrain, dem, osm, measure, settled, method }), {
            power: powerA ? powerA.profile : null,
            future: futureItems ? { searchedM: method.future.searchM, items: futureItems.map(i => ({ source: i.source, mode: i.mode, status: i.status, label: futureLabel(i), d: i.d, inFootprint: i.inFootprint, inInfluence: !!i.inInfluence, footprintM: i.footprintM })) } : null
          }),
          context: Object.assign(mapContext(osm, measure, inc, method) || { lines: [], areas: [], points: [] }, {
            power: powerA ? powerA.lines.map(l => ({ coords: l.coords, kv: l.kv, name: l.name })) : [],
            future: futureRes.status === 'fulfilled' ? futureRes.value.features.map(f => ({ coords: f.coords, mode: f.mode, status: f.status, area: f.area })) : []
          })
        };
      }
    };
  };
})(window.TerraScope = window.TerraScope || {});
