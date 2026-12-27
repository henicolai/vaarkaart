#!/usr/bin/env python3
"""Lijst van alle bruggen en sluizen uit de ENC-cellen (enc/) -> data/bruggen.json"""
import json, glob, os, math, sys, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import osm_hoogte
from shapely.geometry import Polygon, LineString, Point
from shapely.strtree import STRtree

ENC = sys.argv[1] if len(sys.argv) > 1 else 'enc'
UIT = sys.argv[2] if len(sys.argv) > 2 else 'data/bruggen.json'
VN = 'route/vaarnet.json'

def dec(co, q):
    pts = []; lo = la = 0
    for i in range(0, len(co) - 1, 2):
        if q: lo += co[i]; la += co[i + 1]; pts.append((lo / q, la / q))
        else: pts.append((co[i], co[i + 1]))
    return pts
SOORT = {'1': 'vast', '2': 'beweegbaar', '3': 'draaibrug', '4': 'hefbrug', '5': 'basculebrug', '6': 'pontonbrug', '7': 'ophaalbrug', '8': 'transportbrug', '9': 'loopbrug', '10': 'viaduct', '11': 'aquaduct', '12': 'hangbrug'}
BEWEEG = {'2', '3', '4', '5', '7', '8'}

items = []
for f in sorted(glob.glob(os.path.join(ENC, '*.json'))):
    if re.match(r'(index|ienc-|1R7(WAD|EMS)|1R7[5-7][0-9A-Z]{3}I\.)', os.path.basename(f)): continue   # geen kaartcel, of een cel 'met diepte'
    d = json.load(open(f)); q = d.get('q') or 0
    for c, t, co, p in d['f']:
        p = p or {}
        if c not in ('BRIDGE', 'LOKBSN'): continue
        if t == 0: pt = (co[0], co[1])
        elif t == 1:
            pts = dec(co, q)
            if len(pts) < 2: continue
            pt = LineString(pts).interpolate(0.5, normalized=True).coords[0]
        else:
            pts = dec(co[0], q) if co else []
            if len(pts) < 3: continue
            try: pt = Polygon(pts).representative_point().coords[0]
            except Exception: continue
        if c == 'BRIDGE':
            cat = str(p.get('CATBRG', '1')).split(',')[0]
            beweeg = cat in BEWEEG or p.get('VERCCL') is not None or p.get('VERCOP') is not None
            hd = p.get('VERCCL') if p.get('VERCCL') is not None else p.get('VERCLR')
            items.append({'t': 'brug', 'n': (p.get('OBJNAM') or '').strip(), 'lat': round(pt[1], 5), 'lon': round(pt[0], 5),
                          'h': hd, 'ho': p.get('VERCOP'), 'b': p.get('HORCLR'),
                          'bw': 1 if beweeg else 0, 's': SOORT.get(cat, 'brug') if not (beweeg and cat == '1') else 'beweegbare brug', 'i': (p.get('NINFOM') or '').strip()})
        else:
            items.append({'t': 'sluis', 'n': (p.get('OBJNAM') or '').strip(), 'lat': round(pt[1], 5), 'lon': round(pt[0], 5), 'i': (p.get('NINFOM') or '').strip()})
print('ruw', len(items))

# samenvoegen: zelfde soort binnen 60 m (bruggen in overlappende cellen of meerdere delen)
def afst(a, b):
    return math.hypot((a['lon'] - b['lon']) * 111320 * math.cos(math.radians(a['lat'])), (a['lat'] - b['lat']) * 111320)
raster = {}; uit = []
for it in items:
    k = (round(it['lat'] / 0.001), round(it['lon'] / 0.0015)); dub = None
    for dk in [(a, b) for a in (-1, 0, 1) for b in (-1, 0, 1)]:
        for j in raster.get((k[0] + dk[0], k[1] + dk[1]), []):
            o = uit[j]
            if o['t'] == it['t'] and afst(o, it) < (150 if it['t'] == 'sluis' else 60) and (not it['n'] or not o['n'] or it['n'] == o['n']): dub = o; break
        if dub: break
    if dub:
        for f in ('n', 'h', 'ho', 'b', 'i'):
            if not dub.get(f) and it.get(f): dub[f] = it[f]
        if it['t'] == 'brug' and it.get('h') is not None and dub.get('h') is not None: dub['h'] = min(dub['h'], it['h'])
        continue
    raster.setdefault(k, []).append(len(uit)); uit.append(dict(it))

# OSM-bruggen over OSM-vaarwegen (Friesland e.d.) aanvullen
if os.path.exists('data/osm/bruggen.json') and os.path.exists('data/osm/vaarwegen.json'):
    vw = [LineString(w['p']) for w in json.load(open('data/osm/vaarwegen.json')) if len(w['p']) >= 2]
    vb = STRtree(vw); n0 = len(uit)
    def num(v):
        try: return float(str(v).replace(',', '.').split()[0].rstrip('m'))
        except Exception: return None
    for b in json.load(open('data/osm/bruggen.json')):
        if len(b['p']) < 2: continue
        lg = LineString(b['p']); x = None
        for j in vb.query(lg):
            if vw[j].intersects(lg): x = vw[j].intersection(lg).representative_point(); break
        if x is None: continue
        hh, ho = num(b.get('h')), num(b.get('ho'))
        if hh is None:
            z = osm_hoogte.zoek(x.y, x.x)
            if z:
                hh = float(z[0]) if z[0] is not None else None
                if ho is None and z[1] is not None: ho = float(z[1])
        bb = num(b.get('b')) or osm_hoogte.breedte(x.y, x.x)
        it = {'t': 'brug', 'n': b.get('n', ''), 'lat': round(x.y, 5), 'lon': round(x.x, 5), 'h': hh, 'ho': ho, 'bw': 1 if (b.get('mv') or ho) else 0,
              's': {'bascule': 'basculebrug', 'swing': 'draaibrug', 'lift': 'hefbrug', 'drawbridge': 'ophaalbrug'}.get(b.get('mv'), 'beweegbare brug' if b.get('mv') else 'vast'), 'bron': 'osm'}
        if bb: it['b'] = bb
        if b.get('vhf'): it['vhf'] = b['vhf']
        k = (round(it['lat'] / 0.001), round(it['lon'] / 0.0015))
        if any(afst(uit[j], it) < 80 for dk in [(a, c) for a in (-1, 0, 1) for c in (-1, 0, 1)] for j in raster.get((k[0] + dk[0], k[1] + dk[1]), []) if uit[j]['t'] == 'brug'): continue
        raster.setdefault(k, []).append(len(uit)); uit.append(it)
    print('OSM-bruggen toegevoegd', len(uit) - n0)
    n1 = len(uit)
    for s_ in json.load(open('data/osm/sluizen.json')) if os.path.exists('data/osm/sluizen.json') else []:
        it = {'t': 'sluis', 'n': s_.get('n', ''), 'lat': s_['lat'], 'lon': s_['lon'], 'bron': 'osm'}
        k = (round(it['lat'] / 0.001), round(it['lon'] / 0.0015))
        if any(afst(uit[j], it) < 200 for dk in [(a, c) for a in (-1, 0, 1) for c in (-1, 0, 1)] for j in raster.get((k[0] + dk[0], k[1] + dk[1]), []) if uit[j]['t'] == 'sluis'): continue
        raster.setdefault(k, []).append(len(uit)); uit.append(it)
    print('OSM-sluizen toegevoegd', len(uit) - n1)

# vaarweg erbij (dichtstbijzijnde hartlijn uit het vaarwegennet)
if os.path.exists(VN):
    vn = json.load(open(VN)); lijnen = []; namen = []
    for e in vn['e']:
        g = e[4]; pts = []; lo = la = 0
        for i in range(0, len(g), 2): lo += g[i]; la += g[i + 1]; pts.append((lo / 1e5, la / 1e5))
        if len(pts) >= 2: lijnen.append(LineString(pts)); namen.append(vn['namen'][e[3]])
    boom = STRtree(lijnen)
    for it in uit:
        p = Point(it['lon'], it['lat'])
        j = boom.nearest(p)
        if lijnen[j].distance(p) < 0.003 and namen[j]: it['v'] = namen[j]
# zonder naam: beschrijvend
for it in uit:
    if not it['n']:
        it['n'] = ('Sluis' if it['t'] == 'sluis' else ('Beweegbare brug' if it.get('bw') else 'Vaste brug')) + (' (' + it['v'] + ')' if it.get('v') else '')
        it['nn'] = 1
    for k in list(it):
        if it[k] in (None, '', 0) and k not in ('bw',): del it[k]
uit.sort(key=lambda x: (x.get('nn', 0), x['n']))
os.makedirs(os.path.dirname(UIT), exist_ok=True)
json.dump(uit, open(UIT, 'w'), separators=(',', ':'), ensure_ascii=False)
print('bruggen', sum(1 for x in uit if x['t'] == 'brug'), 'sluizen', sum(1 for x in uit if x['t'] == 'sluis'), 'met naam', sum(1 for x in uit if not x.get('nn')), os.path.getsize(UIT) // 1024, 'kB')
