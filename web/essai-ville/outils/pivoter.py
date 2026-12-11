"""Dessine certains repères de withRen tournés d'un quart de tour, pour suivre le vrai lieu.

La caméra ne tourne jamais et les dessins sont alignés sur la grille iso. Or les écluses de
Fonseranes et les Halles sont, en vrai, plus proches de l'autre axe de la grille (18° et 26°
d'écart au lieu de 72° et 64°). On redessine donc la même scène avec x et y échangés :
- la profondeur (x + y) ne change pas, l'ordre de dessin du peintre reste juste ;
- les normales sont échangées elles aussi, la lumière vient toujours de la gauche ;
- l'ombre portée garde sa direction à l'écran.
La scène est un miroir de l'original (une rosace ou une horloge seraient inversées : on ne
l'emploie pas pour ces repères-là). Le générateur de la bible n'est pas modifié.

Usage : python3 pivoter.py <dossier_sortie> [id ...]
"""
import os, sys

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(ICI, '..', '..', '..', 'docs', 'bible-da', 'assets', 'batiments', 'outil'))
import iso  # noqa: E402
import reperes as R  # noqa: E402
import generiques as G  # noqa: E402


class Pivote(iso.S):
    def P(self, x, y, z):
        x += self.ox - self.cx
        y += self.oy - self.cy
        x, y = y, x
        X = (x - y) * iso.U
        Y = (x + y) * iso.U / 2 - z * iso.U * iso.ZK
        self.pts.append((X, Y))
        return X, Y

    def col(self, base, n=iso.NT):
        return super().col(base, (n[1], n[0], n[2]))

    def shadow(self, x0, y0, x1, y1, h, k=0.26):
        if self.night:
            return
        c = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
        o = [(x - h * k, y + h * k) for x, y in c]  # (+k, −k) à l'écran une fois x et y échangés
        self.poly([(x, y, 0) for x, y in iso.hull(c + o)], iso.SHADOW_TINT, stroke=None, op=0.16)


def main(sortie, ids):
    os.makedirs(sortie, exist_ok=True)
    for name in ids:
        fn, desc = R.LANDMARKS[name]
        b = fn(iso.S('tmp'))
        for mode, nuit in (('jour', False), ('nuit', True)):
            aid = f'{name}-pivote-{mode}'
            s = Pivote(aid, nuit)
            s.cx, s.cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
            fn(s)
            autre = Pivote(aid.replace(mode, 'nuit' if mode == 'jour' else 'jour'), not nuit)
            autre.cx, autre.cy = s.cx, s.cy
            fn(autre)
            meta = {'id': name, 'mode': mode, 'pivote': True, 'emprise_m': [round(b[3] - b[1], 1), round(b[2] - b[0], 1)]}
            open(os.path.join(sortie, f'{aid}.svg'), 'w').write(s.svg(f'{desc} (tourné, {mode})', meta=meta, extra_pts=autre.pts))
            print(aid, meta['emprise_m'])


def generiques(sortie):
    """Les 30 génériques tournés (essai « ville en dessins ») : chaque bâtiment prend le sens le plus
    proche de son vrai contour. Même cadre que construire.py."""
    os.makedirs(sortie, exist_ok=True)
    for name, (W, D) in G.FOOT.items():
        b = (-1, 0, 11, 13) if name == 'maison-maitre' else (0, 0, W, D)
        for i, v in enumerate(G.VARIANTS[name]):
            var = 'abc'[i]
            fn = lambda s, n=name, v=v: G.draw(s, n, v)
            for mode, nuit in (('jour', False), ('nuit', True)):
                aid = f'{name}-{var}-pivote-{mode}'
                s = Pivote(aid, nuit)
                s.cx, s.cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
                fn(s)
                autre = Pivote(aid.replace(mode, 'nuit' if mode == 'jour' else 'jour'), not nuit)
                autre.cx, autre.cy = s.cx, s.cy
                fn(autre)
                meta = {'id': name, 'variante': var, 'mode': mode, 'pivote': True, 'emprise_m': [b[3] - b[1], b[2] - b[0]]}
                open(os.path.join(sortie, f'{aid}.svg'), 'w').write(s.svg(f'{name} {var} (tourné, {mode})', meta=meta, extra_pts=autre.pts))


if __name__ == '__main__':
    if sys.argv[2:3] == ['--generiques']:
        generiques(sys.argv[1])
    else:
        main(sys.argv[1], sys.argv[2:] or ['ecluses-fonseranes', 'halles'])
