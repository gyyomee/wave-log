"""Generate static regional ODbL coastline tiles from the official WGS84 OSM downloads."""
import argparse
from collections import Counter
from contextlib import contextmanager
import gzip
import hashlib
import json
import math
from pathlib import Path
import re
from zipfile import ZipFile

import shapefile
from shapely import box, contains_xy, make_valid, prepare, union_all
from shapely.geometry import shape

ROOT = Path(__file__).resolve().parents[2]
SOURCE = 'https://osmdata.openstreetmap.de/download/'
ARCHIVES = {'coastlines': 'coastlines-split-4326.zip', 'land': 'land-polygons-split-4326.zip'}
TILE_SPAN = 0.125
LAT_HALO_M = 3500
SCALE = 1_000_000
ATTRIBUTION = 'OpenStreetMap contributors'


def overlaps(a, b):
    return a[0] <= b[2] and b[0] <= a[2] and a[1] <= b[3] and b[1] <= a[3]


def tiles(regions):
    for region in regions:
        w, s, e, n = region['bounds']
        if not (-180 <= w < e <= 180 and -85 < s < n < 85):
            raise ValueError('Use bounded non-wrapping WGS84 rectangles; split at +/-180')
        for ix in range(math.ceil((e-w)/TILE_SPAN)):
            for iy in range(math.ceil((n-s)/TILE_SPAN)):
                x, y = w + ix*TILE_SPAN, s + iy*TILE_SPAN
                yield {'id': f"{region['id']}-{ix}-{iy}", 'region': region['name'],
                       'bounds': [round(v, 7) for v in [x, y, min(e, x+TILE_SPAN), min(n, y+TILE_SPAN)]]}


def windows(bounds):
    w, s, e, n = bounds
    pad_y = LAT_HALO_M/110_500
    pad_x = pad_y/math.cos(math.radians(max(abs(s), abs(n))+pad_y))
    return [(max(-180, w-pad_x+i), s-pad_y, min(180, e+pad_x+i), n+pad_y)
            for i in [-360, 0, 360] if w-pad_x+i < 180 and e+pad_x+i > -180]


@contextmanager
def shapes(path, types):
    with ZipFile(path) as archive:
        candidates = [name for name in archive.namelist() if name.endswith('.shp')]
        if len(candidates) != 1:
            raise ValueError(f'Expected a single shapefile in {path}')
        name = candidates[0]
        projection = archive.read(name[:-4]+'.prj').decode('ascii')
        if 'GEOGCS' not in projection or 'PROJCS' in projection or not re.search(r'WGS[_ ](?:19)?84|WGS 1984|WGS_1984', projection):
            raise ValueError(f'Expected WGS84 geographic coordinates, got {projection}')
        with archive.open(name) as stream, shapefile.Reader(shp=stream) as reader:
            if reader.shapeType not in types:
                raise ValueError(f'Unexpected shapefile geometry type: {reader.shapeType}')
            yield reader


def read_regional(path, types, regions, consume):
    with shapes(path, types) as reader:
        bounds = [b for region in regions for b in region['windows']]
        for entry in reader.iterShapes():
            if entry.shapeType == shapefile.NULL:
                continue
            if entry.shapeType not in types or not all(math.isfinite(v) for v in entry.bbox):
                raise ValueError(f'Invalid shape {entry.oid}')
            if not any(overlaps(entry.bbox, b) for b in bounds):
                continue
            for region in regions:
                hit = [b for b in region['windows'] if overlaps(entry.bbox, b)]
                if hit:
                    consume(region, entry, hit)


def land_shape(region, entry, hit):
    polygon = shape(entry.__geo_interface__)
    if not polygon.is_valid:
        polygon = make_valid(polygon)
    # Check both sides locally, including overlaps at split polygon edges.
    region['parts'].extend(polygon.intersection(box(*b)) for b in hit)


def line_parts(region, entry, _hit):
    stops = [*entry.parts, len(entry.points)]
    for i in range(len(stops)-1):
        points = entry.points[stops[i]:stops[i+1]]
        if len(points) < 2 or any(not (-180 <= x <= 180 and -90 <= y <= 90) for x, y in points):
            raise ValueError(f'Invalid coastline part in shape {entry.oid}')
        region['lines'].append(points)


def tests_for_segment(a, b):
    dx = (b[0]-a[0]+180) % 360-180
    dy = b[1]-a[1]
    latitude = (a[1]+b[1])/2
    c = math.cos(math.radians(latitude))
    sx, sy = dx*c, dy
    length = math.hypot(sx, sy)
    if length == 0:
        return None
    # Test both sides at two distances and at both ends and the center.
    tests = []
    for t in [.2, .5, .8]:
        for radius in [4, 14]:
            nx, ny = sy/length*radius/(111_195*c), -sx/length*radius/111_195
            for side in [1, -1]:
                x = (a[0]+dx*t+nx*side+180) % 360-180
                tests.append((x, a[1]+dy*t+ny*side))
    return tests


def directed_segments(region, region_tiles):
    prepared_land = union_all(region['parts'])
    prepare(prepared_land)
    for line in region['lines']:
        existing = {tile['id']: None for tile in region_tiles}
        for a, b in zip(line, line[1:]):
            pa, pb = ([round(v*SCALE) for v in p] for p in [a, b])
            if pa == pb:
                continue
            dlon = (b[0]-a[0]+180) % 360-180
            extent = (min(a[0], a[0]+dlon), min(a[1],b[1]), max(a[0],a[0]+dlon), max(a[1],b[1]))
            relevant = {tile['id'] for tile in region_tiles
                        if any(overlaps((extent[0]+i,extent[1],extent[2]+i,extent[3]), w)
                               for i in [-360,0,360] for w in tile['windows'])}
            side = 0
            if relevant:
                tests = tests_for_segment(a, b)
                if tests:
                    xs, ys = zip(*tests)
                    ground = list(contains_xy(prepared_land, xs, ys))
                    if all(not v for v in ground[::2]) and all(ground[1::2]):
                        side = 1  # Water right of original line.
                    elif all(ground[::2]) and all(not v for v in ground[1::2]):
                        side = -1
            for tile in region_tiles:
                key = tile['id']
                run = existing[key]
                if key not in relevant:
                    existing[key] = None
                elif run is not None and run[0] == side:
                    run[1].append(pb)
                else:
                    run = [side, [pa,pb]]
                    tile['lines'].append(run)
                    existing[key] = run


def save(file, payload):
    raw = (json.dumps(payload, ensure_ascii=False, separators=(',', ':'))+'\n').encode()
    file.write_bytes(raw)
    return {'bytes': len(raw), 'gzipBytes': len(gzip.compress(raw, compresslevel=9, mtime=0))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--coastlines', type=Path, required=True)
    parser.add_argument('--land', type=Path, required=True)
    parser.add_argument('--version', required=True, help='Date in the downloaded archives (YYYYMMDD)')
    parser.add_argument('--regions', type=Path, default=Path(__file__).with_name('regions.json'))
    parser.add_argument('--out', type=Path, default=ROOT/'public'/'coastline')
    args = parser.parse_args()
    if not re.fullmatch(r'[0-9]{8}', args.version):
        parser.error('--version must be YYYYMMDD')
    sources = {}
    for key, source_file in [('coastlines',args.coastlines),('land',args.land)]:
        digest = hashlib.sha256()
        with source_file.open('rb') as file:
            for block in iter(lambda: file.read(1024 * 1024), b''):
                digest.update(block)
        sources[key] = {'url': SOURCE+ARCHIVES[key], 'sha256': digest.hexdigest(), 'bytes': source_file.stat().st_size}
    version = args.version+'-'+sources['coastlines']['sha256'][:10]+'-'+sources['land']['sha256'][:10]
    specs = json.loads(args.regions.read_text())
    if not specs or len({r['id'] for r in specs}) != len(specs) or any(not re.fullmatch(r'[a-z0-9-]+',r['id']) for r in specs):
        parser.error('Expected unique lowercase region IDs')
    output = list(tiles(specs))
    for tile in output:
        tile.update(windows=windows(tile['bounds']), lines=[])
    for region in specs:
        region.update(windows=windows(region['bounds']), parts=[], lines=[])
    read_regional(args.land,{shapefile.POLYGON},specs,land_shape)
    read_regional(args.coastlines,{shapefile.POLYLINE},specs,line_parts)
    for region in specs:
        directed_segments(region,[t for t in output if t['id'].startswith(region['id']+'-')])
    if not any(t['lines'] for t in output):
        raise ValueError('No coastline in specified regions')
    args.out.mkdir(parents=True, exist_ok=True)
    available = []
    for tile in output:
        if not tile['lines']:
            continue
        counts = Counter()
        for side, line in tile['lines']:
            counts[str(side)] += len(line)-1
        vals = {k: tile[k] for k in ('id','region','bounds')}
        digest = hashlib.sha256(json.dumps(tile['lines'],separators=(',',':')).encode()).hexdigest()[:12]
        file = tile['id']+'-'+digest+'.json'
        measurements = save(args.out/file,{'schema':1,'id':tile['id'],'scale':SCALE,'lines':tile['lines']})
        available.append({**vals,'file':file,'segments':dict(counts),**measurements})
        print(file, measurements, dict(counts))
    manifest = {'schema':1,'version':version,'crs':'EPSG:4326','license':'ODbL-1.0',
                'attribution':ATTRIBUTION,'sources':sources,'tiles':available}
    print('manifest.json',save(args.out/'manifest.json',manifest))


if __name__ == '__main__':
    main()
