/* TerraScope · area units used in Nepal, with conversions to square metres.
   1 ropani = 5,476 sq ft; 1 aana = 342.25 sq ft; 1 bigha = 72,900 sq ft; 1 kattha = 3,645 sq ft. */
(function (TS) {
  'use strict';

  const UNITS = [
    { id: 'ropani', label: 'ropani', m2: 508.737 },
    { id: 'aana', label: 'aana', m2: 31.796 },
    { id: 'bigha', label: 'bigha', m2: 6772.632 },
    { id: 'kattha', label: 'kattha', m2: 338.632 },
    { id: 'sqm', label: 'm²', m2: 1 },
    { id: 'sqft', label: 'sq ft', m2: 0.09290304 },
    { id: 'hectare', label: 'hectare', m2: 10000 }
  ];
  const byId = Object.fromEntries(UNITS.map(u => [u.id, u]));

  const toM2 = (value, unit) => value * byId[unit].m2;
  const fromM2 = (m2, unit) => m2 / byId[unit].m2;

  function format(n, digits = 0) {
    return Number(n).toLocaleString('en-US', { maximumFractionDigits: digits });
  }

  /* Ropani-Aana-Paisa-Daam notation (1 R = 16 A, 1 A = 4 P, 1 P = 4 D). */
  function ropaniParts(m2) {
    let daam = Math.round(m2 / (byId.ropani.m2 / 256));
    const r = Math.floor(daam / 256); daam -= r * 256;
    const a = Math.floor(daam / 16); daam -= a * 16;
    const p = Math.floor(daam / 4);
    const d = daam - p * 4;
    return `${r}-${a}-${p}-${d}`;
  }

  /* "1,820 m² · 3.58 ropani" — always m², plus the preferred unit and ropani. */
  function describe(m2, preferred = 'ropani') {
    const parts = [`${format(m2, m2 < 100 ? 1 : 0)} m²`];
    if (preferred && preferred !== 'sqm') parts.push(`${format(fromM2(m2, preferred), 2)} ${byId[preferred].label}`);
    if (preferred !== 'ropani') parts.push(`${format(fromM2(m2, 'ropani'), 2)} ropani`);
    return parts.join(' · ');
  }

  TS.units = { list: () => UNITS.slice(), get: id => byId[id], toM2, fromM2, format, ropaniParts, describe };
})(window.TerraScope = window.TerraScope || {});
