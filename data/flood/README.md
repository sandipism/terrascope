# METEOR flood depth tiles (1-in-100-year river flood)

512 px Web Mercator tiles, zoom 4–10, `<z>/<x>/<y>.png`, palette index = class:
0 dry or outside the model · 1 under 0.5 m · 2 0.5–1 m · 3 1–2 m · 4 over 2 m · 5 permanent water.
Source grid about 90 m. Read by `js/data/sources/floodmap.js` and shown as a map overlay.

- **Data:** METEOR Project Consortium, Nepal flood hazard maps (published 2019-03-06), produced with the Fathom
  global flood hazard framework (Sampson et al. 2015, doi:10.1002/2015WR016954).
  Licence: **ODbL 1.0**; these tiles are offered under the same licence. https://maps.meteor-project.org/map/flood-npl/
- **Tiles prepared by:** Khola (Khanal, Roka & Thapa, 2026, doi:10.5281/zenodo.25592973),
  https://github.com/bisheshkhanal036-afk/khola, copied unchanged from `browser-data/nepal/meteor`.
