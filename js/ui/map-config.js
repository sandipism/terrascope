/* TerraScope · basemaps and map overlays.
   Google satellite is supported only through Google's official Map Tiles API with your own
   API key (restricted to your domain). Loading Google's tile URLs directly is against
   Google's terms, so the default satellite basemap is Esri World Imagery. */
(function (TS) {
  'use strict';
  TS.mapConfig = {
    defaultBasemap: 'hybrid',
    googleMapsKey: '', // e.g. 'AIza…' from Google Cloud (Map Tiles API enabled). Leave empty to hide the Google option.

    basemaps: {
      hybrid: {
        label: 'Satellite with labels (Esri)',
        layers: [
          { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', maxNativeZoom: 18 },
          { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', maxNativeZoom: 18 },
          { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', maxNativeZoom: 18 }
        ],
        attribution: 'Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community'
      },
      streets: {
        label: 'Streets (OpenStreetMap)',
        layers: [{ url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maxNativeZoom: 19 }],
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      }
    }
  };
})(window.TerraScope = window.TerraScope || {});
