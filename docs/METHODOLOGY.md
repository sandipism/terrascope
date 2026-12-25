# TerraScope 2.0 — suitability scoring methodology

**Status:** provisional (model `2.3-draft`). This is a preliminary screening method using public
data. It is **not** engineering certification, a site investigation, a legal opinion or regulatory
approval. All weights, curves and caps live in [`js/suitability/model.js`](../js/suitability/model.js);
the calculation is in [`js/suitability/engine.js`](../js/suitability/engine.js).

## 1. Structure

`indicator (0–100) → factor (weighted mean of indicators) → use score (weighted mean of factors) → constraint caps`

Four uses are scored independently: residential, commercial, industrial, agricultural.
Classes: 80–100 highly suitable · 60–79 suitable · 40–59 moderately suitable · 20–39 low · 0–19 very low.

## 2. Factor weights (as provided, kept)

| Factor | Residential | Commercial | Industrial | Agricultural |
|---|---:|---:|---:|---:|
| Hazard safety | 35 | 30 | 35 | 25 |
| Accessibility | 25 | 35 | 30 | 10 |
| Amenities | 20 | 20 | 10 | 5 |
| Terrain & land use | 15 | 10 | 20 | 20 |
| Soil & water | 5 | 5 | 5 | 40 |

**Adjustments after reviewing the available data**
- *Climate* (agriculture) has no dedicated weight and no climate dataset is connected, so an elevation-zone
  proxy (Nepal's agro-ecological belts) is scored **inside "terrain & land use"** (30% of that factor).
- *Industrial* (added in 2.1, provisional): heavy plant and stored materials raise the consequence of a
  hazard, so hazard safety carries 35% and a tighter margin; freight needs main-road access; large level
  platforms make terrain count more than everyday amenities. Weights need review by the method owner.
- *Hazard safety* is not a plain average: ½ × worst hazard + ½ × mean, so one severe hazard dominates.
- Weights were otherwise kept; with the current data coverage, hazard indicators carry the most uncertainty,
  which is reflected in confidence rather than by changing weights.

## 3. Indicators and thresholds

All curves are piecewise-linear between the listed points (see `model.js`).

| Factor | Indicator | Data | Scoring |
|---|---|---|---|
| Hazard | Landslide susceptibility | Rainfall: Durham University 2024 (~60 m), METEOR 2020 where Durham has no data; earthquake: METEOR 2020 (~90 m) | Worse of the two classes: very low 100 · low 80 · medium 55 · high 25 · very high 5; capped at (nearby class score + 30) if a higher class lies within 500 m (on the Durham map: covers at least 3% of that area); −10 if BIPAD records precisely-located landslides within 1 km. If the map is unavailable: slope proxy (90th-percentile slope; quality 0.35). |
| Hazard | Flood exposure | OSM rivers/streams + 30 m elevation; METEOR 1-in-100-year river flood depth (~90 m) | The **worse** of two estimates. (a) River and stream are scored separately and the worse counts; each takes the safer of height above the channel (0 m→5, 2→20, 5→50, 10→75, 20→95) and distance (0→5, 50→30, 150→60, 300→80, 600 m→95); −10 if lower than surroundings. (b) Flood map: under 0.5 m 35 · 0.5–1 m 20 · 1–2 m 10 · over 2 m or permanent water 5 · dry but within 120 m of mapped flooding 55. "Dry" never raises the score. −10 if precise flood/inundation records within 1 km. |
| Access | Road, main road, public transport | OSM | Distance decay (road: 50 m→100, 250 m→72, 1 km→35, 3 km→5). Residential 0.6/0.25/0.15; commercial 0.4/0.4/0.2; industrial 0.3/0.6/0.1; agriculture road 0.6 + main road 0.4. |
| Amenities | School, hospital, clinic, market, pharmacy, bank, fire station; activity centre | OSM | Distance decay per facility; commercial uses an activity-centre count (schools, banks, markets, clinics, pharmacies within 2 km); industrial uses fire station 0.45 (≤3 km → 100, 15 km → 40), hospital 0.35, market 0.2. |
| Terrain | Slope | Terrain Tiles (~30 m) | Effective slope = 0.6 × median + 0.4 × 90th pct. Residential optimum ≤8°, 30°→25; commercial ≤5°, 25°→20; industrial ≤3°, 10°→55, 15°→30; agriculture ≤3°, 15°→70, 35°→20 (terracing possible). |
| Terrain | Land use | OSM land use at the point; else NARC cropland / SoilGrids built-up mask | Compatibility tables per use (e.g. farmland: agriculture 100, residential 70; industrial land: industrial 100; residential land: industrial 30). |
| Terrain | Climate (agriculture) | Elevation | ≤1,000 m 100 · 2,000 m 85 · 2,800 m 60 · 3,500 m 30 · 4,200 m 8. |
| Soil & water | Agriculture: pH, texture, organic carbon, stoniness, irrigation water | NARC (cropland) preferred, else SoilGrids 250 m; OSM canals/rivers | pH: 6.0–7.5 → 100, 5.5 → 70, 5.0 → 45, 8.0 → 75, 8.5 → 45 (general field-crop range; crop-specific ranges differ — e.g. tea prefers acidic soils). Texture: loam 100 … sand 25. Organic C: 20 g/kg → 95. Gravel 15–30 cm: 35% → 65. Water: ≤300 m → 100, 1.5 km → 50. |
| Soil & water | Residential/commercial/industrial: subsoil clay | SoilGrids 60–100 cm | Shrink–swell proxy: ≤25% clay 85, 45% → 45, 60% → 25; −20 for organic-rich soil. |

**Irrigation vs flood:** proximity to water is *beneficial* only in the agricultural water indicator
(distance only). Flood exposure uses height above the channel, so a field 300 m from a canal and 10 m
above the river scores well for both, while a riverbank 1 m above the river is penalised for flooding.

**Double-counting avoided:** slope feeds the terrain factor; it only feeds hazard when the landslide map is
unavailable (flagged as a proxy with low quality). BIPAD incident records act as small modifiers, not a
separate factor, because they partly reflect the same hazards the maps describe.

## 4. Constraints (caps)

Good access or amenities cannot offset hazards or legal restrictions:

| Condition | Residential | Commercial | Industrial | Agricultural |
|---|---:|---:|---:|---:|
| Always: score ≤ hazard safety + margin | +20 | +20 | +15 | +30 |
| No hazard data at all | 59 | 59 | 59 | 59 |
| Landslide or flood hazard not assessed | 79 | 79 | 79 | 79 |
| Inside the modelled 1-in-100-year river flood, under 1 m deep | 59 | 59 | 59 | — |
| Inside the modelled 1-in-100-year river flood, 1 m or deeper, or permanent water | 30 | 30 | 25 | 60 |
| Very high landslide susceptibility at the site | 15 | 15 | 10 | 30 |
| Site at a mapped river/stream channel (< 2 m above) | 10 | 10 | 10 | 10 |
| Inside a mapped protected area / national park | 10 | 10 | 5 | 25 |
| Inside a transmission-line right-of-way (provisional widths, `method.power`) | 30 | 30 | 40 | 70 |
| On the footprint of a planned or under-construction project (OSM) | 35 | 35 | 35 | 50 |
| Typical slope > 35° | 15 | 15 | 10 | 25 |
| Water body / glacier | 5 | 5 | 5 | 5 |
| Existing built-up land use (OSM, or SoilGrids built-up mask) | — | — | — | 35 |
| Mapped residential area (OSM land use) | — | — | 45 | — |

## 5. Missing data and confidence

- A factor without data is excluded and its weight redistributed; **its absence lowers confidence**.
- "Nothing mapped" in OpenStreetMap is scored at the search radius with reduced quality, never as ideal. Main roads are
  searched to 10 km for this reason; if that wider search fails, the indicator is left out as unknown.
- Missing flood data, and a landslide score estimated from slope because the map is down, are both shown as warnings.
- Confidence = Σ(factor weight × coverage × source quality) / Σ weights. High ≥ 70, Medium 45–69, Low < 45.
- Source quality: landslide maps 0.7, slope proxy 0.35, flood proxy 0.5, flood map 0.6, OSM 0.75 (absent 0.5), slope 0.6,
  OSM land use 0.6, derived land use 0.4, climate proxy 0.4, NARC 0.7, SoilGrids 0.45 (0.3 if nearest cell).

## 6. Data sources and resolution

| Data | Source | Resolution / notes | Licence |
|---|---|---|---|
| Elevation, slope | AWS Terrain Tiles (SRTM for Nepal) | ~30 m | Open (attribution) |
| Landslide susceptibility, rainfall | [Kincey et al. 2024](https://doi.org/10.5281/zenodo.8307964), Durham University and partners; classed tiles kept in `data/landslide` (class limits set by TerraScope, see its README) | 30 m model, stored at ~60 m | CC BY 4.0 |
| Landslide susceptibility, earthquake (and rainfall gaps) | METEOR project, British Geological Survey, 2020 ([rainfall](https://doi.org/10.5281/zenodo.18891753), [earthquake](https://doi.org/10.5281/zenodo.18892781)); classed tiles kept in `data/landslide` | 90 m regional model | ODbL |
| River flood depth, 1-in-100-year | METEOR project (Fathom), 2019; tiles prepared by [Khola](https://github.com/bisheshkhanal036-afk/khola), kept in `data/flood` | ~90 m regional model | ODbL |
| Roads, waterways, facilities, land use, protected areas | OpenStreetMap via Overpass | Volunteer-mapped; completeness varies | ODbL |
| Disaster records | BIPAD portal (Govt. of Nepal) | Points; many at ward/municipality centres | Public portal |
| Soil properties | ISRIC SoilGrids 2.0 | 250 m model; built-up masked | CC-BY 4.0 |
| Soil fertility | NARC soil API | Cropland only | © NARC |

## 7. Limitations and outstanding scientific work

1. **Flood map is a coarse regional model.** METEOR (~90 m) covers river floods only. It and the river proxy both miss
   flash floods, debris flows, GLOFs and urban drainage flooding, and flood defences may not be represented.
   The scores and caps given to its depth classes are provisional.
2. **Landslide maps separate slides only moderately** (0.69 for Durham and 0.65 for METEOR earthquake, where 0.5 is
   chance, against landslides mapped in Far-Western Nepal; see `data/landslide/README.md`). Class limits are TerraScope's.
3. **Seismic hazard is not differentiated**; all of Nepal is high-seismic (NBC 105 applies everywhere).
4. **Climate** is an elevation proxy; rainfall, temperature and growing-season data are not used.
5. **Legal restrictions** are limited to protected areas mapped in OpenStreetMap; zoning, setbacks, river
   right-of-way, forest land and title are not checked.
6. **Groundwater / water supply** for households is not assessed.
7. Weights and thresholds are **expert-judgement defaults**; they have not been calibrated against observed
   outcomes and should be reviewed (and versioned) by the method owner.
8. Crop-specific suitability (e.g. rice vs tea) is not modelled; agricultural scores describe general field crops.


## Transmission lines and future projects (2.4)

- **Lines:** OSM `power=line|minor_line|cable`, substations and plants. Only `power=line` (not underground) gets a
  right-of-way test. Half-widths by voltage: 400 kV 23 m, 220 kV 15 m, 132 kV and 66 kV 9 m, 33 kV 6 m, 11 kV 3 m; lines with no voltage use 9 m.
  These are provisional placeholders, not NEA figures. A caution is raised within 100 m of a 66 kV+ line.
- **Projects:** OSM `highway|railway|power|aeroway = construction|proposed` and `landuse=construction`. A site within 30 m of a road,
  40 m of a railway, 25 m of a line, 300 m of airport works, or inside a building site is "on the footprint".
  Proposed items may never be built. `data/projects.json` entries only warn (they never cap the score): their area of influence is broad and approximate.
- **Substations (scored):** an "Access" indicator. Industry: 100 within 2 km, 75 at 5 km, 40 at 10 km, 30 if none is mapped within 10 km (weight 0.5 of the access factor).
  Housing: reduced within ~600 m of a 33 kV+ substation (35 within 100 m, 70 at 300 m, none from 600 m; weight 0.4). It is a penalty only: it is left out when it would not lower the factor, plus a cap of 75 within 100 m. Nothing is deducted when no substation is mapped.
- Not scored: any positive effect of a new road on access.
- Limits: OSM has few mapped plans; absence of a hit is not evidence that nothing is planned.
