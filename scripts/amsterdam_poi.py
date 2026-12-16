#!/usr/bin/env python3
"""Bezienswaardigheden langs de Vaarwijzer-routes: adressen uit data/amsterdam-poi-bron.json
omzetten naar coördinaten via de PDOK Locatieserver. Uitvoer: data/amsterdam-poi.json"""
import json, re, time, urllib.parse, urllib.request
bron = json.load(open('data/amsterdam-poi-bron.json'))
uit, mis = [], []
for p in bron:
    q = p['q']
    if q.startswith('@'):
        la, lo = map(float, q[1:].split(','))
    else:
        url = 'https://api.pdok.nl/bzk/locatieserver/search/v3_1/free?' + urllib.parse.urlencode({'q': q + ' Amsterdam', 'rows': 1, 'fl': 'weergavenaam,centroide_ll,type'})
        try:
            d = json.load(urllib.request.urlopen(url, timeout=20))['response']['docs']
        except Exception as e:
            d = []; print('fout', q, e)
        if not d: mis.append(q); continue
        lo, la = map(float, re.findall(r'[\d.]+', d[0]['centroide_ll']))
        print(f"{q:40s} -> {d[0]['weergavenaam']} ({d[0]['type']})")
        time.sleep(0.2)
    uit.append({'r': p['r'], 'n': p['n'], 't': p['t'], 'p': [round(la, 5), round(lo, 5)]})
json.dump(uit, open('data/amsterdam-poi.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(uit), 'gevonden; niet gevonden:', mis)
