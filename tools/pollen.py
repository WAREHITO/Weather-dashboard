"""Convert the two 2026 Ministry of Environment Durham tables to daily observations.

python tools/pollen.py 000453649.pdf 000453650.pdf > pollen-2026.json
Requires PyMuPDF. Layout and totals must match the published 2026 tables.
"""
import datetime
import json
import re
import sys
from pathlib import Path

import fitz

cities = json.loads((Path(__file__).resolve().parents[1] / "cities.json").read_text())
dates = [datetime.date(2026, 1, 1) + datetime.timedelta(days=i) for i in range(151)]


def read(path, species):
    with fitz.open(path) as pdf:
        page = pdf[0]
        assert species + "花粉測定値" in page.get_text() and "2026年" in page.get_text()
        words = page.get_text("words")

    def line(y):
        return sorted((right, value) for x, top, right, _, value, *_ in words if x > 170 and abs(top-y) < 4)

    names = [s.rstrip('*') for _, s in line(177)]
    totals = line(2455)
    assert len(names) == len(totals) == 28
    days = {s: y for x, y, _, _, s, *_ in words if x < 115 and re.fullmatch(r'\d+/\d+', s)}
    series = [[] for _ in names]
    for date in dates:
        cells = [None] * len(names)
        for right, s in line(days[f"{date.month}/{date.day}"]):
            if s == '欠測':
                continue
            col = min(range(len(names)), key=lambda i: abs(right-totals[i][0]))
            assert abs(right-totals[col][0]) < 4 and cells[col] is None
            cells[col] = float(s.replace(',', ''))
        for i, value in enumerate(cells):
            series[i].append(value)
    for name, values, (_, total) in zip(names, series, totals):
        assert round(sum(v for v in values if v is not None), 1) == float(total.replace(',', '')), name
    return names, series


names, cedar = read(sys.argv[1], 'スギ')
other, cypress = read(sys.argv[2], 'ヒノキ')
assert names == other
data = []
for name, sugi, hinoki in zip(names, cedar, cypress):
    # The report omits coordinates for some sites. Use municipality centres consistently.
    city, = [c for c in cities if c["name"] == name]
    data.append(dict(id=city["id"], cedar=sugi, cypress=hinoki))
print(json.dumps(data, separators=(',', ':')))
