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
        m = re.match(r'(.+?)\s+(\d+)$', q); straat, nr = (m.group(1), m.group(2)) if m else (q, None)
        url = 'https://api.pdok.nl/bzk/locatieserver/search/v3_1/free?' + urllib.parse.urlencode(
            {'q': q, 'fq': ['woonplaatsnaam:Amsterdam', 'type:' + ('adres' if nr else 'weg')], 'rows': 20,
             'fl': 'weergavenaam,centroide_ll,type,straatnaam,huisnummer'}, doseq=True)
        try:
            d = json.load(urllib.request.urlopen(url, timeout=20))['response']['docs']
        except Exception as e:
            d = []; print('fout', q, e)
        norm = lambda t: re.sub(r'[^a-z0-9]', '', t.lower().replace('mr.', 'mr').replace('professor', 'prof'))
        d = [x for x in d if norm(x.get('straatnaam', '')) == norm(straat) and (nr is None or str(x.get('huisnummer')) == nr)]
        if not d: mis.append(q); print('NIET', q); continue
        lo, la = map(float, re.findall(r'[\d.]+', d[0]['centroide_ll']))
        print(q, '->', d[0]['weergavenaam'])
        time.sleep(0.2)
    uit.append({'r': p['r'], 'n': p['n'], 't': p['t'], 'p': [round(la, 5), round(lo, 5)]})
json.dump(uit, open('data/amsterdam-poi.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print(len(uit), 'gevonden; niet gevonden:', mis)
