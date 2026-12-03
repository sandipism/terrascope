#!/usr/bin/env python3
"""Convert a classed GeoTIFF (e.g. landslide susceptibility, classes 1-5) into coloured
web-map tiles ({z}/{x}/{y}.png) that TerraScope can display AND read in the browser.

Each class is painted in an exact colour from --colors, so the browser can map colours back
to classes. Pixels outside the given classes (nodata) are transparent. Empty tiles are skipped.

    pip install rasterio numpy pillow
    python make_class_tiles.py All_Nepal_Susceptibility.tif ../data/landslide-wrradc --zoom 12

Then set, in js/data/method.js, landslide.maps[wrradc].tiles = './data/landslide-wrradc/{z}/{x}/{y}.png'
and maxZoom to the zoom you used. Colours must match that map's `classes` list.
"""
import argparse
import math
import os

import numpy as np
from PIL import Image
import rasterio
from rasterio.warp import reproject, Resampling, transform_bounds
from rasterio.transform import from_bounds

DEFAULT_COLORS = "1:0,128,0;2:0,255,0;3:255,255,0;4:255,165,0;5:255,0,0"  # EE palette green,lime,yellow,orange,red
R = 6378137.0


def tile_bounds_merc(x, y, z):
    n = 2 ** z
    size = 2 * math.pi * R / n
    minx = -math.pi * R + x * size
    maxy = math.pi * R - y * size
    return minx, maxy - size, minx + size, maxy


def lonlat_to_tile(lon, lat, z):
    n = 2 ** z
    x = (lon + 180) / 360 * n
    y = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n
    return x, y


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("src")
    ap.add_argument("out")
    ap.add_argument("--zoom", type=int, default=12)
    ap.add_argument("--colors", default=DEFAULT_COLORS, help='class:R,G,B;... (default: %(default)s)')
    ap.add_argument("--band", type=int, default=1)
    args = ap.parse_args()

    colors = {}
    for part in args.colors.split(";"):
        k, rgb = part.split(":")
        colors[int(k)] = tuple(int(v) for v in rgb.split(","))
    lut = np.zeros((256, 4), dtype=np.uint8)
    for k, (r, g, b) in colors.items():
        lut[k] = (r, g, b, 255)

    z = args.zoom
    written = 0
    with rasterio.open(args.src) as src:
        west, south, east, north = transform_bounds(src.crs, "EPSG:4326", *src.bounds)
        x0, y0 = lonlat_to_tile(west, north, z)
        x1, y1 = lonlat_to_tile(east, south, z)
        band = src.read(args.band)
        nodata = src.nodata
        for x in range(int(x0), int(x1) + 1):
            for y in range(int(y0), int(y1) + 1):
                dst = np.zeros((256, 256), dtype=np.uint8)
                b = tile_bounds_merc(x, y, z)
                reproject(
                    source=band, destination=dst,
                    src_transform=src.transform, src_crs=src.crs, src_nodata=nodata,
                    dst_transform=from_bounds(*b, 256, 256), dst_crs="EPSG:3857", dst_nodata=0,
                    resampling=Resampling.nearest,
                )
                dst = np.where(np.isin(dst, list(colors)), dst, 0).astype(np.uint8)
                if not dst.any():
                    continue
                path = os.path.join(args.out, str(z), str(x))
                os.makedirs(path, exist_ok=True)
                Image.fromarray(lut[dst], "RGBA").save(os.path.join(path, f"{y}.png"), optimize=True)
                written += 1
    print(f"Wrote {written} tiles at zoom {z} to {args.out}")


if __name__ == "__main__":
    main()
