/* ============================================================================
   TerraScope · DEMO DATA PROVIDER
   ----------------------------------------------------------------------------
   Everything in this file is ILLUSTRATIVE. It does not look at the coordinates
   or boundary it receives and it does not contain real findings for any place.
   "Sample wording" shows the *shape* of a future finding, with ‹placeholders›
   where real values would go.

   To connect real data later, write another provider with the same `screen()`
   contract (see js/data/example-http-provider.js) and pass it to
   TerraScope.mount(el, { provider }). Nothing else in the UI needs to change.
   ========================================================================== */
(function (TS) {
  'use strict';

  const SAMPLE = {
    waterways: {
      sampleWording: '‹Share›% of the outline falls within a mapped ‹return period›-year flood zone according to ‹dataset›. The nearest mapped waterway is about ‹distance› m away.',
      evidence: [
        { label: 'Flood hazard map', detail: '‹dataset name› · ‹publisher› · ‹edition / year› · ‹resolution›' },
        { label: 'River and stream network', detail: '‹dataset name› · ‹publisher› · ‹year›' }
      ]
    },
    terrain: {
      sampleWording: 'Mean slope across the outline is about ‹x›° (range ‹min›–‹max›°), derived from a ‹resolution› m elevation model. Elevation varies by about ‹y› m across the plot.',
      evidence: [
        { label: 'Digital elevation model', detail: '‹model name› · ‹cell size› · ‹acquisition year›' },
        { label: 'Site topographic survey', detail: 'Supplied by ‹surveyor› · ‹date›' }
      ]
    },
    drainage: {
      sampleWording: 'Modelled surface flow paths ‹cross / do not cross› the outline. The site sits about ‹z› m ‹above / below› adjacent land.',
      evidence: [
        { label: 'Flow paths derived from elevation', detail: 'Method ‹name› · from ‹elevation model›' },
        { label: 'Municipal drainage plan', detail: '‹municipality› · ‹year›' }
      ]
    },
    soil: {
      sampleWording: 'The regional soil map shows ‹soil unit› for this area at a scale of ‹map scale›. Map units are broad and may not reflect conditions on this plot.',
      evidence: [
        { label: 'Regional soil map', detail: '‹dataset name› · ‹publisher› · ‹scale› · ‹year›' }
      ]
    },
    landslide: {
      sampleWording: 'The site falls in the ‹class› susceptibility class of ‹map name› (‹resolution›).',
      evidence: [{ label: 'Landslide susceptibility map', detail: '‹map name› · ‹publisher› · ‹year› · ‹resolution›' }]
    },
    roads: {
      sampleWording: 'The nearest mapped road is a ‹road class›, ‹distance› m to the ‹direction›.',
      evidence: [{ label: 'Road network', detail: '‹dataset› · ‹date›' }]
    },
    health: {
      sampleWording: 'Nearest hospital: ‹name›, ‹distance› km to the ‹direction›. Nearest health post: ‹distance› km.',
      evidence: [{ label: 'Health facility locations', detail: '‹dataset› · ‹date›' }]
    },
    education: {
      sampleWording: 'Nearest school: ‹name›, ‹distance› km away.',
      evidence: [{ label: 'School locations', detail: '‹dataset› · ‹date›' }]
    },
    emergency: {
      sampleWording: 'Nearest police station ‹distance› km; fire station ‹distance› km; open space ‹distance› m.',
      evidence: [{ label: 'Emergency service locations', detail: '‹dataset› · ‹date›' }]
    },
    openspace: {
      sampleWording: 'The nearest mapped open area is a ‹type› of about ‹size› m², ‹distance› m to the ‹direction›.',
      evidence: [{ label: 'Open space areas', detail: '‹dataset› · ‹date›' }]
    },
    everyday: {
      sampleWording: 'Nearest market ‹distance› km; bank ‹distance› km; bus stop ‹distance› m.',
      evidence: [{ label: 'Service locations', detail: '‹dataset› · ‹date›' }]
    },
    hazards: {
      sampleWording: '‹n› documented ‹event types› were recorded within ‹radius› km between ‹years›, according to ‹database›. The closest was about ‹distance› km away.',
      evidence: [
        { label: 'Disaster event records', detail: '‹database name› · ‹coverage years›' },
        { label: 'Landslide inventory', detail: '‹dataset name› · ‹publisher› · ‹year›' }
      ]
    }
  };

  const STEPS = ['Checking site inputs', 'Preparing site geometry', 'Loading sample screening content', 'Assembling report'];

  /**
   * @param {object} request
   * @param {{lat:number, lon:number, use:string}} request.site
   * @param {{vertices:number[][], isSample:boolean}|null} request.boundary
   * @param {function} [request.onProgress]  called with { step, total, label }
   * @param {{simulateFailure?:boolean}} [request.options]
   * @returns {Promise<ScreeningResult>}
   */
  async function screen(request) {
    const onProgress = request.onProgress || (() => {});
    for (let i = 0; i < STEPS.length; i++) {
      onProgress({ step: i, total: STEPS.length, label: STEPS[i] });
      await TS.util.delay(380);
    }
    if (request.options && request.options.simulateFailure) {
      throw new Error('The demonstration data service did not respond (simulated failure for testing).');
    }
    const categories = {};
    Object.keys(SAMPLE).forEach(id => {
      categories[id] = {
        status: 'illustrative',
        sampleWording: SAMPLE[id].sampleWording,
        evidence: SAMPLE[id].evidence.map(e => ({ ...e, connected: false })),
        resolution: 'Not determined. No dataset is connected in demo mode.',
        retrievedAt: null
      };
    });
    return { provider: { id: 'demo', label: 'Demonstration content', isLive: false }, categories };
  }

  TS.providers = TS.providers || {};
  TS.providers.demo = { id: 'demo', label: 'Demonstration content', isLive: false, steps: STEPS, screen };
})(window.TerraScope = window.TerraScope || {});
