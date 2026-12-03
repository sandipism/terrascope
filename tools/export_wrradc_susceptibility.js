// Google Earth Engine Code Editor script (https://code.earthengine.google.com).
// Exports the WRRDC landslide susceptibility map of Nepal as a GeoTIFF to your Google Drive.
//
// This only works if the asset is shared with your Earth Engine account. If you get
// "Asset not found or not authorized", ask WRRDC (Dr. Ananta Man Singh Pradhan) for the GeoTIFF
// and for permission to republish it, then skip to make_class_tiles.py.
//
// Citation: Pradhan, A. M. S., Ghimire, P., & Bishwas, N. (2025). From data to prediction:
// Landslide susceptibility map of Nepal.

var img = ee.Image('projects/ee-wrradc/assets/All_Nepal_Susceptibility');
var proj = img.projection();
print('Bands', img.bandNames());
print('Native resolution (m)', proj.nominalScale());
print('Class values (sample)', img.reduceRegion({
  reducer: ee.Reducer.frequencyHistogram(), geometry: img.geometry(), scale: 1000, maxPixels: 1e9
}));

Export.image.toDrive({
  image: img.toByte(),
  description: 'All_Nepal_Susceptibility',
  fileNamePrefix: 'All_Nepal_Susceptibility',
  region: img.geometry(),
  scale: proj.nominalScale(),
  crs: proj.crs(),
  maxPixels: 1e10,
  fileFormat: 'GeoTIFF',
  formatOptions: { cloudOptimized: true }
});
