"""Extract Japan prefectural boundaries and nearby lakes from Natural Earth 10m.

Run from the repository root with Python 3 and Shapely 2:
python tools/radar_basemap.py ne_10m_admin_1_states_provinces_lines.geojson ne_10m_lakes.geojson
"""
import json
import sys
import shapely as geo

def features(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)["features"]

def compact(line):
    return [[round(x, 4), round(y, 4)] for x, y in line.coords]

bounds = geo.box(119, 20, 150, 49)
borders, lakes = [], []
for feature in features(sys.argv[1]):
    if feature["properties"]["ADM0_A3"] == "JPN":
        for part in geo.get_parts(geo.geometry.shape(feature["geometry"]).simplify(.003)):
            borders.append(compact(part))

for feature in features(sys.argv[2]):
    lake = geo.geometry.shape(feature["geometry"])
    if bounds.intersects(lake):
        for part in geo.get_parts(lake.simplify(.003)):
            lakes.append(compact(part.exterior))

with open("basemap.json", "w", encoding="utf-8") as f:
    json.dump(dict(borders=borders,lakes=lakes), f, separators=(",",":"))
