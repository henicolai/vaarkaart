#!/usr/bin/env python3
"""Haalt vaarwegen, bruggen, sluizen en jachthavens uit een OSM-extract (gefilterd .osm.pbf).
Uitvoer (compact JSON) in data/osm/: vaarwegen.json, bruggen.json, sluizen.json, havens.json"""
import json, sys, os
import osmium

PBF = sys.argv[1]; UIT = sys.argv[2] if len(sys.argv) > 2 else 'data/osm'
# vaarwegen in Noord-Nederland en Noord-Holland tot onder Haarlem/Amsterdam (Friesland, Groningen, Noord-Holland, kop Overijssel)
BB = (4.45, 52.25, 7.3, 53.6)
JA = {'yes', 'designated', 'permissive', 'private', 'destination'}

def inbb(lon, lat): return BB[0] <= lon <= BB[2] and BB[1] <= lat <= BB[3]
def r5(v): return round(v, 5)

class H(osmium.SimpleHandler):
    def __init__(s):
        super().__init__(); s.vw = []; s.br = []; s.sl = []; s.hv = []; s.hp = []
    def hoogte(s, t, lon, lat):
        """zeekaartpunt/vaarwegstuk met doorvaarthoogte -> hoogtepunt"""
        h = t.get('seamark:bridge:clearance_height_closed') or t.get('seamark:bridge:clearance_height') or t.get('bridge:clearance_height') or ''
        ho = t.get('seamark:bridge:clearance_height_open', '')
        if not (h or ho): return
        s.hp.append({'lat': r5(lat), 'lon': r5(lon), 'h': h, 'ho': ho, 'b': t.get('seamark:bridge:clearance_width', t.get('maxwidth', '')), 'n': t.get('seamark:name', t.get('name', '')),
                     'mv': t.get('seamark:bridge:category', ''), 'vhf': t.get('seamark:radio_station:channel', '')})
    def node(s, n):
        t = n.tags
        if inbb(n.location.lon, n.location.lat): s.hoogte(t, n.location.lon, n.location.lat)
        if t.get('leisure') == 'marina' or t.get('seamark:type') == 'harbour' and t.get('seamark:harbour:category') == 'marina':
            s.hv.append({'n': t.get('name', ''), 'lat': r5(n.location.lat), 'lon': r5(n.location.lon), 'pl': t.get('capacity', ''), 'vhf': t.get('seamark:radio_station:channel', t.get('vhf', '')), 'tel': t.get('phone', t.get('contact:phone', '')), 'web': t.get('website', t.get('contact:website', ''))})
        if t.get('waterway') == 'lock_gate' and inbb(n.location.lon, n.location.lat):
            s.sl.append({'n': t.get('name', ''), 'lat': r5(n.location.lat), 'lon': r5(n.location.lon)})
    def way(s, w):
        t = w.tags
        try: pts = [(r5(nd.lon), r5(nd.lat)) for nd in w.nodes]
        except osmium.InvalidLocationError: return
        if len(pts) < 2: return
        ww = t.get('waterway')
        if any(inbb(*p) for p in pts) and not (t.get('highway') or t.get('railway')):
            mid = pts[len(pts) // 2]; s.hoogte(t, mid[0], mid[1])
        if ww in ('canal', 'river', 'fairway') and t.get('maxheight') and any(inbb(*p) for p in pts) and len(pts) <= 6:
            mid = pts[len(pts) // 2]; s.hp.append({'lat': r5(mid[1]), 'lon': r5(mid[0]), 'h': t['maxheight'], 'n': t.get('name', ''), 'bron': 'maxheight'})
        if ww in ('canal', 'river', 'fairway', 'tidal_channel') and any(inbb(*p) for p in pts):
            boot = t.get('boat'), t.get('motorboat'), t.get('ship')
            cemt = t.get('CEMT')
            ok = ww == 'fairway' or cemt or any(b in JA for b in boot if b) or t.get('seamark:type')
            nee = t.get('boat') == 'no' and t.get('motorboat') != 'yes'
            if ok and not nee:
                s.vw.append({'n': t.get('name', ''), 'p': pts, 'c': cemt or '', 'mh': t.get('maxheight', ''), 'md': t.get('maxdraft', t.get('maxdraught', '')), 'mb': t.get('maxwidth', ''), 'l': 1 if t.get('lock') == 'yes' else 0})
        if t.get('leisure') == 'marina':
            lo = sum(p[0] for p in pts) / len(pts); la = sum(p[1] for p in pts) / len(pts)
            s.hv.append({'n': t.get('name', ''), 'lat': r5(la), 'lon': r5(lo), 'pl': t.get('capacity', ''), 'vhf': t.get('seamark:radio_station:channel', t.get('vhf', '')), 'tel': t.get('phone', t.get('contact:phone', '')), 'web': t.get('website', t.get('contact:website', ''))})
        if t.get('bridge') and t.get('bridge') != 'no' and (t.get('highway') or t.get('railway')) and any(inbb(*p) for p in pts):
            mov = t.get('bridge:movable') or (t.get('bridge') if t.get('bridge') in ('movable', 'bascule', 'swing', 'lift', 'drawbridge') else '')
            h = t.get('seamark:bridge:clearance_height_closed') or t.get('seamark:bridge:clearance_height') or t.get('bridge:clearance_height') or ''
            ho = t.get('seamark:bridge:clearance_height_open', '')
            s.br.append({'n': t.get('bridge:name', t.get('name', '')), 'p': pts, 'mv': mov, 'h': h, 'ho': ho, 'b': t.get('seamark:bridge:clearance_width', ''), 'vhf': t.get('seamark:radio_station:channel', '')})
        if t.get('lock') == 'yes' and ww and any(inbb(*p) for p in pts):
            lo = sum(p[0] for p in pts) / len(pts); la = sum(p[1] for p in pts) / len(pts)
            s.sl.append({'n': t.get('lock_name', t.get('name', '')), 'lat': r5(la), 'lon': r5(lo)})

h = H(); h.apply_file(PBF, locations=True, idx='flex_mem')
os.makedirs(UIT, exist_ok=True)
for naam, data in (('vaarwegen', h.vw), ('bruggen', h.br), ('sluizen', h.sl), ('havens', h.hv), ('hoogtes', h.hp)):
    for d in data:
        for k in list(d):
            if d[k] in ('', None, 0) and k not in ('p',): del d[k]
    json.dump(data, open(os.path.join(UIT, naam + '.json'), 'w'), separators=(',', ':'), ensure_ascii=False)
    print(naam, len(data), os.path.getsize(os.path.join(UIT, naam + '.json')) // 1024, 'kB')
