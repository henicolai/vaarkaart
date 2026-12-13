#!/usr/bin/env python3
"""Bedieningstijden en marifoonkanalen van bruggen en sluizen uit de FIS-dataservice van Rijkswaterstaat
(vaarweginformatie.nl, VIN-database) -> data/bediening.json.

o: [lat, lon, naam, soort ('b' brug / 's' sluis), telefoon, marifoon ('20' of '18,20'), tijden-id of -1, beweegbaar (0/1), plaats,
    hoogte dicht (m, hoogste opening), breedte (m)]
t: {id: [toelichting, [[van 'MMDD', tot 'MMDD', [[dagen, van-minuut, tot-minuut, geen], ...]], ...]]}
   dagen: bitmasker ma=1 di=2 wo=4 do=8 vr=16 za=32 zo=64 feestdag=128; geen=1 betekent: geen bediening.
"""
import json, os, re, sys, time, urllib.request
from datetime import datetime, timezone

B = 'https://www.vaarweginformatie.nl/wfswms/dataservice/1.4'
NUL = 946681200000   # 2000-01-01 00:00 Nederlandse tijd: de dataservice geeft tijden als epoch op die dag


def get(u):
    for _ in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'VaarKaart (github.com/henicolai/vaarkaart)'}), timeout=120) as r:
                return json.load(r)
        except Exception as e:  # noqa
            print('opnieuw', u, e, file=sys.stderr); time.sleep(10)
    raise RuntimeError('niet bereikbaar: ' + u)


def alles(gen, t):
    uit, off = [], 0
    while True:
        d = get(f'{B}/{gen}/{t}?offset={off}&count=500')
        r = d.get('Result') or []
        uit += r; off += len(r)
        if not r or off >= d.get('TotalCount', 0):
            return uit


def punt(g):
    nums = [float(x) for x in re.findall(r'-?\d+\.\d+', g or '')]
    if len(nums) < 2:
        return None
    lon, lat = nums[0::2], nums[1::2]
    return [round(sum(lat) / len(lat), 5), round(sum(lon) / len(lon), 5)]


def minuut(ms):
    return max(0, min(1440, round((ms - NUL) / 60000)))


def main():
    gen = get(B + '/geogeneration')['GeoGeneration']
    bruggen, sluizen, tijden, meld, opn = (alles(gen, t) for t in ('bridge', 'lock', 'operatingtimes', 'radiocallinpoint', 'opening'))
    # doorvaarthoogte dicht en breedte per brug: de hoogste opening (daar kom je het makkelijkst onderdoor)
    maat = {}
    for q in opn:
        if q.get('ParentGeoType') != 'bridge' or q.get('HeightClosed') is None:
            continue
        k, h = q['ParentId'], q['HeightClosed']
        if h < 0 or h > 80:
            continue
        if k not in maat or h > maat[k][0]:
            maat[k] = [round(h, 2), round(q.get('Width') or 0, 1) or None]
    print('bruggen', len(bruggen), 'sluizen', len(sluizen), 'tijden', len(tijden), 'meldpunten', len(meld))
    vhf = {}
    for m in meld:
        if m.get('ParentId') and m.get('VhfChannels'):
            k = (m.get('ParentGeoType'), m['ParentId'])
            vhf.setdefault(k, [])
            for c in m['VhfChannels']:
                if c not in vhf[k]:
                    vhf[k].append(c)
    T = {}
    for t in tijden:
        per = []
        for p in t.get('OperatingPeriods') or []:
            regels = []
            for r in p.get('OperatingRules') or []:
                dagen = sum(b for b, k in [(1, 'IsMonday'), (2, 'IsTuesday'), (4, 'IsWednesday'), (8, 'IsThursday'), (16, 'IsFriday'),
                                            (32, 'IsSaturday'), (64, 'IsSunday'), (128, 'IsHoliday')] if r.get(k))
                if not dagen or r.get('From') is None or r.get('To') is None:
                    continue
                tot = minuut(r['To'])
                if tot == 1439: tot = 1440
                regels.append([dagen, minuut(r['From']), tot, 1 if r.get('Recommendation') == 'GEEN' else 0])
            per.append([p.get('Start') or '0101', p.get('End') or '1231', regels])
        T[str(t['Id'])] = [(t.get('Note') or '').strip()[:400], per]
    o, gebruikt = [], set()
    for soort, lijst, gt in (('b', bruggen, 'bridge'), ('s', sluizen, 'lock')):
        for x in lijst:
            p = punt(x.get('Geometry'))
            if not p:
                continue
            ti = x.get('OperatingTimesId')
            kan = 1 if (soort == 's' or x.get('CanOpen')) else 0
            kanalen = ','.join(vhf.get((gt, x['Id']), []))
            if soort == 'b' and not (kan or ti or kanalen):
                continue
            if ti and str(ti) in T:
                gebruikt.add(str(ti))
            mh = maat.get(x['Id']) if soort == 'b' else None
            o.append(p + [x.get('Name') or '', soort, x.get('PhoneNumber') or '', kanalen,
                          int(ti) if ti and str(ti) in T else -1, kan, x.get('City') or '',
                          mh[0] if mh else None, mh[1] if mh else None])
    T = {k: v for k, v in T.items() if k in gebruikt}
    if len(o) < 1000:
        print('::warning::te weinig objecten; bestaand bestand blijft staan'); return
    os.makedirs('data', exist_ok=True)
    json.dump({'gemaakt': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), 'generatie': gen,
               'bron': 'Rijkswaterstaat, Vaarweginformatie (FIS/VIN)', 'o': o, 't': T},
              open('data/bediening.json', 'w'), ensure_ascii=False, separators=(',', ':'))
    print('objecten', len(o), 'regelingen', len(T), 'kB', os.path.getsize('data/bediening.json') // 1024)


if __name__ == '__main__':
    main()
