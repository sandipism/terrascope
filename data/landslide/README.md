# METEOR landslide susceptibility tiles

512 px Web Mercator tiles, `<map>/<z>/<x>/<y>.png`: `rain` (zoom 4–10) and `quake` (zoom 10).
Palette index = class: 0 no data · 1 very low · 2 low · 3 medium · 4 high · 5 very high.
Built by `tools/build_landslide_tiles.py`; read by `js/data/sources/landslide.js`; `rain` is also a map overlay.

- **Data:** Dashwood & Ciurean (British Geological Survey), METEOR project, 2020, 90 m grid. Licence **ODbL 1.0**; these
  tiles are offered under the same licence. Rainfall: doi:10.5281/zenodo.18891753 · earthquake: doi:10.5281/zenodo.18892781
- **Report:** OR/20/073, https://nora.nerc.ac.uk/id/eprint/534480/

## Class limits

The rasters hold a 0–1 index. The report maps five classes (figures 5 and 7) without printing their limits, so the limits
were recovered: the figures were redrawn from the rasters with trial limits and compared as average colour over about 2,475
blocks. Five starting points gave the same limits to within 0.004.

| Map | very low / low | low / medium | medium / high | high / very high |
|---|---|---|---|---|
| Rainfall | 0.344 | 0.482 | 0.640 | 0.788 |
| Earthquake | 0.312 | 0.466 | 0.605 | 0.746 |

They are close estimates, not published numbers. A site whose index is within about 0.005 of a limit could fall in either class.

## How well the maps separate landslides

Checked against 25,679 mapped landslides in Far-Western Nepal (doi:10.5281/zenodo.4290100). 0.5 is no better than chance, 1 is perfect
(area under the ROC curve): rainfall 0.56, earthquake 0.65. For comparison, the 30 m Durham University rainfall model
(Kincey et al. 2024, doi:10.5281/zenodo.8307964) scores 0.69 there. This is one region, and the test points may overlap
with inventories the models were built from. The rainfall map puts 34.5% of Nepal in "very high".
