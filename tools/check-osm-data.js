#!/usr/bin/env node
/* Fails if tools/build_osm_data.py would leave out a tag value that js/data/method.js searches for.
   Run: node tools/check-osm-data.js */
const fs = require('fs'), vm = require('vm');
global.window = global; global.TerraScope = {};
vm.runInThisContext(fs.readFileSync(__dirname + '/../js/data/method.js', 'utf8'));
const m = TerraScope.method, py = fs.readFileSync(__dirname + '/build_osm_data.py', 'utf8');
const setOf = name => new Set([...(py.match(new RegExp(name + " = \\{([^}]*)\\}", 's')) || [, ''])[1].matchAll(/'([^']+)'/g)].map(x => x[1]));
const values = filters => filters.flatMap(f => { const [, k, , v] = f.match(/^\["([^"]+)"(=|~)"([^"]*)"\]$/); return v.replace(/^\^\(/, '').replace(/\)\$$/, '').split('|').map(x => [k, x]); });
const need = [];
m.roads.motorable.forEach(v => need.push(['ROAD', v]));
m.waterways.kinds.forEach(k => k.osm.forEach(v => need.push(['WATER', v])));
values(m.openSpace.osm).forEach(([k, v]) => { if (k === 'leisure') need.push(['OPEN_LEISURE', v]); if (k === 'landuse') need.push(['OPEN_LANDUSE', v]); });
const facKey = { amenity: 'FAC_AMENITY', healthcare: 'FAC_HEALTHCARE', shop: 'FAC_SHOP' };
Object.values(m.facilities).flat().forEach(i => values(i.osm).forEach(([k, v]) => {
  if (facKey[k]) need.push([facKey[k], v]);
  else if (!py.includes(`'${k}'`) || !py.includes(`'${v}'`)) need.push([k, v]);
}));
m.power.lineKinds.forEach(v => need.push(['POWER_LINE', v]));
m.power.pointKinds.forEach(v => need.push(['POWER_POINT', v]));
values(m.future.osm).forEach(([k, v]) => {
  if (k === 'landuse') need.push(['FUTURE_LANDUSE', v]);
  else { need.push(['FUTURE_KEYS', k]); need.push(['FUTURE_STATES', v]); }
});
const ov = fs.readFileSync(__dirname + '/../js/data/sources/overpass.js', 'utf8');
const q = re => { const m = ov.match(re); return m ? m[1].split('|') : []; };
q(/area\.a\["boundary"~"\^\(([^)]*)\)\$"\]/).forEach(v => need.push(['LU_BOUNDARY', v]));
q(/area\.a\["natural"~"\^\(([^)]*)\)\$"\]/).forEach(v => need.push(['LU_NATURAL', v]));
const missing = need.filter(([set, v]) => /^[A-Z_]+$/.test(set) ? !setOf(set).has(v) : true);
if (missing.length) { console.error('build_osm_data.py is missing:', JSON.stringify(missing)); process.exit(1); }
console.log('OK: build_osm_data.py covers every OSM tag value in method.js and the land-use query');
