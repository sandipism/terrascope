# Data tools

## WRRDC landslide susceptibility → hosted tiles

The WRRDC map (Pradhan, Ghimire & Bishwas, 2025) lives in Google Earth Engine, which a public
website can't read directly. To use it in TerraScope:

1. **Get the data and permission.** Either run `export_wrradc_susceptibility.js` in the Earth
   Engine Code Editor (only works if the asset is shared with your account), or ask WRRDC for the
   GeoTIFF. Confirm you may republish it on your site and how they want it credited.
2. **Make tiles:**
   ```
   pip install rasterio numpy pillow
   python make_class_tiles.py All_Nepal_Susceptibility.tif ../data/landslide-wrradc --zoom 12
   ```
   Zoom 12 is about 34 m per pixel in Nepal. Use 11 if the source is coarser, or to save space.
3. **Switch it on:** in `js/data/method.js`, set `tiles: './data/landslide-wrradc/{z}/{x}/{y}.png'`
   and `maxZoom: 12` for the `wrradc` map. Fill in `resolution` and `licence` and, if WRRDC names its
   classes (for example "Very low" to "Very high"), replace the `Class 1–5` labels.

The tiles are both shown on the map and read by the browser: each class has an exact colour, which
TerraScope maps back to the class.

Note: the tiles must be served from a web server (your website, or `python -m http.server` for
testing), not opened as local files.
