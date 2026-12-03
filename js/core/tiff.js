/* TerraScope · minimal GeoTIFF reader for small single-band rasters (e.g. SoilGrids WCS windows).
   Supports strips or tiles, no compression or Deflate (via the browser's DecompressionStream),
   horizontal predictor, and 8/16/32-bit integer or 32-bit float samples. No dependencies. */
(function (TS) {
  'use strict';
  const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8 };

  async function inflate(bytes) {
    const ds = new DecompressionStream('deflate');
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function read(buffer) {
    const dv = new DataView(buffer);
    const le = dv.getUint16(0) === 0x4949;
    if (dv.getUint16(2, le) !== 42) throw new Error('Not a TIFF file (or BigTIFF, which is not supported).');
    const ifd = dv.getUint32(4, le);
    const n = dv.getUint16(ifd, le);
    const tags = {};
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      const tag = dv.getUint16(e, le), type = dv.getUint16(e + 2, le), count = dv.getUint32(e + 4, le);
      const size = (TYPE_SIZE[type] || 1) * count;
      const off = size <= 4 ? e + 8 : dv.getUint32(e + 8, le);
      const vals = [];
      for (let j = 0; j < count && j < 100000; j++) {
        const p = off + j * (TYPE_SIZE[type] || 1);
        vals.push(type === 3 ? dv.getUint16(p, le) : type === 4 ? dv.getUint32(p, le) : type === 8 ? dv.getInt16(p, le)
          : type === 9 ? dv.getInt32(p, le) : type === 11 ? dv.getFloat32(p, le) : type === 12 ? dv.getFloat64(p, le) : dv.getUint8(p));
      }
      tags[tag] = type === 2 ? String.fromCharCode(...vals).replace(/\0+$/, '') : vals;
    }
    const W = tags[256][0], H = tags[257][0];
    const bits = (tags[258] || [8])[0], fmt = (tags[339] || [1])[0], comp = (tags[259] || [1])[0], pred = (tags[317] || [1])[0];
    if ((tags[277] || [1])[0] !== 1) throw new Error('Only single-band rasters are supported.');
    if (![1, 8, 32946].includes(comp)) throw new Error(`Unsupported TIFF compression (${comp}).`);
    const bps = bits / 8;
    const tiled = !!tags[322];
    const bw = tiled ? tags[322][0] : W, bh = tiled ? tags[323][0] : (tags[278] || [H])[0];
    const offsets = tiled ? tags[324] : tags[273], counts = tiled ? tags[325] : tags[279];
    const across = Math.ceil(W / bw);
    const out = new Float64Array(W * H);

    for (let b = 0; b < offsets.length; b++) {
      let bytes = new Uint8Array(buffer, offsets[b], counts[b]);
      if (comp !== 1) bytes = await inflate(bytes);
      const bdv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const x0 = tiled ? (b % across) * bw : 0, y0 = tiled ? Math.floor(b / across) * bh : b * bh;
      const rows = Math.min(bh, H - y0);
      for (let y = 0; y < rows; y++) {
        let prev = 0;
        for (let x = 0; x < bw; x++) {
          const p = (y * bw + x) * bps;
          if (p + bps > bytes.length) break;
          let v = bits === 8 ? (fmt === 2 ? bdv.getInt8(p) : bdv.getUint8(p))
            : bits === 16 ? (fmt === 2 ? bdv.getInt16(p, le) : bdv.getUint16(p, le))
              : fmt === 3 ? bdv.getFloat32(p, le) : (fmt === 2 ? bdv.getInt32(p, le) : bdv.getUint32(p, le));
          if (pred === 2) { v += prev; prev = v; }
          const gx = x0 + x, gy = y0 + y;
          if (gx < W && gy < H) out[gy * W + gx] = v;
        }
      }
    }
    const nodata = tags[42113] ? parseFloat(tags[42113]) : null;
    return { width: W, height: H, data: out, nodata };
  }

  TS.tiff = { read };
})(window.TerraScope = window.TerraScope || {});
