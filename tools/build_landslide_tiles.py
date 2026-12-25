"""Build data/landslide from the Durham University and METEOR susceptibility rasters.

Download and unzip:
  Durham      https://doi.org/10.5281/zenodo.8307964   (LandslideSusceptibility30m.tif, CC BY 4.0)
  rainfall    https://doi.org/10.5281/zenodo.18891753  (SusceptibilityRainfall.tif, ODbL)
  earthquake  https://doi.org/10.5281/zenodo.18892781  (SusceptibilityEQ.tif, ODbL)
Then: pip install rasterio pillow numpy
      python tools/build_landslide_tiles.py LandslideSusceptibility30m.tif SusceptibilityRainfall.tif SusceptibilityEQ.tif

The rasters hold a 0-1 index. data/landslide/README.md explains where the class LIMITS come from.
"""
import math
import os
import sys

import numpy as np
import rasterio
from PIL import Image
from rasterio.transform import from_bounds
from rasterio.warp import Resampling, reproject, transform_bounds

LIMITS = {'durham': [0.15, 0.22, 0.30, 0.40], 'rain': [0.344, 0.482, 0.640, 0.788], 'quake': [0.312, 0.466, 0.605, 0.746]}
ZOOMS = {'durham': range(4, 11), 'rain': range(10, 11), 'quake': range(10, 11)}  # only Durham is drawn as an overlay
COLOURS = [(0, 0, 0), (203, 203, 203), (255, 212, 58), (252, 170, 143), (188, 152, 0), (168, 112, 117)]  # as in method.js
SIZE = 512
EDGE = 20037508.342789244


def build(name, path, out):
    with rasterio.open(path) as src:
        a = src.read(1)
        a = np.where((a > 0) & (a <= 1), a, np.nan).astype('f4')
        bounds = transform_bounds(src.crs, 3857, *src.bounds)
        for z in ZOOMS[name]:
            span = 2 * EDGE / 2 ** z
            x0, x1 = (math.floor((b + EDGE) / span) for b in (bounds[0], bounds[2]))
            y0, y1 = (math.floor((EDGE - b) / span) for b in (bounds[3], bounds[1]))
            w, h = (x1 - x0 + 1) * SIZE, (y1 - y0 + 1) * SIZE
            index = np.full((h, w), np.nan, 'f4')
            t = from_bounds(x0 * span - EDGE, EDGE - (y1 + 1) * span, (x1 + 1) * span - EDGE, EDGE - y0 * span, w, h)
            # average the index where tiles are coarser than the source, then class it
            average = name == 'durham' or z < 10
            reproject(a, index, src_transform=src.transform, src_crs=src.crs, dst_transform=t, dst_crs=3857, num_threads=4,
                      src_nodata=np.nan, dst_nodata=np.nan, resampling=Resampling.average if average else Resampling.nearest)
            grid = np.where(np.isfinite(index), np.digitize(index, LIMITS[name]) + 1, 0).astype('u1')  # 0 = no data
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
        n = np.bincount(grid.ravel(), minlength=6)[1:]  # last zoom
        print(name, 'share of the mapped area by class, %:', (100 * n / n.sum()).round(1).tolist())


if __name__ == '__main__':
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'landslide')
    for name, path in zip(('durham', 'rain', 'quake'), sys.argv[1:4], strict=True):
        build(name, path, out)
