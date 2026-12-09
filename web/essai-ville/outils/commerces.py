"""Commerces de Béziers (essai « ville en dessins », 09/12).

Points de vente et de restauration d'Overture Maps (thème places), pour poser un immeuble à
commerces (SVG générique de la bible) sur le bâtiment qui les abrite. Seuls les lieux ouverts,
assez sûrs, d'une catégorie de boutique, café ou restaurant. Écrit ../commerces.json (lat, lon, type).

    python3 lieux_importants.py --cache F   (une fois, garde les données Overture dans F)
    python3 commerces.py F
"""
import json, os, pickle, sys
from shapely import wkb

ICI = os.path.dirname(os.path.abspath(__file__))
SORTIE = os.path.join(ICI, '..', 'commerces.json')

def genre(c):
    if not c:
        return None
    if c in ('restaurant', 'casual_eatery', 'fast_food_restaurant', 'bar', 'cafe', 'coffee_shop', 'bakery',
             'pub', 'ice_cream_shop', 'pizza_restaurant', 'brasserie', 'wine_bar', 'tea_room'):
        return 'table'
    if c.endswith('_store') or c in ('shopping', 'pharmacy_and_drug_store', 'florist', 'butcher_shop',
                                       'bakery_shop', 'supermarket', 'grocery_store', 'specialty_store'):
        return 'boutique'
    return None

def main(cache):
    d = pickle.load(open(cache, 'rb'))
    sortie = []
    for r in d['places']:
        g = genre(r['basic_category'])
        if not g or (r['confidence'] or 0) < 0.6 or r.get('operating_status') not in (None, 'open'):
            continue
        p = wkb.loads(r['geometry'])
        sortie.append({'lat': round(p.y, 6), 'lon': round(p.x, 6), 'genre': g})
    json.dump({'source': 'Overture Maps places (2026-11-18.0)', 'commerces': sortie},
              open(SORTIE, 'w'), ensure_ascii=False, separators=(',', ':'))
    print(len(sortie), 'commerces')

if __name__ == '__main__':
    main(sys.argv[1])
