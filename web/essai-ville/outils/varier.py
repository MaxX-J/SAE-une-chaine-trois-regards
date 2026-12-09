"""Catalogue de bâtiments variés pour la ville en dessins (09/12, retour de withRen : « c'est trop
similaire, ça manque de variété »).

Les 30 génériques de la bible (10 modèles × 3 couleurs) se répétaient partout. Ce script se sert du
générateur de la bible comme d'une bibliothèque, sans le modifier : il appelle townhouse() avec des
réglages tirés au hasard, mais dans des bornes plausibles pour Béziers (largeur, profondeur,
étages, toit, travées, rez-de-chaussée, balcons, pierre, couleurs des palettes WALLS, SHUT, AWN,
TILES). Chaque modèle existe dans les deux sens : façade longue à gauche (« x ») ou à droite
(« y »). Ce n'est pas un miroir : les dimensions et les façades sont échangées, la lumière vient
toujours de la gauche.

Usage : python3 varier.py <dossier_sortie> [graine]
Sortie : <id>-jour.svg, <id>-nuit.svg et catalogue.json (id, famille, emprise au sol, hauteur,
commerce).
"""
import json, os, random, sys

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(ICI, '..', '..', '..', 'docs', 'bible-da', 'assets', 'batiments', 'outil'))
import iso  # noqa: E402
import generiques as G  # noqa: E402

TOITS = list(G.TILES.values())
MURS_CENTRE = ['ocre', 'sable', 'saumon', 'creme', 'paille', 'terre', 'rose', 'pierre']
MURS_FAUBOURG = ['creme', 'sable', 'saumon', 'rose', 'paille', 'gris', 'ocre']
MURS_RECENT = ['creme', 'gris', 'sable']


def rez(r, n, vitrines, porte='porte'):
    """Rez-de-chaussée de n travées : une porte, des vitrines ou des fenêtres."""
    if n == 1:
        return [r.choice([porte, 'vitrine'] if vitrines else [porte])]
    k = r.randrange(n)
    if vitrines:
        return ['vitrine' if i != k else porte for i in range(n)]
    return [porte if i == k else r.choice(['fenetre', 'fenetre', 'garage' if n > 2 else 'fenetre']) for i in range(n)]


def couleurs(r, murs, stores=True):
    return dict(wall=G.WALLS[r.choice(murs)], shut=G.SHUT[r.choice(list(G.SHUT))],
                tile=r.choice(TOITS), awn=G.AWN[r.choice(list(G.AWN))] if stores else False)


def etroite(r):
    W, D = r.uniform(4.4, 6.2), r.uniform(8, 11)
    nf = r.choice([2, 3, 3, 4])
    s = dict(W=W, D=D, rezh=r.uniform(3.2, 3.6), fh=r.uniform(2.8, 3.1), nf=nf,
             roof=r.choice(['gable', 'gable', 'hip']), axis='x', bL=1 if W < 5.4 else 2,
             bR=r.choice([2, 3]), bal={1: 'center'} if r.random() < 0.6 else {}, attique=r.random() < 0.3,
             chim=1, **couleurs(r, MURS_CENTRE))
    s['rezL'] = rez(r, s['bL'], r.random() < 0.35, r.choice(['porte', 'porte_arc']))
    s['rezR'] = ['aveugle'] + ['fenetre'] * (s['bR'] - 1)
    return 'etroite', s


def ville(r):
    W, D = r.uniform(7, 10.5), r.uniform(8, 11)
    vit = r.random() < 0.4
    s = dict(W=W, D=D, rezh=r.uniform(3.3, 3.9), fh=r.uniform(2.9, 3.2), nf=r.choice([1, 2, 2, 3]),
             roof=r.choice(['hip', 'gable', 'gable']), axis=r.choice(['x', 'y']), bL=r.choice([2, 3, 3]),
             bR=r.choice([2, 3]), bal=r.choice([{}, {1: 'center'}, {1: 'all'}, {1: 'filant'}]),
             chim=r.choice([1, 1, 2]), stone=r.random() < 0.12, **couleurs(r, MURS_CENTRE))
    s['rezL'] = rez(r, s['bL'], vit, r.choice(['porte', 'porte_arc']))
    s['rezR'] = rez(r, s['bR'], vit and r.random() < 0.5)
    return 'ville', s


def immeuble(r):
    W, D = r.uniform(10, 16), r.uniform(10, 13)
    toit = r.choice(['hip', 'hip', 'mansard', 'flat'])
    vit = r.random() < 0.65
    bL = max(3, round(W / 3.1))
    bR = max(2, round(D / 3.3))
    s = dict(W=W, D=D, rezh=r.uniform(3.8, 4.4), fh=r.uniform(3.0, 3.3), nf=r.choice([3, 3, 4, 4, 5]), roof=toit,
             bL=bL, bR=bR, bal=r.choice([{1: 'filant'}, {1: 'filant', 3: 'center'}, {1: 'all'}, {2: 'center'}]),
             chim=0 if toit != 'hip' else r.choice([1, 2]), stone=r.random() < 0.35, genoise=toit != 'mansard',
             **couleurs(r, MURS_CENTRE))
    s['rezL'] = rez(r, bL, vit, r.choice(['cochere', 'porte_arc', 'porte']))
    s['rezR'] = rez(r, bR, vit and r.random() < 0.6)
    return 'immeuble', s


def faubourg(r):
    W, D = r.uniform(7, 11), r.uniform(7, 10)
    s = dict(W=W, D=D, rezh=r.uniform(3.0, 3.4), fh=r.uniform(2.8, 3.0), nf=r.choice([0, 1, 1, 1]),
             roof=r.choice(['hip', 'gable']), axis=r.choice(['x', 'y']), bL=r.choice([2, 3]), bR=2,
             chim=1, band=r.random() < 0.5, soubassement='#b7aa94' if r.random() < 0.3 else None,
             **couleurs(r, MURS_FAUBOURG, stores=False))
    s['rezL'] = rez(r, s['bL'], False)
    s['rezR'] = ['fenetre', r.choice(['aveugle', 'garage', 'fenetre'])]
    return 'faubourg', s


def recent(r):
    W, D = r.uniform(12, 20), r.uniform(10, 13)
    bL = max(4, round(W / 3.0))
    bR = max(3, round(D / 3.2))
    s = dict(W=W, D=D, rezh=r.uniform(3.2, 3.8), fh=2.9, nf=r.choice([3, 4, 5]), roof='flat', bL=bL, bR=bR,
             bal=r.choice([{}, {k: 'all' for k in range(1, 6)}]), chim=0, band=False, genoise=False,
             wall=G.WALLS[r.choice(MURS_RECENT)], shut=G.SHUT[r.choice(['blanc', 'gris', 'brun', 'bleu'])],
             tile=TOITS[0], awn=False, surround='#e8e4da')
    s['rezL'] = rez(r, bL, r.random() < 0.3, 'porte')
    s['rezR'] = rez(r, bR, False)
    return 'recent', s


FAMILLES = [(etroite, 14), (ville, 16), (immeuble, 12), (faubourg, 10), (recent, 6)]


def tourne(spec):
    """Même bâtiment, tourné d'un quart de tour : façades et dimensions échangées."""
    t = dict(spec)
    t['W'], t['D'] = spec['D'], spec['W']
    t['bL'], t['bR'] = spec['bR'], spec['bL']
    t['rezL'], t['rezR'] = spec['rezR'], spec['rezL']
    if spec.get('axis'):
        t['axis'] = 'y' if spec['axis'] == 'x' else 'x'
    return t


def emettre(sortie, aid, spec, titre, meta):
    W, D = spec['W'], spec['D']
    for mode, nuit in (('jour', False), ('nuit', True)):
        s = iso.S(f'{aid}-{mode}', nuit)
        s.cx, s.cy = W / 2, D / 2
        G.townhouse(s, dict(spec))
        o = iso.S(f'{aid}-{"nuit" if mode == "jour" else "jour"}', not nuit)
        o.cx, o.cy = s.cx, s.cy
        G.townhouse(o, dict(spec))
        open(os.path.join(sortie, f'{aid}-{mode}.svg'), 'w').write(
            s.svg(f'{titre} ({mode})', meta=dict(meta, mode=mode), extra_pts=o.pts))


def main(sortie, graine=501):
    os.makedirs(sortie, exist_ok=True)
    r = random.Random(graine)
    cat = []
    for fn, n in FAMILLES:
        for i in range(n):
            fam, spec = fn(r)
            spec['W'], spec['D'] = round(spec['W'], 1), round(spec['D'], 1)
            H = spec['rezh'] + spec['fh'] * spec['nf']
            toit = {'flat': 0.8, 'mansard': 3.6}.get(spec['roof'], min(spec['W'], spec['D']) / 2 * 0.32)
            commerce = 'vitrine' in spec['rezL'] + spec['rezR']
            for sens, sp in (('x', spec), ('y', tourne(spec))):
                aid = f'v-{fam}-{i:02d}-{sens}'
                meta = {'id': aid, 'famille': fam, 'emprise_m': [sp['W'], sp['D']]}
                emettre(sortie, aid, sp, f'{fam} {i} ({sens})', meta)
                cat.append({'id': aid, 'famille': fam, 'w': sp['W'], 'd': sp['D'], 'h': round(H + toit, 1),
                            'etages': spec['nf'], 'commerce': commerce, 'sens': sens})
    json.dump(cat, open(os.path.join(sortie, 'catalogue.json'), 'w'), ensure_ascii=False, indent=0)
    print(len(cat), 'modèles')


if __name__ == '__main__':
    main(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 501)
