// Ce que la ville joue pour chaque message (web/essai-pose/scenes.ts) : les règles, sans dessin.
// Les balades sont écrites à la main sur une rue droite, un sommet tous les 50 m.
import { describe, expect, it } from 'vitest';
import {
  PAR_DEFAUT,
  type Balade,
  type EtatMessage,
  type Etape,
  type Famille,
  type Valeurs,
} from '../web/essai-pose/balades.js';
import {
  distribuer,
  ecartLumieres,
  ecartScene,
  enMots,
  envolDe,
  etapePrincipale,
  portee,
  scenesDe,
  TRAINEE,
  vie,
  vieDuFeu,
  vitesseLumieres,
  type Scene,
} from '../web/essai-pose/scenes.js';

const rues = {
  xs: Array.from({ length: 21 }, (_, i) => i * 50),
  ys: new Array<number>(21).fill(0),
};
const etape = (n: number, famille: Famille = 'habitat', plus: Partial<Etape> = {}): Etape => ({
  nom: `étape ${n}`,
  famille,
  x: n * 50,
  y: 10,
  px: n * 50,
  py: 0,
  batiment: n,
  ...plus,
});
const balade = (
  ordre: number,
  v: Partial<Valeurs>,
  etapes: Etape[] = [etape(4), etape(10)],
  objets: Balade['objets'] = [],
  etat: EtatMessage = 'lu',
): Balade => {
  const valeurs: Valeurs = { ...PAR_DEFAUT, lieu: 'habitat', ...v };
  return {
    ordre,
    message: { id: ordre.toString(16).padStart(8, '0').repeat(8), etat, valeurs },
    valeurs,
    depart: etape(0),
    etapes,
    noeuds: Array.from({ length: 11 }, (_, i) => i),
    distance: 500,
    titre: 'essai',
    objets,
  };
};
const scenes = (b: Balade) => scenesDe(b, rues);
/** Dix maisons par scène, les mêmes pour une même étape. */
const maisons = (s: Scene) => Array.from({ length: 10 }, (_, i) => Math.round(s.x) + i);

describe('une scène par étape', () => {
  it('joue l’émotion du message à chaque étape', () => {
    const l = scenes(balade(1, { emotion: 'joie', intensite: 1 }));
    expect(l.map((s) => [s.emotion, s.x])).toEqual([
      ['joie', 200],
      ['joie', 500],
    ]);
  });

  it('ne joue rien si l’IA n’a pas répondu, ou si le message est masqué', () => {
    for (const etat of ['attente', 'echec', 'masque'] as const)
      expect(scenes(balade(1, { emotion: 'colere', intensite: 1 }, undefined, [], etat))).toEqual(
        [],
      );
  });

  it('neutre : rien ne bouge, sauf si la tension ou l’absurdité le demandent', () => {
    expect(scenes(balade(1, { emotion: 'neutre', intensite: 1 }))).toEqual([]);
    expect(scenes(balade(1, { emotion: 'neutre', tension: 0.8 }))).toHaveLength(2);
    const objets = [{ etape: 1, objet: 'piano' as const }];
    const l = scenes(balade(1, { emotion: 'neutre', absurdite: 1 }, undefined, objets));
    expect(l.map((s) => [s.etape, s.envols])).toEqual([[1, 6]]);
  });

  it('respecte les lieux de recueillement : ni colère, ni dégoût, ni surprise, ni tension', () => {
    const lieux = [
      etape(4, 'culte'),
      etape(6, 'cimetiere'),
      etape(10, 'repere', { memoire: true }),
    ];
    for (const emotion of ['colere', 'degout', 'surprise'] as const)
      expect(scenes(balade(1, { emotion, intensite: 1, tension: 1 }, lieux))).toEqual([]);
    const l = scenes(balade(1, { emotion: 'tristesse', intensite: 1, tension: 1 }, lieux));
    expect(l.map((s) => [s.emotion, s.tension])).toEqual([
      ['tristesse', 0],
      ['tristesse', 0],
      ['tristesse', 0],
    ]);
  });
});

describe('l’intensité : la taille de l’effet', () => {
  it('une maison, puis la rue, puis tout le pâté de maisons', () => {
    expect([0, 0.39, 0.4, 0.69, 0.7, 1].map(portee)).toEqual([
      'maison',
      'maison',
      'rue',
      'rue',
      'pate',
      'pate',
    ]);
  });

  it('la rue suit le chemin, de part et d’autre de l’étape', () => {
    const [s] = scenes(balade(1, { emotion: 'joie', intensite: 0.5 }));
    expect([s!.ax, s!.bx]).toEqual([140, 260]);
    expect(ecartScene(s!, 200, 12)).toBe(12);
    expect(ecartScene(s!, 280, 0)).toBe(20);
  });

  it('au bout du chemin, la rue continue tout droit', () => {
    const s = scenes(balade(1, { emotion: 'joie', intensite: 0.5 }))[1]!;
    expect(s.ax).toBe(440);
    expect(s.bx).toBeGreaterThan(500);
  });
});

describe('la durée', () => {
  it('l’effet s’efface avec le chemin, le feu plus vite', () => {
    expect([vie(0), vie(TRAINEE)]).toEqual([1, 0]);
    expect([vieDuFeu(0), vieDuFeu(9)]).toEqual([1, 0]);
    expect(vieDuFeu(7)).toBeLessThan(vie(7));
  });

  it('après la colère, les murs restent noircis', () => {
    const l = scenes(balade(1, { emotion: 'colere', intensite: 1 }));
    const jeune = distribuer(l, maisons, 1).get(200)!;
    expect([jeune.feu, jeune.suie]).toEqual([1, 1]);
    const vieux = distribuer(l, maisons, 60).get(200)!;
    expect([vieux.feu, vieux.suie]).toEqual([0, 1]);
  });

  it('une autre émotion nettoie les murs noircis', () => {
    const l = [
      ...scenes(balade(1, { emotion: 'colere', intensite: 1 })),
      ...scenes(balade(2, { emotion: 'joie', intensite: 1 })),
    ];
    const r = distribuer(l, maisons, 2).get(200)!;
    expect([r.suie, r.feu, r.fleurs]).toEqual([0, 0, 1]);
  });

  it('une balade choisie rejoue son émotion en entier', () => {
    const b = balade(1, { emotion: 'colere', intensite: 1 });
    const l = [...scenes(b), ...scenes(balade(60, { emotion: 'joie', intensite: 1 }))];
    const r = distribuer(l, maisons, 60, b.message.id).get(200)!;
    expect([r.feu, r.fleurs]).toEqual([1, 0]);
  });
});

describe('chacun son tour', () => {
  it('surprise : les maisons sautent l’une après l’autre, de la plus proche à la plus loin', () => {
    const [s] = scenes(balade(1, { emotion: 'surprise', intensite: 1 }));
    const roles = distribuer([s!], maisons, 1);
    const rangs = maisons(s!).map((b) => roles.get(b)!.rang);
    expect(rangs[0]).toBe(0);
    for (let i = 1; i < rangs.length; i++) expect(rangs[i]).toBeGreaterThan(rangs[i - 1]!);
  });

  it('absurdité : les mêmes maisons s’envolent partout, jamais la plus proche', () => {
    const objets = [{ etape: 0, objet: 'piano' as const }];
    const [s] = scenes(balade(1, { emotion: 'joie', absurdite: 1 }, undefined, objets));
    const l = maisons(s!);
    const envolees = envolDe(s!, l);
    expect(envolees.size).toBe(6);
    expect(envolees.has(l[0]!)).toBe(false);
    expect([...envolDe(s!, l)]).toEqual([...envolees]);
  });
});

describe('le lieu et l’énergie', () => {
  it('le faisceau éclaire le lieu que le message raconte', () => {
    const l = [etape(4, 'commerce'), etape(6, 'eau'), etape(10, 'commerce')];
    expect(etapePrincipale(balade(1, { lieu: 'eau' }, l))).toBe(1);
    expect(etapePrincipale(balade(1, { lieu: 'savoir' }, l))).toBe(2);
  });

  it('plus d’énergie : des lumières plus nombreuses et plus rapides', () => {
    expect(ecartLumieres(1)).toBeLessThan(ecartLumieres(0) / 5);
    expect(vitesseLumieres(1)).toBeGreaterThan(vitesseLumieres(0) * 5);
  });
});

describe('dit en mots', () => {
  it('dit l’effet et sa taille', () => {
    expect(enMots(balade(1, { emotion: 'tristesse', intensite: 0.5 }))).toBe(
      'Il pleut et l’eau monte dans les rues. L’effet touche toute la rue.',
    );
    expect(enMots(balade(1, {}))).toBe('Rien ne bouge.');
  });

  it('dit les objets géants, une seule fois chacun', () => {
    const objets = (['piano', 'taureau', 'piano'] as const).map((objet, i) => ({
      etape: i,
      objet,
    }));
    expect(enMots(balade(1, { absurdite: 1 }, undefined, objets))).toBe(
      'Des maisons flottent autour d’un piano géant et d’un taureau géant.',
    );
  });

  it('ne promet rien dans un lieu de recueillement', () => {
    const l = [etape(4, 'culte')];
    expect(enMots(balade(1, { emotion: 'colere', intensite: 1, tension: 1 }, l))).toBe(
      'Rien ne bouge : c’est un lieu de recueillement.',
    );
    expect(enMots(balade(1, { emotion: 'tristesse', intensite: 1 }, l))).toContain('Il pleut');
  });
});
