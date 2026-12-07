#!/usr/bin/env python3
"""Tankstations aan het water (bunkerstations voor de pleziervaart) uit OpenStreetMap -> data/tankstations.json.
Per station: [lat, lon, naam, brandstoffen, openingstijden, telefoon, website, vhf]"""
import json, sys, os
from datetime import datetime, timezone
import osmium

JA = {'yes', 'designated'}
def is_water(t):
    if t.get('waterway') == 'fuel': return True
    cat = t.get('seamark:small_craft_facility:category', '')
    if 'fuel_station' in cat or 'fuel' in t.get('seamark:fuel_station:category', ''): return True
    if t.get('seamark:type') in ('fuel_station',): return True
    # jachthaven met eigen tankplaats
    if (t.get('leisure') == 'marina' or t.get('seamark:type') == 'harbour') and (t.get('fuel') == 'yes' or any(tg.k.startswith('fuel:') and tg.v == 'yes' for tg in t)):
        return True
    if t.get('amenity') == 'fuel' and (t.get('boat') in JA or t.get('motorboat') in JA or t.get('ship') in JA or t.get('fuel:marine') == 'yes'):
        return True
    return False

def brandstof(t):
    b = []
    if t.get('fuel:diesel') == 'yes' or t.get('fuel:marine_diesel') == 'yes' or t.get('fuel:GTL_diesel') == 'yes' or t.get('fuel:HGV_diesel') == 'yes': b.append('diesel')
    if any(t.get(k) == 'yes' for k in ('fuel:octane_95', 'fuel:octane_98', 'fuel:e10', 'fuel:e5', 'fuel:petrol')): b.append('benzine')
    if t.get('fuel:lpg') == 'yes' or t.get('fuel:propane') == 'yes': b.append('lpg/propaan')
    if t.get('fuel:mixed') == 'yes' or t.get('fuel:2-stroke') == 'yes': b.append('mengsmering')
    return ', '.join(b)

class H(osmium.SimpleHandler):
    def __init__(s): super().__init__(); s.uit = {}
    def voeg(s, t, lat, lon, sleutel):
        if not is_water(t): return
        s.uit[sleutel] = [round(lat, 6), round(lon, 6), t.get('name', t.get('seamark:name', t.get('operator', t.get('brand', '')))), brandstof(t),
                          t.get('opening_hours', ''), t.get('phone', t.get('contact:phone', '')), t.get('website', t.get('contact:website', '')),
                          t.get('vhf', t.get('seamark:radio_station:channel', ''))]
    def node(s, n): s.voeg(n.tags, n.location.lat, n.location.lon, 'n%d' % n.id)
    def way(s, w):
        try: pts = [(nd.lat, nd.lon) for nd in w.nodes]
        except osmium.InvalidLocationError: return
        if pts: s.voeg(w.tags, sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts), 'w%d' % w.id)

h = H(); h.apply_file(sys.argv[1], locations=True)
rijen = sorted(h.uit.values())
# dubbele (node binnen way-terrein): binnen 30 m samenvoegen, de rijkste houden
weg = set()
for i, a in enumerate(rijen):
    for j in range(i + 1, len(rijen)):
        b = rijen[j]
        if b[0] - a[0] > 0.0005: break
        if abs(b[1] - a[1]) < 0.0008 and j not in weg and i not in weg:
            weg.add(i if sum(map(bool, a)) < sum(map(bool, b)) else j)
rijen = [r for k, r in enumerate(rijen) if k not in weg]
os.makedirs('data', exist_ok=True)
json.dump({'gemaakt': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), 'bron': '© OpenStreetMap-bijdragers (ODbL)', 'stations': rijen},
          open('data/tankstations.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(rijen), 'tankstations aan het water')
