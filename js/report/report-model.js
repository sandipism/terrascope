/* TerraScope · builds a plain report object from the user's inputs, the
   in-browser parcel calculations and the provider result. The same object is
   rendered to HTML, exported as text, and downloaded as JSON. */
(function (TS) {
  'use strict';

  const BOUNDARY_SOURCES = {
    sketch: 'Sketched on the map (approximate)',
    pasted: 'Pasted coordinates',
    file: 'Uploaded GeoJSON file',
    sample: 'Fictional sample outline'
  };

  function normalizeResult(result) {
    if (!result) return { status: 'unavailable', evidence: [], resolution: 'No result was returned for this category.' };
    return { evidence: [], resolution: '', ...result };
  }

  function parcelResult(site, boundary, geometry, areaCheck) {
    const { units } = TS;
    if (!boundary) {
      return {
        status: 'missing',
        summary: 'No boundary was supplied, so parcel size and shape were not assessed. The screening describes a single point only.',
        facts: [], observations: []
      };
    }
    const g = geometry;
    const preferred = site.area ? site.area.unit : 'ropani';
    const facts = [
      { label: 'Outline area', value: units.describe(g.area, preferred) },
      { label: 'Ropani notation (R-A-P-D)', value: units.ropaniParts(g.area) },
      { label: 'Perimeter', value: `${units.format(g.perimeter, 0)} m` },
      { label: 'Corners', value: String(g.vertexCount) },
      { label: 'Longest / shortest side', value: `${units.format(g.longestSide, 1)} m / ${units.format(g.shortestSide, 1)} m` },
      { label: 'Shape compactness', value: g.compactness.toFixed(2), note: '1.00 is a circle and a square is 0.79. Lower values mean a longer or more irregular shape.' }
    ];
    if (areaCheck) {
      const sign = areaCheck.diffPct > 0 ? '+' : '';
      facts.push({ label: 'Compared with stated area', value: `${sign}${areaCheck.diffPct.toFixed(0)}% (stated ${units.describe(areaCheck.statedM2, preferred)})` });
    }

    const observations = [];
    if (g.selfIntersects) observations.push('The outline’s edges cross each other, so the area figures are unreliable. Check the order of the corner points.');
    if (areaCheck && areaCheck.significant) observations.push(`The outline area differs from the area you entered by ${Math.abs(areaCheck.diffPct).toFixed(0)}%. Confirm the registered area on the lalpurja and cadastral map.`);
    if (g.pinInside === false) observations.push(`The site point lies outside the outline, about ${units.format(g.pinToCentroid, 0)} m from its centre. Check that both refer to the same plot.`);
    if (g.compactness < 0.5) observations.push('The outline is long or irregular. Setbacks can reduce the usable area of narrow or irregular plots more than compact ones, so check them against the municipal bylaws.');

    return {
      status: boundary.isSample ? 'sample' : 'calculated',
      summary: boundary.isSample
        ? 'Calculated from a fictional sample outline. These figures do not describe your plot.'
        : 'Calculated in your browser from the outline you supplied. Accuracy depends on those coordinates; this is not a cadastral survey.',
      basis: boundary.isSample ? 'Fictional outline' : 'Your boundary coordinates',
      facts, observations,
      resolution: boundary.source === 'sketch'
        ? 'Approximate: the outline was sketched over a schematic background, not measured.'
        : 'As precise as the coordinates supplied.'
    };
  }

  function buildFollowUps(site, boundary, areaCheck) {
    const groups = TS.categories.followUps();
    if (!boundary || boundary.isSample) {
      groups.documents.items.unshift('Obtain the parcel outline from the cadastral map or a survey. Without it, size and shape checks are skipped or use sample figures.');
    }
    if (areaCheck && areaCheck.significant) {
      groups.documents.items.unshift(`Resolve the ${Math.abs(areaCheck.diffPct).toFixed(0)}% difference between the outline area and the area you entered.`);
    }
    const ordered = [groups.documents, groups.municipality, groups.siteVisit];
    const useItems = TS.categories.useFollowUps(site.use);
    if (useItems.length) ordered.push({ title: `Specific to ${site.useLabel.toLowerCase()}`, items: useItems });
    ordered.push(groups.professional);
    return ordered;
  }

  function buildLimitations(provider, boundary, categories) {
    const list = [];
    if (!provider.isLive) list.push('No live dataset is connected. Content in every section except parcel shape is illustrative sample wording, not analysis of this site.');
    else {
      list.push('Results use public data: OpenStreetMap (mapped by volunteers; completeness varies across Nepal), global elevation data of roughly 30 m resolution, landslide susceptibility maps, BIPAD incident records, SoilGrids modelled soil data (250 m), and NARC soil data for cropland. They are indicative and can be incomplete, coarse or out of date.');
      list.push('Distances are straight lines, measured from the outline where one is supplied (roads and waterways) or from the site point (facilities). They are not travel distances or times.');
      const missing = categories.filter(c => c.result.status === 'not-connected').map(c => c.title.toLowerCase());
      if (missing.length) list.push(`Not connected yet: ${missing.join(', ')}, and flood hazard maps. These sections contain no findings.`);
      else list.push('Not connected yet: flood hazard maps.');
      list.push(`Thresholds and search radii follow TerraScope method version ${provider.methodVersion || 'unversioned'}${provider.methodReviewedBy ? `, reviewed by ${provider.methodReviewedBy}` : ', which has not yet been formally reviewed'}.`);
    }
    list.push(boundary
      ? 'Parcel figures are calculated from the outline provided, using a local flat-earth approximation that is accurate to well under 1% at plot scale. They are not a cadastral survey.'
      : 'A coordinate identifies a single point. It says nothing about the parcel’s extent or how conditions vary across it.');
    list.push(provider.isLive ? 'Satellite imagery is for orientation only and may be out of date or offset by a few metres. Mapped features come from OpenStreetMap.' : 'The map is a schematic site plan. Its background does not show real terrain, roads, rivers or buildings.');
    list.push('This report does not state whether land is safe, unsafe, buildable or suitable. It does not replace site visits, surveys, geotechnical investigation or professional judgement.');
    return list;
  }

  function build({ site, boundary, providerResult, generatedAt = new Date() }) {
    const geometry = boundary ? TS.geo.polygonMetrics(boundary.vertices, [site.lat, site.lon]) : null;
    let areaCheck = null;
    if (geometry && site.area && !boundary.isSample) {
      const diff = (geometry.area - site.area.m2) / site.area.m2;
      areaCheck = { statedM2: site.area.m2, outlineM2: geometry.area, diffPct: diff * 100, significant: Math.abs(diff) > 0.15 };
    }
    const provider = providerResult.provider;
    const categories = TS.categories.list().map(def => ({
      ...def,
      result: def.id === 'parcel'
        ? parcelResult(site, boundary, geometry, areaCheck)
        : normalizeResult(providerResult.categories && providerResult.categories[def.id])
    }));

    return {
      schemaVersion: 1,
      id: TS.util.reportId(generatedAt),
      generatedAt: generatedAt.toISOString(),
      mode: provider.isLive ? 'live' : 'demo',
      groups: TS.categories.groups(),
      provider,
      site: {
        name: site.displayName,
        lat: site.lat,
        lon: site.lon,
        intendedUse: site.use,
        intendedUseLabel: site.useLabel,
        statedArea: site.area ? { ...site.area } : null,
        locationNotes: site.warnings.map(w => w.message)
      },
      boundary: boundary ? {
        source: boundary.source,
        sourceLabel: BOUNDARY_SOURCES[boundary.source] + (boundary.fileName ? ` (${boundary.fileName})` : ''),
        isSample: !!boundary.isSample,
        notes: boundary.notes || [],
        geojson: TS.geo.toGeoJSON(boundary.vertices, { name: site.displayName, sample: !!boundary.isSample })
      } : null,
      geometry,
      areaCheck,
      categories,
      followUps: buildFollowUps(site, boundary, areaCheck),
      limitations: buildLimitations(provider, boundary, categories)
    };
  }

  const STATUS = {
    illustrative: { label: 'Illustrative sample', tone: 'amber', basis: 'Sample wording only' },
    calculated: { label: 'Calculated from your outline', tone: 'green', basis: 'Your boundary coordinates' },
    sample: { label: 'From sample outline', tone: 'amber', basis: 'Fictional outline' },
    missing: { label: 'Not assessed', tone: 'neutral', basis: 'No boundary supplied' },
    available: { label: 'Data available', tone: 'green', basis: 'Connected dataset' },
    'no-coverage': { label: 'No data coverage', tone: 'neutral', basis: 'Outside dataset coverage' },
    unavailable: { label: 'Could not load', tone: 'red', basis: 'Data request failed' },
    'none-found': { label: 'None mapped nearby', tone: 'neutral', basis: 'Searched; nothing mapped' },
    'not-connected': { label: 'Not connected', tone: 'neutral', basis: 'No data source yet' },
    pending: { label: 'Pending', tone: 'neutral', basis: '' }
  };

  TS.report = TS.report || {};
  TS.report.build = build;
  TS.report.status = key => STATUS[key] || STATUS.unavailable;
})(window.TerraScope = window.TerraScope || {});
