#!/usr/bin/env python3
"""Beschikbaarheid passantenligplaatsen op de Waddeneilanden (Stichting Jachthavens Waddeneilanden,
www.waddenhavens.nl) -> data/waddenhavens.json. Alleen herschrijven als de stand verandert.
Per haven: actueel en komende dagen, per lengteklasse [zeil, motor]."""
import json, os, re, sys, urllib.request
from datetime import datetime, timezone

URL = 'https://www.waddenhavens.nl/nl/'
UIT = 'data/waddenhavens.json'
POS = {'Texel': [53.0405, 4.8492, 'Oudeschild'], 'Vlieland': [53.2966, 5.0930, 'Oost-Vlieland'],
       'Terschelling': [53.3606, 5.2208, 'West-Terschelling'], 'Ameland': [53.4398, 5.7740, 'Nes'],
       'Schiermonnikoog': [53.4720, 6.2010, 'Schiermonnikoog']}
LENGTES = ['< 8 m', '8–10 m', '10–12 m', '12–15 m', '> 15 m']
CODE = {'ruimvoldoende': 'RV', 'voldoende': 'V', 'beperkt': 'B', 'zeerbeperkt': 'ZB', 'geen': 'G'}


def main():
    req = urllib.request.Request(URL, headers={'User-Agent': 'Mozilla/5.0 (VaarKaart; github.com/henicolai/vaarkaart)'})
    try:
        html = urllib.request.urlopen(req, timeout=60).read().decode('utf8', 'ignore')
    except Exception as e:
        print('::warning::waddenhavens.nl niet bereikbaar:', e); return
    delen = re.split(r'<h2[^>]*>', html)[1:]
    havens = {}
    for d in delen:
        kop = d.split('</h2>')[0]
        naam = next((n for n in POS if n.lower() in kop.lower()), None)
        if not naam or naam in havens:
            continue
        lab = [CODE.get(c.lower(), 'NVT') for c in re.findall(r'harbour-label\s+harbour-label([a-z]*)', d)]
        if len(lab) < 20:
            print('::warning::onverwachte opbouw bij', naam, len(lab)); continue
        rij = lambda b: [[lab[b + 2 * i], lab[b + 2 * i + 1]] for i in range(5)]
        havens[naam] = {'pos': POS[naam][:2], 'plaats': POS[naam][2], 'nu': rij(0), 'later': rij(10)}
    if len(havens) < 4:
        print('::warning::te weinig havens gelezen:', list(havens)); return
    oud = {}
    if os.path.exists(UIT):
        try: oud = json.load(open(UIT))
        except Exception: pass
    if oud.get('havens') == havens:
        print('ongewijzigd'); return
    os.makedirs('data', exist_ok=True)
    json.dump({'gewijzigd': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
               'bron': 'Stichting Jachthavens Waddeneilanden (waddenhavens.nl)',
               'lengtes': LENGTES, 'havens': havens}, open(UIT, 'w'), ensure_ascii=False, separators=(',', ':'))
    print({k: v['nu'] for k, v in havens.items()})


if __name__ == '__main__':
    main()
