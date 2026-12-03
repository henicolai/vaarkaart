#!/usr/bin/env python3
"""Waterdieptemetingen provincie Fryslân (raaien in vaarwegen en meren, laatste 8 jaar; publiek domein)
-> data/frdiepte/<blok>.json: mediane waterdiepte per vak van 40x40 m (RD), per blok van 10x10 km.
diepteecht = diepte t.o.v. het waterpeil (negatief = water); wij slaan de waterdiepte positief op."""
import json, os, sys, time, math, urllib.request, urllib.parse
from concurrent.futures import ThreadPoolExecutor
from collections import defaultdict
import numpy as np

F = 'https://gisportaal.fryslan.nl/server/rest/services/Hosted/Water_Dieptemetingen_laatste_8_jaar/FeatureServer/0/query'
VAK = 40
BLOK = 10000

def q(params, poging=0):
    url = F + '?' + urllib.parse.urlencode(dict(params, f='json'))
    try:
        with urllib.request.urlopen(url, timeout=120) as r: return json.load(r)
    except Exception as e:
        if poging < 4: time.sleep(5 * (poging + 1)); return q(params, poging + 1)
        raise

st = q({'where': '1=1', 'outStatistics': json.dumps([{'statisticType': 'min', 'onStatisticField': 'objectid', 'outStatisticFieldName': 'lo'},
                                                     {'statisticType': 'max', 'onStatisticField': 'objectid', 'outStatisticFieldName': 'hi'}])})
lo, hi = st['features'][0]['attributes']['lo'], st['features'][0]['attributes']['hi']
print('objectid', lo, hi, flush=True)
STAP = 2000
def stuk(a):
    d = q({'where': f'objectid >= {a} AND objectid < {a + STAP} AND statusactueel = 1', 'outFields': 'x,y,diepteecht,peildatum',
           'returnGeometry': 'false'})
    return [(f['attributes']['x'], f['attributes']['y'], f['attributes']['diepteecht'], f['attributes']['peildatum']) for f in d.get('features', [])
            if f['attributes']['diepteecht'] is not None]
vakken = defaultdict(list); datum = {}
n = 0; t0 = time.time()
with ThreadPoolExecutor(8) as ex:
    for i, res in enumerate(ex.map(stuk, range(lo, hi + 1, STAP))):
        for x, y, d, pd in res:
            if d > 1 or d < -15: continue
            k = (int(x // VAK), int(y // VAK)); vakken[k].append((-d, x, y))
            if pd and (k not in datum or pd > datum[k]): datum[k] = pd
        n += len(res)
        if i % 100 == 0: print(' ', i, n, len(vakken), int(time.time() - t0), 's', flush=True)
print('punten', n, 'vakken', len(vakken), flush=True)

# RD -> WGS84 (benadering van Schreutelkamp & Strang van Hees, ~1 m nauwkeurig)
def rd2wgs(x, y):
    dx = (x - 155000) * 1e-5; dy = (y - 463000) * 1e-5
    Kp = [(0,1,3235.65389),(2,0,-32.58297),(0,2,-0.2475),(2,1,-0.84978),(0,3,-0.0665),(2,2,-0.01709),(1,0,-0.00738),(4,0,0.0053),(2,3,-0.00039),(4,1,0.00033),(1,1,-0.00012)]
    Lp = [(1,0,5260.52916),(1,1,105.94684),(1,2,2.45656),(3,0,-0.81885),(1,3,0.05594),(3,1,-0.05607),(0,1,0.01199),(3,2,-0.00256),(1,4,0.00128),(0,2,0.00022),(2,0,-0.00022),(5,0,0.00026)]
    la = 52.15517440 + sum(c * dx**p * dy**q for p, q, c in Kp) / 3600
    lo = 5.38720621 + sum(c * dx**p * dy**q for p, q, c in Lp) / 3600
    return la, lo

uitmap = 'data/frdiepte'; os.makedirs(uitmap, exist_ok=True)
for f in os.listdir(uitmap): os.remove(os.path.join(uitmap, f))
blokken = defaultdict(list)
for (i, j), pts in vakken.items():
    ds = [p[0] for p in pts]
    # plaats: het echte meetpunt met de mediane diepte (niet het midden van het vak, dat kan op de oever liggen)
    med = float(np.median(ds)); m = min(pts, key=lambda p: abs(p[0] - med))
    x, y = m[1], m[2]
    la, lo = rd2wgs(x, y)
    pd = datum.get((i, j))
    jaar = time.gmtime(pd / 1000).tm_year if pd else None
    blokken[(int(x // BLOK), int(y // BLOK))].append([round(la, 6), round(lo, 6), round(med, 1), round(float(min(ds)), 1), jaar])
index = {}
for (bx, by), rijen in blokken.items():
    naam = f'{bx}_{by}'
    json.dump(rijen, open(f'{uitmap}/{naam}.json', 'w'), separators=(',', ':'))
    la0, lo0 = rd2wgs(bx * BLOK, by * BLOK); la1, lo1 = rd2wgs((bx + 1) * BLOK, (by + 1) * BLOK)
    index[naam] = [round(min(la0, la1) - 0.01, 3), round(min(lo0, lo1) - 0.01, 3), round(max(la0, la1) + 0.01, 3), round(max(lo0, lo1) + 0.01, 3), len(rijen)]
json.dump({'bron': 'Provincie Fryslân, Waterdieptemetingen (laatste 8 jaar), publiek domein. Diepte t.o.v. het waterpeil; niet voor navigatie.',
           'vak': VAK, 'velden': ['lat', 'lon', 'mediaan', 'minste', 'jaar'], 'blokken': index}, open(f'{uitmap}/index.json', 'w'), separators=(',', ':'))
print('blokken', len(index), 'grootte', sum(os.path.getsize(f'{uitmap}/{f}') for f in os.listdir(uitmap)) // 1024, 'kB')
