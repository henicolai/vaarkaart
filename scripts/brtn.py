#!/usr/bin/env python3
"""Basisrecreatietoervaartnet (BRTN) van Rijkswaterstaat (Nationaal Water Programma, CC-0) ophalen via WFS
en compact opslaan als data/brtn.json: vaarwegen met klasse, plus de staande-mastroute.
Formaat: {"t": "datum", "v": [[klasse, naam, [lon,lat,lon,lat,...]], ...], "m": [[lon,lat,...], ...]}"""
import json, urllib.request, datetime

B = 'https://geo.rijkswaterstaat.nl/services/ogc/gdr/nwp_basisrecreatietoervaartnetwerk/ows'
def wfs(laag):
    url = f'{B}?service=WFS&version=2.0.0&request=GetFeature&typeNames=nwp_basisrecreatietoervaartnetwerk:{laag}&outputFormat=application/json&srsName=EPSG:4326'
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'VaarKaart'}), timeout=300) as r:
        return json.load(r)['features']
def lijnen(g):
    if g['type'] == 'LineString': return [g['coordinates']]
    if g['type'] == 'MultiLineString': return g['coordinates']
    return []
def plat(c):
    out = []
    for lon, lat, *_ in c: out += [round(lon, 5), round(lat, 5)]
    return out
v = []
for f in wfs('brtn_vaarwegen'):
    p = f['properties']; naam = p.get('naam') or ''
    # klasse staat in de naam: "BRTN-vaarweg AZM Verbindingswater ..." -> AZM
    kl = p.get('naam_org') or (naam.split()[1] if len(naam.split()) > 1 else '')
    for c in lijnen(f['geometry']):
        if len(c) > 1: v.append([kl, p.get('extra2naam') or '', plat(c)])
m = [plat(c) for f in wfs('staande_mast_route') for c in lijnen(f['geometry']) if len(c) > 1]
json.dump({'t': datetime.date.today().isoformat(), 'v': v, 'm': m}, open('data/brtn.json', 'w'), separators=(',', ':'), ensure_ascii=False)
from collections import Counter
print(len(v), 'vaarwegdelen,', len(m), 'staande-mastroute-delen', Counter(x[0] for x in v).most_common())
