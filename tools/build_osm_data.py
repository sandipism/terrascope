#!/usr/bin/env python3
"""Turns an OpenStreetMap extract (.osm.pbf) into the small static files TerraScope reads
instead of calling the public Overpass servers.

  python3 tools/build_osm_data.py nepal-latest.osm.pbf data/osm

Output (all JSON, served as static files):
  manifest.json        build time, OSM data time, tile size, file list
  facilities.json      every facility point in the area:  [[id, "n|w", lat, lon, {tags}], ...]
  t/<ix>_<iy>.json     lines and areas whose bounding box touches the tile (ix = floor(lon*10),
                       iy = floor(lat*10)):  {"ways": [[id, {tags}, [[lat, lon], ...]], ...]}
  pw/<ix>_<iy>.json    existing power: {"lines": [[id, {tags}, [[lat, lon], ...]], ...], "points": [[id, lat, lon, {tags}], ...]}
  fp/<ix>_<iy>.json    planned / under-construction features (highway, railway, power, aeroway = proposed or
                       construction, landuse=construction): {"lines": [...], "areas": [[id, {tags}, [[lat, lon], ...]], ...]}
  lu/<ix>_<iy>.json    land-use / protected-area / natural polygons, clipped to the tile and simplified
                       (~3 m), for "what is at this point":
                       {"areas": [[{tags}, area_m2, [[ring, hole, ...], ...]], ...]}  ring = [[lat, lon], ...]

KEEP THE LISTS BELOW IN STEP WITH js/data/method.js (roads.motorable, waterways.kinds,
openSpace.osm, facilities.*.osm). tools/check-osm-data.js fails if they drift.
Needs: pip install osmium shapely
"""
import json, math, os, sys
import osmium
import shapely
from shapely.geometry import Polygon, MultiPolygon, GeometryCollection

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
# Must match the is_in query in js/data/sources/overpass.js (fetchLandUse).
LU_BOUNDARY = {'protected_area', 'national_park'}
LU_NATURAL = {'water', 'wetland', 'wood', 'glacier', 'scrub', 'grassland', 'bare_rock'}
LU_KEEP = ('landuse', 'boundary', 'leisure', 'natural', 'name', 'name:en', 'int_name', 'protect_class')
# Must match power.lineKinds / power.pointKinds / future.osm in js/data/method.js.
POWER_LINE = {'line', 'minor_line', 'cable'}
POWER_POINT = {'substation', 'plant'}
FUTURE_KEYS = {'highway', 'railway', 'power', 'aeroway'}
FUTURE_STATES = {'construction', 'proposed'}
FUTURE_LANDUSE = {'construction'}
KEEP_PW = ('name', 'name:en', 'ref', 'power', 'voltage', 'circuits', 'cables', 'operator', 'location', 'plant:source', 'plant:output:electricity')
KEEP_FP = ('name', 'name:en', 'ref', 'highway', 'railway', 'power', 'aeroway', 'landuse', 'construction', 'proposed',
           'voltage', 'operator', 'start_date', 'opening_date', 'lanes', 'width')
SIMPLIFY_DEG = 0.00003  # ~3 m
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


def is_future(t):
    return any(t.get(k) in FUTURE_STATES for k in FUTURE_KEYS) or t.get('landuse') in FUTURE_LANDUSE


def is_power_line(t):
    return t.get('power') in POWER_LINE and t.get('location') not in ('underground', 'underwater') or t.get('power') == 'cable'


def is_power_point(t):
    return t.get('power') in POWER_POINT


def pick(d, keys):
    return {k: d[k] for k in keys if k in d}


def is_landuse(t):
    return ('landuse' in t or t.get('boundary') in LU_BOUNDARY or t.get('leisure') == 'nature_reserve'
            or t.get('natural') in LU_NATURAL)


def polys(g):
    if isinstance(g, Polygon):
        return [g] if not g.is_empty else []
    if isinstance(g, (MultiPolygon, GeometryCollection)):
        return [p for part in g.geoms for p in polys(part)]
    return []


def ring(coords):
    return [[round(y, 5), round(x, 5)] for x, y in coords]


def build_landuse(src, out):
    """Second pass: assemble polygons (ways and multipolygon relations), clip each to the 0.1 degree
    tiles it touches and write one file per tile. Tiles hold ready-made JSON strings to save memory."""
    wkb = osmium.geom.WKBFactory()
    tiles, count = {}, 0
    fp = osmium.FileProcessor(src, osmium.osm.NODE | osmium.osm.WAY | osmium.osm.RELATION | osmium.osm.AREA).with_areas()
    for o in fp:
        if not o.is_area():
            continue
        d = {tag.k: tag.v for tag in o.tags}
        if not is_landuse(d):
            continue
        try:
            g = shapely.from_wkb(wkb.create_multipolygon(o))
            if not g.is_valid:
                g = g.buffer(0)
        except Exception:
            continue
        if g.is_empty:
            continue
        area_m2 = round(g.area * 110574 * 111320 * math.cos(math.radians(g.centroid.y)))
        g = g.simplify(SIMPLIFY_DEG, preserve_topology=True)
        tags = {k: d[k] for k in LU_KEEP if k in d}
        minx, miny, maxx, maxy = g.bounds
        count += 1
        for ix in range(math.floor(minx / TILE), math.floor(maxx / TILE) + 1):
            for iy in range(math.floor(miny / TILE), math.floor(maxy / TILE) + 1):
                piece = shapely.clip_by_rect(g, ix * TILE, iy * TILE, (ix + 1) * TILE, (iy + 1) * TILE)
                rings = [[ring(p.exterior.coords)] + [ring(h.coords) for h in p.interiors] for p in polys(piece)]
                if rings:
                    tiles.setdefault((ix, iy), []).append(json.dumps([tags, area_m2, rings], separators=(',', ':'), ensure_ascii=False))
    os.makedirs(os.path.join(out, 'lu'), exist_ok=True)
    for (ix, iy), items in tiles.items():
        with open(os.path.join(out, 'lu', f'{ix}_{iy}.json'), 'w') as f:
            f.write('{"areas":[' + ','.join(items) + ']}')
    return len(tiles), count


def r5(x):
    return round(x, 5)


def main(src, out):
    tiles, facilities, newest = {}, [], ''
    pw, fut = {}, {}
    add = lambda store, ix, iy, key, rec: store.setdefault((ix, iy), {'lines': [], 'points': [], 'areas': []})[key].append(rec)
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
            if o.location.valid() and is_power_point(d):
                add(pw, math.floor(o.location.lon / TILE), math.floor(o.location.lat / TILE), 'points',
                    [o.id, r5(o.location.lat), r5(o.location.lon), pick(d, KEEP_PW)])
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
        spread = lambda store, key, rec: [add(store, ix, iy, key, rec)
                                          for ix in range(math.floor(min(lons) / TILE), math.floor(max(lons) / TILE) + 1)
                                          for iy in range(math.floor(min(lats) / TILE), math.floor(max(lats) / TILE) + 1)]
        coords = [[r5(a), r5(b)] for a, b in pts]
        if is_power_point(d) and closed:  # substation / plant drawn as an area: keep its centre
            add(pw, math.floor(((min(lons) + max(lons)) / 2) / TILE), math.floor(((min(lats) + max(lats)) / 2) / TILE), 'points',
                [o.id, r5((min(lats) + max(lats)) / 2), r5((min(lons) + max(lons)) / 2), pick(d, KEEP_PW)])
        elif is_power_line(d):
            spread(pw, 'lines', [o.id, pick(d, KEEP_PW), coords])
        if is_future(d):
            spread(fut, 'areas' if closed and d.get('landuse') in FUTURE_LANDUSE else 'lines', [o.id, pick(d, KEEP_FP), coords])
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
    for name, store, keys in (('pw', pw, ('lines', 'points')), ('fp', fut, ('lines', 'areas'))):
        os.makedirs(os.path.join(out, name), exist_ok=True)
        for (ix, iy), v in store.items():
            dump(os.path.join(out, name, f'{ix}_{iy}.json'), {k: v[k] for k in keys})
    lu_tiles, lu_areas = build_landuse(src, out)
    import datetime
    dump(os.path.join(out, 'manifest.json'), {
        'landuse': True, 'power': True, 'future': True, 'powerTiles': len(pw), 'futureTiles': len(fut), 'landuseTiles': lu_tiles, 'landuseAreas': lu_areas,
        'built': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
        'osmTimestamp': newest, 'tileDegrees': TILE, 'tiles': len(tiles), 'facilities': len(facilities),
        'ways': sum(len(v) for v in tiles.values())})
    print(f'{len(tiles)} tiles, {len(facilities)} facilities, {lu_areas} land-use areas in {lu_tiles} tiles, {len(pw)} power tiles, {len(fut)} planned-project tiles')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
