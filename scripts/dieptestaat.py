#!/usr/bin/env python3
"""Wadvaarders dieptestaat (xlsx) -> data/dieptestaat.json, met plaats uit de betonning (Rijkswaterstaat, anders OpenStreetMap).
Gebruik: python3 scripts/dieptestaat.py <bestand.xlsx>"""
import os, json, re, sys, math
import openpyxl

BB = (4.6, 52.85, 7.3, 53.65)   # Waddenzee + Eems/Dollard
xl = sys.argv[1]
ws = openpyxl.load_workbook(xl, data_only=True)['Dieptes']
rows = [[c.value for c in r] for r in ws.iter_rows()]
bijgewerkt = None
for r in rows:
    if r and r[0] == 'Bijgewerkt tot:':
        i = rows.index(r); bijgewerkt = str(rows[i + 1][0]); break

def num(v):
    try: return float(v)
    except Exception: return None

items = []
for kol, regio in ((0, 'Westelijk Wad'), (6, 'Oostelijk Wad')):
    for i, r in enumerate(rows[:-1]):
        if len(r) <= kol + 4: continue
        naam, d, alat, dnap, datum = r[kol:kol + 5]
        if not isinstance(naam, str) or num(d) is None or not datum: continue
        loc = rows[i + 1][kol] if len(rows[i + 1]) > kol else None
        items.append({'n': naam.strip(), 'regio': regio, 'loc': (loc or '').strip(),
                      'd': round(num(d) / 10, 2),                         # m t.o.v. LAT (negatief = droogvallend)
                      'nap': round(num(dnap) / 10, 2) if num(dnap) is not None else None,   # m water bij NAP (~halftij)
                      'a': round(num(alat) / 10, 2) if num(alat) is not None else None,     # ALAT t.o.v. NAP (m, LAT ligt zoveel onder NAP)
                      'datum': str(datum).strip()})

# boeien: naam -> posities (alleen Waddengebied)
b = json.load(open('data/boeinamen.json'))['punten']
def norm(s): return re.sub(r'[\s\-_./]', '', s.upper())
def ijsselmeer(la, lo):   # ruw: zuid van de Afsluitdijk
    return la < 53.08 and lo > 5.0 and la < 52.93 + (lo - 5.03) * (0.15 / 0.31)
HINT = {'Blauwe Balg': (53.42, 5.58), 'Eems': (53.33, 6.95), 'Dollard': (53.25, 7.15)}
REGIO = {'Westelijk Wad': ((4.6, 5.75), (53.15, 5.15)), 'Oostelijk Wad': ((5.55, 7.3), (53.45, 6.2))}
def boeilijst(punten):
    d = {}
    for la, lo, nm in punten:
        if not (BB[0] <= lo <= BB[2] and BB[1] <= la <= BB[3]) or ijsselmeer(la, lo): continue
        for deel in [nm] + re.split(r'[-/]', nm):
            d.setdefault(norm(deel), []).append((la, lo))
    return d
boei = boeilijst(b)                       # OpenStreetMap
try:                                      # Rijkswaterstaat-betonning gaat voor (actuele posities)
    rws = boeilijst([r[:3] for r in json.load(open('data/betonning.json'))['boeien']])
except (OSError, ValueError, KeyError):
    rws = {}

def tokens(loc):
    t = re.findall(r'\b([A-Z]{1,4}[\s-]?\d{1,3}[A-Z]?|[A-Z]{1,3}-[A-Z]{1,3})\b', loc.upper())
    uit = []
    for x in t:
        if '-' in x and not re.search(r'\d', x): uit.append(x)         # FD-BR, GB-LW, ED-B
        else: uit.append(x)
    return uit

def kies(cands, ref):
    if not ref: return cands[0]
    return min(cands, key=lambda p: math.hypot(p[0] - ref[0], (p[1] - ref[1]) * 0.6))

geen = []
for it in items:
    pts = []
    loc = it['loc'] + ' ' + it['n']
    (l0, l1), midden = REGIO[it['regio']]
    for t in tokens(it['loc']):
        k = norm(t)
        c = []
        for bron in (rws, boei):
            c = bron.get(k)
            if not c:
                m = re.match(r'([A-Z]+)(\d+)([A-Z]?)$', k)
                if m and m.group(3): c = bron.get(m.group(1) + m.group(2))    # HB11A -> HB11
            c = [p for p in (c or []) if l0 <= p[1] <= l1]
            if c: break
        if c: pts.append(c)
    if pts:
        # de combinatie die het dichtst bij elkaar ligt: elke kandidaat als anker proberen
        hint = HINT.get(next((k for k in HINT if k in it['n']), None), None)
        def afst(p, q): return math.hypot(p[0] - q[0], (p[1] - q[1]) * 0.6)
        best = None
        for c in pts:
            for anker in c:
                gek_ = [kies(cc, anker) for cc in pts]
                kost = sum(afst(p, anker) for p in gek_) + (0.5 * afst(anker, hint) if hint else 0.02 * afst(anker, midden))
                if best is None or kost < best[0]: best = (kost, gek_)
        gek = best[1]
        gek = [p for p in gek if math.hypot(p[0] - gek[0][0], (p[1] - gek[0][1]) * 0.6) < 0.05]
        it['lat'] = round(sum(p[0] for p in gek) / len(gek), 5)
        it['lon'] = round(sum(p[1] for p in gek) / len(gek), 5)
    else:
        geen.append(it['n'] + ' [' + it['loc'] + ']')

# plekken die niet in de lijst staan, maar in QuickTide (Nautin) wel ondieper zijn; vervalt zodra de lijst zelf LW30/LW32 noemt
if not any('LW30' in it['loc'] or 'LW32' in it['loc'] for it in items):
    items.append({'n': 'Lutjewad (LW30-LW32)', 'regio': 'Oostelijk Wad', 'loc': 'LW30 <--> LW32', 'd': -1.7, 'nap': 0.1, 'a': 1.8,
                  'datum': '09-04-2026', 'lat': 53.44122, 'lon': 6.3786,
                  'noot': 'Uit QuickTide (Hans Fix, 20-05-2026). Rijkswaterstaat gaf hier 3 dm meer.'})

out = {'bron': 'De Wadvaarders dieptestaat (Nautin)', 'bijgewerkt': bijgewerkt,
       'noot': 'Diepte in m t.o.v. LAT (negatief = droogvallend); nap = waterdiepte bij NAP (ongeveer halftij). '
               'Voor schade en/of ongemak door onjuistheid of onvolledigheid van deze informatie wordt geen verantwoordelijkheid aanvaard.',
       'geulen': items}
# wijzigingen t.o.v. de vorige versie markeren (alleen als de staat zelf nieuw is)
try:
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import ds_wijzig
    oud = json.load(open('data/dieptestaat.json'))
    if oud.get('bijgewerkt') != bijgewerkt:
        print(ds_wijzig.markeer(items, oud), 'geulen gewijzigd of nieuw')
    else:
        out['geulen'] = items = [dict(it, **{k: o[k] for k in ('vorig', 'gewijzigd', 'nieuw') if k in o})
                                 for it in items for o in [next((g for g in oud['geulen'] if ds_wijzig.sleutel(g) == ds_wijzig.sleutel(it)), {})]]
except FileNotFoundError:
    pass
json.dump(out, open('data/dieptestaat.json', 'w'), ensure_ascii=False, indent=0)
print(len(items), 'geulen,', len(items) - len(geen), 'met plaats; zonder plaats:')
for g in geen: print('  ', g)
