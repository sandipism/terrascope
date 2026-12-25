/* TerraScope · basemaps and map overlays (authorised providers only).
   Google imagery is available only through Google's official Map Tiles API with your own key
   (restricted to your domain); loading Google tile URLs directly breaches Google's terms. */
(function (TS) {
  'use strict';
  const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';
  TS.mapConfig = {
    googleMapsKey: '',
    view: { center: [28.25, 84.1], zoom: 7, siteZoom: 17 },
    basemaps: [
      { id: 'satellite', label: 'Satellite', layers: [
        { url: `${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, maxNativeZoom: 18 },
        { url: `${ESRI}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`, maxNativeZoom: 18 },
        { url: `${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, maxNativeZoom: 18 }
      ], attribution: 'Imagery © Esri, Maxar, Earthstar Geographics, GIS User Community' },
      { id: 'streets', label: 'Streets', layers: [{ url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maxNativeZoom: 19 }],
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' },
      { id: 'terrain', label: 'Terrain', layers: [{ url: `${ESRI}/World_Topo_Map/MapServer/tile/{z}/{y}/{x}`, maxNativeZoom: 18 }],
        attribution: 'Topography © Esri and contributors' }
    ],
    overlays: [
      { id: 'landslide', label: 'Landslide susceptibility', kind: 'tiles', opacity: 0.6, maxNativeZoom: 14,
        url: 'https://maps.meteor-project.org/mapproxy/NPL_Landslides-nobg-trans/wmts/rainfall-triggered-landslide-susceptibility/webmercator/{z}/{x}/{y}.png',
        attribution: 'Landslide susceptibility: METEOR (ODbL)',
        legend: [['Very low', '#cbcbcb'], ['Low', '#ffd43a'], ['Medium', '#fcaa8f'], ['High', '#bc9800'], ['Very high', '#a87075']] },
      { id: 'flood', label: 'River flood, 1-in-100-year', kind: 'tiles', opacity: 0.7, maxNativeZoom: 11, tileSize: 512, zoomOffset: -1, minNativeZoom: 5,
        url: './data/flood/{z}/{x}/{y}.png', attribution: 'River flood depth: METEOR (ODbL), tiles by Khola',
        legend: [['Under 0.5 m', '#b3e5fc'], ['0.5–1 m', '#4fc3f7'], ['1–2 m', '#0288d1'], ['Over 2 m', '#01579b'], ['Permanent water', '#78909c']] },
      { id: 'hillshade', label: 'Terrain shading', kind: 'tiles', opacity: 0.45, maxNativeZoom: 16,
        url: `${ESRI}/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}`, attribution: 'Hillshade © Esri' },
      { id: 'roads', label: 'Roads & waterways', kind: 'context', needsAnalysis: true },
      { id: 'amenities', label: 'Amenities & open space', kind: 'context', needsAnalysis: true },
      { id: 'incidents', label: 'Recorded disasters', kind: 'context', needsAnalysis: true },
      { id: 'power', label: 'Transmission lines & substations', kind: 'infra', minZoom: 10, note: 'zoom in',
        legend: [['400 kV', '#d6336c'], ['220 kV', '#e8590c'], ['132 kV', '#f59f00'], ['33–66 kV', '#9775fa'], ['Other / unknown', '#adb5bd']] },
      { id: 'future', label: 'Planned & under-construction', kind: 'infra', minZoom: 10, note: 'zoom in',
        legend: [['Under construction', '#e8590c'], ['Proposed', '#1c7ed6']] },
      { id: 'projects', label: 'Major projects (national register)', kind: 'register',
        legend: [['Under construction', '#e8590c'], ['Proposed', '#1c7ed6'], ['Area likely affected (approximate)', 'rgba(28,126,214,.25)']] }
    ],
    unavailableOverlays: ['The flood map is a regional model (~90 m). It leaves out small streams, flash floods and urban drainage']
  };
})(window.TerraScope = window.TerraScope || {});
