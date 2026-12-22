#!/usr/bin/env python3
"""Haalt de nieuwste Inland ENC 'Waddenzee met Diepte' en 'Zeeland met Diepte' van Rijkswaterstaat (vaarweginformatie.nl,
wekelijks) op, zet de cellen om naar enc/*.json en werkt enc/index.json bij.
De download-link staat in de NL-catalogus van chartcatalogs (dezelfde als OpenCPN gebruikt).
Schrijft 'nieuw=1' naar $GITHUB_OUTPUT als er een nieuwe editie was."""
import os, sys, json, re, glob, shutil, subprocess, urllib.request, zipfile, tempfile, xml.etree.ElementTree as ET

CATALOGUS = 'https://raw.githubusercontent.com/chartcatalogs/catalogs/master/NL_IENC_Catalog.xml'
# sets met diepte (wekelijks door RWS bijgewerkt): titel in de catalogus -> stempelbestand en welke cellen erbij horen
SETS = [
    ('waddenzee met diepte', 'enc/ienc-wadden.json', re.compile(r'^1R7(WAD|EMS)')),
    ('zeeland met diepte', 'enc/ienc-zeeland.json', re.compile(r'^1R7[5-7][0-9A-Z]{3}I$')),
]

def haal(url, pad=None):
    req = urllib.request.Request(url, headers={'User-Agent': 'VaarKaart (github.com/henicolai/vaarkaart)'})
    with urllib.request.urlopen(req, timeout=300) as r:
        data = r.read()
    if pad:
        open(pad, 'wb').write(data)
    return data

def uit(k, v):
    f = os.environ.get('GITHUB_OUTPUT')
    if f:
        open(f, 'a').write(f'{k}={v}\n')
    print(k, '=', v)

cat = ET.fromstring(haal(CATALOGUS))
alles_nieuw = 0
for zoek, STEMPEL, PATROON in SETS:
    kaart = None
    for c in cat.iter('chart'):
        if (c.findtext('title') or '').lower().replace('\u2013', '-').startswith(zoek):
            kaart = c; break
    if kaart is None:
        print(zoek, 'niet gevonden in de catalogus'); continue
    url = kaart.findtext('zipfile_location'); stamp = kaart.findtext('zipfile_datetime'); titel = re.sub(r'\s+', ' ', kaart.findtext('title') or '')
    oud = json.load(open(STEMPEL)) if os.path.exists(STEMPEL) else {}
    if oud.get('stamp') == stamp and '--forceer' not in sys.argv:
        print('al bijgewerkt:', titel); continue
    tmp = tempfile.mkdtemp(); zp = os.path.join(tmp, 'w.zip')
    print('downloaden', titel, url)
    haal(url, zp)
    with zipfile.ZipFile(zp) as z:
        z.extractall(tmp)
    bron = None
    for d in glob.glob(os.path.join(tmp, '**', 'ENC_ROOT', '1R', '7'), recursive=True):
        bron = d
    if not bron:
        print('geen ENC_ROOT/1R/7 in de zip'); continue
    out = os.path.join(tmp, 'out')
    subprocess.run([sys.executable, 'scripts/enc_conv.py', bron, out], check=True, cwd=os.getcwd())
    nieuw = json.load(open(os.path.join(out, 'index.json')))
    nieuw = [dict(c, mz=12) for c in nieuw if PATROON.match(c['n'])]
    if not nieuw:
        print('geen passende cellen in', titel); continue
    for c in nieuw:
        shutil.copy(os.path.join(out, c['n'] + '.json'), os.path.join('enc', c['n'] + '.json'))
    idx = json.load(open('enc/index.json'))
    namen = {c['n'] for c in nieuw}
    # cellen van deze set die niet meer in de zip zitten: uit de index en weg
    weg = [c['n'] for c in idx if PATROON.match(c['n']) and c['n'] not in namen]
    for n in weg:
        try: os.remove(os.path.join('enc', n + '.json'))
        except OSError: pass
    idx = [c for c in idx if c['n'] not in namen and c['n'] not in weg] + nieuw
    json.dump(idx, open('enc/index.json', 'w'), separators=(',', ':'), ensure_ascii=False)
    json.dump({'stamp': stamp, 'titel': titel, 'url': url, 'cellen': {c['n']: c['d'] for c in nieuw}},
              open(STEMPEL, 'w'), ensure_ascii=False, indent=1)
    shutil.rmtree('src', ignore_errors=True)
    print(len(nieuw), 'cellen bijgewerkt voor', titel, '(', len(weg), 'vervallen)')
    alles_nieuw = 1
uit('nieuw', alles_nieuw)
