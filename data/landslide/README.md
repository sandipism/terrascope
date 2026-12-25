# Landslide susceptibility tiles

512 px Web Mercator tiles, `<map>/<z>/<x>/<y>.png`. Palette index = class:
0 no data · 1 very low · 2 low · 3 medium · 4 high · 5 very high.
Built by `tools/build_landslide_tiles.py`; read by `js/data/sources/landslide.js`.

| Folder | Map | Zoom | Used for |
|---|---|---|---|
| `durham` | Rainfall-triggered, 30 m model averaged to about 60 m | 4–10 | score and map overlay |
| `rain` | Rainfall-triggered, METEOR, 90 m | 10 | score where `durham` has no data |
| `quake` | Earthquake-triggered, METEOR, 90 m | 10 | score |

- **`durham`:** Kincey, Rosser, Swirad, Robinson, Shrestha, Pujara, Basyal, Densmore et al., *National-scale
  rainfall-triggered landslide susceptibility and exposure in Nepal*, doi:10.5281/zenodo.8307964 (paper:
  doi:10.1029/2023EF004102). Licence **CC BY 4.0**. Changed here: averaged, reprojected and grouped into classes.
- **`rain`, `quake`:** Dashwood & Ciurean (British Geological Survey), METEOR project, 2020. Licence **ODbL 1.0**; these
  tiles are offered under the same licence. doi:10.5281/zenodo.18891753 (rainfall), doi:10.5281/zenodo.18892781
  (earthquake). Report OR/20/073, https://nora.nerc.ac.uk/id/eprint/534480/

## Class limits

All three rasters hold a 0–1 index. The limits below are TerraScope's, not published numbers.

| Map | very low / low | low / medium | medium / high | high / very high |
|---|---|---|---|---|
| `durham` | 0.15 | 0.22 | 0.30 | 0.40 |
| `rain` | 0.344 | 0.482 | 0.640 | 0.788 |
| `quake` | 0.312 | 0.466 | 0.605 | 0.746 |

**`durham`:** set from how often landslides were mapped at each index value in Far-Western Nepal (25,679 landslides,
doi:10.5281/zenodo.4290100). Landslides per area relative to the average there, very low to very high:
0.2 · 0.5 · 0.9 · 1.8 · 2.5. The rate stops rising above about 0.40.

**`rain`, `quake`:** the METEOR report maps five classes (figures 5 and 7) without printing their limits. The figures were
redrawn from the rasters with trial limits and compared as average colour over about 2,475 blocks. Five starting points
gave the same limits to within 0.004. A site within about 0.005 of a limit could fall in either class.

## How well the maps separate landslides

Area under the ROC curve against the same landslides (0.5 is chance, 1 is perfect): `durham` 0.69, `quake` 0.65, `rain` 0.56.
This is one region, the `durham` classes were set on the same landslides, and the METEOR models may have used some of them.

`durham` has no data for about 17% of Nepal, mostly flat ground; METEOR rates 96% of that low or very low.
