"""Lieux importants de Béziers (écoles, hôpitaux, églises, administrations…) pour l'essai Three.js.

Produit ../lieux.json : la liste classée dans les familles de `lieu` de la charte éditoriale, et pour
chaque lieu de quoi le rendre fidèle au vrai bâtiment (hauteur, toit, couleurs, style de façade, clochers).

Étapes :
1. Overture Maps (OpenStreetMap, ODbL) : bâtiments, lieux (POI) et terrains (usage du sol) de la commune.
2. Classement : terrain typé (école, hôpital…), bâtiment typé ou nommé, ou POI dans un bâtiment libre.
   La famille vient du nom s'il est parlant, sinon du type. Nettoyage : commerces et cabinets écartés,
   doublons fusionnés, repères déjà dessinés (cathédrale, halles…) marqués « dessin ».
3. Relevés réels, lus dans lieux_releves.json (rien n'est inventé ici) :
   - IGN BD TOPO (WFS) : hauteur, forme du toit, année de construction ;
   - IGN BD ORTHO (vue aérienne) : couleur médiane du toit et part de tuiles, mesurées par mesure_toits.js.
4. Choix faits à la main, écrits plus bas : style de façade, couleur du mur et forme du clocher d'après
   les photos (Wikipédia, Wikimedia Commons). Les hauteurs de clocher sont estimées sur la photo.

Usage : python3 lieux_importants.py          (lit Overture, environ 2 min)
        python3 lieux_importants.py --cache F (garde les données Overture dans F pour les fois suivantes)
        python3 lieux_importants.py --ortho   (écrit les requêtes de vue aérienne pour mesure_toits.js)

Relevés IGN BD TOPO : une requête WFS par lieu, sur un petit carré autour d'un point du bâtiment,
https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=BDTOPO_V3:batiment
&OUTPUTFORMAT=json&BBOX=lon0,lat0,lon1,lat1,EPSG:4326 (ordre lon, lat avec cette écriture courte).
"""
import colorsys
import collections
import hashlib
import json
import os
import pickle
import re
import sys

from shapely import wkb
from shapely.geometry import box
from shapely.strtree import STRtree

import extraire_overture as E

ICI = os.path.dirname(os.path.abspath(__file__))
SORTIE = os.path.join(ICI, '..', 'lieux.json')


# ---------- 1. Overture ----------
def lire_overture(cache=None):
    if cache and os.path.exists(cache):
        return pickle.load(open(cache, 'rb'))
    commune = None
    for r in E.lire_theme('theme=divisions/type=division_area', ['names', 'subtype', 'geometry'], (3.2, 43.33, 3.23, 43.35)):
        if r['names'] and r['names']['primary'] == 'Béziers' and r['subtype'] == 'locality':
            commune = wkb.loads(r['geometry'])
    bb = commune.bounds
    cols = ['id', 'names', 'sources', 'height', 'min_height', 'num_floors', 'subtype', 'class', 'facade_color', 'facade_material',
            'roof_material', 'roof_shape', 'roof_direction', 'roof_orientation', 'roof_color', 'roof_height', 'has_parts', 'geometry']
    d = {
        'commune': commune.wkt,
        'bat': E.lire_theme('theme=buildings/type=building', cols, bb),
        'places': E.lire_theme('theme=places/type=place', ['id', 'names', 'confidence', 'basic_category', 'taxonomy',
                                                           'operating_status', 'sources', 'websites', 'geometry'], bb),
        'land_use': E.lire_theme('theme=base/type=land_use', ['id', 'names', 'subtype', 'class', 'sources', 'geometry'], bb),
    }
    if cache:
        pickle.dump(d, open(cache, 'wb'))
    return d


# ---------- 2. Classement dans les familles de la charte ----------
FAM_CLASS = {
    'school': 'savoir', 'kindergarten': 'savoir', 'college': 'savoir', 'university': 'savoir', 'library': 'savoir', 'education': 'savoir',
    'church': 'culte', 'chapel': 'culte', 'cathedral': 'culte', 'mosque': 'culte', 'temple': 'culte', 'synagogue': 'culte',
    'religious': 'culte', 'monastery': 'culte',
    'hospital': 'repere', 'clinic': 'repere', 'doctors': 'repere', 'medical': 'repere',
    'government': 'repere', 'civic': 'repere', 'public': 'repere', 'post_office': 'repere', 'townhall': 'repere',
    'train_station': 'repere', 'fire_station': 'repere', 'police': 'repere', 'courthouse': 'repere',
    'stadium': 'fete', 'sports_hall': 'fete', 'sports_centre': 'fete', 'grandstand': 'fete', 'pavilion': 'fete', 'entertainment': 'fete',
    'supermarket': 'commerce',
}
EXCLUS = {'shelter', 'toilets', 'parking', 'transformer_tower'}
# famille selon le nom (prioritaire : plus précis que la classe)
NOMS = [
    (r"\b(lyc[ée]e|coll[èe]ge|[ée]cole|maternelle|groupe scolaire|iut|universit|facult|campus|m[ée]diath[èe]que|biblioth[èe]que|cfa|institut de formation|ifsi|greta|inspe)\b", 'savoir'),
    (r"\b([ée]glise|chapelle|cath[ée]drale|basilique|mosqu[ée]e|temple|synagogue|couvent|monast[èe]re|prieur[ée]|abbaye|presbyt[èe]re|salle du royaume)\b", 'culte'),
    (r"\b(mus[ée]e|th[ée][aâ]tre|cin[ée]ma|conservatoire|op[ée]ra|galerie|espace culturel)\b", 'art'),
    (r"\b(stade|gymnase|piscine|ar[èe]nes|palais des sports|complexe sportif|halle des sports|dojo|tribune|boulodrome|palais des congr[èe]s|salle des f[êe]tes|zinga|zénith|patinoire|tennis)\b", 'fete'),
    (r"\b(h[ôo]pital|clinique|centre hospitalier|polyclinique|ehpad|maison de sant[ée]|centre m[ée]dical)\b", 'repere'),
    (r"\b(mairie|h[ôo]tel de ville|pr[ée]fecture|sous-pr[ée]fecture|tribunal|palais de justice|commissariat|gendarmerie|caserne|pompiers|sdis|poste|gare|conseil d[ée]partemental|h[ôo]tel du d[ée]partement|cpam|caf|pole emploi|france travail|tr[ée]sor|imp[ôo]ts|archives|maison d'arr[êe]t|prison|police)\b", 'repere'),
    (r"\b(halles?|march[ée] couvert|centre commercial|hypermarch|supermarch|polygone)\b", 'commerce'),
    (r"\b(ch[âa]teau d'eau|moulin|lavoir|[ée]cluse|r[ée]servoir)\b", 'eau'),
    (r"\b(serre|orangerie|jardin)\b", 'nature'),
]
PL_FAM = {
    'hospital': 'repere', 'elementary_school': 'savoir', 'high_school': 'savoir', 'middle_school': 'savoir', 'college_university': 'savoir',
    'place_of_learning': 'savoir', 'library': 'savoir', 'christian_place_of_worship': 'culte', 'muslim_place_of_worship': 'culte',
    'jewish_place_of_worship': 'culte', 'place_of_worship': 'culte', 'museum': 'art', 'theatre_venue': 'art', 'movie_theater': 'art',
    'art_museum': 'art', 'history_museum': 'art', 'stadium_arena': 'fete', 'swimming_pool': 'fete', 'town_hall': 'repere',
    'police_station': 'repere', 'fire_station': 'repere', 'post_office': 'repere', 'courthouse': 'repere', 'government_office': 'repere',
    'train_station': 'repere', 'bus_station': 'repere', 'shopping_mall': 'commerce', 'concert_hall': 'fete', 'music_venue': 'fete',
    'kindergarten': 'savoir', 'preschool': 'savoir',
}


def nom(r):
    return ((r.get('names') or {}) or {}).get('primary') if r.get('names') else None


def famille_nom(n):
    if not n:
        return None
    for rx, f in NOMS:
        if re.search(rx, n, re.I):
            return f
    return None


def famille_bat(r):
    cl, st = r['class'], r['subtype']
    if cl in EXCLUS:
        return None
    if cl in FAM_CLASS:
        return FAM_CLASS[cl]
    return {'education': 'savoir', 'religious': 'culte', 'medical': 'repere', 'civic': 'repere', 'entertainment': 'fete'}.get(st) or \
        ('repere' if st == 'transportation' and cl == 'train_station' else None)


def classer(d):
    from shapely import wkt
    com = wkt.loads(d['commune'])
    bat = [r for r in d['bat'] if r['sources'] and r['sources'][0]['dataset'] == 'OpenStreetMap']
    for r in bat:
        r['g'] = wkb.loads(r['geometry'])
    bat = [r for r in bat if com.contains(r['g'].representative_point())]
    arbre = STRtree([r['g'] for r in bat])
    etabs, pris = [], set()
    # a. établissements : terrains typés (école, hôpital…) et leurs bâtiments
    for r in d['land_use']:
        st, cl = r['subtype'], r['class']
        f = {'education': 'savoir', 'medical': 'repere', 'religious': 'culte', 'military': 'repere'}.get(st)
        if st == 'recreation' and cl == 'stadium':
            f = 'fete'
        elif st == 'developed' and cl in ('civic', 'public'):
            f = 'repere'
        if f is None:
            continue
        g = wkb.loads(r['geometry'])
        if not com.intersects(g):
            continue
        f = famille_nom(nom(r)) or f
        ids = [i for i in arbre.query(g) if g.contains(bat[i]['g'].representative_point())]
        ids = [i for i in ids if bat[i]['class'] not in EXCLUS and bat[i]['g'].area * E.KX * E.KY >= 30]
        if ids:
            etabs.append({'nom': nom(r), 'famille': f, 'type': cl or st, 'g': g, 'bats': ids})
            pris.update(ids)
    # b. bâtiments typés ou nommés hors de ces terrains
    for i, r in enumerate(bat):
        if i in pris:
            continue
        f = famille_nom(nom(r)) or famille_bat(r)
        if f is None or r['g'].area * E.KX * E.KY < 40:
            continue
        etabs.append({'nom': nom(r), 'famille': f, 'type': r['class'] or r['subtype'], 'g': r['g'], 'bats': [i]})
        pris.add(i)
    # c. POI importants : donnent un nom à un établissement, ou désignent un bâtiment encore libre
    for r in d['places']:
        c = r['basic_category']
        if c not in PL_FAM or (r['confidence'] or 0) < 0.6:
            continue
        p = wkb.loads(r['geometry'])
        if not com.contains(p):
            continue
        hits = [i for i in arbre.query(p) if bat[i]['g'].contains(p)]
        if not hits:
            continue
        i = hits[0]
        for e in etabs:
            if i in e['bats']:
                if not e['nom']:
                    e['nom'] = nom(r)
                break
        else:
            if bat[i]['g'].area * E.KX * E.KY < 80:
                continue
            etabs.append({'nom': nom(r), 'famille': famille_nom(nom(r)) or PL_FAM[c], 'type': c, 'g': bat[i]['g'], 'bats': [i]})
            pris.add(i)
    sect = box(*E.SECTEUR)
    for e in etabs:
        c = e['g'].centroid
        e['lat'], e['lon'] = round(c.y, 5), round(c.x, 5)
        e['secteur'] = sect.contains(c)
        e['aire'] = round(sum(bat[i]['g'].area for i in e['bats']) * E.KX * E.KY)
    return etabs, bat


EXCLURE = re.compile(r"boulangerie|bistrot|restaurant|pharmacie|v[ée]t[ée]rinaire|cabinet|danse|acadomia|gym prod|parking|r[ée]sidence|hlm|cercle|bureau des [ée]lus|conseil municipal|soci[ée]t[ée] des beaux|shopping|le stup|vestiaire|club house|ehpad|micro cr[èe]che|supexup|centre lib[ée]ral|nephrocare|imagerie|^mairie de b[ée]ziers$|beffroi|^[ée]glise de la madeleine$|chirurgien|t[ée]moins|derniers jours|centre m[ée]dical|mutualiste", re.I)
CORR = {  # corrections de famille vues à la main
    'Halle aux sport du four à chaux': 'fete', 'Sortie Ouest': 'art', 'Maison Natale de Jean Moulin': 'repere',
    'Cité Scolaire Jean Moulin': 'savoir', 'Conservatoire de musique': 'art', "L'usine à gaz": 'fete',
}
NOM_DEFAUT = {'savoir': 'École (sans nom dans OSM)', 'repere': 'Bâtiment public (sans nom dans OSM)',
              'culte': 'Lieu de culte (sans nom dans OSM)', 'fete': 'Équipement sportif (sans nom dans OSM)'}
# repères déjà dessinés (sprites de la bible) : on ne les redessine pas
DESSINES = re.compile(r"cath[ée]drale saint-nazaire|^les halles$|polygone|^gare de b[ée]ziers$|ar[èe]nes de b[ée]ziers", re.I)


def nettoyer(etabs, bat):
    out = {}
    for e in etabs:
        n = e['nom']
        if n and EXCLURE.search(n):
            continue
        f = CORR.get(n, e['famille'])
        if not n:
            if e['aire'] < 450 and f != 'culte':
                continue
            n = NOM_DEFAUT.get(f, 'Sans nom')
        if e['aire'] < 120 and f not in ('culte', 'art'):
            continue
        cle = n if not n.endswith('OSM)') else f"{n}#{e['lat']},{e['lon']}"
        cle = re.sub(r'^Musée Taurin de Béziers$', 'Musée Taurin', cle)
        if cle in out:  # même nom : on fusionne (deux terrains du même collège)
            out[cle]['bats'] += e['bats']
            out[cle]['aire'] += e['aire']
            continue
        out[cle] = dict(e, nom=cle.split('#')[0], famille=f, dessine=bool(DESSINES.search(n)))
    L = sorted(out.values(), key=lambda e: (not e['secteur'], e['famille'], -e['aire']))
    for e in L:
        e['batiments'] = []
        for i in e['bats']:
            g = bat[i]['g']
            p = g.representative_point()
            e['batiments'].append({'lon': round(p.x, 6), 'lat': round(p.y, 6), 'aire': round(g.area * E.KX * E.KY),
                                   'bbox': [round(v, 6) for v in g.bounds], 'h_osm': bat[i]['height']})
    return L


# ---------- 4. Choix à la main ----------
# Clochers de l'IGN (BD TOPO, construction_ponctuelle, nature « Clocher ») : position seulement.
# La cathédrale, dessinée, est à part.
CLOCHERS = [(3.217990, 43.351853), (3.215518, 43.347754), (3.215078, 43.347117), (3.226301, 43.346259), (3.226478, 43.346298),
            (3.223737, 43.345087), (3.215417, 43.343471), (3.213092, 43.344785), (3.225865, 43.340682), (3.210352, 43.340442),
            (3.213945, 43.337816)]

# Style de façade d'après la nature du bâtiment, son époque et les descriptions
STYLE = {
    'Théâtre Municipal': 'monument', 'Théâtre des Franciscains': 'eglise', 'Musée des Beaux Arts Fayet': 'monument',
    'Musée Taurin': 'monument', 'Musée Fabregat': 'monument', 'Ancien théâtre de Béziers': 'monument',
    'Temple': 'monument', 'Mosquée Annour': 'moderne', 'Mosquée El Fath': 'generique',
    'Moulin Cordier': 'monument', 'Stade Nautique Léo Lagrange': 'halle', 'Gymnase Lucie Aubrac': 'halle',
    'Halle aux sport du four à chaux': 'halle', 'Palais des Congrès': 'verre', "L'usine à gaz": 'halle',
    'Ancien Palais de Justice': 'monument', 'La Prison': 'monument', 'Sous-Préfecture de Béziers': 'monument',
    "Chambre de Commerce et d'Industrie Centre formalite Entre": 'monument', 'Maison Natale de Jean Moulin': 'generique',
    'Lycée général et technologique Henri IV': 'monument', 'Université Paul Valéry Centre universitaire Du Guesclin': 'ecole',
    'Médiathèque André Malraux': 'verre', 'Lo Cirdòc - Mediatèca occitana': 'monument', 'Musée du Catch': 'generique',
}
DEFAUT = {'culte': 'eglise', 'art': 'monument', 'fete': 'halle', 'repere': 'moderne', 'savoir': 'ecole', 'commerce': 'moderne', 'eau': 'monument'}
COUL = {  # mur, toit par défaut (quand ni photo ni vue aérienne)
    'eglise': ('#D6C6A2', '#B4654B'), 'monument': ('#E3D4B3', '#B8694D'), 'ecole': ('#E7D8BB', '#B96B4C'),
    'moderne': ('#ECE7DD', '#C2BDB3'), 'halle': ('#D8D5CE', '#AEACA7'), 'verre': ('#BFCDD2', '#B9B7B1'), 'generique': (None, None),
}

# Photos (Wikipédia, Wikimedia Commons), vues le 08/12/2026 : couleur du mur et forme du clocher, à l'œil.
# Hauteurs de clocher estimées sur la photo, la nef (hauteur IGN) servant d'étalon.
# forme : pavillon (toit de tuiles bas), fleche (flèche de pierre), terrasse (sommet plat), coupole.
PHOTO = {
    'Basilique Saint-Aphrodise': {'mur': '#C8BCA2', 'clochers': [{'forme': 'terrasse', 'h': 30, 'cote': 9}]},
    'Église Sainte-Madeleine': {'mur': '#CDB58E', 'clochers': [{'forme': 'fleche', 'h': 26, 'cote': 7, 'fleche': 10}]},
    'Église Saint-Jacques': {'mur': '#D0B68D', 'clochers': [{'forme': 'pavillon', 'h': 17, 'cote': 5.5}]},
    'Église Des Pénitents Bleus': {'mur': '#D3CAB6', 'clochers': [{'forme': 'terrasse', 'h': 18, 'cote': 4.5}]},
    "Église de l'Immaculée Conception": {'mur': '#C9BFAA', 'clochers': [{'forme': 'fleche', 'h': 30, 'cote': 7, 'fleche': 13}]},
    'Église Saint-Jude': {'mur': '#D2C2A3', 'clochers': [{'forme': 'fleche', 'h': 22, 'cote': 6, 'fleche': 9}]},
    # vue aérienne : coupole blanche au centre (≈ 15 m) sur une terrasse sombre, deux tourelles à coupole en façade
    'Église de la Sainte-Famille': {'mur': '#E6DDC8', 'clochers': [{'forme': 'coupole', 'h': 17, 'cote': 4.5, 'couv': '#E9E6DF'}] * 2,
                                    'ajouts': [{'x': 276.91, 'y': -1131.67, 'forme': 'coupole', 'h': 17, 'base': 13, 'cote': 15, 'couv': '#E9E6DF'}]},
    'Église Saint-Joseph': {'mur': '#EAE4D6', 'clochers': [{'forme': 'terrasse', 'h': 24, 'cote': 4}]},
    'Chapelle du Bon Pasteur': {'mur': '#C2BAA8', 'clochers': [{'forme': 'fleche', 'h': 15, 'cote': 3.5, 'fleche': 4}]},
    'Théâtre Municipal': {'mur': '#DCCBA6'},
    'Lycée général et technologique Henri IV': {'mur': '#D3BE96'},
    'Médiathèque André Malraux': {'mur': '#C9D3D6'},
}


def style_de(e, bd):
    if e['nom'] in STYLE:
        return STYLE[e['nom']]
    if e['famille'] == 'culte':
        eglise = (bd and bd['nature'] in ('Eglise', 'Chapelle')) or e['type'] in ('church', 'chapel') or re.search('glise|chapelle', e['nom'], re.I)
        return 'eglise' if eglise else 'moderne'
    if e['famille'] == 'savoir' and re.search(r'cr[èe]che|maternelle|nursery', e['nom'], re.I) and not (bd and bd.get('annee') and bd['annee'] < 1940):
        return 'moderne'
    if bd and bd.get('annee') and bd['annee'] >= 1950 and e['famille'] in ('repere', 'savoir'):
        return 'moderne'
    if re.search(r'h[ôo]pital|clinique|cit[ée] judiciaire|cpam|police|poste|principal|faubourg|antenne|conseil|gare de cars|maison de quartier|coll[èe]ge la dullague|lucie aubrac|mermoz|iut|institut universitaire|campus', e['nom'], re.I):
        return 'moderne'
    return DEFAUT[e['famille']]


def teinte(c, graine, k=0.035):
    """Petit écart de teinte stable par lieu, pour éviter des bâtiments tous identiques."""
    if not c:
        return None
    h = int(hashlib.md5(graine.encode()).hexdigest()[:6], 16)
    f = 1 + ((h % 1000) / 1000 - 0.5) * 2 * k
    r, g, b = (int(c[i:i + 2], 16) for i in (1, 3, 5))
    return '#%02X%02X%02X' % tuple(max(0, min(255, round(v * f))) for v in (r, g, b))


def toit_ortho(rgb, tuile):
    """L'orthophoto est voilée et pâle : on remonte la saturation et on assombrit pour rejoindre la
    palette des toits (tuiles #C46A43 ; zinc, gravier, membranes en gris)."""
    r, g, b = (v / 255 for v in rgb)
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    k = 1.3 + 1.1 * min(1, tuile / 0.6)
    r, g, b = colorsys.hls_to_rgb(h, l * (0.76 if tuile >= 0.45 else 0.84), min(0.62, s * k))
    return '#%02X%02X%02X' % tuple(round(v * 255) for v in (r, g, b))


# ---------- 5. Fiches ----------
def fiches(L, releves):
    lieux = []
    for e in L:
        rel = releves.get(f"{e['nom']}@{e['lat']},{e['lon']}", {})
        bd = rel.get('ign')
        o = rel.get('ortho')
        st = 'dessin' if e['dessine'] else style_de(e, bd)
        mur, toit = COUL.get(st, (None, None))
        # forme du toit : l'IGN donne le bas et le haut du toit
        forme = None
        if bd and bd['toit_min'] is not None and bd['toit_max'] is not None:
            forme = 'plat' if bd['toit_max'] - bd['toit_min'] < 1.2 else 'pente'
        if forme is None:
            forme = {'moderne': 'plat', 'verre': 'plat', 'halle': 'plat'}.get(st, 'pente')
        principal = max(range(len(e['batiments'])), key=lambda i: e['batiments'][i]['aire'])
        bats = []
        for i, b in enumerate(e['batiments']):
            x, y = E.iso(b['lon'], b['lat'])
            h = bd['hauteur'] if i == principal and bd and bd['hauteur'] else (round(b['h_osm'], 1) if b['h_osm'] else None)
            bats.append({'x': round(x, 2), 'y': round(y, 2), 'h': h, 'principal': i == principal})
        cl = []
        if st == 'eglise' and bd:
            for lon, lat in CLOCHERS:
                if any(b['bbox'][0] - 0.00008 <= lon <= b['bbox'][2] + 0.00008 and b['bbox'][1] - 0.00008 <= lat <= b['bbox'][3] + 0.00008
                       for b in e['batiments']):
                    x, y = E.iso(lon, lat)
                    nef = bd['hauteur'] or 12
                    cl.append({'x': round(x, 2), 'y': round(y, 2), 'h': round(min(30, nef + 7), 1), 'forme': 'pavillon', 'cote': 6.6})
        ph = PHOTO.get(e['nom'], {})
        if ph.get('mur'):
            mur = ph['mur']
        if o and st != 'dessin':
            toit = toit_ortho(o['rgb'], o['tuile'])
            if not (bd and bd['toit_min'] is not None) and o['tuile'] < 0.15 and st not in ('eglise', 'monument'):
                forme = 'plat'
        if ph.get('clochers') and cl:
            cl = [dict(c, **ph['clochers'][min(j, len(ph['clochers']) - 1)]) for j, c in enumerate(cl)]
        cl = cl + ph.get('ajouts', [])
        lieux.append({
            'nom': e['nom'], 'famille': e['famille'], 'type_osm': e['type'], 'secteur': e['secteur'],
            'lat': e['lat'], 'lon': e['lon'], 'style': st,
            'mur': mur if ph.get('mur') else teinte(mur, e['nom']),
            'toit': toit if o else teinte(toit, e['nom'] + 't'),
            'releve': {'toit': 'orthophoto IGN' if o else None, 'mur': 'photo' if ph.get('mur') else None,
                       'clocher': 'photo' if ph.get('clochers') and cl else ('estimé' if cl else None)},
            'forme_toit': forme, 'ign': bd, 'batiments': bats, 'clochers': cl,
        })
    return lieux


FAMILLES = [('culte', 'Culte'), ('savoir', 'Savoir (écoles, lycées, médiathèques)'),
            ('repere', 'Repère (hôpitaux, cliniques, administrations, gares)'), ('art', 'Art (musées, théâtres)'),
            ('fete', 'Fête (stades, gymnases, piscine, salles)'), ('commerce', 'Commerce'), ('eau', 'Eau')]
NOM_STYLE = {'eglise': 'église', 'monument': 'monument XIXe', 'ecole': 'école IIIe Rép.', 'moderne': 'moderne',
             'halle': 'halle', 'verre': 'mur rideau', 'generique': 'générique', 'dessin': 'déjà dessiné'}


FORME = {'pavillon': 'pavillon de tuiles', 'fleche': 'flèche', 'terrasse': 'sommet plat', 'cone': 'cône', 'coupole': 'coupole'}


def sommet(c):
    """Hauteur totale d'un clocher : maçonnerie, puis flèche, pavillon ou coupole."""
    r = c.get('cote', 6.6) / 2
    return c['h'] + {'pavillon': r * 0.95, 'terrasse': 0, 'coupole': r}.get(c['forme'], c.get('fleche', r * 2.5))


def ecrire_liste(lieux):
    """lieux-importants.md : la liste lisible, par famille, avec la source de chaque valeur."""
    t = ['# Lieux importants de Béziers', '',
         "Produit par `outils/lieux_importants.py`. Familles : celles de `lieu` dans la charte éditoriale.",
         "Les hôpitaux, cliniques et administrations sont rangés dans « repère » : c'est une proposition.", '',
         '- **Hauteur** : IGN BD TOPO (jusqu\'au bas du toit), sinon OpenStreetMap, sinon rien (étages des génériques).',
         '- **Toit** : couleur mesurée sur la vue aérienne IGN, ramenée à la palette ; forme selon l\'IGN.',
         '- **Mur et clocher** : d\'après photo (Wikimedia Commons) quand c\'est indiqué, sinon couleur du style. '
         'Hauteur des clochers : estimée sur la photo, la nef servant d\'étalon.',
         '- **Style** : façade dessinée par le shader (église, monument XIXe, école IIIe République, moderne, halle, mur rideau).', '']
    for f, titre in FAMILLES:
        ls = [l for l in lieux if l['famille'] == f]
        if not ls:
            continue
        t += [f'## {titre} ({len(ls)})', '', '| Lieu | Style | Hauteur | Toit | Mur | Clocher | Secteur |', '|---|---|---|---|---|---|---|']
        for l in sorted(ls, key=lambda l: (not l['secteur'], l['nom'])):
            ig = l['ign']
            h = f"{ig['hauteur']:.0f} m (IGN)" if ig and ig.get('hauteur') else '–'
            rel = l.get('releve') or {}
            toit = (('plat' if l['forme_toit'] == 'plat' else 'pentes') + (', vue aérienne' if rel.get('toit') else '')) if l['style'] != 'dessin' else '–'
            mur = 'photo' if rel.get('mur') else ('–' if l['style'] in ('dessin', 'generique') else 'style')
            cl = ', '.join(f"{FORME[c['forme']]} {sommet(c):.0f} m" for c in l['clochers']) or '–'
            if l['clochers']:
                cl += ' (photo)' if rel.get('clocher') == 'photo' else ' (estimé)'
            t.append(f"| {l['nom']} | {NOM_STYLE.get(l['style'], l['style'])} | {h} | {toit} | {mur} | {cl} | {'oui' if l['secteur'] else 'non'} |")
        t.append('')
    open(os.path.join(ICI, '..', 'lieux-importants.md'), 'w').write('\n'.join(t))


def requetes_ortho(L, bat):
    """Pour chaque lieu du secteur : carré de vue aérienne (EPSG:3857, 0,2 m/px au moins) et contours
    des bâtiments en pixels ; le premier nombre de chaque contour vaut 1 pour le bâtiment principal."""
    import math
    from shapely.geometry import Polygon
    R = 6378137.0
    merc = lambda lon, lat: (R * math.radians(lon), R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)))
    k = 1 / math.cos(math.radians(43.341))
    par_id = {r['id']: r for r in bat}
    out = []
    for e in L:
        if not e['secteur'] or e['dessine']:
            continue
        geoms = [par_id[bat[i]['id']]['g'] for i in e['bats']]
        pts = [merc(x, y) for g in geoms for poly in (getattr(g, 'geoms', None) or [g]) for (x, y) in poly.exterior.coords]
        m = 10 * k
        x0, x1 = min(p[0] for p in pts) - m, max(p[0] for p in pts) + m
        y0, y1 = min(p[1] for p in pts) - m, max(p[1] for p in pts) + m
        res = max(0.2 * k, max(x1 - x0, y1 - y0) / 640)
        principal = max(range(len(e['batiments'])), key=lambda i: e['batiments'][i]['aire'])
        polys = []
        for j, g in enumerate(geoms):
            for poly in (getattr(g.simplify(0.000003), 'geoms', None) or [g.simplify(0.000003)]):
                px = Polygon([((merc(x, y)[0] - x0) / res, (y1 - merc(x, y)[1]) / res) for x, y in poly.exterior.coords]).simplify(1.5)
                if px.is_empty or px.area < 30:
                    continue
                polys.append([1 if j == principal else 0] + [int(round(v)) for xy in list(px.exterior.coords)[:-1] for v in xy])
        out.append([f"{e['nom']}@{e['lat']},{e['lon']}", f'{x0:.1f},{y0:.1f},{x1:.1f},{y1:.1f}', round((x1 - x0) / res), round((y1 - y0) / res), polys])
    return out


if __name__ == '__main__':
    cache = sys.argv[sys.argv.index('--cache') + 1] if '--cache' in sys.argv else None
    d = lire_overture(cache)
    etabs, bat = classer(d)
    L = nettoyer(etabs, bat)
    if '--ortho' in sys.argv:
        json.dump(requetes_ortho(L, bat), open('/tmp/requetes_ortho.json', 'w'), ensure_ascii=False, separators=(',', ':'))
        print('requêtes écrites dans /tmp/requetes_ortho.json : à coller dans mesure_toits.js (constante LIEUX)')
        sys.exit(0)
    releves = json.load(open(os.path.join(ICI, 'lieux_releves.json')))['lieux']
    lieux = fiches(L, releves)
    json.dump({'source': 'OpenStreetMap via Overture Maps 2026-11-18.0 (ODbL) ; hauteurs, clochers et vue aérienne : IGN BD TOPO '
                         'et BD ORTHO (Licence Ouverte 2.0) ; murs et clochers : photos Wikimedia Commons',
               'lieux': lieux}, open(SORTIE, 'w'), ensure_ascii=False, indent=0)
    ecrire_liste(lieux)
    print(len(lieux), 'lieux ;', sum(l['secteur'] for l in lieux), 'dans le secteur')
    print(collections.Counter(l['famille'] for l in lieux))
    print(collections.Counter(l['style'] for l in lieux if l['secteur']))
