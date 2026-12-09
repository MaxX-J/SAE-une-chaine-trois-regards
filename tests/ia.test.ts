// Worker IA (I01) : les situations du dossier (partie 5) passent contre un faux serveur OpenRouter.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { compareMessages } from '../src/commun/empreinte.js';
import type { Message } from '../src/commun/types.js';
import type { ResultatIA } from '../src/ia/depot.js';
import { raisonSansIA } from '../src/ia/lancement.js';
import { creerClientOpenRouter } from '../src/ia/openrouter.js';
import { lireReponse, RAPPEL_FORMAT, SYSTEME_P5 } from '../src/ia/prompt.js';
import {
  ATTENTE_LOT,
  ECART_LOTS,
  MODELE,
  MODELE_SECOURS,
  PAUSE_ERREUR,
  WorkerIA,
} from '../src/ia/worker.js';
import { Stockage } from '../src/noeud/stockage.js';
import { ESSAI, HEURE_SIMULEE, message } from './aide/fabrique.js';
import {
  bonneReponse,
  fauxOpenRouter,
  texte,
  VALEURS,
  type Scenario,
} from './aide/faux-openrouter.js';

const UNE = JSON.stringify({ resultats: [{ n: 1, ...VALEURS }] });

describe('lecture de la réponse (charte, partie 3)', () => {
  it('accepte un lot correct, même entouré de balises de code', () => {
    const r = lireReponse('```json\n' + UNE + '\n```', 1);
    expect(r?.valeurs.get(1)).toEqual(VALEURS);
    expect(r?.aRedemander).toEqual([]);
  });

  it.each([
    ['pas du JSON', 'Voici les valeurs : ...'],
    ['pas d’objet resultats', JSON.stringify([{ n: 1, ...VALEURS }])],
    ['une clé en trop à la racine', JSON.stringify({ resultats: [], note: 'x' })],
  ])('rien d’utilisable : %s', (_, contenu) => {
    expect(lireReponse(contenu, 1)).toBeNull();
  });

  it.each([
    ['une valeur hors des crans', { valence: 0.3 }],
    ['un lieu hors de la liste', { lieu: 'plage' }],
    ['une neuvième clé', { ambiance: 'calme' }],
    ['un nombre écrit en texte', { tension: '0' }],
  ])('redemande seulement le message en faute : %s', (_, faute) => {
    const contenu = JSON.stringify({
      resultats: [
        { n: 1, ...VALEURS },
        { n: 2, ...VALEURS, ...faute },
      ],
    });
    const r = lireReponse(contenu, 2)!;
    expect([...r.valeurs.keys()]).toEqual([1]);
    expect(r.aRedemander).toEqual([2]);
  });

  it('un numéro absent ou rendu deux fois est redemandé', () => {
    const contenu = JSON.stringify({
      resultats: [
        { n: 1, ...VALEURS },
        { n: 1, ...VALEURS },
        { n: 3, ...VALEURS },
      ],
    });
    expect(lireReponse(contenu, 3)!.aRedemander).toEqual([1, 2]);
  });
});

describe('client OpenRouter', () => {
  let serveur: Awaited<ReturnType<typeof fauxOpenRouter>> | undefined;
  afterEach(async () => serveur?.fermer());
  const appeler = async (s: Scenario) => {
    serveur = await fauxOpenRouter([s]);
    const client = creerClientOpenRouter({ cle: 'cle-de-test', url: serveur.url, delai: 300 });
    return client({ modele: MODELE, systeme: 'S', utilisateur: '{"messages":[]}' });
  };

  it('envoie la clé en en-tête et rend le modèle qui a vraiment répondu', async () => {
    expect(await appeler(() => texte('{}', 'autre/modele:free'))).toEqual({
      type: 'texte',
      contenu: '{}',
      modele: 'autre/modele:free',
    });
    expect(serveur!.requetes[0]!.autorisation).toBe('Bearer cle-de-test');
  });

  it('demande une réponse sans réflexion (un lot prenait 60 s avec)', async () => {
    await appeler(() => texte('{}'));
    expect(serveur!.requetes[0]!.reflexion).toEqual({ enabled: false });
  });

  it.each<[string, Scenario, string]>([
    ['pas de réponse à temps', () => ({ retard: 1000 }), 'timeout'],
    ['erreur du serveur', () => ({ statut: 502 }), 'timeout'],
    ['429', () => ({ statut: 429 }), 'limite'],
    ['erreur 429 dans un 200', () => ({ corps: { error: { code: 429, message: 'm' } } }), 'limite'],
    [
      'modération (403)',
      () => ({ statut: 403, corps: { error: { message: 'flagged' } } }),
      'refus',
    ],
    [
      'filtre du fournisseur',
      () => ({ corps: { choices: [{ finish_reason: 'content_filter', message: {} }] } }),
      'refus',
    ],
    ['clé refusée (401)', () => ({ statut: 401 }), 'erreur'],
  ])('%s', async (_, scenario, type) => {
    expect((await appeler(scenario)).type).toBe(type);
  });
});

describe('worker IA : les situations du dossier (partie 5)', () => {
  let t: number;
  let pauses: number[];
  let stockage: Stockage;
  let serveur: Awaited<ReturnType<typeof fauxOpenRouter>>;
  let blocs: number;

  beforeEach(() => {
    t = HEURE_SIMULEE;
    pauses = [];
    blocs = 0;
    stockage = new Stockage(':memory:', ESSAI.blocZero);
  });
  afterEach(async () => {
    stockage.fermer();
    await serveur?.fermer();
  });

  /** Un bloc de la chaîne avec ces messages (le worker ne revalide pas les blocs). */
  function ajouter(textes: string[], node: 'noeud-a' | 'noeud-b' | 'noeud-c' = 'noeud-a') {
    blocs++;
    const msgs: Message[] = textes
      .map((c, i) => message(node, HEURE_SIMULEE + blocs * 1000 + i, c))
      .sort(compareMessages);
    stockage.ajouterBloc(
      {
        version: 1,
        index: stockage.hauteur() + 1,
        timestamp: HEURE_SIMULEE + blocs * 20_000,
        previous_hash: stockage.tete().hash,
        producer: node,
        messages: msgs,
        messages_hash: '0'.repeat(64),
        hash: String(blocs).padStart(64, 'f'),
        signature: 'test',
      },
      t,
    );
    return msgs;
  }

  async function worker(scenarios: Scenario[], o: { quotaJour?: number; reserve?: number } = {}) {
    serveur = await fauxOpenRouter(scenarios);
    return new WorkerIA({
      db: stockage.db,
      horloge: { maintenant: () => t },
      client: creerClientOpenRouter({
        cle: 'test',
        url: serveur.url,
        delai: 300,
        maintenant: () => t,
      }),
      attendre: async (ms) => {
        pauses.push(ms);
        t += ms;
      },
      ...o,
    });
  }

  const resultat = (w: WorkerIA, m: Message) => w.depot.resultat(m.id) as ResultatIA;

  /** Le worker voit les messages en attente, puis 2 min passent : le lot part. */
  async function lotApres2min(w: WorkerIA) {
    expect(await w.tour()).toBe('attente');
    t += ATTENTE_LOT;
    return w.tour();
  }

  it('réponse correcte : valeurs enregistrées telles quelles, avec les deux modèles', async () => {
    const msgs = ajouter(['Il pleut sur les allées.', 'Je cherche mon chat.', 'Fête ce soir !']);
    const w = await worker([bonneReponse({}, 'fournisseur/modele:free')]);
    expect(await lotApres2min(w)).toBe('lot');

    const [req] = serveur.requetes;
    expect(req!.modele).toBe(MODELE);
    expect(req!.systeme).toBe(SYSTEME_P5);
    // Le texte seul, numéroté : jamais l'id, le nœud ni l'heure (charte, partie 4).
    expect(JSON.parse(req!.utilisateur)).toEqual({
      messages: msgs.map((m, i) => ({ n: i + 1, message: m.content })),
    });
    for (const m of msgs) {
      const r = resultat(w, m);
      expect(r).toMatchObject({
        status: 'ok',
        block_index: 1,
        model_requested: MODELE,
        model_used: 'fournisseur/modele:free',
        prompt_version: 'p5',
        processed_at: t,
      });
      expect(JSON.parse(r.ai_values!)).toEqual(VALEURS);
    }
    // Un message n'est lu qu'une fois (spec 9).
    t += ECART_LOTS;
    expect(await w.tour()).toBe('vide');
    expect(serveur.requetes).toHaveLength(1);
  });

  it('un lot part à 10 messages, ou 2 min après le plus ancien ; un lot par minute au plus', async () => {
    const w = await worker([bonneReponse()]);
    ajouter(Array.from({ length: 9 }, (_, i) => `Message ${i}`));
    expect(await w.tour()).toBe('attente');
    ajouter(['Le dixième']);
    expect(await w.tour()).toBe('lot');
    expect(serveur.requetes[0]!.textes).toHaveLength(10);

    ajouter(Array.from({ length: 10 }, (_, i) => `Suite ${i}`));
    t += ECART_LOTS - 1;
    expect(await w.tour()).toBe('attente');
    t += 1;
    expect(await w.tour()).toBe('lot');

    ajouter(['Seul']);
    t += ECART_LOTS;
    expect(await w.tour()).toBe('attente');
    t += ATTENTE_LOT;
    expect(await w.tour()).toBe('lot');
    expect(serveur.requetes).toHaveLength(3);
  });

  it('pas de réponse à temps : nouvel appel après 5 s puis 15 s, le 3e au secours, puis timeout', async () => {
    const [m] = ajouter(['Rien ne répond.']);
    const w = await worker([() => ({ retard: 1000 })]);
    await lotApres2min(w);
    expect(serveur.requetes.map((r) => r.modele)).toEqual([MODELE, MODELE, MODELE_SECOURS]);
    expect(pauses).toEqual([5_000, 15_000]);
    expect(resultat(w, m!)).toMatchObject({
      status: 'timeout',
      model_requested: MODELE_SECOURS,
      model_used: null,
      ai_values: null,
    });
  });

  it('erreur du serveur puis réponse : ok au 2e appel', async () => {
    const [m] = ajouter(['Deuxième essai.']);
    const w = await worker([() => ({ statut: 500 }), bonneReponse()]);
    await lotApres2min(w);
    expect(serveur.requetes).toHaveLength(2);
    expect(resultat(w, m!).status).toBe('ok');
  });

  it('réponse hors format : nouvel appel avec un rappel du format', async () => {
    const [m] = ajouter(['Un message.']);
    const w = await worker([() => texte('Voici mon analyse : joie.'), bonneReponse()]);
    await lotApres2min(w);
    expect(serveur.requetes[1]!.systeme).toBe(`${SYSTEME_P5}\n\n${RAPPEL_FORMAT}`);
    expect(resultat(w, m!).status).toBe('ok');
  });

  it('hors format trois fois : invalid_format, et la réponse brute est gardée', async () => {
    const [m] = ajouter(['Un message.']);
    const w = await worker([() => texte('toujours pas du JSON')]);
    await lotApres2min(w);
    expect(serveur.requetes).toHaveLength(3);
    expect(resultat(w, m!)).toMatchObject({
      status: 'invalid_format',
      raw_response: 'toujours pas du JSON',
      ai_values: null,
    });
  });

  it('un seul message hors bornes : les autres sont gardés, lui seul est redemandé', async () => {
    const msgs = ajouter(['Premier.', 'Deuxième.', 'Troisième.']);
    const w = await worker([bonneReponse({ 2: { valence: 0.3 } }), bonneReponse()]);
    await lotApres2min(w);
    expect(serveur.requetes[1]!.textes).toEqual([msgs[1]!.content]);
    expect(msgs.map((m) => resultat(w, m).status)).toEqual(['ok', 'ok', 'ok']);
  });

  it('refus sur un lot : coupé en deux, chaque moitié réessayée une fois', async () => {
    const msgs = ajouter(['Un.', 'Deux.', 'Trois.', 'Quatre.']);
    const refus = () => ({ statut: 403, corps: { error: { message: 'flagged' } } });
    const w = await worker([refus, bonneReponse(), refus]);
    await lotApres2min(w);
    expect(serveur.requetes.map((r) => r.textes.length)).toEqual([4, 2, 2]);
    expect(msgs.map((m) => resultat(w, m).status)).toEqual(['ok', 'ok', 'refused', 'refused']);
  });

  it('refus sur un message seul : plus d’appel', async () => {
    const [m] = ajouter(['Un message refusé.']);
    const w = await worker([() => ({ statut: 403 })]);
    await lotApres2min(w);
    expect(serveur.requetes).toHaveLength(1);
    expect(resultat(w, m!).status).toBe('refused');
  });

  it('429 : pause jusqu’à la reprise, puis nouvel appel', async () => {
    const [m] = ajouter(['Trop vite.']);
    const w = await worker([
      () => ({ statut: 429, entetes: { 'X-RateLimit-Reset': String(t + 30_000) } }),
      bonneReponse(),
    ]);
    await lotApres2min(w);
    expect(pauses).toEqual([30_000]);
    expect(resultat(w, m!).status).toBe('ok');
  });

  it('quota du jour épuisé chez OpenRouter : rien n’est noté, le worker attend la reprise', async () => {
    const [m] = ajouter(['Demain.']);
    const reprise = t + ATTENTE_LOT + 10 * 3_600_000;
    const w = await worker([
      () => ({ statut: 429, entetes: { 'X-RateLimit-Reset': String(reprise) } }),
      bonneReponse(),
    ]);
    await lotApres2min(w);
    expect(w.depot.resultat(m!.id)).toBeUndefined();
    expect(w.etat()).toMatchObject({ pause_jusqua: reprise, en_attente: 1, requetes_du_jour: 1 });
    t += 3_600_000;
    expect(await w.tour()).toBe('pause');
    t = reprise;
    expect(await w.tour()).toBe('lot');
    expect(resultat(w, m!).status).toBe('ok');
  });

  it('le worker s’arrête à la réserve : les messages attendent le lendemain', async () => {
    const [m] = ajouter(['Pas aujourd’hui.']);
    const w = await worker([() => ({ statut: 500 })], { quotaJour: 4, reserve: 2 });
    await lotApres2min(w);
    // Deux requêtes, puis la réserve : le lot s'arrête sans rien noter.
    expect(serveur.requetes).toHaveLength(2);
    expect(w.depot.resultat(m!.id)).toBeUndefined();
    t += ECART_LOTS;
    expect(await w.tour()).toBe('quota');
    expect(w.etat()).toMatchObject({ requetes_du_jour: 2, en_attente: 1 });
  });

  it('clé refusée : pause de 10 min, rien n’est noté', async () => {
    const [m] = ajouter(['Mauvaise clé.']);
    const w = await worker([() => ({ statut: 401 }), bonneReponse()]);
    await lotApres2min(w);
    expect(w.depot.resultat(m!.id)).toBeUndefined();
    t += PAUSE_ERREUR - 1;
    expect(await w.tour()).toBe('pause');
    t += 1;
    expect(await w.tour()).toBe('lot');
    expect(resultat(w, m!).status).toBe('ok');
  });

  it('un message que notre filtre refuse est masqué chez nous et jamais envoyé à l’IA', async () => {
    const [lien, bon] = ajouter(['Allez voir www.exemple.fr', 'Un message ordinaire.'], 'noeud-c');
    const w = await worker([bonneReponse()]);
    await lotApres2min(w);
    expect(serveur.requetes[0]!.textes).toEqual([bon!.content]);
    expect(
      stockage.db.prepare('SELECT reason FROM hidden_messages WHERE message_id = ?').get(lien!.id),
    ).toEqual({ reason: 'filtre:lien' });
    expect(w.depot.resultat(lien!.id)).toBeUndefined();
  });
});

describe('quand le worker tourne', () => {
  const base: {
    IA_RESERVE: number;
    IA_QUOTA_JOUR: number;
    OPENROUTER_API_KEY?: string;
    IA_URL?: string;
  } = { IA_RESERVE: 15, IA_QUOTA_JOUR: 50 };

  it.each<[string, Partial<typeof base> & { CHAINE: 'essai' | 'reelle' }, boolean, boolean]>([
    ['chaîne réelle avec la clé', { CHAINE: 'reelle', OPENROUTER_API_KEY: 'k' }, false, true],
    ['chaîne réelle sans clé', { CHAINE: 'reelle' }, false, false],
    [
      'chaîne d’essai, même avec la clé',
      { CHAINE: 'essai', OPENROUTER_API_KEY: 'k' },
      false,
      false,
    ],
    [
      'chaîne d’essai et faux serveur local',
      { CHAINE: 'essai', IA_URL: 'http://127.0.0.1:4010/' },
      false,
      true,
    ],
    [
      'chaîne d’essai et une autre adresse',
      { CHAINE: 'essai', IA_URL: 'https://openrouter.ai/api/v1/chat/completions' },
      false,
      false,
    ],
    ['mode test', { CHAINE: 'reelle', OPENROUTER_API_KEY: 'k' }, true, false],
  ])('%s', (_, cfg, modeTest, tourne) => {
    expect(raisonSansIA({ ...base, ...cfg }, modeTest) === null).toBe(tourne);
  });
});
