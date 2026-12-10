"""Wijzigingen in de dieptestaat bijhouden: vergelijkt de nieuwe geulen met de vorige versie.
Per geul: 'vorig' {d, datum} en 'gewijzigd' (datum, JJJJ-MM-DD) als de minste diepte of de looddatum veranderde,
'nieuw' (datum) voor een geul die er eerder niet in stond. Blijft 60 dagen staan."""
from datetime import date, timedelta


def sleutel(g):
    return ((g.get('n') or '').strip().upper(), (g.get('loc') or '').strip().upper())


def markeer(items, oud, vandaag=None):
    vandaag = vandaag or date.today().isoformat()
    if not oud or not oud.get('geulen'):
        return 0
    grens = (date.fromisoformat(vandaag) - timedelta(days=60)).isoformat()
    vorige = {sleutel(g): g for g in oud['geulen']}
    n = 0
    for it in items:
        o = vorige.get(sleutel(it))
        if o is None:
            it['nieuw'] = vandaag; n += 1
            continue
        if o.get('d') != it.get('d') or o.get('datum') != it.get('datum'):
            it['vorig'] = {'d': o.get('d'), 'datum': o.get('datum')}
            it['gewijzigd'] = vandaag; n += 1
        else:   # oude markering meenemen zolang die jonger is dan 60 dagen
            for k in ('vorig', 'gewijzigd', 'nieuw'):
                if k in o and (o.get('gewijzigd') or o.get('nieuw') or '') >= grens:
                    it[k] = o[k]
    return n
