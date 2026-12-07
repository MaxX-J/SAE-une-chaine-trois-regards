// Production à notre créneau (N05, spec 4.2) et sondage de 10 s avec écart d'horloge (N08, spec 6.4).
// Trois nœuds en mémoire, chacun avec sa propre horloge réglable et ses propres coupures.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { idMessage } from '../src/commun/empreinte.js';
import type { Message } from '../src/commun/types.js';
import type { Noeud } from '../src/noeud/noeud.js';
import { ecartHorloge, prochaineTentative } from '../src/noeud/production.js';
import { HorlogeReglable, ZERO, bloc, creerNoeud, message } from './aide/fabrique.js';

// Créneau 89844481 : celui de noeud-b. Il commence à 1796889620000.
const DEBUT_B = 1796889620000;
const B_3S = DEBUT_B + 3000;

function reseau(heures: { a?: number; b?: number; c?: number } = {}) {
  const r = new Map<string, Noeud>();
  const h = {
    a: new HorlogeReglable(heures.a ?? B_3S),
    b: new HorlogeReglable(heures.b ?? B_3S),
    c: new HorlogeReglable(heures.c ?? B_3S),
  };
  const coupes = { a: new Set<string>(), b: new Set<string>(), c: new Set<string>() };
  const a = creerNoeud('noeud-a', { horloge: h.a, reseau: r, coupes: coupes.a });
  const b = creerNoeud('noeud-b', { horloge: h.b, reseau: r, coupes: coupes.b });
  const c = creerNoeud('noeud-c', { horloge: h.c, reseau: r, coupes: coupes.c });
  return { a, b, c, h, coupes };
}

/** Met un message de noeud-b dans sa file sans l'envoyer aux pairs. */
const enFile = (n: Noeud, t: number, texte: string) =>
  n.stockage.ajouterEnFile(message('noeud-b', t, texte), t);

describe('fonctions de production', () => {
  it('prochaine tentative : 2 s après le début de notre créneau, ou tout de suite dans la fenêtre', () => {
    expect(prochaineTentative(1796889615000, 'noeud-b')).toBe(DEBUT_B + 2000);
    expect(prochaineTentative(DEBUT_B + 5000, 'noeud-b')).toBe(DEBUT_B + 5000);
    expect(prochaineTentative(DEBUT_B + 1000, 'noeud-b')).toBe(DEBUT_B + 2000);
    // Après la 15e seconde, on attend notre créneau suivant, trois créneaux plus loin.
    expect(prochaineTentative(DEBUT_B + 15000, 'noeud-b')).toBe(DEBUT_B + 60000 + 2000);
    expect(prochaineTentative(1796889615000, 'noeud-a')).toBe(1796889662000);
  });

  it('écart d’horloge : heure du pair moins le milieu de l’aller-retour', () => {
    expect(ecartHorloge(1010, 0, 20)).toBe(1000);
    expect(ecartHorloge(0, 2000, 2000)).toBe(-2000);
  });
});

describe('production à notre créneau (4.2)', () => {
  it('bloc produit, signé, ajouté, envoyé : les trois nœuds ont la même tête', async () => {
    const { a, b, c } = reseau();
    expect(b.creerMessage('Il pleut sur les allées Paul-Riquet.').ok).toBe(true);
    expect(await b.tenterProduction()).toBe('produit');
    await Promise.resolve();
    const tete = b.stockage.tete();
    expect(tete).toMatchObject({ index: 1, producer: 'noeud-b', timestamp: B_3S });
    expect(a.stockage.tete().hash).toBe(tete.hash);
    expect(c.stockage.tete().hash).toBe(tete.hash);
    // Les messages du bloc sortent de toutes les files.
    expect([a, b, c].map((n) => n.stockage.tailleFile())).toEqual([0, 0, 0]);
  });

  it('prend 50 messages au plus, les plus anciens d’abord ; les autres attendent', async () => {
    const { b } = reseau();
    for (let i = 0; i < 52; i++) enFile(b, B_3S - 10_000 + i, `Message ${i}`);
    expect(await b.tenterProduction()).toBe('produit');
    const tete = b.stockage.tete();
    expect(tete.messages).toHaveLength(50);
    expect(tete.messages[0]!.content).toBe('Message 0');
    expect(b.stockage.file(10).map((m) => m.content)).toEqual(['Message 50', 'Message 51']);
  });

  it('conditions 1 et 2, et la fenêtre de 2 s à 15 s', async () => {
    const { b, h } = reseau();
    expect(await b.tenterProduction()).toBe('file_vide');
    enFile(b, B_3S, 'En attente');
    h.b.t = DEBUT_B + 1000;
    expect(await b.tenterProduction()).toBe('trop_tot');
    h.b.t = DEBUT_B + 15000;
    expect(await b.tenterProduction()).toBe('trop_tard');
    h.b.t = DEBUT_B + 20000 + 3000; // créneau de noeud-c
    expect(await b.tenterProduction()).toBe('pas_mon_creneau');
    expect(b.stockage.hauteur()).toBe(0);
  });

  it('cas 24 : coupé des deux pairs, aucun bloc ; il reprend au retour d’un pair', async () => {
    const { b, coupes } = reseau();
    coupes.b.add('noeud-a').add('noeud-c');
    enFile(b, B_3S, 'Seul');
    expect(await b.tenterProduction()).toBe('isole');
    expect(b.stockage.hauteur()).toBe(0);
    expect(b.stockage.dernierCreneauSigne()).toBe(-1); // rien n'a été signé
    coupes.b.delete('noeud-c');
    expect(await b.tenterProduction()).toBe('produit');
  });

  it('condition 4 : un pair annonce une chaîne meilleure, on rattrape avant de produire', async () => {
    const { a, b } = reseau();
    const t = 1796889603000; // créneau 89844480, celui de noeud-a
    const bloc1 = bloc(ZERO, 'noeud-a', t, [message('noeud-a', t - 1000, 'Avant')]);
    a.stockage.ajouterBloc(bloc1, t);
    enFile(b, B_3S, 'Après le rattrapage');
    expect(await b.tenterProduction()).toBe('chaine_meilleure');
    await b.synchroniser();
    expect(b.stockage.hauteur()).toBe(1);
    expect(await b.tenterProduction()).toBe('produit');
    expect(b.stockage.tete()).toMatchObject({ index: 2, previous_hash: bloc1.hash });
    expect(a.stockage.tete().hash).toBe(b.stockage.tete().hash);
  });

  it('condition 5 : jamais deux blocs de suite du même nœud', async () => {
    const { b, h } = reseau();
    enFile(b, B_3S, 'Premier');
    expect(await b.tenterProduction()).toBe('produit');
    h.b.t = B_3S + 60_000; // notre créneau suivant
    enFile(b, h.b.t, 'Second');
    expect(await b.tenterProduction()).toBe('dernier_bloc_a_moi');
    expect(b.stockage.hauteur()).toBe(1);
  });

  it('condition 3 : un créneau enregistré n’est jamais signé deux fois, même après un redémarrage', async () => {
    const chemin = join(mkdtempSync(join(tmpdir(), 'creneau-')), 'base.sqlite');
    const horloge = new HorlogeReglable(B_3S);
    const avant = creerNoeud('noeud-b', { horloge, chemin });
    // Le créneau est écrit sur disque, puis le nœud s'arrête avant d'avoir fini.
    expect(avant.stockage.reserverCreneau(89844481, B_3S)).toBe(true);
    avant.stockage.fermer();
    const r = new Map<string, Noeud>();
    creerNoeud('noeud-a', { horloge, reseau: r });
    const apres = creerNoeud('noeud-b', { horloge, chemin, reseau: r });
    enFile(apres, B_3S, 'Après le redémarrage');
    expect(await apres.tenterProduction()).toBe('deja_signe');
    expect(apres.stockage.hauteur()).toBe(0);
  });

  it('cas 35 : tête dans un créneau plus récent que notre heure, aucun bloc signé ni ajouté', async () => {
    // Tête : bloc 1 de noeud-c au créneau 89844485. Notre heure : créneau 89844484, celui de noeud-b.
    const teteC = 89844485 * 20000 + 3000;
    const heureB = 89844484 * 20000 + 3000;
    const { b } = reseau({ a: heureB, b: heureB, c: heureB });
    b.stockage.ajouterBloc(
      bloc(ZERO, 'noeud-c', teteC, [message('noeud-c', teteC - 1000, 'En avance')]),
      teteC,
    );
    enFile(b, heureB, 'Ne doit pas partir');
    expect(await b.tenterProduction()).toBe('tete_plus_recente');
    expect(b.stockage.hauteur()).toBe(1);
    expect(b.stockage.dernierCreneauSigne()).toBe(-1);
  });

  it('auto-vérification : un bloc que nous refuserions chez un autre n’est ni ajouté ni envoyé', async () => {
    const { a, b } = reseau();
    // Un message abîmé dans notre propre file (signature fausse) : le bloc serait invalide.
    const vrai = message('noeud-b', B_3S, 'Abîmé');
    const abime: Message = { ...vrai, signature: message('noeud-b', B_3S, 'Autre').signature };
    expect(idMessage(abime)).toBe(abime.id);
    b.stockage.ajouterEnFile(abime, B_3S);
    expect(await b.tenterProduction()).toBe('bloc_invalide');
    expect(b.stockage.hauteur()).toBe(0);
    expect(a.stockage.hauteur()).toBe(0);
    expect(b.stockage.tailleFile()).toBe(1); // les messages restent en file
    const journal = b.stockage.db
      .prepare("SELECT detail FROM events_log WHERE kind = 'bloc_auto_refuse'")
      .all() as { detail: string }[];
    expect(journal[0]?.detail).toMatch(/^BAD_SIGNATURE/);
  });
});

describe('sondage de 10 s et écart d’horloge (6.4, 4.2 condition 8)', () => {
  it('cas 25 : un envoi raté vers un pair, il a le message au sondage suivant', async () => {
    const { a, b, coupes } = reseau();
    coupes.b.add('noeud-a');
    const r = b.creerMessage('Envoi raté vers noeud-a');
    if (!r.ok) throw new Error('création refusée');
    await Promise.resolve();
    expect(a.stockage.messageConnu(r.message.id)).toBe(false);
    coupes.b.clear();
    await a.sonder();
    expect(a.stockage.messageConnu(r.message.id)).toBe(true);
  });

  it('le sondage rattrape une chaîne strictement meilleure', async () => {
    const { a, c } = reseau();
    const t = 1796889603000;
    a.stockage.ajouterBloc(bloc(ZERO, 'noeud-a', t, [message('noeud-a', t - 1000, 'Bloc 1')]), t);
    await c.sonder();
    expect(c.stockage.tete().hash).toBe(a.stockage.tete().hash);
  });

  it('cas 34 : 10 s d’écart avec les deux pairs, aucun bloc ni message signé ; reprise sous 2 s', async () => {
    const { a, b, c, h } = reseau({ a: B_3S - 10_000, b: B_3S, c: B_3S - 10_000 });
    const evenements: boolean[] = [];
    b.on('horloge', (bonne) => evenements.push(bonne));
    enFile(b, B_3S, 'En attente');

    expect(await b.tenterProduction()).toBe('horloge');
    expect(b.etatHorloge()).toEqual({
      bonne: false,
      ecarts: { 'noeud-a': -10000, 'noeud-c': -10000 },
    });
    expect(b.creerMessage('Pas signé')).toEqual({ ok: false, raison: 'horloge' });
    expect(b.stockage.hauteur()).toBe(0);

    // Les horloges sont remises d'accord : le sondage suivant lève l'arrêt.
    h.a.t = h.c.t = B_3S;
    await b.sonder();
    expect(b.etatHorloge().bonne).toBe(true);
    expect(await b.tenterProduction()).toBe('produit');
    expect(evenements).toEqual([false, true]);
    expect([a, c].map((n) => n.stockage.hauteur())).toEqual([1, 1]);
  });

  it('un seul pair à 2 s au plus suffit : c’est l’autre pair qui a tort', async () => {
    const { b } = reseau({ a: B_3S + 1500, b: B_3S, c: B_3S + 10_000 });
    await b.sonder();
    expect(b.etatHorloge().bonne).toBe(true);
  });

  it('personne ne répond : l’état de l’horloge ne change pas', async () => {
    const { b, coupes } = reseau({ a: B_3S - 10_000, b: B_3S, c: B_3S - 10_000 });
    await b.sonder();
    expect(b.etatHorloge().bonne).toBe(false);
    coupes.b.add('noeud-a').add('noeud-c');
    await b.sonder();
    expect(b.etatHorloge().bonne).toBe(false);
  });
});

describe('confirmation d’un bloc (5.3, I1)', () => {
  it('60 s sans changement et tous les pairs joignables sur la même tête', async () => {
    const { a, b, c, h, coupes } = reseau();
    expect(b.creerMessage('Le dernier message de la soirée.').ok).toBe(true);
    expect(await b.tenterProduction()).toBe('produit');
    await Promise.resolve();
    await b.statutsDesPairs();
    expect(b.estConfirme(1)).toBe(false); // à peine ajouté
    h.b.t += 59_000;
    expect(b.estConfirme(1)).toBe(false);
    h.b.t += 1_000;
    expect(b.estConfirme(1)).toBe(true);
    // Un pair qui annonce une autre tête au sondage suivant : plus confirmé par la condition 2.
    const autre = bloc(ZERO, 'noeud-c', DEBUT_B + 23_000, [message('noeud-c', DEBUT_B, 'Autre')]);
    c.stockage.remplacerChaine([ZERO, autre], h.c.t);
    await b.statutsDesPairs();
    expect(b.estConfirme(1)).toBe(false);
    // Aucun pair joignable : la condition 2 ne s'applique pas.
    coupes.b.add('noeud-a').add('noeud-c');
    await b.statutsDesPairs();
    expect(b.estConfirme(1)).toBe(false);
    expect(a.estConfirme(5)).toBe(false);
  });

  it('3 blocs au-dessus suffisent, sans attendre', () => {
    const { b } = reseau();
    let precedent = ZERO;
    for (let i = 0; i < 4; i++) {
      const slot = 89844480 + i;
      const p = (['noeud-a', 'noeud-b', 'noeud-c'] as const)[slot % 3]!;
      const t = slot * 20000 + 3000;
      precedent = bloc(precedent, p, t, [message(p, t - 1000, `Bloc ${i + 1}`)]);
      b.stockage.ajouterBloc(precedent, t);
    }
    expect([1, 2, 3, 4].map((i) => b.estConfirme(i))).toEqual([true, false, false, false]);
  });
});
