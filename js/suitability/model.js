/* ============================================================================
   TerraScope 2.0 · SUITABILITY MODEL (configuration only — no calculation here)
   ----------------------------------------------------------------------------
   Weighted multi-criteria model, scored 0–100 per use. Every number below is a
   PROVISIONAL default for preliminary screening and should be reviewed by the
   method owner. Curves are piecewise-linear: [input, score] pairs, interpolated
   and clamped at the ends.

   Structure: use → factors (weighted) → indicators (weighted within a factor).
   A factor with no data is left out and the remaining weights are rescaled, but
   the use's confidence drops and, for hazard data, the score is capped (see
   constraints). Missing data is never scored as safe.
   ========================================================================== */
(function (TS) {
  'use strict';

  const LANDSLIDE_CLASS_SCORE = [100, 80, 55, 25, 5]; // METEOR classes Very low … Very high

  TS.suitabilityModel = {
    version: '2.3-draft',

    uses: [
      { id: 'residential', label: 'Residential', long: 'Residential development' },
      { id: 'commercial', label: 'Commercial', long: 'Commercial development' },
      { id: 'industrial', label: 'Industrial', long: 'Industrial use' },
      { id: 'agricultural', label: 'Agricultural', long: 'Agricultural use' }
    ],

    classes: [
      { min: 80, label: 'Highly suitable', tone: 'vhigh' },
      { min: 60, label: 'Suitable', tone: 'high' },
      { min: 40, label: 'Moderately suitable', tone: 'mid' },
      { min: 20, label: 'Low suitability', tone: 'low' },
      { min: 0, label: 'Very low suitability', tone: 'vlow' }
    ],

    /* Factor weights (%). Kept as provided; see docs/METHODOLOGY.md for the review.
       Adjustment: for agriculture, climate (an elevation-zone proxy) is scored inside
       "terrain & land use", since no separate climate weight was specified. */
    weights: {
      residential: { hazard: 35, access: 25, amenities: 20, terrain: 15, soilwater: 5 },
      commercial: { hazard: 30, access: 35, amenities: 20, terrain: 10, soilwater: 5 },
      // Industrial: heavy plant and stored materials raise the consequence of hazards; freight
      // needs main-road access; large flat platforms matter more than everyday amenities.
      industrial: { hazard: 35, access: 30, amenities: 10, terrain: 20, soilwater: 5 },
      agricultural: { hazard: 25, access: 10, amenities: 5, terrain: 20, soilwater: 40 }
    },
    factorLabels: {
      hazard: 'Hazard safety', access: 'Accessibility', amenities: 'Amenities',
      terrain: 'Terrain & land use', soilwater: 'Soil & water'
    },

    /* Indicator weights within each factor, per use. */
    indicators: {
      hazard: { landslide: 1, flood: 1 },                                   // combined with a worst-case rule (engine)
      access: {
        residential: { road: 0.6, majorRoad: 0.25, transit: 0.15, grid: 0.4 },        // grid: penalty only, very close to a 33 kV+ substation
        commercial: { road: 0.4, majorRoad: 0.4, transit: 0.2 },
        industrial: { road: 0.3, majorRoad: 0.6, transit: 0.1, grid: 0.5 },             // freight on main roads; workers' transport
        agricultural: { road: 0.6, majorRoad: 0.4 }
      },
      amenities: {
        residential: { school: 0.3, hospital: 0.2, health: 0.15, market: 0.2, pharmacy: 0.15 },
        commercial: { centrality: 0.5, market: 0.25, bank: 0.25 },
        industrial: { fire: 0.45, hospital: 0.35, market: 0.2 },             // emergency response; supplies and workforce
        agricultural: { market: 0.7, health: 0.3 }
      },
      terrain: {
        residential: { slope: 0.6, landuse: 0.4 },
        commercial: { slope: 0.6, landuse: 0.4 },
        industrial: { slope: 0.65, landuse: 0.35 },
        agricultural: { slope: 0.45, climate: 0.3, landuse: 0.25 }
      },
      soilwater: {
        residential: { foundationSoil: 1 },
        commercial: { foundationSoil: 1 },
        industrial: { foundationSoil: 1 },
        agricultural: { ph: 0.25, texture: 0.2, organic: 0.15, gravel: 0.1, water: 0.3 }
      }
    },

    /* Indicators that may only lower a factor. They count when they are worse than the rest of the factor and
       are otherwise left out completely (no bonus, and no loss of confidence). */
    penaltyOnly: { residential: ['grid'] },

    /* Data quality (0–1) per indicator source: feeds the confidence score. */
    quality: {
      landslideMap: 0.7, landslideSlopeProxy: 0.35, flood: 0.5, floodMap: 0.6, osm: 0.75, osmAbsent: 0.5,
      slope: 0.6, grid: 0.65, landuseOsm: 0.6, landuseDerived: 0.4, climateProxy: 0.4,
      soilNarc: 0.7, soilGrids: 0.45, soilGridsNearby: 0.3
    },

    curves: {
      landslideClass: LANDSLIDE_CLASS_SCORE,
      // Fallback when the landslide map is unavailable: 90th-percentile slope (°).
      landslideSlopeProxy: [[5, 90], [15, 70], [25, 45], [35, 20], [45, 8]],
      // Flood proxy (no flood hazard map exists for this tool): height above the nearest mapped
      // river/stream (m) OR horizontal distance to it (m); the safer of the two is used.
      floodHeight: [[0, 5], [2, 20], [5, 50], [10, 75], [20, 95]],
      floodDistance: [[0, 5], [50, 30], [150, 60], [300, 80], [600, 95]],
      // Modelled 1-in-100-year river flood (METEOR), by class: dry, under 0.5 m, 0.5–1 m, 1–2 m, over 2 m, permanent
      // water. The map can only lower the score: "dry" is not evidence of safety, because small streams,
      // flash floods and debris flows are not modelled.
      floodMapClass: [80, 35, 20, 10, 5, 5],
      floodMapNearby: 55,                                                    // dry, but a mapped flood within about one map cell
      // Distances in metres.
      road: [[0, 100], [50, 100], [100, 90], [250, 72], [500, 55], [1000, 35], [2000, 15], [3000, 5]],
      majorRoad: [[0, 100], [500, 95], [1000, 80], [2500, 55], [5000, 30], [10000, 10]],
      // Distance (m) to the nearest substation. Industry: a nearby substation means power supply and a grid
      // connection (large loads need one). Housing: very close to a 33 kV+ substation means noise, safety clearances
      // and weaker resale, so the score is reduced when near and returns to neutral beyond ~600 m.
      gridIndustrial: [[0, 100], [2000, 100], [5000, 75], [10000, 40]],
      gridResidential: [[0, 35], [100, 35], [300, 70], [600, 100]],
      transit: [[0, 100], [300, 95], [800, 70], [1500, 45], [3000, 20], [5000, 10]],
      school: [[0, 100], [500, 100], [1000, 85], [2000, 60], [4000, 30], [8000, 10]],
      hospital: [[0, 100], [2000, 100], [5000, 75], [10000, 45], [20000, 20], [30000, 10]],
      health: [[0, 100], [1000, 95], [3000, 65], [6000, 35], [10000, 15]],
      market: [[0, 100], [500, 100], [1500, 75], [3000, 45], [6000, 20], [8000, 10]],
      pharmacy: [[0, 100], [500, 100], [2000, 60], [5000, 25], [8000, 10]],
      bank: [[0, 100], [500, 100], [1500, 75], [3000, 45], [6000, 20], [8000, 10]],
      fire: [[0, 100], [3000, 100], [8000, 70], [15000, 40], [30000, 10]],
      // Commercial centrality: mapped schools, banks, markets, clinics and pharmacies within 2 km.
      centrality: [[0, 10], [5, 40], [20, 70], [60, 90], [150, 100]],
      // Effective slope (°) = 0.6 × median + 0.4 × 90th percentile.
      slope: {
        residential: [[0, 100], [8, 100], [15, 80], [20, 60], [30, 25], [40, 8]],
        commercial: [[0, 100], [5, 100], [10, 75], [15, 50], [25, 20], [35, 5]],
        industrial: [[0, 100], [3, 100], [6, 80], [10, 55], [15, 30], [25, 8]], // large level platforms
        agricultural: [[0, 100], [3, 100], [8, 90], [15, 70], [25, 45], [35, 20], [45, 5]]
      },
      // Climate proxy from elevation zones (m a.s.l.), Nepal's agro-ecological belts.
      climate: [[0, 100], [1000, 100], [2000, 85], [2800, 60], [3500, 30], [4200, 8]],
      // Topsoil pH in water. Broad optimum 6.0–7.5 for many field crops; crop-specific
      // ranges differ (e.g. tea prefers acidic soils), so this is a general-purpose curve.
      ph: [[4, 10], [4.5, 25], [5, 45], [5.5, 70], [6, 100], [7.5, 100], [8, 75], [8.5, 45], [9, 20]],
      organic: [[0, 30], [5, 50], [10, 75], [20, 95], [40, 100]],          // organic carbon g/kg
      gravel: [[0, 100], [15, 95], [35, 65], [55, 35], [80, 10]],           // coarse fragments % vol (15–30 cm)
      water: [[0, 100], [300, 100], [800, 75], [1500, 50], [3000, 25], [5000, 15]], // to canal/river/stream
      subsoilClay: [[0, 90], [25, 85], [35, 70], [45, 45], [60, 25]]       // % clay 60–100 cm (shrink–swell proxy)
    },

    texture: {
      'Loam': 100, 'Silt loam': 95, 'Clay loam': 85, 'Silty clay loam': 85, 'Sandy clay loam': 85,
      'Sandy loam': 75, 'Silt': 70, 'Silty clay': 60, 'Sandy clay': 55, 'Loamy sand': 50, 'Clay': 45, 'Sand': 25
    },

    /* Land-use compatibility (OSM landuse/natural at the site). Unlisted values → null (unknown). */
    landuse: {
      residential: { residential: 100, commercial: 80, retail: 80, farmland: 70, orchard: 65, meadow: 70, grass: 75, industrial: 45, construction: 85, forest: 20, wood: 20, scrub: 55, grassland: 65, quarry: 10, water: 0, wetland: 5, glacier: 0, bare_rock: 15, military: 0, cemetery: 0 },
      commercial: { commercial: 100, retail: 100, industrial: 80, residential: 70, construction: 85, farmland: 50, orchard: 45, meadow: 55, grass: 65, forest: 15, wood: 15, scrub: 45, grassland: 55, quarry: 15, water: 0, wetland: 5, glacier: 0, bare_rock: 15, military: 0, cemetery: 0 },
      industrial: { industrial: 100, construction: 85, commercial: 70, retail: 60, quarry: 55, farmland: 45, orchard: 40, meadow: 50, grass: 55, grassland: 50, scrub: 45, bare_rock: 25, residential: 30, forest: 10, wood: 10, water: 0, wetland: 0, glacier: 0, military: 0, cemetery: 0 },
      agricultural: { farmland: 100, orchard: 100, meadow: 90, farmyard: 85, grass: 70, grassland: 70, scrub: 50, forest: 30, wood: 30, residential: 15, commercial: 5, retail: 5, industrial: 5, construction: 10, quarry: 0, water: 0, wetland: 25, glacier: 0, bare_rock: 0, military: 0, cemetery: 0 }
    },

    /* Constraints: caps that no amount of good access or amenities can lift. */
    constraints: {
      hazardMargin: { residential: 20, commercial: 20, industrial: 15, agricultural: 30 }, // score ≤ hazard safety + margin
      missingHazardCap: 59,                                                  // no hazard data → at most "moderately suitable"
      hazardGapCap: 79,                                                      // landslide or flood not assessed → never "highly suitable"
      // Inside the modelled 1-in-100-year flood at any depth: building uses at most "moderately suitable".
      mappedFlood: { residential: 59, commercial: 59, industrial: 59, agricultural: 100 },
      // Inside a modelled 1-in-100-year flood at least 1 m deep (class 3 and up).
      deepFlood: { minClass: 3, residential: 30, commercial: 30, industrial: 25, agricultural: 60 },
      veryHighLandslide: { residential: 15, commercial: 15, industrial: 10, agricultural: 30 },
      inChannel: 10,                                                         // site on/at a mapped channel and < 2 m above it
      protectedArea: { residential: 10, commercial: 10, industrial: 5, agricultural: 25 },
      steepSlope: { thresholdDeg: 35, residential: 15, commercial: 15, industrial: 10, agricultural: 25 },
      // Inside a transmission-line right-of-way (provisional widths in method.js): building is normally barred.
      powerCorridor: { residential: 30, commercial: 30, industrial: 40, agricultural: 70 },
      // On the footprint of a planned or under-construction road, railway, line or building site: acquisition likely.
      plannedFootprint: { residential: 35, commercial: 35, industrial: 35, agricultural: 50 },
      nearSubstation: { distanceM: 100, residential: 75 },                  // housing within 100 m of a 33 kV+ substation
      waterBody: 5,
      builtUpForAgriculture: 35,                                             // mapped residential/commercial/industrial land
      residentialForIndustry: 45                                             // mapped residential area: zoning and nuisance conflicts
    },

    confidence: [{ min: 70, label: 'High' }, { min: 45, label: 'Medium' }, { min: 0, label: 'Low' }]
  };
})(window.TerraScope = window.TerraScope || {});
