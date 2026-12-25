/* ============================================================================
   TerraScope 2.0 · SUITABILITY ENGINE (pure calculation; all numbers in model.js)
   assess(profile) → { uses, recommendation, warnings, coverage }
   ========================================================================== */
(function (TS) {
  'use strict';
  const M = () => TS.suitabilityModel;
  const fmtD = m => TS.analysis.proximity.formatDistance(m);
  const clamp = v => Math.max(0, Math.min(100, v));

  function ramp(x, pts) {
    if (x <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) {
      if (x <= pts[i][0]) {
        const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
        return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
      }
    }
    return pts[pts.length - 1][1];
  }
  const ind = (id, label, score, quality, text) => ({ id, label, score: clamp(score), quality, text });

  /* ---------- indicators (shared where the meaning is the same for every use) ---------- */
  function landslide(P) {
    const m = M();
    const by = P.incidents && P.incidents.byHazard.Landslide;
    const recordPenalty = by && by.precise1km ? 10 : 0;
    if (P.landslide) {
      const L = P.landslide, cls = L.classes;
      const worst = Math.max(L.rain ?? -1, L.quake ?? -1);
      const near = Math.max(L.rainNearby ?? -1, L.quakeNearby ?? -1);
      let s = m.curves.landslideClass[worst];
      if (near > worst) s = Math.min(s, m.curves.landslideClass[near] + 30);
      const parts = [L.rain != null ? `rainfall-triggered ${cls[L.rain].toLowerCase()}${L.rainSource ? `, ${L.rainSource} map` : ''}` : null, L.quake != null ? `earthquake-triggered ${cls[L.quake].toLowerCase()}` : null].filter(Boolean);
      return Object.assign(ind('landslide', 'Landslide susceptibility', s - recordPenalty, m.quality.landslideMap,
        `${cls[worst]} at the site (${parts.join('; ')})${near > worst ? `; ${cls[near].toLowerCase()} within 500 m` : ''}${recordPenalty ? '; landslides recorded within 1 km' : ''}`), { worst, near });
    }
    if (P.terrain) {
      return Object.assign(ind('landslide', 'Landslide (slope proxy)', ramp(P.terrain.slopeP90, m.curves.landslideSlopeProxy) - recordPenalty, m.quality.landslideSlopeProxy,
        `Map unavailable; estimated from slope (steeper parts ${P.terrain.slopeP90.toFixed(0)}°)`), { proxy: true });
    }
    return null;
  }

  /* River/stream part of the flood indicator: every channel is scored and the worst one counts, so a small
     stream far below the site cannot hide a river at the site's own level. */
  function channelFlood(P) {
    const m = M();
    const list = ['river', 'stream'].map(k => P.water[k] && { kind: k, ...P.water[k] }).filter(Boolean).map(ch => {
      const dS = ramp(ch.d, m.curves.floodDistance);
      const hS = ch.height != null ? ramp(Math.max(0, ch.height), m.curves.floodHeight) : null;
      return { ch, score: hS == null ? dS : Math.max(dS, hS), noHeight: hS == null, inChannel: ch.d < 1 && ch.height != null && ch.height < 2 };
    }).sort((a, b) => a.score - b.score || a.ch.d - b.ch.d);
    return list.length ? { ...list[0], inChannel: list.some(x => x.inChannel) } : null;
  }

  /* Flood exposure: the worse of the channel proxy (OpenStreetMap + elevation) and the modelled flood map. */
  function flood(P) {
    const m = M(), map = P.floodMap;
    if (!P.water && !map) return null;
    const by = P.incidents ? P.incidents.byHazard : {};
    const records = ((by.Flood && by.Flood.precise1km) || 0) + ((by.Inundation && by.Inundation.precise1km) || 0);
    const parts = [];
    let score, quality, inChannel = false;

    if (P.water) {
      const c = channelFlood(P);
      if (c) {
        const ch = c.ch;
        score = c.score; inChannel = c.inChannel;
        quality = c.noHeight ? m.quality.flood * 0.7 : m.quality.flood;
        if (P.terrain && P.terrain.relativeM <= -8) score -= 10;
        parts.push(`${ch.kind === 'river' ? 'River' : 'Stream'}${ch.name ? ` (${ch.name})` : ''} ${ch.d < 1 ? 'at the site' : fmtD(ch.d) + ' away'}${ch.height != null ? `, site about ${Math.abs(ch.height).toFixed(0)} m ${ch.height >= 0 ? 'above' : 'below'} it` : ''}`);
      } else {
        score = 90; quality = m.quality.osmAbsent * 0.8;
        parts.push(`No river or stream mapped within ${fmtD(P.water.searchedM)}; small drains may be unmapped`);
      }
    }
    if (map) {
      const nearOnly = !map.site && map.nearby > 0;
      const dry = !map.site && !map.nearby;
      const s = map.site ? m.curves.floodMapClass[map.site] : nearOnly ? m.curves.floodMapNearby : m.curves.floodMapClass[0];
      if (score == null) { score = s; parts.push('River and stream data unavailable'); }
      else if (!dry) score = Math.min(score, s);
      quality = Math.max(quality || 0, m.quality.floodMap);
      if (map.site) parts.unshift(map.site === 5 ? 'On mapped permanent water' : `Inside the modelled 1-in-100-year river flood, ${map.labels[map.site]} deep`);
      else if (nearOnly) parts.push(`modelled 1-in-100-year river flood within ${map.nearbyM} m`);
    }
    if (records) { score -= 10; parts.push('floods recorded within 1 km'); }
    const r = ind('flood', 'Flood exposure', score, quality, parts.join('; '));
    r.inChannel = inChannel;
    r.mapClass = map ? map.site : null;
    return r;
  }

  function distanceInd(id, label, rec, curve, noun) {
    const m = M();
    if (!rec) return null;
    if (rec.d == null) return ind(id, label, ramp(rec.searchedM || 0, curve), m.quality.osmAbsent, `No ${noun} mapped within ${fmtD(rec.searchedM || 0)}`);
    return ind(id, label, ramp(rec.d, curve), m.quality.osm, `${noun[0].toUpperCase() + noun.slice(1)}${rec.name ? ` (${rec.name})` : ''} ${fmtD(rec.d)} away`);
  }

  function slopeInd(P, use) {
    if (!P.terrain) return null;
    const eff = 0.6 * P.terrain.slopeMedian + 0.4 * P.terrain.slopeP90;
    return ind('slope', 'Slope', ramp(eff, M().curves.slope[use]), M().quality.slope * (P.terrain.smallArea ? 0.8 : 1),
      `Typical slope ${P.terrain.slopeMedian.toFixed(0)}°, steeper parts ${P.terrain.slopeP90.toFixed(0)}°`);
  }

  function landuseInd(P, use) {
    const m = M(), table = m.landuse[use];
    const lu = P.landuse && (P.landuse.landuse || P.landuse.natural);
    if (lu && table[lu] != null) return ind('landuse', 'Land use', table[lu], m.quality.landuseOsm, `Mapped as ${lu.replace(/_/g, ' ')} (OpenStreetMap)`);
    if (P.soil && P.soil.cropland) return ind('landuse', 'Land use', table.farmland, m.quality.landuseDerived, 'Mapped as cropland (NARC soil map)');
    if (P.soil && P.soil.sgMasked && P.soil.sg && P.soil.sg.distanceM > 0) return ind('landuse', 'Land use', table.residential, m.quality.landuseDerived, 'Built-up area (masked in SoilGrids)');
    return null;
  }

  function soilIndicators(P, use) {
    const m = M(), S = P.soil || {}, sg = S.sg, narc = S.narc;
    const sgQ = sg ? (sg.distanceM > 0 ? m.quality.soilGridsNearby : m.quality.soilGrids) : 0;
    const out = {};
    if (use !== 'agricultural') {
      if (sg && sg.claySub != null) {
        let s = ramp(sg.claySub, m.curves.subsoilClay);
        if (sg.soc != null && sg.soc > 60) s -= 20;
        out.foundationSoil = ind('foundationSoil', 'Subsoil (foundation proxy)', s, sgQ, `${sg.textureSub || 'Subsoil'} at 60–100 cm, ${sg.claySub.toFixed(0)}% clay`);
      }
      return out;
    }
    if (narc && Number.isFinite(narc.ph)) out.ph = ind('ph', 'Soil pH', ramp(narc.ph, m.curves.ph), m.quality.soilNarc, `pH ${narc.ph.toFixed(1)}${narc.phRating ? ` (${narc.phRating.toLowerCase()})` : ''} (NARC)`);
    else if (sg && sg.ph != null) out.ph = ind('ph', 'Soil pH', ramp(sg.ph, m.curves.ph), sgQ, `pH ${sg.ph.toFixed(1)} (SoilGrids)`);
    const tex = (narc && narc.texture) || (sg && sg.textureTop);
    if (tex && m.texture[tex] != null) out.texture = ind('texture', 'Soil texture', m.texture[tex], narc && narc.texture ? m.quality.soilNarc : sgQ, `${tex} topsoil`);
    if (sg && sg.soc != null) out.organic = ind('organic', 'Organic matter', ramp(sg.soc, m.curves.organic), sgQ, `Organic carbon ${sg.soc.toFixed(0)} g/kg`);
    else if (narc && narc.omRating) out.organic = ind('organic', 'Organic matter', { Low: 50, Medium: 80, High: 100 }[narc.omRating] ?? 60, m.quality.soilNarc, `Organic matter ${narc.omRating.toLowerCase()} (NARC)`);
    if (sg && sg.gravel != null) out.gravel = ind('gravel', 'Stoniness', ramp(sg.gravel, m.curves.gravel), sgQ, `${sg.gravel.toFixed(0)}% gravel by volume`);
    if (P.water) {
      const all = ['canal', 'river', 'stream'].map(k => P.water[k] && { k, ...P.water[k] }).filter(Boolean).sort((a, b) => a.d - b.d)[0];
      out.water = all
        ? ind('water', 'Water for irrigation', ramp(all.d, m.curves.water), m.quality.osm * 0.7, `Nearest ${all.k === 'canal' ? 'canal' : all.k} ${fmtD(all.d)} away`)
        : ind('water', 'Water for irrigation', 20, m.quality.osmAbsent * 0.8, `No river, stream or canal mapped within ${fmtD(P.water.searchedM)}`);
    }
    return out;
  }

  /* ---------- assemble factors for one use ---------- */
  function factorsFor(P, use, shared) {
    const m = M(), F = P.facilities;
    const fac = id => (F ? F[id] : null);
    const access = {
      road: P.roads && distanceInd('road', 'Road access', P.roads.nearest ? { d: P.roads.nearest.d, name: P.roads.nearest.name, searchedM: P.roads.searchedM } : { d: null, searchedM: P.roads.searchedM }, m.curves.road, 'road'),
      majorRoad: P.roads && distanceInd('majorRoad', 'Main road', P.roads.major ? { d: P.roads.major.d, name: P.roads.major.name } : P.roads.majorComplete ? { d: null, searchedM: P.roads.majorSearchedM } : null, m.curves.majorRoad, 'main road'),
      transit: distanceInd('transit', 'Public transport', fac('bus'), m.curves.transit, 'bus stop')
    };
    /* Substation proximity: helps industry, reduces housing very close to a 33 kV+ substation. */
    if (P.power && (use === 'industrial' || use === 'residential')) {
      if (use === 'industrial') {
        const sub = P.power.substation;
        access.grid = sub
          ? ind('grid', 'Substation (power supply)', ramp(sub.d, m.curves.gridIndustrial), m.quality.grid, `Substation${sub.kv ? ` (${sub.kv} kV)` : ''}${sub.name ? ` ${sub.name}` : ''} ${fmtD(sub.d)} away`)
          : ind('grid', 'Substation (power supply)', 30, m.quality.osmAbsent * 0.6, `No substation mapped within ${fmtD(P.power.searchedM)}; may be unmapped`);
      } else if (P.power.hvSubstation) {
        const h = P.power.hvSubstation;
        access.grid = ind('grid', 'Distance from substation', ramp(h.d, m.curves.gridResidential), m.quality.grid, `${h.kv} kV substation${h.name ? ` (${h.name})` : ''} ${fmtD(h.d)} away: noise and safety clearance`);
      }
    }
    let centrality = null;
    if (F) {
      const n = ['school', 'bank', 'market', 'health_facility', 'pharmacy'].reduce((s, k) => s + (F[k] ? F[k].count2km : 0), 0);
      centrality = ind('centrality', 'Activity centre', ramp(n, m.curves.centrality), m.quality.osm * 0.9, `${n} mapped schools, banks, markets and clinics within 2 km`);
    }
    const amen = {
      school: distanceInd('school', 'School', fac('school'), m.curves.school, 'school'),
      hospital: distanceInd('hospital', 'Hospital', fac('hospital'), m.curves.hospital, 'hospital'),
      health: distanceInd('health', 'Health post / clinic', fac('health_facility'), m.curves.health, 'health post or clinic'),
      market: distanceInd('market', 'Market', fac('market'), m.curves.market, 'market'),
      pharmacy: distanceInd('pharmacy', 'Pharmacy', fac('pharmacy'), m.curves.pharmacy, 'pharmacy'),
      bank: distanceInd('bank', 'Bank', fac('bank'), m.curves.bank, 'bank'),
      fire: distanceInd('fire', 'Fire station', fac('fire'), m.curves.fire, 'fire station'),
      centrality
    };
    const terrain = {
      slope: slopeInd(P, use), landuse: landuseInd(P, use),
      climate: P.terrain ? ind('climate', 'Climate (elevation zone)', ramp(P.terrain.elevation, m.curves.climate), m.quality.climateProxy, `${Math.round(P.terrain.elevation)} m above sea level`) : null
    };
    const pools = { hazard: { landslide: shared.landslide, flood: shared.flood }, access, amenities: amen, terrain, soilwater: soilIndicators(P, use) };

    const factors = {};
    Object.entries(m.weights[use]).forEach(([fid, w]) => {
      const iw = fid === 'hazard' ? m.indicators.hazard : m.indicators[fid][use];
      const all = Object.entries(iw).map(([id, wi]) => ({ id, ind: pools[fid][id] || null, wi }));
      const isPenalty = x => (m.penaltyOnly[use] || []).includes(x.id);
      const base = all.filter(x => x.ind && !isPenalty(x)), baseW = base.reduce((s, x) => s + x.wi, 0);
      const baseScore = baseW ? base.reduce((s, x) => s + x.ind.score * x.wi, 0) / baseW : 100;
      const used = all.filter(x => !isPenalty(x) || (x.ind && x.ind.score < baseScore));
      const list = used.filter(x => x.ind);
      const totalW = used.reduce((s, x) => s + x.wi, 0);
      if (!list.length) { factors[fid] = { id: fid, label: m.factorLabels[fid], weight: w, score: null, quality: 0, indicators: [] }; return; }
      const presentW = list.reduce((s, x) => s + x.wi, 0);
      let score;
      if (fid === 'hazard' && list.length === 2) {
        // Worst case dominates: half the weight on the worse hazard, half on the average.
        const a = list[0].ind.score, b = list[1].ind.score;
        score = 0.5 * Math.min(a, b) + 0.5 * (a + b) / 2;
      } else {
        score = list.reduce((s, x) => s + x.ind.score * x.wi, 0) / presentW;
      }
      const quality = list.reduce((s, x) => s + x.ind.quality * x.wi, 0) / presentW * (presentW / totalW);
      factors[fid] = { id: fid, label: m.factorLabels[fid], weight: w, score, quality, indicators: list.map(x => ({ ...x.ind, weight: x.wi / totalW })) };
    });
    return factors;
  }

  function scoreUse(P, use, shared) {
    const m = M(), c = m.constraints;
    const factors = factorsFor(P, use, shared);
    const present = Object.values(factors).filter(f => f.score != null);
    const wSum = present.reduce((s, f) => s + f.weight, 0);
    const raw = wSum ? present.reduce((s, f) => s + f.score * f.weight, 0) / wSum : null;

    const caps = [];
    const hz = factors.hazard;
    if (hz.score == null) caps.push({ cap: c.missingHazardCap, reason: 'Hazard data unavailable: cannot be rated above moderately suitable' });
    else caps.push({ cap: hz.score + c.hazardMargin[use], reason: 'Limited by hazard safety (good access cannot offset hazard)', soft: true });
    if (hz.score != null && !(shared.landslide && shared.flood)) caps.push({ cap: c.hazardGapCap, reason: `${shared.landslide ? 'Flood' : 'Landslide'} hazard could not be assessed` });
    if (shared.flood && shared.flood.mapClass >= c.deepFlood.minClass) caps.push({ cap: c.deepFlood[use], reason: shared.flood.mapClass === 5 ? 'On mapped permanent water' : 'Inside a modelled 1-in-100-year flood more than 1 m deep' });
    else if (shared.flood && shared.flood.mapClass) caps.push({ cap: c.mappedFlood[use], reason: 'Inside the modelled 1-in-100-year river flood area' });
    if (shared.landslide && shared.landslide.worst === 4) caps.push({ cap: c.veryHighLandslide[use], reason: 'Very high landslide susceptibility at the site' });
    if (shared.flood && shared.flood.inChannel) caps.push({ cap: c.inChannel, reason: 'Site is at a mapped river or stream channel' });
    if (P.landuse && P.landuse.protectedArea) caps.push({ cap: c.protectedArea[use], reason: `Inside ${P.landuse.protectedArea.name} (protected area): legal restrictions likely` });
    if (P.power && P.power.corridor) caps.push({ cap: c.powerCorridor[use], reason: `Inside the right-of-way of a ${P.power.corridor.kv == null ? 'transmission' : P.power.corridor.kv + ' kV'} line: building restricted` });
    if (use === 'residential' && P.power && P.power.hvSubstation && P.power.hvSubstation.d <= c.nearSubstation.distanceM) caps.push({ cap: c.nearSubstation.residential, reason: `Within ${c.nearSubstation.distanceM} m of a ${P.power.hvSubstation.kv} kV substation: noise and safety clearance` });
    const onProject = P.future && P.future.items.find(i => i.inFootprint);
    if (onProject) caps.push({ cap: c.plannedFootprint[use], reason: `On the footprint of a planned or under-construction project (${onProject.label}): acquisition or restrictions likely` });
    if (P.terrain && P.terrain.slopeMedian > c.steepSlope.thresholdDeg) caps.push({ cap: c.steepSlope[use], reason: `Very steep ground (typical slope ${P.terrain.slopeMedian.toFixed(0)}°)` });
    if (P.landuse && /^(water|glacier)$/.test(P.landuse.natural || '')) caps.push({ cap: c.waterBody, reason: `Site is mapped as ${P.landuse.natural}` });
    if (use === 'industrial' && P.landuse && P.landuse.landuse === 'residential') {
      caps.push({ cap: c.residentialForIndustry, reason: 'Mapped residential area: industrial use is likely restricted by zoning and nuisance rules' });
    }
    if (use === 'agricultural') {
      const lu = P.landuse && P.landuse.landuse;
      const builtUpLu = /^(residential|commercial|retail|industrial)$/.test(lu || '');
      const builtUpSg = !lu && P.soil && P.soil.cropland !== true && P.soil.sg && P.soil.sg.distanceM > 0;
      if (builtUpLu) caps.push({ cap: c.builtUpForAgriculture, reason: `Existing ${lu} land use limits farming` });
      else if (builtUpSg) caps.push({ cap: c.builtUpForAgriculture, reason: 'Site appears built-up (no modelled soil at the site), which limits farming' });
    }

    let score = raw == null ? null : raw;
    const applied = [];
    caps.forEach(k => { if (score != null && score > k.cap) { score = k.cap; applied.push(k); } });
    score = score == null ? null : Math.round(clamp(score));

    const allW = Object.values(factors).reduce((s, f) => s + f.weight, 0);
    const confidence = Math.round(100 * Object.values(factors).reduce((s, f) => s + f.weight * f.quality, 0) / allW);

    // Favorable and limiting indicators, ranked by their effect on this use's score.
    const contrib = [];
    Object.values(factors).forEach(f => f.indicators.forEach(i => contrib.push({ ...i, factor: f.label, effW: f.weight * i.weight })));
    const favorable = contrib.filter(i => i.score >= 70).sort((a, b) => b.effW * b.score - a.effW * a.score).slice(0, 3);
    const limiting = contrib.filter(i => i.score <= 45).sort((a, b) => b.effW * (100 - b.score) - a.effW * (100 - a.score)).slice(0, 3);

    return {
      id: use, label: m.uses.find(u => u.id === use).label, score, raw: raw == null ? null : Math.round(raw),
      cls: score == null ? null : m.classes.find(k => score >= k.min),
      confidence, confidenceLabel: m.confidence.find(k => confidence >= k.min).label,
      factors, caps: applied, favorable, limiting
    };
  }

  function warnings(P, shared) {
    const w = [];
    const L = shared.landslide;
    if (L && L.worst >= 3) w.push({ level: 'critical', text: `${P.landslide.classes[L.worst]} landslide susceptibility at the site` });
    else if (L && L.near >= 3) w.push({ level: 'caution', text: `${P.landslide.classes[L.near]} landslide susceptibility within 500 m` });
    if (shared.flood && shared.flood.inChannel) w.push({ level: 'critical', text: 'Site is at a mapped river or stream channel' });
    if (shared.flood && shared.flood.mapClass) w.push({ level: 'critical', text: shared.flood.mapClass === 5 ? 'On mapped permanent water (river or lake)' : `Inside the modelled 1-in-100-year river flood area (${P.floodMap.labels[shared.flood.mapClass]} deep)` });
    else if (P.floodMap && P.floodMap.nearby) w.push({ level: 'caution', text: `Modelled 1-in-100-year river flood within ${P.floodMap.nearbyM} m` });
    else if (shared.flood && !shared.flood.inChannel && shared.flood.score < 30) w.push({ level: 'critical', text: 'Low-lying near a river or stream: possible flood exposure' });
    if (P.incidents) {
      Object.entries(P.incidents.byHazard).forEach(([h, b]) => {
        if (b.precise1km && /landslide|flood|inundation|erosion/i.test(h)) w.push({ level: 'caution', text: `${b.precise1km} ${h.toLowerCase()} record${b.precise1km > 1 ? 's' : ''} within 1 km (BIPAD)` });
      });
    }
    if (P.landuse && P.landuse.protectedArea) w.push({ level: 'critical', text: `Inside ${P.landuse.protectedArea.name}: check legal restrictions` });
    if (P.power && P.power.corridor) w.push({ level: 'critical', text: `Inside the right-of-way of a ${P.power.corridor.kv == null ? '' : P.power.corridor.kv + ' kV '}transmission line: check with the Nepal Electricity Authority` });
    else if (P.power && P.power.caution) w.push({ level: 'caution', text: `${P.power.caution.kv == null ? 'High-voltage' : P.power.caution.kv + ' kV'} line ${Math.round(P.power.caution.d)} m away` });
    if (P.future) {
      const on = P.future.items.filter(i => i.inFootprint), near = P.future.items.filter(i => !i.inFootprint && i.d <= 2000);
      on.slice(0, 2).forEach(i => w.push({ level: 'critical', text: `On the footprint of a planned project: ${i.label}` }));
      near.filter(i => !i.inInfluence).slice(0, 2).forEach(i => w.push({ level: 'caution', text: `Planned change nearby: ${i.label}, ${i.d < 1000 ? Math.round(i.d / 10) * 10 + ' m' : (i.d / 1000).toFixed(1) + ' km'} away` }));
      P.future.items.filter(i => i.inInfluence).slice(0, 2).forEach(i => w.push({ level: 'caution', text: `In the area a major project could change: ${i.label} (${(i.d / 1000).toFixed(1)} km away, location approximate)` }));
    }
    if (P.terrain && P.terrain.slopeMedian > 30) w.push({ level: 'caution', text: `Steep ground (typical slope ${P.terrain.slopeMedian.toFixed(0)}°)` });
    if (!L) w.push({ level: 'caution', text: 'Landslide data unavailable: hazard not fully assessed' });
    else if (L.proxy) w.push({ level: 'caution', text: 'Landslide map unavailable: landslide hazard is a rough estimate from slope only' });
    if (!shared.flood) w.push({ level: 'caution', text: 'River and flood data unavailable: flood hazard was not assessed' });
    else if (!P.water) w.push({ level: 'caution', text: 'River and stream data unavailable: flood hazard is from the regional flood map only' });
    w.push({ level: 'info', text: 'Nepal is a high-seismic country: build to the National Building Code' });
    return w;
  }

  const SOURCE_LABELS = {
    dem: 'Elevation & slope (Terrain Tiles, ~30 m)', landslide: 'Landslide susceptibility (Durham ~60 m, METEOR ~90 m)',
    floodmap: 'River flood map (METEOR, ~90 m)', osm: 'Roads & waterways (OpenStreetMap)', amenities: 'Amenities (OpenStreetMap)', incidents: 'Disaster records (BIPAD)',
    soilgrids: 'Soil properties (SoilGrids, 250 m)', narc: 'Soil fertility (NARC, cropland only)', landuse: 'Land use & protected areas (OpenStreetMap)',
    power: 'Transmission lines & substations (OpenStreetMap)', future: 'Planned & under-construction projects'
  };
  function coverage(P) {
    return Object.entries(SOURCE_LABELS).map(([k, label]) => {
      const st = P.sources[k];
      let status = st === 'ok' ? 'ok' : 'failed', note = st === 'ok' ? '' : st;
      if (st === 'ok' && k === 'landslide' && !P.landslide) { status = 'none'; note = 'No map value here'; }
      if (st === 'ok' && k === 'floodmap' && !P.floodMap) { status = 'none'; note = 'Not covered here'; }
      if (st === 'ok' && k === 'narc' && !P.soil.narc) { status = 'none'; note = 'Not cropland'; }
      if (st === 'ok' && k === 'soilgrids' && !P.soil.sg) { status = 'none'; note = 'No modelled cell nearby'; }
      if (st === 'ok' && k === 'landuse' && !(P.landuse && P.landuse.mapped)) { status = 'none'; note = 'Nothing mapped at the site'; }
      if (st === 'ok' && k === 'power' && !(P.power && P.power.count)) { status = 'none'; note = 'No lines mapped nearby'; }
      if (st === 'ok' && k === 'future' && !(P.future && P.future.items.length)) { status = 'none'; note = 'No planned projects mapped nearby'; }
      return { id: k, label, status, note };
    });
  }

  function assess(P) {
    const shared = { landslide: landslide(P), flood: flood(P) };
    const uses = {};
    M().uses.forEach(u => { uses[u.id] = scoreUse(P, u.id, shared); });
    const ranked = Object.values(uses).filter(u => u.score != null).sort((a, b) => b.score - a.score);
    let recommendation;
    if (!ranked.length) recommendation = { ids: [], text: 'Not enough data to assess' };
    else if (Object.values(uses).every(u => u.factors.hazard.score == null)) recommendation = { ids: [], text: 'Hazard data unavailable: no use can be recommended yet' };
    else if (ranked[0].score < 40) recommendation = { ids: [], text: 'None of the assessed uses is well suited' };
    else {
      const top = ranked.filter(u => ranked[0].score - u.score <= 5 && u.score >= 40);
      recommendation = { ids: top.map(u => u.id), text: top.map(u => M().uses.find(x => x.id === u.id).long).join(' or ') };
    }
    const conf = Math.round(Object.values(uses).reduce((s, u) => s + u.confidence, 0) / Object.keys(uses).length);
    return {
      modelVersion: M().version, uses, recommendation, shared,
      confidence: conf, confidenceLabel: M().confidence.find(k => conf >= k.min).label,
      warnings: warnings(P, shared), coverage: coverage(P)
    };
  }

  TS.suitability = { assess, ramp };
})(window.TerraScope = window.TerraScope || {});
