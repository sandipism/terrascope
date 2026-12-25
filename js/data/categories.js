/* TerraScope · screening category definitions and follow-up guidance.
   This is product content (what each category covers and what to ask), not data about any site.
   It stays the same whether results come from the demo provider or a future live provider. */
(function (TS) {
  'use strict';

  const GROUPS = [
    { id: 'hazard', title: 'Site and hazard context' },
    { id: 'access', title: 'Access and services' }
  ];

  const CATEGORIES = [
    {
      id: 'terrain', group: 'hazard', title: 'Terrain & slope', icon: '⌁', tone: 'slope',
      summary: 'Elevation, slope and ground form',
      checks: 'How steep and varied the ground is across the site, and which way it faces.',
      uncertainty: 'Public elevation data for Nepal is roughly 30 m or coarser, so it smooths out terraces, cuttings and retaining walls on a small plot. Slope values are approximate and describe the wider hillside.',
      questions: [
        'Are there cut slopes, terraces or retaining walls on the plot or directly above it? Who maintains them?',
        'Are there cracks in the ground, walls or road, or tilted trees and poles nearby?',
        'How much cutting or filling would the planned use need?'
      ]
    },
    {
      id: 'landslide', group: 'hazard', title: 'Landslide susceptibility', icon: '⛰', tone: 'slope',
      summary: 'Durham University and METEOR susceptibility maps',
      checks: 'The landslide susceptibility class mapped at the site, and the classes in the surrounding area, from published susceptibility maps of Nepal.',
      uncertainty: 'Susceptibility maps are relative, regional models built on gridded data. They do not predict individual landslides and do not account for local cuts, retaining walls, drainage or construction since the map was made.',
      questions: [
        'Have there been landslides, slope failures or debris flows on this hillside, including small ones after heavy rain?',
        'Is there construction, road cutting or quarrying on the slope above or below the plot?',
        'Does the municipality restrict building on this slope?'
      ]
    },
    {
      id: 'drainage', group: 'hazard', title: 'Drainage & relative position', icon: '⤵', tone: 'water',
      summary: 'Is the site lower or higher than its surroundings?',
      checks: 'Whether the site sits lower or higher than the ground around it, and which way surface water would tend to run.',
      uncertainty: 'Calculated from coarse elevation data. Roads, walls, culverts and drains that redirect water are not represented. A visit during or after heavy rain is the most reliable check.',
      questions: [
        'Where does water collect or flow on the plot during heavy rain?',
        'Is there a public drain or outlet the site can legally connect to?',
        'Does water from neighbouring plots or the road drain onto this land?'
      ]
    },
    {
      id: 'waterways', group: 'hazard', title: 'Waterways & flood', icon: '≈', tone: 'water',
      summary: 'Distance to mapped rivers, streams and canals',
      checks: 'How far the site is from mapped rivers, streams, canals and drains, and how high it sits above the nearest one.',
      uncertainty: 'Distance to a mapped waterway is not a flood hazard assessment. Small streams and drains are often unmapped, and channels in Nepal can shift. The connected flood map is a regional river-flood model (~90 m) and leaves out small streams and flash floods.',
      questions: [
        'Has the plot, its access road or neighbouring land flooded in recent monsoons? Ask neighbours and the ward office.',
        'Has the nearest river or stream changed course or eroded its banks in recent years?',
        'Is the plot lower than the road or the surrounding land?'
      ]
    },
    {
      id: 'soil', group: 'hazard', title: 'Soil context', icon: '◉', tone: 'soil',
      summary: 'SoilGrids (all Nepal) and NARC (cropland)',
      checks: 'Soil texture at the surface and at 60–100 cm, pH, organic carbon, bulk density and gravel content for anywhere in Nepal (SoilGrids), plus NARC fertility data where the site is cropland.',
      uncertainty: 'SoilGrids is a global model at 250 m with wide uncertainty at plot scale and leaves built-up areas blank. NARC data cover cropland only. Neither describes bearing capacity, fill or slope stability, and neither replaces a geotechnical investigation.',
      questions: [
        'Is there any sign of filled ground, old ponds, former paddy land or dumped material on the plot?',
        'What foundations did neighbouring buildings need, and have any shown cracking or settlement?',
        'Does the municipality require a soil test for the type and size of building you plan?'
      ]
    },
    {
      id: 'hazards', group: 'hazard', title: 'Recorded hazard events', icon: '↗', tone: 'history',
      summary: 'BIPAD incident records within 5 km',
      checks: 'Landslide, flood, inundation, erosion, heavy-rainfall and other incidents recorded in the BIPAD portal near the site.',
      uncertainty: 'BIPAD records are incomplete, especially for small or older events. Many incidents are located at a ward or municipality centre rather than the exact site. No record nearby does not mean no event occurred.',
      questions: [
        'Has the ward office or municipality recorded floods, landslides or other events nearby?',
        'Do long-term residents recall events that are not in official records?',
        'How did nearby buildings perform in past earthquakes, including 2015?'
      ]
    },
    {
      id: 'parcel', group: 'hazard', title: 'Parcel shape & size', icon: '⬡', tone: 'parcel',
      summary: 'Calculated from the outline you provide',
      checks: 'The size and shape of the outline you supplied, and whether it matches the area you stated.',
      uncertainty: 'Figures are only as accurate as the outline coordinates. A sketched or approximate outline can differ substantially from the registered parcel.',
      questions: [
        'Does the outline match the cadastral map (naksa) and the area on the ownership certificate (lalpurja)?',
        'Are boundary markers in place on the ground, and do neighbours agree with them?',
        'Is there legal road access, and what width is recorded on the cadastral map?'
      ]
    },
    {
      id: 'power', group: 'hazard', title: 'Transmission lines & substations', icon: '⚡', tone: 'history',
      summary: 'Nearest high-voltage line, its right-of-way, and substations',
      checks: 'Whether the site lies in the right-of-way of a mapped transmission line, how far the nearest lines and substations are, and their voltage.',
      uncertainty: 'Lines come from OpenStreetMap, so position and voltage are approximate and some lines are missing. Right-of-way widths used here are provisional; the Nepal Electricity Authority sets the real ones by voltage.',
      questions: [
        'Do any power lines cross or run beside the plot? Ask the Nepal Electricity Authority for the right-of-way at that voltage.',
        'Are poles or towers planned on or near the plot?',
        'Is a grid connection of the capacity you need available nearby?'
      ]
    },
    {
      id: 'future', group: 'hazard', title: 'Planned projects nearby', icon: '⚒', tone: 'history',
      summary: 'Roads, railways, lines, airports and sites under construction or proposed',
      checks: 'Planned or under-construction roads, railways, power lines, airport works and building sites mapped in OpenStreetMap, plus a small register of major national projects, and whether the site is on or near them.',
      uncertainty: 'Only projects a mapper has drawn, or that are in the short register, appear. Most plans are not mapped, alignments change, and proposed projects are often delayed or dropped. Treat a hit as a prompt to ask, and a miss as no assurance.',
      questions: [
        'Ask the municipality and the relevant department (roads, railways, energy) whether any alignment, expansion or acquisition is planned near the plot.',
        'Is the plot inside a notified road or project corridor, or a planned land-pooling area?',
        'Could a new road, line or industry nearby change access, noise, values or the character of the area?'
      ]
    },
    {
      id: 'roads', group: 'access', title: 'Road access', icon: '═', tone: 'parcel',
      summary: 'Nearest mapped road and its class',
      checks: 'The nearest mapped road a vehicle can use, its class and surface as mapped, and the nearest larger road.',
      uncertainty: 'OpenStreetMap is mapped by volunteers and coverage in Nepal varies. A mapped road nearby does not confirm legal access, width, or year-round passability.',
      questions: [
        'Is road access to the plot legally recorded on the cadastral map, and what width is recorded?',
        'Is the road passable all year, including during the monsoon?',
        'Is the road wide enough for construction vehicles, ambulances and fire engines?'
      ]
    },
    {
      id: 'health', group: 'access', title: 'Health facilities', icon: '✚', tone: 'history',
      summary: 'Hospitals, health posts and pharmacies',
      checks: 'The nearest mapped hospital, health post or clinic, and pharmacy.',
      uncertainty: 'Facilities may be missing from the map, closed, or tagged differently. Distances are straight-line from the site point, not travel distance or time.',
      questions: [
        'How long does it take to reach the nearest hospital by road, in the monsoon as well as the dry season?',
        'What services does the nearest health facility offer (emergency care, birthing, 24-hour service)?'
      ]
    },
    {
      id: 'education', group: 'access', title: 'Schools & colleges', icon: '✎', tone: 'soil',
      summary: 'Nearest mapped schools and colleges',
      checks: 'The nearest mapped school and college or university.',
      uncertainty: 'School locations in OpenStreetMap may be incomplete or outdated. Straight-line distance does not reflect walking routes, river crossings or road safety.',
      questions: [
        'Which schools serve this ward, and can children walk there safely?',
        'Are school buildings in the area used as shelters during emergencies?'
      ]
    },
    {
      id: 'emergency', group: 'access', title: 'Emergency services', icon: '⚑', tone: 'water',
      summary: 'Police, fire station and assembly points',
      checks: 'The nearest mapped police station, fire station and designated emergency assembly point.',
      uncertainty: 'Few assembly points are mapped in OpenStreetMap. Emergency response depends on road access and resources, not distance alone.',
      questions: [
        'Where is the designated open space or evacuation point for this ward?',
        'Could a fire engine reach the plot along the access road?'
      ]
    },
    {
      id: 'openspace', group: 'access', title: 'Open space nearby', icon: '▢', tone: 'parcel',
      summary: 'Parks, grounds and assembly areas, with size',
      checks: 'Mapped open areas near the site (parks, playgrounds, sports grounds, school grounds, grass and meadows), their size and distance, as possible places to gather or shelter after an earthquake or other emergency.',
      uncertainty: 'Only areas drawn as shapes in OpenStreetMap are included, so many open areas are missing. Mapped areas may be private, built over, fenced or unsuitable. Designated evacuation sites must be confirmed with the ward office.',
      questions: [
        'Which open space is designated for this ward, and is it still open and accessible?',
        'Is there a safe walking route to it that avoids narrow lanes and tall buildings?',
        'Could the open space hold the number of people living nearby?'
      ]
    },
    {
      id: 'everyday', group: 'access', title: 'Everyday services', icon: '◫', tone: 'parcel',
      summary: 'Markets, banks and public transport',
      checks: 'The nearest mapped market or supermarket, bank or ATM, and bus stop.',
      uncertainty: 'Small shops, local markets and informal bus stops are often unmapped. Treat absence on the map with caution.',
      questions: [
        'Where do residents buy daily goods, and how far is the nearest regular public transport?',
        'Are water supply, electricity and mobile coverage reliable here?'
      ]
    }
  ];

  const USES = [
    { id: 'residential', label: 'Residential development' },
    { id: 'commercial', label: 'Commercial development' },
    { id: 'agriculture', label: 'Agriculture' },
    { id: 'industrial', label: 'Industrial use' },
    { id: 'general', label: 'General land assessment' }
  ];

  const FOLLOW_UPS = {
    documents: {
      title: 'Ownership, boundary and access',
      items: [
        'Verify ownership on the lalpurja (land ownership certificate) at the Land Revenue Office (Malpot), including any mortgage, dispute or restriction.',
        'Get the cadastral map (naksa) and plot (kitta) number from the Survey Office (Napi), and confirm they match the land on the ground.',
        'Confirm legal road access and the recorded road width.'
      ]
    },
    municipality: {
      title: 'Ask the municipality or ward office',
      items: [
        'Are there official hazard maps, land-use zones or building restrictions that cover this plot?',
        'Have floods, landslides or other events been recorded near this location?'
      ]
    },
    siteVisit: {
      title: 'Check during a site visit',
      items: [
        'Walk the boundary with the owner and, if possible, a surveyor.',
        'Look at drainage paths, retaining walls, slopes above and below the plot, and any signs of ground movement.',
        'If you can, visit during or soon after heavy rain.'
      ]
    },
    professional: {
      title: 'Professional input before committing',
      items: [
        'Commission a boundary survey if the boundary or area is uncertain.',
        'For construction, get geotechnical and structural engineering advice specific to your project.'
      ]
    }
  };

  const USE_FOLLOW_UPS = {
    residential: [
      'Check the municipal building bylaws for this ward: setbacks, minimum road width, floor area ratio and ground coverage.',
      'Confirm the building permit process and whether a soil test is required for the building you plan.',
      'Ask about water supply, sewer connection and electricity.'
    ],
    commercial: [
      'Confirm the land-use zone allows commercial use at this location.',
      'Check access road width, parking and fire-access requirements.',
      'Ask about utility capacity for the planned scale.'
    ],
    agriculture: [
      'Confirm irrigation sources and seasonal water availability.',
      'Check whether the land is classified as agricultural land under local land-use rules, and what restrictions follow.',
      'Ask neighbours about waterlogging, drought or crop losses in past seasons.'
    ],
    industrial: [
      'Confirm the land-use zone allows industrial use and which environmental approvals apply.',
      'Check heavy-vehicle access, road and bridge load limits, and distance to settlements.',
      'Ask about power supply capacity and wastewater discharge rules.'
    ],
    general: [
      'Decide the intended use before relying on this screening. The relevant checks differ by use.',
      'Ask the municipality which uses the land-use zone allows.'
    ]
  };

  TS.categories = {
    list: () => CATEGORIES.map(c => ({ ...c, questions: c.questions.slice() })),
    groups: () => GROUPS.slice(),
    get: id => CATEGORIES.find(c => c.id === id),
    uses: () => USES.slice(),
    useLabel: id => (USES.find(u => u.id === id) || {}).label || '',
    followUps: () => JSON.parse(JSON.stringify(FOLLOW_UPS)),
    useFollowUps: id => (USE_FOLLOW_UPS[id] || []).slice()
  };
})(window.TerraScope = window.TerraScope || {});
