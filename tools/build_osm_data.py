#!/usr/bin/env python3
"""Turns an OpenStreetMap extract (.osm.pbf) into the small static files TerraScope reads
instead of calling the public Overpass servers.

  python3 tools/build_osm_data.py nepal-latest.osm.pbf data/osm

Output (all JSON, served as static files):
  manifest.json        build time, OSM data time, tile size, file list
  facilities.json      every facility point in the area:  [[id, "n|w", lat, lon, {tags}], ...]
  t/<ix>_<iy>.json     lines and areas whose bounding box touches the tile (ix = floor(lon*10),
                       iy = floor(lat*10)):  {"ways": [[id, {tags}, [[lat, lon], ...]], ...]}

KEEP THE LISTS BELOW IN STEP WITH js/data/method.js (roads.motorable, waterways.kinds,
openSpace.osm, facilities.*.osm). tools/check-osm-data.js fails if they drift.
Needs: pip install osmium
"""
import json, math, os, sys
import osmium

TILE = 0.1  # degrees (~11 km)
ROAD = {'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service',
        'living_street', 'road', 'track', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link'}
WATER = {'river', 'stream', 'canal', 'drain', 'ditch'}
OPEN_LEISURE = {'park', 'playground', 'pitch', 'sports_centre', 'common', 'recreation_ground'}
OPEN_LANDUSE = {'recreation_ground', 'grass', 'meadow', 'village_green'}
FAC_AMENITY = {'hospital', 'clinic', 'doctors', 'health_post', 'pharmacy', 'school', 'college', 'university', 'police',
               'fire_station', 'marketplace', 'bank', 'atm', 'bus_station'}
FAC_HEALTHCARE = {'hospital', 'centre', 'clinic', 'health_post', 'doctor'}
FAC_SHOP = {'supermarket', 'department_store'}
KEEP = ('name', 'name:en', 'ref', 'highway', 'waterway', 'leisure', 'landuse', 'amenity', 'healthcare', 'shop',
        'public_transport', 'emergency', 'surface', 'width', 'lanes')


def slim(tags):
    return {k: tags[k] for k in KEEP if k in tags}


def is_line(t):
    return t.get('highway') in ROAD or t.get('waterway') in WATER


def is_open(t):
    return t.get('leisure') in OPEN_LEISURE or t.get('landuse') in OPEN_LANDUSE or t.get('amenity') == 'school'


def is_facility(t):
    return (t.get('amenity') in FAC_AMENITY or t.get('healthcare') in FAC_HEALTHCARE or t.get('shop') in FAC_SHOP
            or t.get('highway') == 'bus_stop' or t.get('public_transport') == 'station'
            or t.get('emergency') == 'assembly_point')


def r5(x):
    return round(x, 5)


def main(src, out):
    tiles, facilities, newest = {}, [], ''
    fp = osmium.FileProcessor(src, osmium.osm.NODE | osmium.osm.WAY).with_locations()
    for o in fp:
        t = o.tags
        if not any(True for _ in t):
            continue
        d = {tag.k: tag.v for tag in t}
        if o.timestamp and o.timestamp.isoformat() > newest:
            newest = o.timestamp.isoformat()
        if o.is_node():
            if is_facility(d) and o.location.valid():
                facilities.append([o.id, 'n', r5(o.location.lat), r5(o.location.lon), slim(d)])
            continue
        # ways
        try:
            pts = [(n.lat, n.lon) for n in o.nodes if n.location.valid()]
        except osmium.InvalidLocationError:
            continue
        if len(pts) < 2:
            continue
        lats, lons = [p[0] for p in pts], [p[1] for p in pts]
        if is_facility(d):
            facilities.append([o.id, 'w', r5((min(lats) + max(lats)) / 2), r5((min(lons) + max(lons)) / 2), slim(d)])
        closed = len(pts) > 3 and pts[0] == pts[-1]
        if not (is_line(d) or (closed and is_open(d))):
            continue
        rec = [o.id, slim(d), [[r5(a), r5(b)] for a, b in pts]]
        for ix in range(math.floor(min(lons) / TILE), math.floor(max(lons) / TILE) + 1):
            for iy in range(math.floor(min(lats) / TILE), math.floor(max(lats) / TILE) + 1):
                tiles.setdefault((ix, iy), []).append(rec)

    os.makedirs(os.path.join(out, 't'), exist_ok=True)
    dump = lambda path, obj: json.dump(obj, open(path, 'w'), separators=(',', ':'), ensure_ascii=False)
    for (ix, iy), ways in tiles.items():
        dump(os.path.join(out, 't', f'{ix}_{iy}.json'), {'ways': ways})
    dump(os.path.join(out, 'facilities.json'), facilities)
    import datetime
    dump(os.path.join(out, 'manifest.json'), {
        'built': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
        'osmTimestamp': newest, 'tileDegrees': TILE, 'tiles': len(tiles), 'facilities': len(facilities),
        'ways': sum(len(v) for v in tiles.values())})
    print(f'{len(tiles)} tiles, {len(facilities)} facilities')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
