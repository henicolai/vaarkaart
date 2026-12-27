"""Doorvaarthoogte voor OSM-bruggen zonder hoogte: van een zeekaartpunt (seamark) of vaarwegstuk vlakbij,
of van een ENC-brug vlakbij. Gebruikt door vaarnet.py en bruggen.py."""
import json, math, os, glob, re
from collections import defaultdict

def _num(v):
    try: return float(str(v).replace(',', '.').split(';')[0].split()[0].rstrip('m'))
    except Exception: return None

def _laad(enc='enc'):
    pts = []
    if os.path.exists('data/osm/hoogtes.json'):
        for h in json.load(open('data/osm/hoogtes.json')):
            pts.append((h['lat'], h['lon'], _num(h.get('h')), _num(h.get('ho')), 'osm', _num(h.get('b'))))
    if os.path.exists('data/bruggen.json'):
        pass
    for f in glob.glob(os.path.join(enc, '*.json')):
        if re.match(r'(index|ienc-|1R7(WAD|EMS)|1R7[5-7][0-9A-Z]{3}I\.)', os.path.basename(f)): continue   # geen kaartcel, of een cel 'met diepte' (ienc_wadden.py)
        d = json.load(open(f)); q = d.get('q') or 0
        for c, t, co, p in d['f']:
            if c != 'BRIDGE': continue
            p = p or {}
            h = p.get('VERCCL') if p.get('VERCCL') is not None else p.get('VERCLR')
            if h is None and p.get('VERCOP') is None: continue
            if t == 0: lo, la = co[0], co[1]
            else:
                r = co[0] if t == 2 else co
                if len(r) < 2: continue
                lo, la = (r[0] / q, r[1] / q) if q else (r[0], r[1])
            pts.append((la, lo, h, p.get('VERCOP'), 'enc', p.get('HORCLR')))
    raster = defaultdict(list)
    for i, p in enumerate(pts): raster[(round(p[0] / 0.001), round(p[1] / 0.0015))].append(i)
    return pts, raster

_CACHE = None
def zoek(lat, lon, max_m=60):
    """(hoogte_dicht, hoogte_open, bron) van het dichtstbijzijnde hoogtepunt binnen max_m, anders None"""
    global _CACHE
    if _CACHE is None: _CACHE = _laad()
    pts, raster = _CACHE
    k = (round(lat / 0.001), round(lon / 0.0015)); best = None
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            for i in raster.get((k[0] + a, k[1] + b), []):
                p = pts[i]
                d = math.hypot((p[1] - lon) * 111320 * math.cos(math.radians(lat)), (p[0] - lat) * 111320)
                if d <= max_m and (p[2] is not None or p[3] is not None) and (best is None or d < best[0]): best = (d, p)
    return (best[1][2], best[1][3], best[1][4], best[1][5] if len(best[1]) > 5 else None) if best else None

def breedte(lat, lon, max_m=60):
    """doorvaartbreedte van het dichtstbijzijnde zeekaart/ENC-punt met een breedte, anders None"""
    global _CACHE
    if _CACHE is None: _CACHE = _laad()
    pts, raster = _CACHE
    k = (round(lat / 0.001), round(lon / 0.0015)); best = None
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            for i in raster.get((k[0] + a, k[1] + b), []):
                p = pts[i]
                if len(p) < 6 or p[5] is None: continue
                d = math.hypot((p[1] - lon) * 111320 * math.cos(math.radians(lat)), (p[0] - lat) * 111320)
                if d <= max_m and (best is None or d < best[0]): best = (d, p[5])
    return best[1] if best else None
