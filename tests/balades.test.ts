// Les règles de l'œuvre (bible DA, partie 6), sans navigateur : web/essai-pose/balades.ts.
// La carte d'essai est une grille de rues de 2 km de côté, un carrefour tous les 50 m.
import { describe, expect, it } from 'vitest';
import {
  avecArticle,
  Chaine,
  ETAPE_MAX,
  etagesGagnes,
  etatQuartier,
  nombreEtapes,
  PAR_DEFAUT,
  PART_TRAIT,
  PART_ZIGZAG,
  PLAFOND,
  titre,
  tracer,
  TRAJET_MAX,
  type Carte,
  type EtatMessage,
  type Famille,
  type Lieu,
  type MessageOeuvre,
  type Rues,
  type Valeurs,
} from '../web/essai-pose/balades.js';

const N = 41;
const PAS = 50;
const xs = Array.from({ length: N * N }, (_, i) => (i % N) * PAS);
const ys = Array.from({ length: N * N }, (_, i) => Math.floor(i / N) * PAS);
const noeud = (x: number, y: number) =>
  Math.min(N - 1, Math.max(0, Math.round(y / PAS))) * N +
  Math.min(N - 1, Math.max(0, Math.round(x / PAS)));
const rues: Rues = {
  xs,
  ys,
  demi: () => 2.75,
  chemin(ax, ay, bx, by) {
    const out = [noeud(ax, ay)];
    const fin = noeud(bx, by);
    while (out[out.length - 1] !== fin) {
      const s = out[out.length - 1]!;
      const dx = Math.sign(xs[fin]! - xs[s]!);
      out.push(dx ? s + dx : s + Math.sign(ys[fin]! - ys[s]!) * N);
    }
    return out;
  },
};
let batiment = 0;
const semer = (famille: Famille, nb: number): Lieu[] =>
  Array.from({ length: nb }, (_, i) => ({
    nom: `Lieu ${famille} ${i}`,
    famille,
    x: ((i * 733 + famille.length * 311) % 1900) + 40,
    y: ((i * 421 + famille.length * 173) % 1900) + 40,
    batiment:
      famille === 'nature' || famille === 'eau' || famille === 'cimetiere' ? -1 : batiment++,
  }));
const depart: Lieu = { nom: 'Cathédrale', famille: 'culte', x: 1000, y: 1000, batiment: -1 };
const carte: Carte = {
  rues,
  depart,
  lieux: {
    culte: semer('culte', 14),
    cimetiere: semer('cimetiere', 1),
    nature: semer('nature', 12),
    art: semer('art', 8),
    commerce: semer('commerce', 2),
    savoir: semer('savoir', 25),
    fete: semer('fete', 7),
    repere: semer('repere', 20),
    habitat: [],
    eau: semer('eau', 4),
  },
  logement: (x, y) =>
    x > 0 && y > 0 && x < 2000 && y < 2000
      ? { nom: 'quartier sud', famille: 'habitat', x, y, batiment: 1000 + noeud(x, y) }
      : null,
};
const id = (n: number) =>
  (Math.imul(n + 1, 0x9e3779b1) >>> 0).toString(16).padStart(8, '0').repeat(8);
const FAMILLES = Object.keys(carte.lieux) as Famille[];
const message = (n: number, v: Partial<Valeurs> = {}, etat: EtatMessage = 'lu'): MessageOeuvre => ({
  id: id(n),
  etat,
  valeurs: { ...PAR_DEFAUT, lieu: FAMILLES[n % 10]!, energie: (n % 5) / 4, ...v },
});
const chaine = (messages: MessageOeuvre[]) => {
  const c = new Chaine(carte);
  c.maj(messages);
  return c.balades;
};
const trois_cents = chaine(Array.from({ length: 300 }, (_, i) => message(i)));

describe('une balade', () => {
  it('a de 2 à 6 étapes selon l’énergie', () => {
    expect([0, 0.25, 0.5, 0.75, 1].map(nombreEtapes)).toEqual([2, 3, 4, 5, 6]);
    for (const b of trois_cents) {
      expect(b.etapes.length).toBeGreaterThanOrEqual(2);
      expect(b.etapes.length).toBeLessThanOrEqual(nombreEtapes(b.valeurs.energie));
    }
  });

  it('une étape est à 600 m au plus de la précédente, le trajet fait 2,5 km au plus', () => {
    for (const b of trois_cents) {
      expect(b.distance).toBeLessThanOrEqual(TRAJET_MAX);
      let [x, y] = [rues.xs[b.noeuds[0]!]!, rues.ys[b.noeuds[0]!]!];
      b.etapes.forEach((e, i) => {
        // seule exception : la première étape, quand toute la famille voulue est plus loin
        const famille = carte.lieux[b.valeurs.lieu];
        const toutLoin = famille.every((l) => {
          const d = Math.hypot(l.x - x, l.y - y);
          return d > ETAPE_MAX || d < 60;
        });
        if (i > 0 || !toutLoin || e.famille !== b.valeurs.lieu)
          expect(Math.hypot(e.x - x, e.y - y)).toBeLessThanOrEqual(ETAPE_MAX);
        [x, y] = [e.px, e.py];
      });
    }
  });

  it('un deuil va au cimetière, même à plus de 600 m', () => {
    const loin: Lieu = {
      nom: 'Cimetière Vieux',
      famille: 'cimetiere',
      x: 1900,
      y: 1000,
      batiment: -1,
    };
    const c = new Chaine({ ...carte, lieux: { ...carte.lieux, cimetiere: [loin] } });
    c.maj([message(0, { lieu: 'cimetiere', energie: 0 })]);
    expect(c.balades[0]!.etapes[0]!.nom).toBe('Cimetière Vieux');
    expect(c.balades[0]!.etapes).toHaveLength(2);
  });

  it('s’arrête dans la famille demandée quand un lieu est assez près', () => {
    const savoir = trois_cents.filter((b) => b.valeurs.lieu === 'savoir');
    const justes = savoir.flatMap((b) => b.etapes).filter((e) => e.famille === 'savoir');
    expect(justes.length / savoir.flatMap((b) => b.etapes).length).toBeGreaterThan(0.7);
  });

  it('alterne avec le second lieu', () => {
    const [b] = chaine([message(0, { lieu: 'savoir', lieu_secondaire: 'repere', energie: 0.5 })]);
    expect(b!.etapes.map((e) => e.famille)).toEqual(['savoir', 'repere', 'savoir', 'repere']);
  });

  it('le même message redonne la même balade', () => {
    const refaites = chaine(Array.from({ length: 300 }, (_, i) => message(i)));
    expect(refaites.map((b) => b.noeuds)).toEqual(trois_cents.map((b) => b.noeuds));
  });
});

describe('une seule chaîne', () => {
  it('la première part de la cathédrale, chaque autre de la dernière étape de la précédente', () => {
    expect(trois_cents[0]!.noeuds[0]).toBe(noeud(1000, 1000));
    for (let i = 1; i < trois_cents.length; i++)
      expect(trois_cents[i]!.noeuds[0]).toBe(trois_cents[i - 1]!.noeuds.at(-1));
  });

  it('un message masqué garde sa place : la suivante part du même point', () => {
    const messages = Array.from({ length: 20 }, (_, i) => message(i));
    const avant = chaine(messages);
    const apres = chaine(messages.map((m, i) => (i === 9 ? { ...m, etat: 'masque' as const } : m)));
    expect(apres[10]!.noeuds).toEqual(avant[10]!.noeuds);
  });

  it('si la chaîne change, seules les balades depuis la différence sont refaites', () => {
    const c = new Chaine(carte);
    c.maj(Array.from({ length: 10 }, (_, i) => message(i)));
    const anciennes = [...c.balades];
    expect(c.maj(Array.from({ length: 12 }, (_, i) => message(i < 6 ? i : i + 50)))).toBe(6);
    expect(c.balades.slice(0, 6)).toEqual(anciennes.slice(0, 6));
    expect(c.balades[6]!.message.id).toBe(id(56));
    expect(c.balades).toHaveLength(12);
  });
});

describe('ce que la balade change en ville', () => {
  const v = (valence: number, emotion: Valeurs['emotion'] = 'joie', intensite = 1): Valeurs => ({
    ...PAR_DEFAUT,
    valence,
    emotion,
    intensite,
  });

  it('jour, crépuscule ou nuit : moyenne des 20 derniers, seuils à 0,12', () => {
    expect(etatQuartier([]).nuit).toBe(0);
    expect(etatQuartier([v(0.5), v(-0.5)]).nuit).toBe(0.5);
    expect(etatQuartier([v(0.5), v(0), v(0), v(0)]).nuit).toBe(0);
    expect(etatQuartier([v(-0.5), v(0), v(0), v(0)]).nuit).toBe(1);
    // les plus anciens ne comptent plus
    expect(etatQuartier([...Array(30).fill(v(-1)), ...Array(20).fill(v(1))]).nuit).toBe(0);
  });

  it('l’émotion la plus fréquente ; à égalité, la plus récente', () => {
    expect(etatQuartier([v(0, 'peur'), v(0, 'joie'), v(0, 'peur')]).emotion).toBe('peur');
    expect(etatQuartier([v(0, 'peur'), v(0, 'joie')]).emotion).toBe('joie');
    expect(etatQuartier([v(0, 'peur', 1), v(0, 'peur', 0.5)]).force).toBe(0.75);
  });

  it('un bâtiment visité gagne un étage par visite, sans dépasser le plafond', () => {
    const etages = etagesGagnes(trois_cents);
    expect(Math.max(...etages.values())).toBe(PLAFOND);
    expect(etages.has(-1)).toBe(false);
  });

  it('en attente, en échec ou masqué : aucun effet', () => {
    for (const etat of ['attente', 'echec', 'masque'] as const)
      expect(etagesGagnes(chaine([message(5, {}, etat)])).size).toBe(0);
  });

  it('objet incongru : à partir de 0,5, jamais au culte, au cimetière ni sur un lieu de mémoire', () => {
    const objets = (absurdite: number, lieu: Famille) =>
      chaine([message(3, { absurdite, lieu, energie: 1 })])[0]!.objets.length;
    expect(objets(0.25, 'savoir')).toBe(0);
    expect(objets(0.5, 'savoir')).toBe(1);
    expect(objets(1, 'savoir')).toBe(3);
    for (const b of chaine(Array.from({ length: 80 }, (_, i) => message(i, { absurdite: 1 }))))
      for (const o of b.objets)
        expect(['culte', 'cimetiere']).not.toContain(b.etapes[o.etape]!.famille);
  });
});

describe('la forme du tracé', () => {
  it('reste dans la rue à toutes les tensions', () => {
    const noeuds = trois_cents[4]!.noeuds;
    for (const tension of [0, 0.25, 0.5, 0.75, 1])
      for (const p of tracer(noeuds, rues, tension, id(4))) {
        // les rues de la grille sont alignées : la distance à la rue est le plus petit écart
        const dx = Math.abs(p.x - Math.round(p.x / PAS) * PAS);
        const dy = Math.abs(p.y - Math.round(p.y / PAS) * PAS);
        expect(Math.min(dx, dy)).toBeLessThanOrEqual(2.75 * PART_ZIGZAG + 1e-9);
      }
    expect(PART_ZIGZAG + PART_TRAIT).toBeLessThan(1);
  });

  it('plus la tension monte, plus il se casse', () => {
    const noeuds = trois_cents[4]!.noeuds;
    const points = [0.25, 0.5, 0.75, 1].map((t) => tracer(noeuds, rues, t, id(4)).length);
    expect([...points].sort((a, b) => a - b)).toEqual(points);
  });
});

describe('le titre', () => {
  it('prend les bons articles', () => {
    const lieu = (nom: string): Lieu => ({ ...depart, nom });
    expect(titre(lieu('Cimetière Vieux'), lieu('Plateau des Poètes'))).toBe(
      'Du Cimetière Vieux au Plateau des Poètes',
    );
    expect(titre(lieu('Halles'), lieu('Gare'))).toBe('Des Halles à la Gare');
    expect(titre(lieu('Église Saint-Jude'), lieu('Arènes'))).toBe(
      'De l’Église Saint-Jude aux Arènes',
    );
    expect(titre(lieu('Halles'), lieu('Halles'))).toBe('Autour des Halles');
    expect(avecArticle('de', 'quartier des Halles')).toBe('du quartier des Halles');
  });
});
