#!/usr/bin/env python3
"""Betonning van Rijkswaterstaat (WFS vaarweg_markering_drijvend en _vast) -> data/betonning.json.

Per boei of baken: [lat, lon, naam, vorm, kleur, patroon, topteken, toptekenkleur, licht, vaarwater-index, functie, sectoren]
  vorm     1 spits, 2 stomp, 3 bol, 4 pilaar, 5 spar (drijvend); 10 vast baken/licht, 11 paal
  functie  alleen bij vaste markering, bijv. "Kribbaken", "Havenlicht", "Lichtenlijn"
  sectoren alleen bij sectorlichten, bijv. "G 107–110,3°, W 110,3–113,7°"
  kleur    RWS-kleurcodes, bijv. "3" (rood) of "3,1,3,1" (rood/wit); 1 wit 2 zwart 3 rood 4 groen 6 geel
  patroon  "" effen, "h" horizontaal, "v" verticaal
  topteken RWS-code (0 = geen), zie TOPTEKEN in index.html
  licht    bijv. "Iso G 4s" of "" als de boei geen licht heeft
"""
import json, os, sys, time, urllib.request
from datetime import datetime, timezone

URL = ('https://geo.rijkswaterstaat.nl/services/ogc/gdr/vaarweg_markeringen/ows?service=WFS&version=1.1.0'
       '&request=GetFeature&typeName=vaarweg_markering_%s&outputFormat=json')
KLR = {'Groen': 'G', 'Rood': 'R', 'Geel': 'Y', 'Wit': '', 'Amber': 'Am', 'Blauw': 'Bu'}
SECT = {'Groen': 'G', 'Rood': 'R', 'Geel': 'Y', 'Wit': 'W', 'Amber': 'Am', 'Blauw': 'Bu'}
# vaste verlichting die niets met navigatie te maken heeft
WEG = {'Bermverlichting', 'Bordverlichting', 'Aanstraalverlichting', 'Walkast', 'Luchtvaartverlichting',
       'Noodverlichting', 'Heliverlichting'}


def haal(soort):
    fout = None
    for poging in range(4):
        try:
            req = urllib.request.Request(URL % soort, headers={'User-Agent': 'VaarKaart (github.com/henicolai/vaarkaart)'})
            with urllib.request.urlopen(req, timeout=240) as r:
                return json.load(r)
        except Exception as e:  # noqa
            fout = e
            print('mislukt', e, file=sys.stderr)
            time.sleep(20)
    raise fout


def leeg(v):
    return v is None or str(v).strip() in ('', '#', 'X', 'L', 'Niet toegewezen')


def licht(p, klrveld='licht_klr'):
    kar = p.get('sign_kar') or ''
    if leeg(kar):
        return ''
    groep = (p.get('sign_groep') or '').strip()
    k = kar.lower()
    if 'plus long' in k:                       # zuidkardinaal: Q(6)+LFl / VQ(6)+LFl
        s = ('VQ' if k.startswith('very') else 'Q') + '(6)+LFl'
    else:
        s = kar.split(' (')[0].strip()
        if s == 'F':
            groep = ''
        if s == 'OC':
            s = 'Oc'
        if groep and groep not in ('(1)', 'Niet toegewezen', '#'):
            s += groep
    kl = KLR.get((p.get(klrveld) or '').strip(), '')
    if kl:
        s += ' ' + kl
    per = str(p.get('sign_perio') or '').strip()
    if not leeg(per):
        s += ' ' + per.replace(',', '.') + 's'
    rc = str(p.get('racon_code') or '').strip()
    if not leeg(rc):
        s += ' Racon(' + rc + ')'
    return s


def sectoren(p):
    s = []
    for i in range(1, 17):
        kl = p.get('licht_%d_k' % i) if i <= 9 else p.get('licht_%d_1' % i)
        g = p.get('licht_%d_g' % i) or p.get('licht_%dg' % i)
        try:
            g = float(str(g).replace(',', '.'))
        except (TypeError, ValueError):
            continue
        if leeg(kl):
            continue
        s.append((g, str(kl).strip()))
    uit = []
    for (g1, kl), (g2, _) in zip(s, s[1:]):
        if kl in SECT:
            f = lambda x: ('%g' % x).replace('.', ',')
            uit.append('%s %s–%s°' % (SECT[kl], f(g1), f(g2)))
    return ', '.join(uit)


def main():
    try:
        drijvend = haal('drijvend').get('features', [])
        vast = haal('vast').get('features', [])
    except Exception as e:
        print('::warning::Rijkswaterstaat niet bereikbaar (%s); bestaand bestand blijft staan.' % e)
        return
    vaarwateren, idx, rijen = [], {}, []
    for f in drijvend + vast:
        p = f.get('properties') or {}
        isvast = 'naut_funct' in p
        functie = (p.get('naut_funct') or '').strip() if isvast else ''
        if functie in WEG:
            continue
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
        vorm = str(p.get('object_vorm_c') if isvast else p.get('obj_vorm_c') or '').strip()
        kleur = str(p.get('obj_kleur_') or '').strip()
        rijen.append([round(lat, 6), round(lon, 6), naam[:40],
                      int(vorm) if vorm.isdigit() else (10 if isvast else 5),
                      '' if leeg(kleur) else kleur, pat,
                      int(tt) if tt.isdigit() else 0,
                      '' if leeg(p.get('tt_kleur_c')) else str(p['tt_kleur_c']).strip(),
                      licht(p, 'licht_kl' if isvast else 'licht_klr'), idx[vw], functie,
                      sectoren(p) if isvast else ''])
    if len(rijen) < 12000:
        print('::warning::Te weinig boeien (%d); bestaand bestand blijft staan.' % len(rijen))
        return
    # Provinciale betonning van Fryslân erbij (scripts/betonning_fryslan.py), zonder dubbele boeien
    bron = 'Rijkswaterstaat, vaarwegmarkeringen (drijvend en vast)'
    try:
        fr = json.load(open('data/betonning-fryslan.json'))
        raster = {}
        for r in rijen:
            raster.setdefault((round(r[0] * 400), round(r[1] * 250)), []).append(r)
        def dichtbij(r):
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    for q in raster.get((round(r[0] * 400) + dy, round(r[1] * 250) + dx), ()):
                        if abs(q[0] - r[0]) * 111000 < 25 and abs(q[1] - r[1]) * 67000 < 25:
                            return True
            return False
        n = 0
        for r in fr['boeien']:
            if dichtbij(r):
                continue
            vw = fr['vaarwateren'][r[9]]
            if vw not in idx:
                idx[vw] = len(vaarwateren)
                vaarwateren.append(vw)
            rijen.append(r[:9] + [idx[vw]] + r[10:12] + ['F'])   # 'F' = provincie Fryslân
            n += 1
        bron += ' + Provincie Fryslân (publiek domein)'
        print(n, 'provinciale boeien en bakens toegevoegd')
    except FileNotFoundError:
        pass
    except Exception as e:  # noqa
        print('::warning::Provinciale betonning niet toegevoegd: %s' % e)
    rijen.sort(key=lambda r: (r[0], r[1]))
    os.makedirs('data', exist_ok=True)
    with open('data/betonning.json', 'w') as f:
        json.dump({'gemaakt': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
                   'bron': bron,
                   'vaarwateren': vaarwateren, 'boeien': rijen},
                  f, ensure_ascii=False, separators=(',', ':'))
    print(len(rijen), 'boeien en bakens in', len(vaarwateren), 'vaarwateren')


if __name__ == '__main__':
    main()
