#!/usr/bin/env python3
"""KNMI Marifoonbericht (verwachting kustwateren en grote binnenwateren per district) -> data/marifoon.json.
Bron: https://www.knmi.nl/nederland-nu/maritiem/marifoon (CC-BY 4.0). Alleen herschrijven bij een nieuw bericht."""
import html, json, os, re, urllib.request

URL = 'https://www.knmi.nl/nederland-nu/maritiem/marifoon'
UIT = 'data/marifoon.json'
DISTRICTEN = ['Vlissingen', 'Zierikzee', 'Hoek van Holland', 'IJmuiden', 'Texel', 'Harlingen', 'Rottum', 'Delfzijl', 'IJsselmeer', 'Marken']


def regels():
    req = urllib.request.Request(URL, headers={'User-Agent': 'Mozilla/5.0 (VaarKaart; github.com/henicolai/vaarkaart)'})
    s = urllib.request.urlopen(req, timeout=60).read().decode('utf8', 'ignore')
    s = re.sub(r'(?s)<(script|style).*?</\1>', '', s)
    t = html.unescape(re.sub(r'<[^>]+>', '\n', s))
    return [r.strip() for r in t.split('\n') if r.strip()]


def districtregel(r):
    rest, gevonden = r, []
    while rest:
        d = next((d for d in DISTRICTEN if rest.startswith(d)), None)
        if not d:
            return None
        gevonden.append(d); rest = rest[len(d):].strip()
    return gevonden


def main():
    try:
        rr = regels()
    except Exception as e:
        print('::warning::KNMI niet bereikbaar:', e); return
    try:
        i = next(k for k, r in enumerate(rr) if r.startswith('Opgesteld:'))
    except StopIteration:
        print('::warning::marifoonbericht niet gevonden'); return
    uit = {'opgesteld': rr[i].split(':', 1)[1].strip(), 'waarschuwingen': [], 'overzicht': '', 'perioden': [], 'volgend': ''}
    deel, periode, wie = None, None, None
    for r in rr[i + 1:]:
        if r.startswith('Een volgend bericht'):
            uit['volgend'] = re.sub(r'^Een volgend bericht wordt omstreeks\s*|\s*uitgegeven\.?$', '', r); break
        if r.startswith('Waarschuwingen'):
            deel = 'w'; continue
        if r.startswith('Weeroverzicht'):
            deel = 'o'; continue
        m = re.match(r'Verwachting geldig van (.+?):?$', r)
        if m:
            periode = {'geldig': m.group(1), 'd': {}}; uit['perioden'].append(periode); deel = 'p'; continue
        if deel == 'w':
            if r.lower() != 'geen waarschuwingen':
                uit['waarschuwingen'].append(r)
        elif deel == 'o':
            uit['overzicht'] = (uit['overzicht'] + ' ' + r).strip()
        elif deel == 'p':
            ds = districtregel(r)
            if ds:
                wie = ds
            elif wie:
                for d in wie:
                    periode['d'][d] = (periode['d'].get(d, '') + ' ' + r).strip()
    if not uit['perioden'] or len(uit['perioden'][0]['d']) < 8:
        print('::warning::onvolledig marifoonbericht'); return
    oud = {}
    if os.path.exists(UIT):
        try: oud = json.load(open(UIT))
        except Exception: pass
    if oud == uit:
        print('ongewijzigd'); return
    os.makedirs('data', exist_ok=True)
    json.dump(uit, open(UIT, 'w'), ensure_ascii=False, separators=(',', ':'))
    print(json.dumps(uit, ensure_ascii=False)[:600])


if __name__ == '__main__':
    main()
