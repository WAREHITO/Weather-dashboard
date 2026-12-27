"""python tools/locations.py localgovjp-utf8.csv common_const_area.json"""
import csv, json, sys

with open(sys.argv[1], encoding="utf-8-sig") as source:
    rows = list(csv.DictReader(source))
with open(sys.argv[2]) as source:
    areas = json.load(source)

offices = {}
for code, area in areas["class20s"].items():
    parent = areas["class15s"][area["parent"]]["parent"]
    offices[code] = areas["class10s"][parent]["parent"]

changes = {"22131": ("22138","中央区","ちゅうおうく"),
           "22136": ("22139","浜名区","はまなく"),
           "22137": ("22140","天竜区","てんりゅうく")}
points = {"13201": (35.6669,139.3160), "13104": (35.6896,139.6917)}
parents = {r["city"]: r["cid"].zfill(5) for r in rows if r["city"].endswith("市")}
cities = []
for r in rows:
    key = r["cid"].zfill(5)
    if "22131" <= key <= "22137":
        if key not in changes:
            continue
        key, name, kana = changes[key]
        r.update(city="浜松市 "+name, citykana="はままつし "+kana)
    municipal = parents[r["city"].split()[0]] if " " in r["city"] else key
    codes = [k for k in offices if k.startswith(key)]
    if not codes:
        codes = [k for k in offices if k.startswith(municipal)]
    if not codes and key in ("28100","34100"):
        codes = [k for k in offices if k.startswith(key[:3])]
    assert codes and len({offices[k] for k in codes}) == 1, (key,codes)
    lat,lon = points.get(key,(round(float(r["lat"]),6),round(float(r["lng"]),6)))
    assert 24 < lat < 46 and 122 < lon < 146
    cities.append(dict(id=key,pref=r["pref"],name=r["city"].replace(" ",""),kana=r["citykana"].replace(" ",""),
                       lat=lat,lon=lon,office=offices[codes[0]],areas={k:areas["class20s"][k]["name"] for k in codes}))
assert len(cities) == len({r["id"] for r in cities}) == 1912
with open("cities.json","w") as dest:
    dest.write("[\n"+",\n".join(json.dumps(c,ensure_ascii=False,separators=(",",":")) for c in cities)+"\n]\n")
