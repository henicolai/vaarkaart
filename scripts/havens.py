#!/usr/bin/env python3
"""Havens uit de ENC-cellen (HRBFAC/SMCFAC met naam) -> data/havens.json"""
import json, glob, os, math, re, sys
from shapely.geometry import Polygon, LineString, Point
from shapely.strtree import STRtree
ENC = sys.argv[1] if len(sys.argv) > 1 else 'enc'
UIT = sys.argv[2] if len(sys.argv) > 2 else 'data/havens.json'
def dec(co, q):
    pts = []; lo = la = 0
    for i in range(0, len(co) - 1, 2):
        if q: lo += co[i]; la += co[i + 1]; pts.append((lo / q, la / q))
        else: pts.append((co[i], co[i + 1]))
    return pts
SOORT = {'1': 'roro-haven', '3': 'veerhaven', '4': 'vissershaven', '5': 'jachthaven', '6': 'marinehaven', '7': 'tankerhaven', '8': 'passagiershaven', '9': 'scheepswerf', '10': 'containerhaven', '11': 'bulkhaven', '12': 'zeilschool', '13': 'havenbasin'}
items = []
for f in sorted(glob.glob(os.path.join(ENC, '*.json'))):
    if re.match(r'(index|ienc-|1R7(WAD|EMS)|1R7[5-7][0-9A-Z]{3}I\.)', os.path.basename(f)): continue   # geen kaartcel, of een cel 'met diepte'
    d = json.load(open(f)); q = d.get('q') or 0
    for c, t, co, p in d['f']:
        p = p or {}
        if c not in ('HRBFAC', 'SMCFAC'): continue
        naam = (p.get('OBJNAM') or '').strip()
        if not naam: continue
        if t == 0: pt = (co[0], co[1])
        elif t == 2:
            pts = dec(co[0], q) if co else []
            if len(pts) < 3: continue
            try: pt = Polygon(pts).representative_point().coords[0]
            except Exception: continue
        else:
            pts = dec(co, q)
            if len(pts) < 2: continue
            pt = LineString(pts).interpolate(0.5, normalized=True).coords[0]
        cats = str(p.get('CATHAF', '')).split(',')
        soort = 'jachthaven' if (c == 'SMCFAC' or '5' in cats) else next((SOORT[x] for x in cats if x in SOORT), 'haven')
        inf = (p.get('INFORM') or '').strip()
        m = re.match(r'^\(\s*(\d+(?:[.,]\d+)?)\s*(?:-\s*(\d+(?:[.,]\d+)?))?\s*m?\s*\)$', inf)
        dmin = dmax = None
        if m:
            dmin = float(m.group(1).replace(',', '.')); dmax = float(m.group(2).replace(',', '.')) if m.group(2) else None
        if soort not in ('jachthaven', 'vissershaven'): continue   # alleen havens voor de recreatievaart
        if inf.startswith('GLN'): inf = ''
        items.append({'n': naam, 'lat': round(pt[1], 5), 'lon': round(pt[0], 5), 's': soort, 'd0': dmin, 'd1': dmax, 'i': inf if not m else ''})
def afst(a, b):
    return math.hypot((a['lon'] - b['lon']) * 111320 * math.cos(math.radians(a['lat'])), (a['lat'] - b['lat']) * 111320)
uit = []
for it in items:
    dub = next((o for o in uit if o['n'].lower() == it['n'].lower() and afst(o, it) < 1500), None)
    if dub:
        for k in ('d0', 'd1', 'i'):
            if dub.get(k) in (None, '') and it.get(k): dub[k] = it[k]
        continue
    uit.append(it)
# OpenStreetMap-jachthavens aanvullen (met telefoon, website, ligplaatsen, VHF waar bekend)
OSMH = 'data/osm/havens.json'
if os.path.exists(OSMH):
    n0 = len(uit)
    for h in json.load(open(OSMH)):
        if not h.get('n'): continue
        it = {'n': h['n'], 'lat': h['lat'], 'lon': h['lon'], 's': 'jachthaven', 'b': 'osm'}
        for k in ('pl', 'vhf', 'tel', 'web'):
            if h.get(k): it[k] = h[k]
        dub = next((o for o in uit if afst(o, it) < 300 or (o['n'].lower() == it['n'].lower() and afst(o, it) < 1000)), None)
        if dub:
            for k in ('pl', 'vhf', 'tel', 'web'):
                if it.get(k) and not dub.get(k): dub[k] = it[k]
            continue
        uit.append(it)
    print('OSM-havens toegevoegd', len(uit) - n0)
VN = 'route/vaarnet.json'
if os.path.exists(VN):
    vn = json.load(open(VN)); lijnen = []; namen = []
    for e in vn['e']:
        g = e[4]; pts = []; lo = la = 0
        for i in range(0, len(g), 2): lo += g[i]; la += g[i + 1]; pts.append((lo / 1e5, la / 1e5))
        if len(pts) >= 2: lijnen.append(LineString(pts)); namen.append(vn['namen'][e[3]])
    boom = STRtree(lijnen)
    for it in uit:
        p = Point(it['lon'], it['lat']); j = boom.nearest(p)
        if lijnen[j].distance(p) < 0.01 and namen[j]: it['v'] = namen[j]
for it in uit:
    for k in list(it):
        if it[k] in (None, ''): del it[k]
uit.sort(key=lambda x: x['n'].lower())
json.dump(uit, open(UIT, 'w'), separators=(',', ':'), ensure_ascii=False)
from collections import Counter
print(len(uit), 'havens', Counter(x['s'] for x in uit).most_common(6), 'met diepte', sum(1 for x in uit if 'd0' in x), os.path.getsize(UIT) // 1024, 'kB')
