// Choix de chaîne et rattrapage (spec 5 et 7) : cas 15, 16, 21, 26 et la fourche de 5.3, entre nœuds en mémoire.
import { describe, expect, it } from 'vitest';
import { estStrictementMeilleure, type Noeud } from '../src/noeud/noeud.js';
import { verifierChaine } from '../src/noeud/validation.js';
import {
  ESSAI,
  HEURE_SIMULEE,
  HorlogeReglable,
  ZERO,
  bloc,
  creerNoeud,
  message,
  type Id,
} from './aide/fabrique.js';
import type { Bloc } from '../src/commun/types.js';

const ORDRE: Id[] = ['noeud-a', 'noeud-b', 'noeud-c'];
const DEBUT = 89844480 * 20000; // créneau de noeud-a, 10/12/2026 8h00 UTC

/** Fabrique une chaîne valide de `n` blocs, un message par bloc, producteurs à tour de rôle. */
function fabriquerChaine(n: number, decalage = 0, prefixe = 'm'): Bloc[] {
  const chaine: Bloc[] = [ZERO];
  for (let i = 1; i <= n; i++) {
    const slot = 89844480 + decalage + (i - 1);
    const producteur = ORDRE[slot % 3]!;
    const t = slot * 20000 + 3000;
    chaine.push(
      bloc(chaine[i - 1]!, producteur, t, [message(producteur, t - 1000, `${prefixe} ${i}`)]),
    );
  }
  return chaine;
}

function charger(n: Noeud, chaine: Bloc[]) {
  for (const b of chaine.slice(1)) n.stockage.ajouterBloc(b, 0);
}

describe('règle de choix (5.1)', () => {
  it('la plus haute, puis le plus petit hash ; jamais la même tête', () => {
    expect(estStrictementMeilleure({ hauteur: 6, tete: 'ff' }, { hauteur: 5, tete: '00' })).toBe(
      true,
    );
    expect(estStrictementMeilleure({ hauteur: 6, tete: '1a' }, { hauteur: 6, tete: '7f' })).toBe(
      true,
    );
    expect(estStrictementMeilleure({ hauteur: 6, tete: '7f' }, { hauteur: 6, tete: '1a' })).toBe(
      false,
    );
    expect(estStrictementMeilleure({ hauteur: 6, tete: '1a' }, { hauteur: 6, tete: '1a' })).toBe(
      false,
    );
  });

  it('une chaîne avec un id répété est invalide (3.3)', () => {
    const c = fabriquerChaine(1);
    const m = c[1]!.messages[0]!;
    c.push(bloc(c[1]!, 'noeud-b', DEBUT + 23000, [m]));
    expect(verifierChaine(c, { config: ESSAI, maintenant: HEURE_SIMULEE + 60_000 })).toMatchObject({
      code: 'DUPLICATE',
    });
  });

  it('borne future de 5 s même pour une chaîne téléchargée (v1.1)', () => {
    const c = fabriquerChaine(3);
    expect(verifierChaine(c, { config: ESSAI, maintenant: DEBUT }).ok).toBe(false);
    expect(verifierChaine(c, { config: ESSAI, maintenant: DEBUT + 60_000 }).ok).toBe(true);
  });
});

describe('rattrapage (7)', () => {
  it('16. un nœud à 0 rattrape un pair à 12, par pages de 20', async () => {
    const horloge = new HorlogeReglable(DEBUT + 12 * 20000);
    const reseau = new Map<string, Noeud>();
    const b = creerNoeud('noeud-b', { horloge, reseau });
    const a = creerNoeud('noeud-a', { horloge, reseau });
    const chaine = fabriquerChaine(12);
    charger(a, chaine);
    await b.synchroniser(true);
    expect(b.statut()).toMatchObject({ height: 12, tip_hash: chaine[12]!.hash, syncing: false });
  });

  it('rattrapage de plus de 20 blocs (plusieurs pages)', async () => {
    const horloge = new HorlogeReglable(DEBUT + 50 * 20000);
    const reseau = new Map<string, Noeud>();
    const b = creerNoeud('noeud-b', { horloge, reseau });
    const c = creerNoeud('noeud-c', { horloge, reseau });
    const chaine = fabriquerChaine(45);
    charger(c, chaine);
    await b.synchroniser();
    expect(b.stockage.hauteur()).toBe(45);
  });

  it('15 et 26. même hauteur : on garde la tête au plus petit hash, sans changer si c’est la nôtre', async () => {
    const horloge = new HorlogeReglable(DEBUT + 10 * 20000);
    const reseau = new Map<string, Noeud>();
    const b = creerNoeud('noeud-b', { horloge, reseau });
    const a = creerNoeud('noeud-a', { horloge, reseau });
    const x = fabriquerChaine(2, 0, 'x');
    const y = fabriquerChaine(2, 0, 'y');
    const [petite, grande] = x[2]!.hash < y[2]!.hash ? [x, y] : [y, x];
    charger(b, grande);
    charger(a, petite);
    await b.synchroniser();
    await a.synchroniser();
    expect(b.stockage.tete().hash).toBe(petite[2]!.hash);
    expect(a.stockage.tete().hash).toBe(petite[2]!.hash);
  });

  it('5.2 et 5.3. fourche : les messages du bloc abandonné retournent dans la file', async () => {
    const horloge = new HorlogeReglable(DEBUT + 10 * 20000);
    const reseau = new Map<string, Noeud>();
    const b = creerNoeud('noeud-b', { horloge, reseau });
    const c = creerNoeud('noeud-c', { horloge, reseau });
    const commune = fabriquerChaine(1);
    charger(b, commune);
    // noeud-b signe un bloc 2 qui ne part pas ; noeud-c a un bloc 2 et un bloc 3.
    const perdu = message('noeud-b', DEBUT + 21000, 'Message du bloc perdu');
    b.stockage.ajouterBloc(bloc(commune[1]!, 'noeud-b', DEBUT + 22000, [perdu]), 0);
    const m2 = message('noeud-c', DEBUT + 42000, 'Bloc 2 de noeud-c');
    const m3 = message('noeud-a', DEBUT + 62000, 'Bloc 3 de noeud-a');
    const b2 = bloc(commune[1]!, 'noeud-c', DEBUT + 43000, [m2]);
    const autre = [...commune, b2, bloc(b2, 'noeud-a', DEBUT + 63000, [m3])];
    charger(c, autre);
    await b.synchroniser();
    expect(b.stockage.hauteur()).toBe(3);
    expect(b.filePourPairs().map((m) => m.id)).toEqual([perdu.id]);
  });

  it('21. aucun pair ne répond : sortie de SYNCING après 10 essais, la chaîne est gardée', async () => {
    const b = creerNoeud('noeud-b');
    b.stockage.ajouterEnFile(message('noeud-b', HEURE_SIMULEE, 'En attente'), HEURE_SIMULEE);
    const p = b.synchroniser(true);
    expect(b.enSynchro).toBe(true);
    await p;
    expect(b.enSynchro).toBe(false);
    expect(b.stockage.hauteur()).toBe(0);
    expect(b.stockage.tailleFile()).toBe(1);
  });

  it('un bloc qui ne s’enchaîne pas déclenche le rattrapage (3.4)', async () => {
    const horloge = new HorlogeReglable(DEBUT + 5 * 20000);
    const reseau = new Map<string, Noeud>();
    const b = creerNoeud('noeud-b', { horloge, reseau });
    const a = creerNoeud('noeud-a', { horloge, reseau });
    const chaine = fabriquerChaine(4);
    charger(a, chaine);
    horloge.t = chaine[4]!.timestamp + 1000;
    expect(b.recevoirBloc(JSON.parse(JSON.stringify(chaine[4]))).http).toBe(409);
    await b.synchroniser();
    expect(b.stockage.hauteur()).toBe(4);
  });

  it('un pair d’un autre bloc zéro est ignoré (6.2)', async () => {
    const reseau = new Map<string, Noeud>();
    const b = creerNoeud('noeud-b', { reseau });
    const a = creerNoeud('noeud-a', { reseau });
    const statut = a.statut.bind(a);
    a.statut = () => ({ ...statut(), genesis_hash: 'f'.repeat(64), height: 99 });
    expect(await b.statutsDesPairs()).toHaveLength(0);
  });
});

describe('persistance (N03)', () => {
  it('un redémarrage ne perd ni la chaîne, ni la file, ni le dernier horodatage, ni les créneaux', async () => {
    const { mkdtempSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const chemin = join(mkdtempSync(join(tmpdir(), 'redemarrage-')), 'base.sqlite');
    const horloge = new HorlogeReglable();
    const n1 = creerNoeud('noeud-b', { horloge, chemin });
    const chaine = fabriquerChaine(2);
    charger(n1, chaine);
    const cree = n1.creerMessage('Avant le redémarrage');
    expect(cree.ok).toBe(true);
    expect(n1.stockage.reserverCreneau(89844481, horloge.t)).toBe(true);
    n1.stockage.fermer();

    // L'horloge recule de 5 s : plus d'1 s sous le dernier timestamp, on ne signe pas (v1.1, 2.1).
    horloge.t -= 5000;
    const n2 = creerNoeud('noeud-b', { horloge, chemin });
    expect(n2.stockage.hauteur()).toBe(2);
    expect(n2.stockage.tailleFile()).toBe(1);
    expect(n2.stockage.reserverCreneau(89844481, horloge.t)).toBe(false);
    expect(n2.creerMessage('Trop tôt')).toEqual({ ok: false, raison: 'horloge' });
    // Moins d'1 s de recul : on signe, et l'horodatage croît quand même (dernier + 1).
    horloge.t += 4500;
    const apres = n2.creerMessage('Après');
    if (!apres.ok || !cree.ok) throw new Error('création refusée');
    expect(apres.message.timestamp).toBe(cree.message.timestamp + 1);
  });
});
