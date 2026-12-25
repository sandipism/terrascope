"""Build data/landslide from METEOR's susceptibility rasters (British Geological Survey, ODbL).

Download and unzip:
  rainfall    https://doi.org/10.5281/zenodo.18891753  (SusceptibilityRainfall.tif)
  earthquake  https://doi.org/10.5281/zenodo.18892781  (SusceptibilityEQ.tif)
Then: pip install rasterio pillow numpy
      python tools/build_landslide_tiles.py SusceptibilityRainfall.tif SusceptibilityEQ.tif

The rasters hold a 0-1 index. The report (BGS OR/20/073, figures 5 and 7) shows five classes but does not print
their limits. LIMITS were recovered by redrawing those figures from the rasters: see data/landslide/README.md.
"""
import math
import os
import sys

import numpy as np
import rasterio
from PIL import Image
from rasterio.transform import from_bounds
from rasterio.warp import Resampling, reproject, transform_bounds

LIMITS = {'rain': [0.344, 0.482, 0.640, 0.788], 'quake': [0.312, 0.466, 0.605, 0.746]}
ZOOMS = {'rain': range(4, 11), 'quake': range(10, 11)}  # only the rainfall map is drawn as an overlay
COLOURS = [(0, 0, 0), (203, 203, 203), (255, 212, 58), (252, 170, 143), (188, 152, 0), (168, 112, 117)]  # as in method.js
SIZE = 512
EDGE = 20037508.342789244


def build(name, path, out):
    with rasterio.open(path) as src:
        a = src.read(1)
        ok = (a > 0) & (a <= 1)
        classes = np.where(ok, np.digitize(a, LIMITS[name]) + 1, 0).astype('u1')  # 0 = no data
        bounds = transform_bounds(src.crs, 3857, *src.bounds)
        for z in ZOOMS[name]:
            span = 2 * EDGE / 2 ** z
            x0, x1 = (math.floor((b + EDGE) / span) for b in (bounds[0], bounds[2]))
            y0, y1 = (math.floor((EDGE - b) / span) for b in (bounds[3], bounds[1]))
            w, h = (x1 - x0 + 1) * SIZE, (y1 - y0 + 1) * SIZE
            grid = np.zeros((h, w), 'u1')
            t = from_bounds(x0 * span - EDGE, EDGE - (y1 + 1) * span, (x1 + 1) * span - EDGE, EDGE - y0 * span, w, h)
            reproject(classes, grid, src_transform=src.transform, src_crs=src.crs, dst_transform=t, dst_crs=3857,
                      src_nodata=0, dst_nodata=0, resampling=Resampling.nearest if z == 10 else Resampling.mode)
            for x in range(x0, x1 + 1):
                for y in range(y0, y1 + 1):
                    tile = grid[(y - y0) * SIZE:(y - y0 + 1) * SIZE, (x - x0) * SIZE:(x - x0 + 1) * SIZE]
                    if not tile.any():
                        continue
                    im = Image.fromarray(tile, 'P')
                    im.putpalette([c for rgb in COLOURS for c in rgb])
                    f = os.path.join(out, name, str(z), str(x), f'{y}.png')
                    os.makedirs(os.path.dirname(f), exist_ok=True)
                    im.save(f, optimize=True, transparency=0, bits=4)
        n = np.bincount(classes.ravel(), minlength=6)[1:]
        print(name, 'share of Nepal by class, %:', (100 * n / n.sum()).round(1).tolist())


if __name__ == '__main__':
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'landslide')
    build('rain', sys.argv[1], out)
    build('quake', sys.argv[2], out)
