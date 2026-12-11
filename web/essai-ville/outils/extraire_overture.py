"""Extrait les emprises des bâtiments, rues, eau et sols (parcs, bois, cimetières…) de Béziers pour l'essai Three.js.

Source : Overture Maps (release 2026-11-18.0), qui redistribue les données OpenStreetMap.
On ne garde que les bâtiments venus d'OpenStreetMap (pas ceux devinés par l'IA de Microsoft).
Données : © les contributeurs OpenStreetMap, licence ODbL.

On lit les fichiers Parquet publics d'Overture par requêtes HTTP partielles (Range),
sans tout télécharger : seules les parties qui touchent Béziers sont lues.

Usage : python3 extraire_overture.py <dossier_sortie>
Dépendances : pip install pyarrow shapely requests
Sortie : secteur.bin et commune.bin (format décrit dans lire_ville.ts), meta.json.
"""
import io, json, math, os, re, struct, sys, hashlib, concurrent.futures as cf
import requests, pyarrow.parquet as pq, pyarrow as pa, pyarrow.compute as pc
from shapely import wkb
from shapely.geometry import Polygon, MultiPolygon, LineString, MultiLineString, box

RELEASE = '2026-11-18.0'
BASE = 'https://overturemaps-us-west-2.s3.amazonaws.com/'
S = requests.Session()  # derrière un proxy d'entreprise : REQUESTS_CA_BUNDLE

# Origine du repère : centre du secteur. Le nord est en haut de l'écran, l'est à droite.
LAT0, LON0 = 43.341, 3.214
KX = 111320 * math.cos(math.radians(LAT0))
KY = 110574
# Secteur de l'œuvre (esquisses du 24/11), élargi pour garder les écluses de Fonseranes.
SECTEUR = (3.196, 43.328, 3.234, 43.354)


def iso(lon, lat):
    """Longitude, latitude -> repère des SVG (x vers la droite et le bas, y vers la gauche et le bas), en mètres."""
    e, n = (lon - LON0) * KX, (lat - LAT0) * KY
    return (e - n) / math.sqrt(2), -(e + n) / math.sqrt(2)


class Fichier(io.RawIOBase):
    """Fichier distant lu par morceaux (requêtes Range)."""
    def __init__(self, cle, taille):
        self.url, self.taille, self.pos = BASE + cle, taille, 0
    def seekable(self): return True
    def readable(self): return True
    def tell(self): return self.pos
    def seek(self, o, w=0):
        self.pos = o if w == 0 else (self.pos + o if w == 1 else self.taille + o)
        return self.pos
    def readinto(self, b):
        n = min(len(b), self.taille - self.pos)
        if n <= 0:
            return 0
        d = S.get(self.url, headers={'Range': f'bytes={self.pos}-{self.pos + n - 1}'}).content
        b[:len(d)] = d
        self.pos += len(d)
        return len(d)


def lister(prefixe):
    out, tok = [], None
    while True:
        u = BASE + f'?list-type=2&prefix={prefixe}' + (f'&continuation-token={requests.utils.quote(tok)}' if tok else '')
        t = S.get(u).text
        out += list(zip(re.findall('<Key>([^<]*)', t), map(int, re.findall('<Size>([^<]*)', t))))
        m = re.search('<NextContinuationToken>([^<]*)', t)
        if not m:
            return out
        tok = m.group(1)


def lire_theme(theme, colonnes, bb):
    W, S_, E, N = bb
    def un(kt):
        k, taille = kt
        f = pq.ParquetFile(io.BufferedReader(Fichier(k, taille), buffer_size=1 << 20))
        md = f.metadata
        ix = {md.schema.column(i).path: i for i in range(md.num_columns)}
        groupes = []
        for g in range(md.num_row_groups):
            rg = md.row_group(g)
            st = lambda c: rg.column(ix[c]).statistics
            if st('bbox.xmin').min <= E and st('bbox.xmax').max >= W and st('bbox.ymin').min <= N and st('bbox.ymax').max >= S_:
                groupes.append(g)
        if not groupes:
            return None
        f = pq.ParquetFile(io.BufferedReader(Fichier(k, taille), buffer_size=8 << 20))
        t = f.read_row_groups(groupes, columns=colonnes + ['bbox'])
        b = t.column('bbox')
        m = pc.and_(pc.and_(pc.less_equal(pc.struct_field(b, 'xmin'), E), pc.greater_equal(pc.struct_field(b, 'xmax'), W)),
                    pc.and_(pc.less_equal(pc.struct_field(b, 'ymin'), N), pc.greater_equal(pc.struct_field(b, 'ymax'), S_)))
        return t.filter(m)
    with cf.ThreadPoolExecutor(32) as ex:
        ts = [t for t in ex.map(un, lister(f'release/{RELEASE}/{theme}/')) if t is not None and t.num_rows]
    return pa.concat_tables(ts).to_pylist() if ts else []


def anneaux(g):
    """Contours extérieurs (les cours intérieures sont bouchées dans l'essai)."""
    if isinstance(g, Polygon):
        return [g]
    if isinstance(g, MultiPolygon):
        return list(g.geoms)
    return []


def polyiso(p, tol):
    p = p.simplify(tol / 111000)
    pts = [iso(x, y) for x, y in list(p.exterior.coords)[:-1]]
    # sens antihoraire dans le repère iso (x, y) pour que les normales des murs sortent
    a = sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))
    if a < 0:
        pts.reverse()
    return pts, abs(a) / 2


# Codes des sols (couche « parc ») : lus par sol.ts (TYPE_SOL) et terrains.ts.
SOLS = {'parc': 1, 'cimetiere': 2, 'champ': 3, 'bois': 4, 'friche': 5, 'humide': 6, 'sport': 7,
        'piste': 8, 'place': 9, 'vigne': 10, 'jardins': 11, 'verger': 12}


def code_sol(sub, cl):
    """Overture land_use et land vers un code de sol ; None : on laisse le papier."""
    if sub == 'cemetery':
        return SOLS['cimetiere']
    if sub == 'horticulture':
        return {'vineyard': SOLS['vigne'], 'allotments': SOLS['jardins'], 'orchard': SOLS['verger'],
                'garden': SOLS['parc'], 'flowerbed': SOLS['parc']}.get(cl, SOLS['champ'])
    if sub == 'agriculture':
        return SOLS['champ']
    if sub in ('forest', 'tree'):
        return SOLS['bois']
    if sub == 'shrub' or sub == 'construction' or cl == 'brownfield':
        return SOLS['friche']
    if sub == 'wetland':
        return SOLS['humide']
    if sub == 'recreation':
        return {'pitch': SOLS['sport'], 'stadium': SOLS['sport'], 'track': SOLS['piste']}.get(cl, SOLS['parc'])
    if sub == 'pedestrian':
        return SOLS['place']
    if sub in ('park', 'grass', 'managed', 'landuse'):
        return SOLS['parc']
    return None


def h32(s):
    return int(hashlib.md5(s.encode()).hexdigest()[:8], 16)


def ecrire(chemin, couches):
    """couches : liste de (nom, [(attr_uint16, [(x, y), ...]), ...])."""
    with open(chemin, 'wb') as f:
        f.write(b'VIL1')
        f.write(struct.pack('<I', len(couches)))
        for nom, elems in couches:
            nb = nom.encode()[:16].ljust(16, b' ')
            off = [0]
            for _, pts in elems:
                off.append(off[-1] + len(pts))
            f.write(nb)
            f.write(struct.pack('<II', len(elems), off[-1]))
            f.write(struct.pack(f'<{len(off)}I', *off))
            attrs = [a for a, _ in elems]
            f.write(struct.pack(f'<{len(attrs)}H', *attrs))
            if len(attrs) % 2:
                f.write(b'\0\0')
            flat = [c for _, pts in elems for p in pts for c in p]
            f.write(struct.pack(f'<{len(flat)}f', *flat))


def main(sortie):
    os.makedirs(sortie, exist_ok=True)
    commune = None
    for r in lire_theme('theme=divisions/type=division_area', ['names', 'subtype', 'geometry'], (3.2, 43.33, 3.23, 43.35)):
        if r['names'] and r['names']['primary'] == 'Béziers' and r['subtype'] == 'locality':
            commune = wkb.loads(r['geometry'])
    bbc = commune.bounds
    print('commune', bbc)
    bat = lire_theme('theme=buildings/type=building', ['id', 'sources', 'height', 'num_floors', 'geometry'], bbc)
    routes = lire_theme('theme=transportation/type=segment', ['id', 'subtype', 'class', 'geometry'], bbc)
    eau = lire_theme('theme=base/type=water', ['id', 'subtype', 'class', 'geometry'], bbc)
    sol = lire_theme('theme=base/type=land_use', ['id', 'subtype', 'class', 'geometry'], bbc)
    # couverture du sol (bois, broussailles, zones humides) : sans elle, de grands vides au sol
    sol += lire_theme('theme=base/type=land', ['id', 'subtype', 'class', 'geometry'], bbc)
    # ponts (surfaces) : dessinés en volume par ponts.ts, au lieu d'une rue posée sur l'eau
    infra = [r for r in lire_theme('theme=base/type=infrastructure', ['id', 'subtype', 'class', 'names', 'geometry'], bbc)
             if r['subtype'] == 'bridge']
    print(len(bat), 'bâtiments lus,', len(routes), 'tronçons,', len(eau), 'eau,', len(sol), 'sols')

    secteur = box(*SECTEUR)
    cx, cy = iso(3.21005, 43.34150)  # cathédrale : le vieux centre est plus haut
    sorties = {nom: {'bat': [], 'route': [], 'eau': [], 'parc': [], 'pont': []} for nom in ('secteur', 'commune')}
    stats = {'reelle': 0, 'devinee': 0}
    for r in bat:
        if not r['sources'] or r['sources'][0]['dataset'] != 'OpenStreetMap':
            continue
        g = wkb.loads(r['geometry'])
        pt = g.representative_point()
        if not commune.contains(pt):
            continue
        dans = secteur.contains(pt)
        for p in anneaux(g):
            pts, aire = polyiso(p, 0.25)
            if len(pts) < 3 or aire < 4:
                continue
            # Étages : la vraie valeur OSM si elle existe, sinon une valeur plausible et stable (même id, même ville).
            if r['num_floors']:
                et, reel = max(1, min(20, r['num_floors'])), 1
            elif r['height']:
                et, reel = max(1, min(20, round((r['height'] - 0.4) / 3))), 1
            else:
                reel = 0
                hsh = h32(r['id']) % 100
                d = math.hypot(sum(x for x, _ in pts) / len(pts) - cx, sum(y for _, y in pts) / len(pts) - cy)
                if aire < 25:
                    et = 1
                elif aire < 70:
                    et = 1 + (hsh < 60)
                elif d < 900:
                    et = 3 + (hsh < 45) + (hsh < 10)
                else:
                    et = 2 + (hsh < 35)
            stats['reelle' if reel else 'devinee'] += 1
            attr = et | (reel << 8)
            sorties['commune']['bat'].append((attr, pts))
            if dans:
                sorties['secteur']['bat'].append((attr, pts))
    CL = {'motorway': 1, 'trunk': 1, 'primary': 1, 'secondary': 2, 'tertiary': 2, 'residential': 3, 'living_street': 3,
          'unclassified': 3, 'service': 4, 'pedestrian': 5, 'footway': 6, 'path': 6, 'cycleway': 6, 'steps': 6, 'track': 6}
    for r in routes:
        if r['subtype'] == 'rail':
            c = 7
        elif r['subtype'] == 'road':
            c = CL.get(r['class'], 4)
        else:
            continue
        g = wkb.loads(r['geometry'])
        lignes = [g] if isinstance(g, LineString) else (list(g.geoms) if isinstance(g, MultiLineString) else [])
        for l in lignes:
            if not commune.intersects(l):
                continue
            pts = [iso(x, y) for x, y in l.simplify(0.3 / 111000).coords]
            sorties['commune']['route'].append((c, pts))
            if secteur.intersects(l):
                sorties['secteur']['route'].append((c, pts))
    for r in eau:
        g = wkb.loads(r['geometry'])
        for p in anneaux(g):
            p = p.intersection(box(*bbc))
            for q in anneaux(p):
                pts, aire = polyiso(q, 0.5)
                if len(pts) < 3 or aire < 20:
                    continue
                sorties['commune']['eau'].append((1, pts))
                if secteur.intersects(q):
                    sorties['secteur']['eau'].append((1, pts))
    # Sols : les grandes surfaces d'abord, les petites par-dessus (un terrain de sport dans un parc).
    surfaces = {'commune': [], 'secteur': []}
    for r in sol:
        code = code_sol(r['subtype'], r['class'])
        if code is None:
            continue
        g = wkb.loads(r['geometry'])
        if g.area * KX * KY > 5e6:  # parcs naturels, péninsule : pas un sol de ville
            continue
        for p in anneaux(g):
            p = p.intersection(box(*bbc))
            for q in anneaux(p):
                pts, aire = polyiso(q, 0.5)
                if len(pts) < 3 or aire < 20:
                    continue
                surfaces['commune'].append((aire, code, pts))
                if secteur.intersects(q):
                    surfaces['secteur'].append((aire, code, pts))
    for nom, l in surfaces.items():
        l.sort(key=lambda e: -e[0])
        sorties[nom]['parc'] = [(c, pts) for _, c, pts in l]
    # ponts : 1 ordinaire, 2 en pierre à arches (Pont-Vieux), 3 pont-canal
    for r in infra:
        g = wkb.loads(r['geometry'])
        nom = ((r['names'] or {}).get('primary') or '') if r['names'] else ''
        code = 2 if re.search(r'pont[ -]vieux', nom, re.I) else 3 if r['class'] == 'aqueduct' else 1
        for p in anneaux(g):
            pts, aire = polyiso(p, 0.3)
            if len(pts) < 3 or aire < 60:
                continue
            sorties['commune']['pont'].append((code, pts))
            if secteur.intersects(p):
                sorties['secteur']['pont'].append((code, pts))
    meta = {'source': f'Overture Maps {RELEASE}, bâtiments OpenStreetMap seulement',
            'attribution': '© les contributeurs OpenStreetMap (ODbL), Overture Maps Foundation',
            'origine': {'lat': LAT0, 'lon': LON0}, 'cadre_secteur': SECTEUR, 'etages': stats}
    for nom, c in sorties.items():
        ecrire(os.path.join(sortie, f'{nom}.bin'), [(k, v) for k, v in c.items()])
        meta[nom] = {k: len(v) for k, v in c.items()}
    json.dump(meta, open(os.path.join(sortie, 'meta.json'), 'w'), ensure_ascii=False, indent=1)
    print(json.dumps(meta, ensure_ascii=False))


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'web/public/essai-ville/donnees')
