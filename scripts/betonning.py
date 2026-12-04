#!/usr/bin/env python3
"""Drijvende betonning van Rijkswaterstaat (WFS vaarweg_markering_drijvend) -> data/betonning.json.

Per boei: [lat, lon, naam, vorm, kleur, patroon, topteken, toptekenkleur, licht, vaarwater-index]
  vorm     1 spits, 2 stomp, 3 bol, 4 pilaar, 5 spar
  kleur    RWS-kleurcodes, bijv. "3" (rood) of "3,1,3,1" (rood/wit); 1 wit 2 zwart 3 rood 4 groen 6 geel
  patroon  "" effen, "h" horizontaal, "v" verticaal
  topteken RWS-code (0 = geen), zie TOPTEKEN in index.html
  licht    bijv. "Iso G 4s" of "" als de boei geen licht heeft
"""
import json, os, sys, time, urllib.request
from datetime import datetime, timezone

URL = ('https://geo.rijkswaterstaat.nl/services/ogc/gdr/vaarweg_markeringen/ows?service=WFS&version=1.1.0'
       '&request=GetFeature&typeName=vaarweg_markering_drijvend&outputFormat=json')
KLR = {'Groen': 'G', 'Rood': 'R', 'Geel': 'Y', 'Wit': ''}


def haal():
    fout = None
    for poging in range(4):
        try:
            req = urllib.request.Request(URL, headers={'User-Agent': 'VaarKaart (github.com/henicolai/vaarkaart)'})
            with urllib.request.urlopen(req, timeout=240) as r:
                return json.load(r)
        except Exception as e:  # noqa
            fout = e
            print('mislukt', e, file=sys.stderr)
            time.sleep(20)
    raise fout


def leeg(v):
    return v is None or str(v).strip() in ('', '#', 'X', 'L', 'Niet toegewezen')


def licht(p):
    kar = p.get('sign_kar') or ''
    if leeg(kar):
        return ''
    groep = (p.get('sign_groep') or '').strip()
    k = kar.lower()
    if 'plus long' in k:                       # zuidkardinaal: Q(6)+LFl / VQ(6)+LFl
        s = ('VQ' if k.startswith('very') else 'Q') + '(6)+LFl'
    else:
        s = kar.split(' (')[0].strip()
        if s == 'OC':
            s = 'Oc'
        if groep and groep not in ('(1)', 'Niet toegewezen', '#'):
            s += groep
    kl = KLR.get((p.get('licht_klr') or '').strip(), '')
    if kl:
        s += ' ' + kl
    per = str(p.get('sign_perio') or '').strip()
    if not leeg(per):
        s += ' ' + per.replace(',', '.') + 's'
    rc = str(p.get('racon_code') or '').strip()
    if not leeg(rc):
        s += ' Racon(' + rc + ')'
    return s


def main():
    try:
        d = haal()
    except Exception as e:
        print('::warning::Rijkswaterstaat niet bereikbaar (%s); bestaand bestand blijft staan.' % e)
        return
    vaarwateren, idx, rijen = [], {}, []
    for f in d.get('features', []):
        p = f.get('properties') or {}
        try:
            lat, lon = float(p['y_wgs84']), float(p['x_wgs84'])
        except (KeyError, TypeError, ValueError):
            continue
        naam = (p.get('benaming') or '').strip()
        if leeg(naam) or str(p.get('opgeheven', '#')).strip() not in ('#', ''):
            continue
        vw = (p.get('vaarwater') or '').strip()
        if vw not in idx:
            idx[vw] = len(vaarwateren)
            vaarwateren.append(vw)
        pat = {'1': 'h', '2': 'v'}.get(str(p.get('kleurpatr_')).strip(), '')
        tt = str(p.get('v_tt_c') or '').strip()
        rijen.append([round(lat, 6), round(lon, 6), naam[:30],
                      int(p.get('obj_vorm_c') or 5),
                      str(p.get('obj_kleur_') or '').strip(), pat,
                      int(tt) if tt.isdigit() else 0,
                      '' if leeg(p.get('tt_kleur_c')) else str(p['tt_kleur_c']).strip(),
                      licht(p), idx[vw]])
    if len(rijen) < 5000:
        print('::warning::Te weinig boeien (%d); bestaand bestand blijft staan.' % len(rijen))
        return
    rijen.sort(key=lambda r: (r[0], r[1]))
    os.makedirs('data', exist_ok=True)
    with open('data/betonning.json', 'w') as f:
        json.dump({'gemaakt': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
                   'bron': 'Rijkswaterstaat, vaarwegmarkeringen (drijvend)',
                   'vaarwateren': vaarwateren, 'boeien': rijen},
                  f, ensure_ascii=False, separators=(',', ':'))
    print(len(rijen), 'boeien in', len(vaarwateren), 'vaarwateren')


if __name__ == '__main__':
    main()
