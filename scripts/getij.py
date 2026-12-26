#!/usr/bin/env python3
"""Haalt astronomische hoog- en laagwaters op bij Rijkswaterstaat en schrijft data/getij.json.

De browser mag de RWS-webservice niet rechtstreeks aanroepen (CORS). Daarom haalt
GitHub dit dagelijks op en leest VaarKaart het bestand uit de eigen site.
"""
import json, os, sys, time, urllib.request
from datetime import datetime, timedelta, timezone

BASIS = 'https://ddapi20-waterwebservices.rijkswaterstaat.nl/ONLINEWAARNEMINGENSERVICES/OphalenWaarnemingen'
DAGEN_VOORUIT = 400
STATIONS = {  # code in VaarKaart -> (RWS-locatiecode, naam)
    'VLISSGN':    ('vlissingen', 'Vlissingen'),
    'HOEKVHLD':   ('hoekvanholland', 'Hoek van Holland'),
    'SCHEVNGN':   ('scheveningen', 'Scheveningen'),
    'IJMDBTHVN':  ('ijmuiden.buitenhaven', 'IJmuiden'),
    'DENHDR':     ('denhelder.marsdiep', 'Den Helder'),
    'WESTTSLG':   ('terschelling.west', 'West-Terschelling'),
    'HUIBGT':     ('huibertgat', 'Huibertgat'),
    'DELFZL':     ('delfzijl', 'Delfzijl'),
    'HARVT':      ('harlingen.waddenzee', 'Harlingen'),
    'KORNWDZBTN': ('kornwerderzand.waddenzee.buitenhaven', 'Kornwerderzand'),
    'OUDSD':      ('texel.oudeschild', 'Oudeschild'),
    'LAUWOG':     ('lauwersoog.waddenzee', 'Lauwersoog'),
    # extra Waddenstations (meerdere mogelijke RWS-codes; de eerste die werkt telt)
    'VLIELHVN':   (['vlieland.haven', 'vlieland'], 'Vlieland haven'),
    'DENOVBTN':   (['denoever.waddenzee.voorhaven', 'denoever'], 'Den Oever'),
    'EEMSHVN':    (['eemshaven.waddenzee', 'eemshaven.haven'], 'Eemshaven'),
    'HOLWD':      (['holwerd.veersteiger', 'holwerd'], 'Holwerd'),
    'NES':        (['ameland.nes', 'nes'], 'Nes (Ameland)'),
    'SCHIERMNOG': (['schiermonnikoog.waddenzee', 'schiermonnikoog'], 'Schiermonnikoog'),
    'NIEUWSTZL':  (['nieuwestatenzijl.dollard', 'nieuwestatenzijl', 'nieuwe.statenzijl', 'nieuwestatenzijl.buiten'], 'Nieuwe Statenzijl'),
    # Zeeland (codes van waterinfo.rws.nl, Astronomisch getij). Lukt ophalen niet, dan vult vul_aan() ze aan.
    'TERNZN':       ('terneuzen', 'Terneuzen'),
    'HANSWT':       ('hansweert', 'Hansweert'),
    'BAALHK':       ('kloosterzande.baalhoek', 'Baalhoek'),
    'CADZD':        ('cadzand.2', 'Cadzand'),
    'WESTKPLE':     ('westkapelle', 'Westkapelle'),
    'BROUWHVSGT08': ('brouwersdam.brouwershavensegat.8', 'Brouwershavensche Gat 08'),
    'ROOMPBTN':     ('oosterschelde.roompotsluis.buiten', 'Roompot buiten'),
    'ROOMPBNN':     ('oosterschelde.roompotsluis.binnen', 'Roompot binnen'),
    'STAVNSE':      ('stavenisse', 'Stavenisse'),
    'YERSKE':       ('yerseke', 'Yerseke'),
    'KRAMMSZWT':    ('krammersluizen.west', 'Krammersluizen west'),
    'BERGSDSWT':    ('tholen.bergsediepsluis.buiten', 'Bergse Diepsluis west'),
}

def iso(d):
    return d.strftime('%Y-%m-%dT%H:%M:%S.000+00:00')

def haal(locatie, van, tot):
    body = json.dumps({
        'Locatie': {'Code': locatie},
        'AquoPlusWaarnemingMetadata': {'AquoMetadata': {
            'Compartiment': {'Code': 'OW'}, 'Grootheid': {'Code': 'WATHTE'},
            'Groepering': {'Code': 'GETETBRKD2'}}},
        'Periode': {'Begindatumtijd': iso(van), 'Einddatumtijd': iso(tot)},
    }).encode()
    req = urllib.request.Request(BASIS, data=body, headers={'Content-Type': 'application/json'})
    for poging in range(3):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except Exception as e:  # noqa
            fout = e
            time.sleep(5)
    raise fout

def kenmerken(v, i):
    """Invoer voor de afleiding uit Vlissingen: de hoogtes rond extreem i en de duur van het rijzen en vallen."""
    h = [v[j][1] / 100 for j in range(i - 2, i + 3)]
    return [1] + h + [(v[i][0] - v[i - 1][0] - 372) / 60, (v[i + 1][0] - v[i][0] - 372) / 60, h[2] ** 2]

def vul_aan(uit, van_min):
    """Officiële LAT erbij, en Zeeuwse stations die RWS niet gaf: uit het jaarbestand, daarna afgeleid uit Vlissingen (120 dagen vooruit)."""
    with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'getij_extra.json')) as f: extra = json.load(f)
    v = uit['stations'].get('VLISSGN', {}).get('extremen', [])
    for code, x in extra['stations'].items():
        if uit['stations'].get(code, {}).get('rws'): continue   # rechtstreeks van RWS: beter dan afgeleid
        ext = [e for e in x['extremen'] if van_min <= e[0] <= van_min + 122 * 1440]
        eind = x['extremen'][-1][0]; vanaf = None
        for i in range(2, len(v) - 2):
            if v[i][0] > van_min + 122 * 1440: break
            if v[i - 1][2] == v[i][2] or v[i + 1][2] == v[i][2]: continue   # rij niet om en om: overslaan
            k = kenmerken(v, i); dt, h = [sum(a * b for a, b in zip(k, c)) for c in x['formule'][str(v[i][2])]]
            t = round(v[i][0] + dt)
            if t < van_min or t < eind + 180 or (ext and (t <= ext[-1][0] + 60 or ext[-1][2] == v[i][2])): continue
            if vanaf is None: vanaf = t
            ext.append([t, round(h), v[i][2]])
        if len(ext) > 10:
            uit['stations'][code] = {'naam': x['naam'], 'rws': None, 'extremen': ext}
            if vanaf: uit['stations'][code]['afgeleid_vanaf'] = vanaf
    for code, l in extra['lat'].items():
        if code in uit['stations']: uit['stations'][code]['lat'] = l

def main():
    nu = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    van, tot = nu - timedelta(days=2), nu + timedelta(days=DAGEN_VOORUIT)
    uit = {'gemaakt': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
           'bron': 'Rijkswaterstaat, astronomisch getij t.o.v. NAP (cm)',
           'uitleg': 'extremen: [minuten sinds 1970 UTC, hoogte in cm NAP, 1=hoogwater 0=laagwater]',
           'stations': {}}
    for code, (locs, naam) in STATIONS.items():
        try:
            d, loc = None, None
            for l in (locs if isinstance(locs, list) else [locs]):
                try:
                    d = haal(l, van, tot)
                    if any(w.get('MetingenLijst') for w in d.get('WaarnemingenLijst', [])): loc = l; break
                except Exception as e:  # noqa
                    print('  geen', code, l, e)
                d = None
            if d is None: raise RuntimeError('geen werkende RWS-code')
            punten = []
            for w in d.get('WaarnemingenLijst', []):
                if w.get('AquoMetadata', {}).get('Hoedanigheid', {}).get('Code') != 'NAP':
                    continue
                for m in w.get('MetingenLijst', []):
                    v = m.get('Meetwaarde', {}).get('Waarde_Numeriek')
                    if v is None or abs(v) > 900:
                        continue
                    t = datetime.fromisoformat(m['Tijdstip'])
                    punten.append((int(t.timestamp() // 60), int(round(v))))
            punten = sorted(set(punten))
            ext = []
            for i, (t, v) in enumerate(punten):
                buur = punten[i - 1][1] if i > 0 else punten[i + 1][1]
                ext.append([t, v, 1 if v > buur else 0])
            if len(ext) < 10:
                raise RuntimeError('te weinig gegevens (%d)' % len(ext))
            uit['stations'][code] = {'naam': naam, 'rws': loc, 'extremen': ext}
            print(code, len(ext))
        except Exception as e:  # noqa
            print('MISLUKT', code, e, file=sys.stderr)
    # RWS geeft soms voor een station niets terug: dan de vorige tabel houden (astronomisch getij blijft geldig)
    try:
        with open('data/getij.json') as f: vorig = json.load(f)['stations']
    except Exception:  # noqa
        vorig = {}
    print('opgehaald:', len(uit['stations']))
    genoeg = len(uit['stations']) >= 6
    for code, st in vorig.items():
        if code in STATIONS and code not in uit['stations'] and st.get('rws'):
            rest = [e for e in st['extremen'] if e[0] >= van.timestamp() / 60]
            if rest and rest[-1][0] > (nu.timestamp() / 60 + 7 * 1440):
                uit['stations'][code] = dict(st, extremen=rest)
                print('BEHOUDEN', code, 'uit de vorige tabel')
    if not genoeg:
        sys.exit('Te weinig stations opgehaald; bestaand bestand blijft staan.')
    os.makedirs('data', exist_ok=True)
    vul_aan(uit, int(van.timestamp() / 60))
    with open('data/getij.json', 'w') as f:
        json.dump(uit, f, separators=(',', ':'))

if __name__ == '__main__':
    if '--aanvullen' in sys.argv:      # alleen LAT en Zeeland bijwerken, zonder ophalen
        with open('data/getij.json') as f: d = json.load(f)
        vul_aan(d, min(d['stations'][c]['extremen'][0][0] for c in ('VLISSGN', 'HARVT')))
        with open('data/getij.json', 'w') as f: json.dump(d, f, separators=(',', ':'))
    else:
        main()
