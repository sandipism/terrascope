/* TerraScope · elevation from the open "Terrain Tiles" dataset (AWS Open Data,
   Terrarium PNG encoding). The tiles merge several public sources; for Nepal
   these are global models such as SRTM, so the true resolution is roughly
   30 m or coarser even though the tile pixels are finer. Each tile reports its
   sources in the x-amz-meta-x-imagery-sources header, which is shown in reports. */
(function (TS) {
  'use strict';

  const DEFAULT_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
  const SIZE = 256;

  function tileCoords(lat, lon, z) {
    const n = 2 ** z;
    const latRad = lat * Math.PI / 180;
    return {
      x: (lon + 180) / 360 * n,
      y: (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2 * n
    };
  }

  async function decode(blob) {
    const bitmap = await createImageBitmap(blob);
    let ctx;
    if (typeof OffscreenCanvas !== 'undefined') ctx = new OffscreenCanvas(SIZE, SIZE).getContext('2d');
    else { const c = document.createElement('canvas'); c.width = c.height = SIZE; ctx = c.getContext('2d'); }
    ctx.drawImage(bitmap, 0, 0);
    const px = ctx.getImageData(0, 0, SIZE, SIZE).data;
    const out = new Float32Array(SIZE * SIZE);
    for (let i = 0; i < out.length; i++) out[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
    return out;
  }

  /**
   * Loads every tile covering a circle of radiusM around [lat, lon] and returns
   * a sampler: elevationAt(lat, lon) with bilinear interpolation.
   */
  async function loadDem(lat, lon, radiusM, { zoom = 14, url = DEFAULT_URL, timeoutMs = 20000 } = {}) {
    const corners = [
      TS.geo.fromLocal([lat, lon], -radiusM, radiusM),
      TS.geo.fromLocal([lat, lon], radiusM, -radiusM)
    ];
    const a = tileCoords(corners[0][0], corners[0][1], zoom);
    const b = tileCoords(corners[1][0], corners[1][1], zoom);
    const x0 = Math.floor(Math.min(a.x, b.x) - 0.01), x1 = Math.floor(Math.max(a.x, b.x) + 0.01);
    const y0 = Math.floor(Math.min(a.y, b.y) - 0.01), y1 = Math.floor(Math.max(a.y, b.y) + 0.01);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 16) throw new Error('The elevation area requested is too large.');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const tiles = new Map();
    const sources = new Set();
    try {
      const jobs = [];
      for (let x = x0; x <= x1; x++) {
        for (let y = y0; y <= y1; y++) {
          const src = url.replace('{z}', zoom).replace('{x}', x).replace('{y}', y);
          jobs.push(fetch(src, { signal: controller.signal }).then(async res => {
            if (!res.ok) throw new Error(`Elevation tile request failed (${res.status}).`);
            const meta = res.headers.get('x-amz-meta-x-imagery-sources');
            if (meta) meta.split(',').map(s => s.trim()).filter(Boolean).forEach(s => sources.add(s));
            tiles.set(`${x}/${y}`, await decode(await res.blob()));
          }));
        }
      }
      await Promise.all(jobs);
    } catch (err) {
      if (err.name === 'AbortError') throw new Error('Elevation data took too long to load.');
      if (err instanceof TypeError) throw new Error('Elevation data could not be reached. Check your internet connection.');
      throw err;
    } finally {
      clearTimeout(timer);
    }

    function pixel(gx, gy) {
      const tx = Math.floor(gx / SIZE), ty = Math.floor(gy / SIZE);
      const tile = tiles.get(`${tx}/${ty}`);
      if (!tile) return NaN;
      return tile[(gy - ty * SIZE) * SIZE + (gx - tx * SIZE)];
    }

    function elevationAt(la, lo) {
      const t = tileCoords(la, lo, zoom);
      const gx = t.x * SIZE - 0.5, gy = t.y * SIZE - 0.5;
      const ix = Math.floor(gx), iy = Math.floor(gy);
      const fx = gx - ix, fy = gy - iy;
      const v00 = pixel(ix, iy), v10 = pixel(ix + 1, iy), v01 = pixel(ix, iy + 1), v11 = pixel(ix + 1, iy + 1);
      return v00 * (1 - fx) * (1 - fy) + v10 * fx * (1 - fy) + v01 * (1 - fx) * fy + v11 * fx * fy;
    }

    const pixelM = 40075016.686 * Math.cos(lat * Math.PI / 180) / (2 ** zoom * SIZE);
    return { elevationAt, sources: [...sources], zoom, pixelM, url, tileCount: tiles.size };
  }

  TS.sources = TS.sources || {};
  TS.sources.terrainTiles = { DEFAULT_URL, loadDem, tileCoords };
})(window.TerraScope = window.TerraScope || {});
