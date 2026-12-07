// Cas de test partagés de la spec (10.2), joués sur l'API HTTP du nœud, à l'heure simulée.
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { messagesHash } from '../src/commun/empreinte.js';
import { signer } from '../src/commun/signature.js';
import type { Noeud } from '../src/noeud/noeud.js';
import { creerApiNoeud } from '../src/noeud/routes.js';
import {
  BLOC1_SPEC,
  HorlogeReglable,
  MESSAGE_SPEC,
  ZERO,
  bloc,
  cle,
  creerNoeud,
  message,
} from './aide/fabrique.js';

let horloge: HorlogeReglable;
let noeud: Noeud;
let api: ReturnType<typeof creerApiNoeud>;

beforeEach(() => {
  horloge = new HorlogeReglable();
  noeud = creerNoeud('noeud-b', { horloge });
  api = creerApiNoeud(noeud);
});

const postMessage = (m: unknown) =>
  request(api)
    .post('/api/v1/messages')
    .send(m as object);
const postBloc = (b: unknown) =>
  request(api)
    .post('/api/v1/blocks')
    .send(b as object);
const attendre = (r: request.Response, http: number, attendu: object) => {
  expect(r.status).toBe(http);
  expect(r.body).toMatchObject(attendu);
};

describe('cas 1 à 8 : messages', () => {
  it('1. le message de 2.1 est accepté', async () => {
    attendre(await postMessage(MESSAGE_SPEC), 201, { status: 'accepted' });
  });

  it('2. le même message deux fois : 200 known', async () => {
    await postMessage(MESSAGE_SPEC);
    attendre(await postMessage(MESSAGE_SPEC), 200, { status: 'known' });
  });

  it('3. 281 points de code : MESSAGE_LIMITS', async () => {
    attendre(await postMessage(message('noeud-a', HEURE(), 'é'.repeat(281))), 422, {
      error: 'MESSAGE_LIMITS',
    });
  });

  it('3 bis. 280 emojis passent (un emoji = un point de code)', async () => {
    attendre(await postMessage(message('noeud-a', HEURE(), '🎨'.repeat(280))), 201, {
      status: 'accepted',
    });
  });

  it('4. finit par U+00A0 : MESSAGE_LIMITS', async () => {
    attendre(await postMessage(message('noeud-a', HEURE(), 'Bonjour ')), 422, {
      error: 'MESSAGE_LIMITS',
    });
  });

  it('31. contenu pas en NFC : accepté tel quel, la NFC ne se vérifie pas à la réception (v1.1, M1)', async () => {
    const decompose = 'Cafe\u0301 a\u0300 Be\u0301ziers';
    expect(decompose.normalize('NFC')).not.toBe(decompose);
    attendre(await postMessage(message('noeud-a', HEURE(), decompose)), 201, {
      status: 'accepted',
    });
    expect(noeud.stockage.file(10)[0]?.content).toBe(decompose);
  });

  it('4 bis. retour à la ligne : MESSAGE_LIMITS', async () => {
    attendre(await postMessage(message('noeud-a', HEURE(), 'a\nb')), 422, {
      error: 'MESSAGE_LIMITS',
    });
  });

  it('5. un caractère modifié : BAD_ID', async () => {
    attendre(
      await postMessage({ ...MESSAGE_SPEC, content: 'll pleut sur Béziers ce matin.' }),
      422,
      { error: 'BAD_ID' },
    );
  });

  it('6. signature de noeud-b sur un message de noeud-a : BAD_SIGNATURE', async () => {
    attendre(
      await postMessage({ ...MESSAGE_SPEC, signature: signer(MESSAGE_SPEC.id, cle('noeud-b')) }),
      422,
      {
        error: 'BAD_SIGNATURE',
      },
    );
  });

  it('7. noeud-z : UNKNOWN_NODE', async () => {
    attendre(await postMessage({ ...MESSAGE_SPEC, node: 'noeud-z' }), 422, {
      error: 'UNKNOWN_NODE',
    });
  });

  it('8. horodatage 120 s dans le passé, recalculé : BAD_TIMESTAMP', async () => {
    attendre(await postMessage(message('noeud-a', HEURE() - 120_000, 'Trop tard')), 422, {
      error: 'BAD_TIMESTAMP',
    });
  });

  it('format : champ en trop, null, booléen, JSON illisible', async () => {
    attendre(await postMessage({ ...MESSAGE_SPEC, pseudo: 'x' }), 400, { error: 'MESSAGE_FORMAT' });
    attendre(await postMessage({ ...MESSAGE_SPEC, content: null }), 400, {
      error: 'MESSAGE_FORMAT',
    });
    attendre(await postMessage({ ...MESSAGE_SPEC, version: true }), 400, {
      error: 'MESSAGE_FORMAT',
    });
    const r = await request(api)
      .post('/api/v1/messages')
      .set('Content-Type', 'application/json')
      .send('{pas du json');
    attendre(r, 400, { error: 'MESSAGE_FORMAT' });
  });

  it('corps de plus de 8 Ko : 413 TOO_LARGE', async () => {
    attendre(await postMessage({ ...MESSAGE_SPEC, content: 'x'.repeat(9000) }), 413, {
      error: 'TOO_LARGE',
    });
  });

  it('22. un vieux message récupéré par la file d’un pair entre sans BAD_TIMESTAMP', async () => {
    const reseau = new Map<string, Noeud>();
    const b = creerNoeud('noeud-b', { horloge, reseau });
    const a = creerNoeud('noeud-a', { horloge, reseau });
    a.stockage.ajouterEnFile(message('noeud-a', HEURE() - 90_000, 'Vieux message'), HEURE());
    await b.recupererFiles();
    expect(b.stockage.tailleFile()).toBe(1);
  });

  it('la file d’un pair : un message à plus de 60 s dans le futur est sauté (v1.1, B1)', async () => {
    const reseau = new Map<string, Noeud>();
    const b = creerNoeud('noeud-b', { horloge, reseau });
    const a = creerNoeud('noeud-a', { horloge, reseau });
    a.stockage.ajouterEnFile(message('noeud-a', HEURE() + 61_000, 'Trop tôt'), HEURE());
    a.stockage.ajouterEnFile(message('noeud-a', HEURE() + 30_000, 'Un peu en avance'), HEURE());
    await b.recupererFiles();
    expect(b.stockage.file(10).map((m) => m.content)).toEqual(['Un peu en avance']);
  });
});

describe('cas 9 à 14, 18, 23 : blocs', () => {
  it('9. le bloc 1 de 2.2 est accepté', async () => {
    attendre(await postBloc(BLOC1_SPEC), 201, { status: 'accepted' });
    expect(noeud.statut()).toMatchObject({ height: 1, tip_hash: BLOC1_SPEC.hash });
    attendre(await postBloc(BLOC1_SPEC), 200, { status: 'known' });
  });

  it('les messages du bloc sortent de la file', async () => {
    await postMessage(MESSAGE_SPEC);
    expect(noeud.stockage.tailleFile()).toBe(1);
    await postBloc(BLOC1_SPEC);
    expect(noeud.stockage.tailleFile()).toBe(0);
  });

  it('10. previous_hash = 64 fois 1, non recalculé : 409 BAD_LINK', async () => {
    attendre(await postBloc({ ...BLOC1_SPEC, previous_hash: '1'.repeat(64) }), 409, {
      error: 'BAD_LINK',
    });
  });

  it('11. producer = noeud-b, recalculé et signé par noeud-b : WRONG_PRODUCER', async () => {
    attendre(await postBloc(bloc(ZERO, 'noeud-b', BLOC1_SPEC.timestamp, [MESSAGE_SPEC])), 422, {
      error: 'WRONG_PRODUCER',
    });
  });

  it('12. messages_hash à zéro, recalculé : BAD_MESSAGES ; sans recalcul : BAD_HASH', async () => {
    const zero = '0'.repeat(64);
    attendre(
      await postBloc(
        bloc(ZERO, 'noeud-a', BLOC1_SPEC.timestamp, [MESSAGE_SPEC], { messages_hash: zero }),
      ),
      422,
      {
        error: 'BAD_MESSAGES',
      },
    );
    attendre(await postBloc({ ...BLOC1_SPEC, messages_hash: zero }), 422, { error: 'BAD_HASH' });
  });

  it('13. 51 messages valides triés : BAD_MESSAGES', async () => {
    const msgs = Array.from({ length: 51 }, (_, i) =>
      message('noeud-a', 1796889600000 + i, `Message ${i}`),
    );
    attendre(await postBloc(bloc(ZERO, 'noeud-a', BLOC1_SPEC.timestamp, msgs)), 422, {
      error: 'BAD_MESSAGES',
    });
  });

  it('messages mal triés : BAD_MESSAGES', async () => {
    const m1 = message('noeud-a', 1796889601000, 'Premier');
    const m2 = message('noeud-a', 1796889602000, 'Second');
    attendre(
      await postBloc(bloc(ZERO, 'noeud-a', BLOC1_SPEC.timestamp, [m2, m1], { trier: false })),
      422,
      {
        error: 'BAD_MESSAGES',
      },
    );
  });

  it('le même message deux fois dans un bloc : BAD_MESSAGES, pas DUPLICATE (v1.1, M5)', async () => {
    const m = message('noeud-a', 1796889601000, 'Deux fois');
    attendre(
      await postBloc(bloc(ZERO, 'noeud-a', BLOC1_SPEC.timestamp, [m, m], { trier: false })),
      422,
      { error: 'BAD_MESSAGES' },
    );
  });

  it('14. bloc 2 de noeud-b avec le message du bloc 1 : DUPLICATE', async () => {
    await postBloc(BLOC1_SPEC);
    horloge.t = 1796889625000;
    attendre(await postBloc(bloc(BLOC1_SPEC, 'noeud-b', 1796889623000, [MESSAGE_SPEC])), 422, {
      error: 'DUPLICATE',
    });
  });

  it('18. bloc 2 de noeud-a dans le même créneau : BAD_TIMESTAMP', async () => {
    await postBloc(BLOC1_SPEC);
    horloge.t = 1796889619000;
    const autre = message('noeud-a', 1796889605000, 'Un autre message');
    attendre(await postBloc(bloc(BLOC1_SPEC, 'noeud-a', 1796889619000, [autre])), 422, {
      error: 'BAD_TIMESTAMP',
    });
  });

  it('23. même producteur trois créneaux plus tard : SAME_PRODUCER', async () => {
    await postBloc(BLOC1_SPEC);
    horloge.t = 1796889671000;
    const autre = message('noeud-a', 1796889650000, 'Encore');
    attendre(await postBloc(bloc(BLOC1_SPEC, 'noeud-a', 1796889670000, [autre])), 422, {
      error: 'SAME_PRODUCER',
    });
  });

  it('bloc à plus de 5 s dans le futur ou plus de 30 s dans le passé : BAD_TIMESTAMP', async () => {
    horloge.t = BLOC1_SPEC.timestamp - 6000;
    attendre(await postBloc(BLOC1_SPEC), 422, { error: 'BAD_TIMESTAMP' });
    horloge.t = BLOC1_SPEC.timestamp + 31_000;
    attendre(await postBloc(BLOC1_SPEC), 422, { error: 'BAD_TIMESTAMP' });
  });

  it('message du bloc mal signé : code du message en 422', async () => {
    const faux = { ...MESSAGE_SPEC, signature: signer(MESSAGE_SPEC.id, cle('noeud-c')) };
    const b = bloc(ZERO, 'noeud-a', BLOC1_SPEC.timestamp, [faux]);
    expect(b.messages_hash).toBe(messagesHash([MESSAGE_SPEC.id]));
    attendre(await postBloc(b), 422, { error: 'BAD_SIGNATURE' });
  });
});

describe('expéditeur reconnu par son adresse (v1.1, I3)', () => {
  // supertest appelle depuis 127.0.0.1 : on fait de noeud-a « le pair qui a l'adresse 127.0.0.1 ».
  const noms = { 'noeud-a': ['127.0.0.1'], 'noeud-c': ['127.0.0.3'] };

  it('le nom d’un pair est résolu en adresse ; une adresse inconnue est « inconnu »', async () => {
    const b = creerNoeud('noeud-b', { horloge, noms });
    expect(b.expediteur('::ffff:127.0.0.1')).toBe('inconnu');
    await b.actualiserAdresses();
    expect(b.expediteur('::ffff:127.0.0.1')).toBe('noeud-a');
    expect(b.expediteur('127.0.0.3')).toBe('noeud-c');
    expect(b.expediteur('100.64.0.9')).toBe('inconnu');
  });

  it('un bloc accepté est relayé à l’autre pair, pas à son expéditeur (6.4.2)', async () => {
    const envois: string[] = [];
    const client = {
      statut: async () => null,
      blocs: async () => null,
      file: async () => null,
      envoyerMessage: async () => undefined,
      envoyerBloc: async (p: { id: string }) => void envois.push(p.id),
    };
    const b = creerNoeud('noeud-b', { horloge, noms, client });
    await b.actualiserAdresses();
    attendre(await request(creerApiNoeud(b)).post('/api/v1/blocks').send(BLOC1_SPEC), 201, {
      status: 'accepted',
    });
    expect(envois).toEqual(['noeud-c']);
  });

  it('les limites se comptent par pair reconnu, pas par producer ni node', async () => {
    const b = creerNoeud('noeud-b', { horloge, noms });
    await b.actualiserAdresses();
    const apiB = creerApiNoeud(b);
    // Des messages « de noeud-c » envoyés depuis l'adresse de noeud-a comptent pour noeud-a.
    for (let i = 0; i < 40; i++) {
      await request(apiB)
        .post('/api/v1/messages')
        .send(message('noeud-c', HEURE() - 1000 + i, `Relais ${i}`));
    }
    const r = await request(apiB)
      .post('/api/v1/messages')
      .send(message('noeud-a', HEURE(), 'Le 41e de cette adresse'));
    attendre(r, 429, { error: 'RATE_LIMIT' });
  });
});

describe('cas 17 et routes de lecture', () => {
  it('17. le 41e message d’un même pair dans la minute : 429 RATE_LIMIT avec Retry-After', async () => {
    for (let i = 0; i < 40; i++) {
      attendre(await postMessage(message('noeud-a', HEURE() - 1000 + i, `Message ${i}`)), 201, {
        status: 'accepted',
      });
    }
    const r = await postMessage(message('noeud-a', HEURE(), 'Le 41e'));
    attendre(r, 429, { error: 'RATE_LIMIT' });
    expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('GET /status', async () => {
    const r = await request(api).get('/api/v1/status');
    attendre(r, 200, {
      version: 1,
      node: 'noeud-b',
      height: 0,
      genesis_hash: ZERO.hash,
      tip_hash: ZERO.hash,
      queue_size: 0,
      time: HEURE(),
      syncing: false,
    });
    expect(r.headers['content-type']).toBe('application/json; charset=utf-8');
  });

  it('GET /blocks : bornes et liste vide au-delà de la hauteur', async () => {
    await postBloc(BLOC1_SPEC);
    const r = await request(api).get('/api/v1/blocks?from=1&limit=20');
    attendre(r, 200, {});
    expect(r.body.blocks).toEqual([BLOC1_SPEC]);
    attendre(await request(api).get('/api/v1/blocks?from=1&limit=21'), 400, { error: 'BAD_QUERY' });
    attendre(await request(api).get('/api/v1/blocks?from=-1'), 400, { error: 'BAD_QUERY' });
    expect((await request(api).get('/api/v1/blocks?from=5')).body).toEqual({ blocks: [] });
  });

  it('GET /messages/pending et adresse inconnue', async () => {
    await postMessage(MESSAGE_SPEC);
    expect((await request(api).get('/api/v1/messages/pending')).body).toEqual({
      messages: [MESSAGE_SPEC],
    });
    attendre(await request(api).get('/api/v1/rien'), 404, { error: 'NOT_FOUND' });
  });
});

function HEURE() {
  return horloge.t;
}
