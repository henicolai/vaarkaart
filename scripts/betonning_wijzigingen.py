#!/usr/bin/env python3
"""Vergelijkt data/betonning.json met de vorige versie (git) -> data/betonning-wijzigingen.json
Per wijziging: datum, soort (verlegd/nieuw/weg), naam, vaarwater, kleur, vorm, oude en nieuwe positie, afstand (m).
Alleen boeien met een naam (zonder naam is dezelfde boei niet te herkennen). Wijzigingen blijven 30 dagen staan.
Gebruik: betonning_wijzigingen.py [oude.json nieuwe.json datum]   (zonder argumenten: HEAD tegen werkbestand)"""
import json, math, subprocess, sys
from datetime import date, timedelta
from collections import defaultdict

UIT = 'data/betonning-wijzigingen.json'
DREMPEL = 25   # meter


def afst(a, b):
    kx = 111320 * math.cos(math.radians((a[0] + b[0]) / 2))
    return math.hypot((a[1] - b[1]) * kx, (a[0] - b[0]) * 110540)


def richting(a, b):
    g = (math.degrees(math.atan2((b[1] - a[1]) * math.cos(math.radians(a[0])), b[0] - a[0])) + 360) % 360
    return ['N', 'NO', 'O', 'ZO', 'Z', 'ZW', 'W', 'NW'][int((g + 22.5) // 45) % 8]


def sleutels(d):
    vw = d.get('vaarwateren', [])
    m = defaultdict(list)
    for r in d['boeien']:
        if not r[2]:
            continue
        w = vw[r[9]] if isinstance(r[9], int) and r[9] < len(vw) else ''
        m[(r[2].strip().upper(), w, r[4], 'F' if len(r) > 12 and r[12] == 'F' else 'R')].append(r)
    return m


def vergelijk(oud, nieuw, dag):
    if not oud or not nieuw:
        return []
    no, nn = len(oud['boeien']), len(nieuw['boeien'])
    if abs(nn - no) > 0.1 * max(no, nn):
        print('aantal boeien sterk veranderd (%d -> %d), vergelijking overgeslagen' % (no, nn)); return []
    a, b = sleutels(oud), sleutels(nieuw)
    uit = []
    for k in set(a) | set(b):
        ra, rb = a.get(k, []), b.get(k, [])
        bron = k[3]
        if len(ra) == 1 and len(rb) == 1:
            o, p = ra[0], rb[0]
            m = afst(o, p)
            if m > DREMPEL and m < 20000:
                uit.append({'d': dag, 't': 'verlegd', 'n': o[2], 'vw': k[1], 'k': o[4], 'v': p[3], 'o': [o[0], o[1]], 'p': [p[0], p[1]],
                            'm': round(m), 'r': richting(o, p), 'b': bron})
        elif ra and not rb and bron == 'R':
            for o in ra:
                uit.append({'d': dag, 't': 'weg', 'n': o[2], 'vw': k[1], 'k': o[4], 'v': o[3], 'o': [o[0], o[1]], 'b': bron})
        elif rb and not ra and bron == 'R':
            for p in rb:
                uit.append({'d': dag, 't': 'nieuw', 'n': p[2], 'vw': k[1], 'k': p[4], 'v': p[3], 'p': [p[0], p[1]], 'b': bron})
    return uit


def git_versie(rev):
    try:
        return json.loads(subprocess.run(['git', 'show', rev + ':data/betonning.json'], capture_output=True, check=True).stdout)
    except Exception:
        return None


def main():
    if len(sys.argv) == 4:
        oud, nieuw, dag = json.load(open(sys.argv[1])), json.load(open(sys.argv[2])), sys.argv[3]
    else:
        oud, nieuw, dag = git_versie('HEAD'), json.load(open('data/betonning.json')), date.today().isoformat()
    try:
        bestand = json.load(open(UIT))
    except Exception:
        bestand = {'items': []}
    nieuwe = vergelijk(oud, nieuw, dag)
    grens = (date.fromisoformat(dag) - timedelta(days=30)).isoformat()
    # bewaren en aanvullen (meerdere runs op één dag vullen elkaar aan)
    gezien, items = set(), []
    for i in nieuwe + [i for i in bestand['items'] if i['d'] >= grens]:
        k = (i['d'], i['t'], i['n'], i['vw'], i['b'], tuple(i.get('p') or i.get('o')))
        if k not in gezien:
            gezien.add(k); items.append(i)
    items.sort(key=lambda i: (i['d'], i['t'], i['n']), reverse=True)
    json.dump({'bijgewerkt': dag, 'items': items}, open(UIT, 'w'), ensure_ascii=False, separators=(',', ':'))
    print(len(nieuwe), 'wijzigingen op', dag, '-', len(items), 'in de laatste 30 dagen')


if __name__ == '__main__':
    main()
