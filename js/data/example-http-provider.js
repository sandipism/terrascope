/* ============================================================================
   TerraScope · EXAMPLE LIVE PROVIDER (template only — NOT loaded by index.html)
   ----------------------------------------------------------------------------
   A sketch of how a future backend could plug in. It is not wired to any
   service and has not been tested against one.

   Provider contract
   -----------------
   provider = {
     id: string, label: string, isLive: boolean,
     steps: string[],                       // labels shown while loading
     screen(request) => Promise<ScreeningResult>
   }

   request = {
     site:     { lat, lon, use, area: { value, unit, m2 } | null },
     boundary: { vertices: [[lat, lon], ...], isSample: boolean } | null,
     onProgress({ step, total, label }),
     options:  {}
   }

   ScreeningResult = {
     provider:   { id, label, isLive },
     categories: {
       terrain | landslide | drainage | waterways | soil | hazards |
       roads | health | education | emergency | everyday: {
         status:      'available' | 'none-found' | 'not-connected' | 'illustrative' | 'unavailable',
         basis?:      string,                  // short source name for the summary table
         facts?:      [{ label, value, note? }],
         observations?: string[],
         summary?:    string,                  // plain-language finding (live data only)
         sampleWording?: string,               // demo only, with ‹placeholders›
         evidence:    [{ label, detail, url?, date?, resolution?, connected: boolean }],
         resolution:  string,                  // data resolution / coverage note
         retrievedAt: ISO string | null
       }
     }
   }

   The "parcel" category is always calculated in the browser from the user's
   outline (js/report/report-model.js), so providers do not return it.

   Keep provider credentials on your server. The browser should call your own
   backend, which calls the data services.
   ========================================================================== */
(function (TS) {
  'use strict';

  TS.providers = TS.providers || {};

  TS.providers.createHttpProvider = function createHttpProvider({ endpoint, label = 'Live data', headers = {} }) {
    const steps = ['Checking site inputs', 'Requesting screening data', 'Assembling report'];
    return {
      id: 'http', label, isLive: true, steps,
      async screen(request) {
        const onProgress = request.onProgress || (() => {});
        onProgress({ step: 0, total: steps.length, label: steps[0] });
        onProgress({ step: 1, total: steps.length, label: steps[1] });
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...headers },
          body: JSON.stringify({ site: request.site, boundary: request.boundary })
        });
        if (!response.ok) throw new Error(`The screening service returned an error (${response.status}).`);
        const data = await response.json();
        onProgress({ step: 2, total: steps.length, label: steps[2] });
        if (!data || typeof data.categories !== 'object') throw new Error('The screening service returned an unexpected response.');
        return { provider: { id: 'http', label, isLive: true }, categories: data.categories };
      }
    };
  };
})(window.TerraScope = window.TerraScope || {});
