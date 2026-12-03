# TerraScope — site screening feature

A preliminary site-screening and due-diligence aid for land in Nepal. A user enters a
location and intended use, optionally adds a parcel boundary, reviews a to-scale site plan,
and generates a structured report they can print, save as PDF, or download.

**TerraScope does not say whether land is safe, unsafe, buildable or suitable.** It organises
what to check and what to ask next. It does not replace site visits, surveys, geotechnical
investigation or professional judgement.

## Run it

Open `index.html` in a browser. Plain HTML, CSS and JavaScript: no install, no build, no server.
(Fonts load from Google Fonts; without a connection the app falls back to system fonts.)

To see the error state, open `index.html?demo&demo-error`. The first attempt fails and the retry succeeds.

## Data: what is live, what is not

TerraScope now uses **public data, fetched directly by the browser**. There is no server.

| Section | Source | Status |
|---|---|---|
| Terrain & slope | Terrain Tiles (AWS Open Data; SRTM-derived for Nepal, ~30 m) | **Live** |
| Drainage & relative position | Same elevation data: position relative to ground within 300 m | **Live** |
| Waterways & flood | OpenStreetMap waterways (distance, height above nearest channel) | **Live**; flood hazard map not connected |
| Road access | OpenStreetMap roads (nearest road, class, surface as mapped) | **Live** |
| Health facilities | OpenStreetMap: hospital, health post/clinic, pharmacy | **Live** |
| Schools & colleges | OpenStreetMap | **Live** |
| Emergency services & open space | OpenStreetMap: police, fire station, parks and grounds | **Live** |
| Everyday services | OpenStreetMap: market/supermarket, bank/ATM, bus stop | **Live** |
| Parcel shape & size | Your outline | Calculated |
| Landslide susceptibility | 1) WRRDC map (Pradhan, Ghimire & Bishwas 2025) via a hosted copy; 2) METEOR 2020 maps | **Reader ready**; WRRDC needs the data exported (see the [`data-tools` branch](https://github.com/sandipism/terrascope/tree/data-tools)); METEOR blocked by its server (see below) |
| Recorded hazard events | BIPAD portal incident API (landslide, flood, inundation, erosion, heavy rainfall, GLOF, avalanche, earthquake within 5 km) | **Live** |
| Open space nearby | OpenStreetMap areas (parks, grounds, school grounds, grass, meadow) with size; assembly points | **Live** |
| Soil context | ISRIC SoilGrids 2.0 (all Nepal, modelled 250 m: texture at 0–5 and 60–100 cm, pH, organic carbon, bulk density, gravel) + NARC soil API (cropland fertility, via the relay) | **Live** |

If one source fails (offline, rate-limited), only its sections show "Could not load"; the rest of the report still works.

Open `index.html?demo` to use the old illustrative content instead (works offline).

### Site map

The site map uses **Leaflet** (bundled in `js/vendor/leaflet`, BSD-2-Clause) with:
- **Satellite with labels** (Esri World Imagery + reference labels), the default;
- **Streets** (OpenStreetMap tiles);
- **Google satellite**, only if you add a key for Google's official Map Tiles API to `js/ui/map-config.js`.

Users can type coordinates, click **Place point** and then the map, or drag the pin. They can also trace the plot
outline on the imagery. TerraScope draws the outline, nearby roads, waterways, open areas,
facilities and BIPAD incidents on top. If Leaflet can't load, the app falls back to the schematic plan.

Google hybrid tiles are not loaded directly: Google's terms only allow its imagery through its
official APIs, so direct tile URLs would breach them. Esri's imagery terms allow free use with
attribution for many non-commercial uses; check them if the site becomes commercial.

### WRRDC landslide map

The WRRDC map is in Google Earth Engine, which public websites can't query. TerraScope reads a
hosted copy instead. The [`data-tools` branch](https://github.com/sandipism/terrascope/tree/data-tools) explains how to export it (or obtain it from WRRDC) and
convert it into tiles. Until then the report lists it as "not connected" with a link and citation.
The licence is not stated, so confirm republishing with WRRDC first.

### METEOR landslide map: known blocker

The METEOR map server sends its CORS header twice (`Access-Control-Allow-Origin: *, *`).
Browsers reject that, so a web page on another site cannot read its values or tiles, even though
the data is open (ODbL). The code is complete and will start working as soon as one of these happens:

1. **METEOR fixes the header** (one line in their web server config). Worth an email to the project.
2. **A tiny proxy** (e.g. a free Cloudflare Worker) that forwards requests and returns one header.
   Set `landslide.service` in `method.js` to the proxy URL.
3. **A static extract** of the susceptibility classes for Nepal, hosted with your site. No dependency
   on METEOR being online. Ideally made from METEOR's original data download.

How it reads the map: the raw model value comes from WMS GetFeatureInfo; the class (Very low to
Very high) comes from the publisher's own map colours, matched to their legend. No class
thresholds are invented. The grid is about 90–100 m (measured by sampling the service).

### NARC soil data and the relay

The NARC soil API (https://soil.narc.gov.np/soil/soilapidoc/) covers **cropland only** and describes
agricultural topsoil, not geotechnical conditions. Its server sends no CORS header, so browsers on
your site can't read it directly. A tiny relay fixes this, and also the METEOR map's duplicated header:

1. Create a free Cloudflare account, then a Worker, and paste in `relay/cloudflare-worker.js` from the
   [`data-tools` branch](https://github.com/sandipism/terrascope/tree/data-tools/relay).
2. Deploy it. You get a URL like `https://terrascope-relay.<you>.workers.dev`.
3. In `js/data/method.js` set `soil.relay` to `'https://terrascope-relay.<you>.workers.dev/?url='`.

The relay only forwards to an allowlist of data hosts, so it can't be used as an open proxy.
Until it's set up, the soil section explains that the relay is missing.

### BIPAD incident records

BIPAD's API has no radius filter, so the browser finds districts whose extent overlaps the search
circle, fetches their incidents (newest first, selected hazard types), and keeps those within
`incidents.radiusM`. Records whose exact coordinates are shared by many others are flagged as
approximate: in Kathmandu, 61 of 103 landslide records sat on one point. Hazard types, radius and
limits are in `method.js`.

### The method file

`js/data/method.js` holds every threshold, search radius, OSM tag definition and
interpretation label: slope bands, relative-position classes, what counts as a
motorable road or a health facility, and how far to search. Edit it to match your
method, bump `version`, and set `reviewedBy`. Both are printed on every report.

### Attribution and usage (required)

- OpenStreetMap data is © OpenStreetMap contributors, under the ODbL. The attribution in the
  footer, on the map and in every report must stay.
- OpenStreetMap queries go to public Overpass servers (`overpass-api.de`, then `maps.mail.ru`, then `overpass.private.coffee`), falling back automatically when one is busy or down. These are shared, free services with fair-use policies.
  It's fine for a personal site with modest traffic. For heavier use, run your own Overpass
  instance or a pre-extracted Nepal dataset, and set `overpassEndpoint` when creating the provider.
- Terrain Tiles are AWS Open Data; their source datasets ask for attribution, which the report includes.

## Workflow

1. **Location & use**: site name (optional), latitude, longitude, intended use, approximate area (optional).
   Paste "27.65880, 85.30760" into either coordinate box to fill both. Errors appear inline,
   with a summary that links to each field when you try to generate.
2. **Boundary (optional)**: paste coordinates, upload GeoJSON, sketch on the plan, or use a sample outline.
3. **Review**: the site plan and a readiness checklist show what's complete, missing or optional.
4. **Report**: loading progress, error with retry, then the report. It is marked out of date if inputs change.
   Export: Print / Save as PDF (prints only the report), plain text, JSON, or copy as text.
   Mount with `fileExports: false` to hide print and downloads where a sandbox blocks them.

## File structure

```
index.html                     Demo host page. Mounts the feature into <div id="terrascope">
css/terrascope.css             All styles, scoped under .ts and themeable via --ts-* variables
js/core/util.js                Escaping, downloads, dates, IDs
js/core/units.js               Nepal area units and conversions
js/core/geo.js                 Coordinate validation, boundary parsing, polygon metrics, GeoJSON
js/data/method.js              THE METHOD: thresholds, radii, OSM tag definitions, labels (edit this)
js/data/categories.js          Category definitions, groups, uncertainty notes, follow-up questions
js/data/sources/terrain-tiles.js   Loads elevation tiles and samples elevation
js/data/sources/overpass.js    Queries OpenStreetMap (roads, waterways, facilities) in two passes
js/data/analysis/terrain.js    Slope, aspect, slope classes, relative position (pure functions)
js/data/analysis/proximity.js  Straight-line distance and direction to features (pure functions)
js/data/public-provider.js     Live provider: runs sources, applies the method, builds report sections
js/data/demo-provider.js       DEMO DATA: illustrative content, used with ?demo
js/data/example-http-provider.js  Template for a future backend provider (not loaded)
js/report/report-model.js      Builds the report object (inputs + parcel geometry + provider result)
js/report/report-render.js     Report → HTML and plain text
js/ui/templates.js             Feature markup
js/ui/map-config.js            Basemaps (Esri satellite, OSM streets, optional Google via official API)
js/ui/leaflet-map-view.js      Satellite/street map with pin, place-point, sketching and overlays
js/ui/map-view.js              Schematic site plan (fallback when Leaflet is unavailable)
js/vendor/leaflet/             Leaflet 1.9.4 (bundled)
js/data/sources/landslide.js   Reads classed landslide tiles (WRRDC copy, METEOR)
js/data/sources/bipad.js       BIPAD incident records
js/ui/app.js                   Controller and public TerraScope.mount() API
```

## Releasing a new version

Browsers cache the app's files (the website sends a 4-hour cache header). When you change TerraScope,
update the version string in `index.html`: the `?v=` on every script and stylesheet, and
`window.TERRASCOPE_VERSION`. Browsers then fetch the new files. The version shows in the app footer.

## Connecting to sandip-acharya.com.np (Next.js static export on GitHub Pages)

TerraScope is plain static files, so the website only has to serve this folder and mount it.

**Recommended: git submodule under `public/`**

```bash
git submodule add https://github.com/sandipism/terrascope.git public/terrascope
```

- Next.js copies `public/` into the exported site, so the app is served at `/terrascope/index.html`.
- In `.github/workflows/deploy.yml`, set `submodules: true` on the `actions/checkout` step.
- Add a nav item and a page, e.g. `app/terrascope/page.jsx`. Either embed
  `<iframe src="/terrascope/index.html">`, which is simplest and fully isolated, or load the CSS and scripts
  and call `TerraScope.mount()` from a client component.
- To update TerraScope on the site: `git submodule update --remote public/terrascope`, then commit.

## Embedding in a website

Copy `css/` and `js/` to your site, then on any page:

```html
<link rel="stylesheet" href="/tools/terrascope/css/terrascope.css">
<div id="land-screening"></div>
<!-- same script tags, in the same order, as index.html -->
<script>
  const app = TerraScope.mount('#land-screening', {
    // provider: TerraScope.providers.demo,     // default
    // initialSite: { name, lat, lon, use: 'residential', area: '8', areaUnit: 'ropani' },
    onReport(report) { /* e.g. save report JSON to your backend */ }
  });
</script>
```

- Styles are scoped to `.ts`; CSS resets use `:where()` so they don't fight your site's styles.
- Element IDs are prefixed per instance, so more than one instance can sit on a page.
- Theme by overriding `--ts-green`, `--ts-ink`, `--ts-font` and the other variables on `.ts`.
- Printing hides everything except the report. If your host page has fixed headers, add your own print CSS for them.
- For a quick first integration you can also host the folder and embed `index.html` in an `<iframe>`.
- If you later move to a component framework, `report-model.js`, `geo.js`, `units.js` and the
  providers are framework-agnostic and can be reused as they are.

## Connecting real data later

The UI only talks to a **provider** object with a `screen(request)` method returning category
results. The full contract is documented at the top of `js/data/example-http-provider.js`.

1. Build a backend endpoint that queries verified datasets and returns, per category:
   `status`, `summary`, `evidence` (name, publisher, date, resolution, URL), `resolution`, `retrievedAt`.
2. Load `example-http-provider.js` and mount with
   `provider: TerraScope.providers.createHttpProvider({ endpoint: '/api/screening' })`.
3. Keep API credentials on the server, not in the browser.
4. Keep showing source, date, resolution and coverage for every finding. Keep estimates separate
   from verified parcel records and site investigations.

The parcel category is always calculated in the browser from the user's outline.

The map is a separate module: a Leaflet or MapLibre adapter exposing the same methods
(`setSite`, `setBoundary`, `fit`, `startSketch`, `cancelSketch`, `isSketching`, `sketchCount`)
can replace `map-view.js` without changing the app controller.

## Known limitations

- Soil and flood hazard maps are not connected yet. The METEOR landslide map is blocked by its server's CORS configuration (see above).
- OpenStreetMap completeness varies across Nepal; missing features show as "None mapped", which is not proof of absence.
- Distances are straight-line, not travel distance or time.
- Elevation is ~30 m data, so slope on small plots describes the wider hillside.
- The site plan has no basemap, so sketched outlines are approximate. Pasted or uploaded coordinates are better.
- Coordinates must be decimal degrees; degrees-minutes-seconds isn't parsed yet.
- Uploaded GeoJSON must be WGS84 (lon/lat). Other projections (e.g. MUTM) aren't converted.
- Reports aren't saved between visits; use the downloads.
- Sketching needs a pointer (mouse or touch). Keyboard users can paste or upload coordinates instead.
