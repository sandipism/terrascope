/* TerraScope · soil properties from the NARC soil API (National Soil Science Research Centre,
   Nepal Agricultural Research Council). https://soil.narc.gov.np/soil/soilapidoc/
   - Covers cropland only; other land returns "Please select the crop land".
   - Describes agricultural topsoil fertility and texture, not geotechnical conditions.
   - NARC's server sends no CORS header, so browsers on other websites can only reach it
     through a relay (method.soil.relay). Without one, the request is tried directly and
     reported as blocked if the browser refuses it. */
(function (TS) {
  'use strict';

  const strip = v => String(v == null ? '' : v).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

  /* "5.65 (Medium Acidic)" -> { value: '5.65', rating: 'Medium Acidic' } */
  function splitRating(raw) {
    const t = strip(raw);
    const m = t.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
    return m ? { value: m[1].trim(), rating: m[2].trim() } : { value: t, rating: '' };
  }
  const pct = v => parseFloat(strip(v));

  /* USDA soil texture class from sand/silt/clay percentages. */
  function textureClass(sand, silt, clay) {
    if (![sand, silt, clay].every(Number.isFinite)) return null;
    if (silt + 1.5 * clay < 15) return 'Sand';
    if (silt + 1.5 * clay >= 15 && silt + 2 * clay < 30) return 'Loamy sand';
    if ((clay >= 7 && clay < 20 && sand > 52 && silt + 2 * clay >= 30) || (clay < 7 && silt < 50 && silt + 2 * clay >= 30)) return 'Sandy loam';
    if (clay >= 7 && clay < 27 && silt >= 28 && silt < 50 && sand <= 52) return 'Loam';
    if ((silt >= 50 && clay >= 12 && clay < 27) || (silt >= 50 && silt < 80 && clay < 12)) return 'Silt loam';
    if (silt >= 80 && clay < 12) return 'Silt';
    if (clay >= 20 && clay < 35 && silt < 28 && sand > 45) return 'Sandy clay loam';
    if (clay >= 27 && clay < 40 && sand > 20 && sand <= 45) return 'Clay loam';
    if (clay >= 27 && clay < 40 && sand <= 20) return 'Silty clay loam';
    if (clay >= 35 && sand > 45) return 'Sandy clay';
    if (clay >= 40 && silt >= 40) return 'Silty clay';
    if (clay >= 40 && sand <= 45 && silt < 40) return 'Clay';
    return null;
  }

  function parse(json) {
    if (!json || json.result) return { covered: false, message: json && json.result ? strip(json.result) : 'No data' };
    const sand = pct(json.sand), clay = pct(json.clay), silt = pct(json.slit != null ? json.slit : json.silt);
    return {
      covered: true,
      ph: splitRating(json.ph),
      organicMatter: splitRating(json.organic_matter),
      nitrogen: splitRating(json.total_nitrogen),
      phosphorus: splitRating(json.p2o5),
      potassium: splitRating(json.potassium),
      boron: splitRating(json.boron),
      zinc: splitRating(json.zinc),
      sand, silt, clay,
      texture: textureClass(sand, silt, clay),
      parent: strip(json.parentsoil),
      palika: strip(json.palika), district: strip(json.district), province: strip(json.province)
    };
  }

  async function fetchSoil(lat, lon, cfg, { timeoutMs = 20000 } = {}) {
    const target = `${cfg.api}?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}`;
    const url = cfg.relay ? `${cfg.relay}${encodeURIComponent(target)}` : target;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let res;
      try { res = await fetch(url, { signal: controller.signal }); } catch (err) {
        if (err.name === 'AbortError') throw new Error('The NARC soil service took too long to respond.');
        const e = new Error(cfg.relay
          ? 'The NARC soil service could not be reached through the relay.'
          : 'The NARC soil service does not yet allow requests from other websites, so it needs a small relay to be set up (see the TerraScope README).');
        e.permanent = !cfg.relay;
        throw e;
      }
      if (!res.ok) throw new Error(`The NARC soil service returned an error (${res.status}).`);
      return { ...parse(await res.json()), retrievedAt: new Date().toISOString(), viaRelay: !!cfg.relay };
    } finally {
      clearTimeout(timer);
    }
  }

  TS.sources = TS.sources || {};
  TS.sources.soil = { fetchSoil, parse, textureClass };
})(window.TerraScope = window.TerraScope || {});
