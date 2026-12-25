/* ============================================================================
   TerraScope · SCREENING METHOD (owned by the DRR / method specialist)
   ----------------------------------------------------------------------------
   Every threshold, search radius, feature definition and interpretation label
   used by the live analysis lives here, so the method can be reviewed and
   changed without touching the analysis code. Bump `version` when you change
   it: the version is printed on every report.

   Values below are STARTING DEFAULTS chosen for a working prototype. They have
   not been reviewed. Replace them with your own before relying on results.
   ========================================================================== */
(function (TS) {
  'use strict';

  TS.method = {
    version: '2.5-draft',
    reviewedBy: null, // e.g. 'Name, role, date' once you have reviewed this file

    /* Where the pre-built OpenStreetMap files live (see tools/build_osm_data.py). When they are
       published, lookups use them and Overpass is only the fallback. Point `base` at a CDN if hosted elsewhere. */
    osmData: {
      base: 'https://cdn.jsdelivr.net/gh/sandipism/terrascope@osm-data/data/osm/',
      // Second copy of the same files, used for any file the first refuses. The data is larger than jsDelivr's
      // 50 MB package limit, so jsDelivr sometimes answers 403 for a file it has not cached.
      fallbacks: ['https://raw.githubusercontent.com/sandipism/terrascope/osm-data/data/osm/']
    },

    terrain: {
      // Terrain Tiles (Terrarium encoding), zoom 14 ≈ 8.5 m pixels at Nepal's latitude.
      // The underlying source data is coarser (see report evidence), so slope uses a wider kernel.
      tileZoom: 14,
      slopeKernelM: 30,      // half-distance (m) between samples used to compute slope
      sampleSpacingM: 10,    // spacing (m) of sample points inside the site area
      pointRadiusM: 50,      // area analysed when no outline is supplied (circle around the point)
      contextRadiusM: 300,   // surroundings used for relative position (drainage)
      slopeBands: [          // degrees; upper bounds, in order
        { max: 5, label: 'Gentle' },
        { max: 15, label: 'Moderate' },
        { max: 30, label: 'Steep' },
        { max: 90, label: 'Very steep' }
      ],
      // Relative position: site elevation minus mean elevation within contextRadiusM (metres)
      relativePosition: [
        { max: -8, label: 'Lower than its surroundings', note: 'Surface water from higher ground nearby may flow towards or past the site.' },
        { max: 8, label: 'Similar to its surroundings', note: '' },
        { max: Infinity, label: 'Higher than its surroundings', note: 'Surface water is more likely to flow away from the site than towards it.' }
      ],
      smallPlotCells: 4 // warn when the analysed area covers fewer than this many ~30 m source cells
    },

    /* Transmission lines and substations (OpenStreetMap power=*). Corridor half-widths are the
       distance from the line centre within which building is normally restricted. PROVISIONAL:
       confirm the right-of-way rules with the Nepal Electricity Authority for the voltage concerned. */
    power: {
      searchM: 10000,                                   // lines and substations within this distance are listed
      lineKinds: ['line', 'minor_line', 'cable'],       // power=* values drawn as lines
      pointKinds: ['substation', 'plant'],              // power=* values drawn as points
      transmissionKinds: ['line'],                      // only these get a corridor restriction (not distribution, not buried cable)
      corridorHalfWidthM: [                             // [minimum kV, metres each side of the centre line], highest first
        [400, 23], [220, 15], [132, 9], [66, 9], [33, 6], [11, 3], [0, 9]
      ],
      unknownKvHalfWidthM: 9,                           // line with no voltage mapped: assume the common 132 kV width
      cautionM: 100,                                    // nearer than this to a 66 kV+ line: caution (noise, safety, resale)
      cautionMinKv: 66,
      voltageBands: [[400, '#d6336c'], [220, '#e8590c'], [132, '#f59f00'], [33, '#9775fa'], [0, '#adb5bd']]
    },

    /* Planned and under-construction projects that could change the area. OpenStreetMap lifecycle
       tags give the alignments; data/projects.json is a hand-kept register of major projects. */
    future: {
      searchM: 5000,
      osm: [
        '["highway"~"^(construction|proposed)$"]', '["railway"~"^(construction|proposed)$"]',
        '["power"~"^(construction|proposed)$"]', '["aeroway"~"^(construction|proposed)$"]',
        '["landuse"="construction"]'
      ],
      footprintM: { road: 30, rail: 40, power: 25, aeroway: 300, area: 0 }, // site this close = inside the footprint
      registerUrl: './data/projects.json',
      registerAlertKm: 10                                // register projects closer than this are listed
    },

    waterways: {
      radii: [1000, 5000], // first search, then wider search if nothing is found
      kinds: [
        { id: 'river', label: 'River', osm: ['river'] },
        { id: 'stream', label: 'Stream', osm: ['stream'] },
        { id: 'canal', label: 'Canal or drain', osm: ['canal', 'drain', 'ditch'] }
      ]
    },

    roads: {
      radii: [500, 3000],
      // Main roads (tertiary or larger) are searched on their own when the first search finds none, so a
      // village track nearby does not end the search. Should reach the end of curves.majorRoad (10 km).
      majorRadii: [3000, 10000],
      major: ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link'],
      // OSM highway values treated as roads a vehicle can normally use
      motorable: ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential',
        'service', 'living_street', 'road', 'track',
        'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link'],
      classLabels: {
        motorway: 'Highway', trunk: 'National highway / trunk road', primary: 'Primary road', secondary: 'Secondary road',
        tertiary: 'Tertiary road', unclassified: 'Minor road', residential: 'Residential street', service: 'Service road',
        living_street: 'Residential street', road: 'Road (unclassified)', track: 'Track',
        motorway_link: 'Highway link', trunk_link: 'Trunk link', primary_link: 'Primary link', secondary_link: 'Secondary link', tertiary_link: 'Tertiary link'
      }
    },

    /* Facilities: each item is searched within radii[0], then radii[1] if none is found.
       `osm` is a list of Overpass tag filters; an element matching any of them counts. */
    facilities: {
      health: [
        { id: 'hospital', label: 'Hospital', radii: [5000, 30000], osm: ['["amenity"="hospital"]', '["healthcare"="hospital"]'] },
        { id: 'health_facility', label: 'Health post, clinic or health centre', radii: [3000, 10000], osm: ['["amenity"~"^(clinic|doctors|health_post)$"]', '["healthcare"~"^(centre|clinic|health_post|doctor)$"]'] },
        { id: 'pharmacy', label: 'Pharmacy', radii: [2000, 8000], osm: ['["amenity"="pharmacy"]'] }
      ],
      education: [
        { id: 'school', label: 'School', radii: [2000, 8000], osm: ['["amenity"="school"]'] },
        { id: 'college', label: 'College or university', radii: [5000, 20000], osm: ['["amenity"~"^(college|university)$"]'] }
      ],
      emergency: [
        { id: 'police', label: 'Police station', radii: [3000, 15000], osm: ['["amenity"="police"]'] },
        { id: 'fire', label: 'Fire station', radii: [5000, 30000], osm: ['["amenity"="fire_station"]'] },
        { id: 'assembly', label: 'Designated emergency assembly point', radii: [2000, 8000], osm: ['["emergency"="assembly_point"]'] }
      ],
      everyday: [
        { id: 'market', label: 'Market or supermarket', radii: [2000, 8000], osm: ['["amenity"="marketplace"]', '["shop"~"^(supermarket|department_store)$"]'] },
        { id: 'bank', label: 'Bank or ATM', radii: [2000, 8000], osm: ['["amenity"~"^(bank|atm)$"]'] },
        { id: 'bus', label: 'Bus stop or bus park', radii: [1000, 5000], osm: ['["highway"="bus_stop"]', '["amenity"="bus_station"]', '["public_transport"="station"]'] }
      ]
    },

    /* Open areas near the site, e.g. for emergency assembly or temporary shelter.
       Only mapped areas (closed ways) are used, so their size can be calculated. */
    openSpace: {
      radii: [1000, 3000],
      osm: [
        '["leisure"~"^(park|playground|pitch|sports_centre|common|recreation_ground)$"]',
        '["landuse"~"^(recreation_ground|grass|meadow|village_green)$"]',
        '["amenity"="school"]'
      ],
      typeLabels: {
        park: 'Park', playground: 'Playground', pitch: 'Sports ground', sports_centre: 'Sports centre', common: 'Common land',
        recreation_ground: 'Recreation ground', grass: 'Grass area', meadow: 'Meadow', village_green: 'Village green', school: 'School grounds'
      },
      minAreaM2: 300,    // ignore smaller patches (verges, traffic islands)
      listCount: 5,      // how many to list in the report
      largeAreaM2: 2000  // areas at least this size are counted separately in the summary
    },

    /* River-flood depth, 1-in-100-year: METEOR (Fathom), copied into data/flood (see its README).
       Class order matters: 0 dry, 1–4 deeper, 5 permanent water. */
    floodMap: {
      tiles: './data/flood/{z}/{x}/{y}.png', tileSize: 512, maxZoom: 10,
      nearbyM: 120, // about one cell of the source map: closer than this to a mapped flood is "at the edge"
      classes: [
        { label: 'No river flooding modelled' }, { label: 'under 0.5 m', rgb: [179, 229, 252] }, { label: '0.5–1 m', rgb: [79, 195, 247] },
        { label: '1–2 m', rgb: [2, 136, 209] }, { label: 'over 2 m', rgb: [1, 87, 155] }, { label: 'permanent water', rgb: [120, 144, 156] }
      ]
    },

    /* Landslide susceptibility maps, read in order; the first readable map leads the summary.
       The tiles are kept with the app (data/landslide, see its README for how the classes were derived).
       Classes are read from the tile colours. A map with tiles: null is listed as not connected. */
    landslide: {
      surroundingsRadiusM: 500,
      maps: [
        {
          id: 'durham-rain',
          label: 'Rainfall-triggered landslide susceptibility (Durham University)',
          shortLabel: 'Durham rainfall',
          tiles: './data/landslide/durham/{z}/{x}/{y}.png',
          maxZoom: 10, tileSize: 512,
          minNearbyShare: 0.03, // ignore stray steep pixels (river banks, embankments) on this finer map
          classes: [
            { label: 'Very low', rgb: [203, 203, 203] }, { label: 'Low', rgb: [255, 212, 58] }, { label: 'Medium', rgb: [252, 170, 143] },
            { label: 'High', rgb: [188, 152, 0] }, { label: 'Very high', rgb: [168, 112, 117] }
          ],
          citation: 'Kincey et al. (2024), National-scale rainfall-triggered landslide susceptibility in Nepal, Durham University and partners. Classes set by TerraScope.',
          url: 'https://doi.org/10.5281/zenodo.8307964',
          licence: 'CC BY 4.0',
          resolution: '30 m model, stored here at about 60 m',
          attribution: 'Landslide susceptibility: <a href="https://doi.org/10.5281/zenodo.8307964">Kincey et al. 2024</a> (CC BY 4.0)'
        },
        { // used only where the Durham map has no data (mostly flat ground) or cannot be read
          id: 'meteor-rain',
          label: 'Rainfall-triggered landslide susceptibility (METEOR)',
          shortLabel: 'METEOR rainfall',
          tiles: './data/landslide/rain/{z}/{x}/{y}.png',
          maxZoom: 10, tileSize: 512,
          classes: [
            { label: 'Very low', rgb: [203, 203, 203] }, { label: 'Low', rgb: [255, 212, 58] }, { label: 'Medium', rgb: [252, 170, 143] },
            { label: 'High', rgb: [188, 152, 0] }, { label: 'Very high', rgb: [168, 112, 117] }
          ],
          citation: 'METEOR project, British Geological Survey (Dashwood & Ciurean, 2020), Nepal landslide susceptibility.',
          url: 'https://doi.org/10.5281/zenodo.18891753',
          licence: 'ODbL',
          resolution: '90 m grid',
          attribution: 'Landslide susceptibility: <a href="https://doi.org/10.5281/zenodo.18891753">METEOR</a> (ODbL)'
        },
        {
          id: 'meteor-eq',
          label: 'Earthquake-triggered landslide susceptibility (METEOR)',
          shortLabel: 'METEOR earthquake',
          tiles: './data/landslide/quake/{z}/{x}/{y}.png',
          maxZoom: 10, tileSize: 512,
          classes: [
            { label: 'Very low', rgb: [203, 203, 203] }, { label: 'Low', rgb: [255, 212, 58] }, { label: 'Medium', rgb: [252, 170, 143] },
            { label: 'High', rgb: [188, 152, 0] }, { label: 'Very high', rgb: [168, 112, 117] }
          ],
          citation: 'METEOR project, British Geological Survey (Dashwood & Ciurean, 2020), Nepal landslide susceptibility.',
          url: 'https://doi.org/10.5281/zenodo.18892781',
          licence: 'ODbL',
          resolution: '90 m grid',
          attribution: 'Landslide susceptibility: METEOR (ODbL)'
        }
      ]
    },

    /* Recorded incidents: BIPAD portal (Government of Nepal disaster information system). */
    incidents: {
      api: 'https://bipadportal.gov.np/api/v1',
      radiusM: 5000,
      // BIPAD hazard ids: 17 Landslide, 11 Flood, 28 Inundation, 29 Soil erosion, 14 Heavy rainfall,
      // 26 Glacial lake outburst, 3 Avalanche, 8 Earthquake. Add 10 (Fire) if relevant to your method.
      hazards: [17, 11, 28, 29, 14, 26, 3, 8],
      maxPagesPerDistrict: 8,   // newest first; older records beyond this are skipped
      softTimeoutMs: 12000,     // after this, no further (older) pages are requested; the result is marked truncated
      timeoutMs: 25000,         // hard limit for the BIPAD step
      listCount: 8,              // most recent incidents listed in the report
      sharedPointThreshold: 3    // incidents sharing exact coordinates with this many others are flagged as approximate
    },

    /* Soil: NARC soil API (cropland only). Its server sends no CORS header, so set `relay`
       to your relay URL prefix (the target URL is appended, URL-encoded), e.g.
       'https://terrascope-relay.<your-subdomain>.workers.dev/?url='. See the README. */
    /* Soil for all of Nepal: ISRIC SoilGrids 2.0 (modelled, 250 m). Depths in SoilGrids' own labels. */
    soilgrids: {
      service: 'https://maps.isric.org/mapserv',
      windowDeg: 0.015,     // window half-width around the site (about 1.5 km)
      size: 13,             // pixels across the window (about 250 m each)
      maxDistanceM: 1500,   // furthest modelled cell used when the site itself is masked (built-up)
      layers: [
        { prop: 'clay', depths: ['0-5cm', '60-100cm'] },
        { prop: 'sand', depths: ['0-5cm', '60-100cm'] },
        { prop: 'silt', depths: ['0-5cm', '60-100cm'] },
        { prop: 'phh2o', depths: ['0-5cm'] },
        { prop: 'soc', depths: ['0-5cm'] },
        { prop: 'bdod', depths: ['15-30cm', '60-100cm'] },
        { prop: 'cfvo', depths: ['15-30cm', '60-100cm'] }
      ]
    },

    soil: {
      api: 'https://soil.narc.gov.np/soil/api/soildata',
      relay: 'https://terrascope-relay.sandip-acharya888.workers.dev/?url='
    }
  };
})(window.TerraScope = window.TerraScope || {});
