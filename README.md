# TerraScope 2.0 — Land Suitability Explorer (Nepal)

**What is this land suitable for, and why?** A map-first, browser-only screening tool. Pick a site
(search, coordinates, map click, current location, or draw a parcel), press **Analyze site**, and get
0–100 suitability scores for residential, commercial, industrial and agricultural use with the main reasons,
hazard warnings and a confidence level. A detailed report is available as a download.

Preliminary screening from public data — not engineering certification or regulatory approval.

## Run

Static files, no build: serve the folder (or open `index.html`). Live data needs internet.
Deep link: `index.html?lat=27.64&lon=85.285`.

## Structure

```
index.html                    App page (bump ?v= and TERRASCOPE_VERSION on each release)
css/terrascope.css            Map-first UI (scoped under .ts)
js/ui/app.js                  Map, search, location, parcel drawing, analysis flow
js/ui/dashboard.js            Suitability dashboard
js/ui/report-doc.js           Downloadable HTML report
js/ui/map-config.js           Basemaps (Esri satellite, OSM streets, Esri topo) and overlays
js/suitability/model.js       Weights, curves, thresholds, caps (edit to change the method)
js/suitability/engine.js      Scoring engine
js/data/public-provider.js    Runs all data sources, builds the site profile
js/data/sources/*             Terrain Tiles, OpenStreetMap/Overpass, METEOR, BIPAD, NARC, SoilGrids
js/data/analysis/*            Slope/terrain statistics, distances
data/flood/                   River flood depth tiles (METEOR, ODbL; see its README)
data/landslide/               Landslide susceptibility tiles (Durham, CC BY 4.0; METEOR, ODbL; see its README)
tests/                        Automated tests (npm install, then npm test)
js/data/method.js             Data-source settings (radii, relays, layers)
docs/METHODOLOGY.md           Scoring method, thresholds, sources, limitations
```

## Data services

OpenStreetMap (Overpass, with fallback across public servers; Nominatim for search), AWS Terrain Tiles,
NARC soil (via the Cloudflare relay on the `data-tools` branch, which
only answers sandip-acharya.com.np and local files), BIPAD incident API, ISRIC SoilGrids (WCS).
Basemaps: Esri World Imagery (satellite), OpenStreetMap, Esri World Topo. Google imagery is only
possible through Google's official Map Tiles API with your own key (`googleMapsKey` in `map-config.js`).

## Changes in 2.5

Scores change in this version; compare reports only within one version.

- **River flood map:** METEOR's modelled 1-in-100-year flood depth, prepared by the
  [Khola](https://github.com/bisheshkhanal036-afk/khola) project and stored here in `data/flood`. It is scored,
  warned about and available as a map overlay. Building uses are capped inside the mapped flood area.
- **Flood:** the worse of river and stream counts; missing flood data is warned about and capped.
- **Main roads** are searched to 10 km. Before, "none within 500 m" scored 95/100.
- **Substations** can only lower housing scores, never raise them.
- **Panel and report** always show the site that was analysed, and a parcel is dropped when the site leaves it.
- **Data loading:** files jsDelivr refuses (the data is over its 50 MB package limit) are read from GitHub instead, and
  roads and rivers survive a facilities failure, and the reverse.
- **Landslide maps** are kept in `data/landslide`, because METEOR's own map server was down. Rainfall-triggered
  susceptibility now comes from Durham University (Kincey et al. 2024), with METEOR where it has no data;
  earthquake-triggered susceptibility stays METEOR. If they cannot be read, a warning says that the score is a rough
  estimate from slope.
- The flood and landslide maps need the app to be served over http(s); opened as a local file they are reported as unavailable.

### 2.5.1

- A link with unusable coordinates shows a message instead of crashing; reversed ones are put right.
- A named project mapped in several pieces is listed once, at its nearest piece.
- Opened sections and the scroll position are kept when switching between uses.
- A parcel whose lines cross cannot be finished.

## Tests

```bash
npm install && npx playwright install chromium
npm test
```

`npm run test:unit` runs the scoring and data tests without a browser.

## Changes in 2.4

- **Transmission lines and substations** (OpenStreetMap `power=*`): a map overlay, distance and voltage of the
  nearest line, and a right-of-way check. A site inside the assumed corridor gets a critical warning and a
  score cap (see `suitabilityModel.constraints.powerCorridor`). Corridor widths in `method.power` are
  **provisional**: confirm them with the Nepal Electricity Authority.
- **Future projects**: planned and under-construction roads, railways, power lines, airport works and building
  sites (OSM `construction` / `proposed` tags) as an overlay, listed in the analysis with distance, and a warning
  or cap when the site is on a footprint. `data/projects.json` is a small hand-kept register of major national
  projects (approximate locations, with source and check date); extend it with verified entries.
- **Substations** raise industrial scores and lower residential scores very close to a 33 kV+ substation (see `docs/METHODOLOGY.md`).
- Both read new static tiles (`pw/`, `fp/`) when the `osm-data` branch has been rebuilt with this version, and
  fall back to Overpass until then. Run the **Build OpenStreetMap data** workflow once after merging.

## Changes in 2.1

- **Industrial use** is scored alongside residential, commercial and agricultural (provisional weights;
  see `docs/METHODOLOGY.md`).
- **Faster analysis.** OpenStreetMap queries run in parallel and try the next public server after 5 s
  instead of waiting up to 35 s per server; each query has a 40 s budget. BIPAD stops paging older
  records after 12 s (hard limit 25 s) and keeps what has arrived. Other sources time out at 20–25 s.
  Repeat analyses of the same site reuse cached answers.

## Changes in 2.0

- Map-first interface; the long report is now an optional download.
- Multi-criteria suitability scores with constraints and confidence (see `docs/METHODOLOGY.md`).
- Added land use and protected areas (OpenStreetMap areas).
- **Removed the WRRDC landslide map** (Earth Engine data could not be loaded). Landslide susceptibility
  now relies on METEOR (2020, ~90 m) only; this limitation is stated in the app and report.

## Fast OpenStreetMap data (no Overpass)

The public Overpass servers are shared and slow at peak times. TerraScope can instead read a
pre-built copy of Nepal's OpenStreetMap data (roads, waterways, open spaces, facilities) as static
files: one `facilities.json` plus small map tiles in `t/`. If the files are published it uses them
(no Overpass calls at all: roads, water, open space, facilities, land use and protected areas), so
results come back in about a second); if not, it falls back to Overpass automatically. Land use and
protected areas come from polygons clipped to the same tiles (`lu/`); if a published build has no
`lu/` files, only that check falls back to Overpass.

Build (needs `pip install osmium shapely`; the extract is ~200 MB from download.geofabrik.de):

```bash
curl -L -o nepal.osm.pbf https://download.geofabrik.de/asia/nepal-latest.osm.pbf
python3 tools/build_osm_data.py nepal.osm.pbf data/osm
node tools/check-osm-data.js
```

`.github/workflows/osm-data.yml` does this monthly and publishes it to the `osm-data` branch. Either
copy that branch's `data/osm` folder next to `index.html`, or set `osmData.base` in
`js/data/method.js` to a CDN URL for it, e.g. `https://cdn.jsdelivr.net/gh/<owner>/terrascope@osm-data/data/osm/`
(public repository). Keep the lists in `build_osm_data.py` in step with `method.js`; the check script enforces it.
