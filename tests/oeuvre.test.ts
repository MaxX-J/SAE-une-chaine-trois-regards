// GET /api/balades : ce que l'œuvre lit de la chaîne. Jamais le texte d'un message masqué.
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { creerApiApplication } from '../src/application/api.js';
import { creerFiltre } from '../src/application/filtre.js';
import { DepotIA } from '../src/ia/depot.js';
import type { Noeud } from '../src/noeud/noeud.js';
import { bloc, creerNoeud, HorlogeReglable, message, ZERO } from './aide/fabrique.js';

const VALEURS = {
  lieu: 'eau',
  lieu_secondaire: 'aucun',
  emotion: 'joie',
  valence: 0.5,
  intensite: 0.75,
  energie: 0.25,
  tension: 0,
  absurdite: 0,
};

let noeud: Noeud;
let depot: DepotIA;
let app: ReturnType<typeof creerApiApplication>;
const horloge = new HorlogeReglable();
const t = horloge.t - 60_000;
const messages = [
  message('noeud-a', t, 'Le canal était calme'),
  message('noeud-c', t + 1, 'Un message sans réponse de l’IA'),
  message('noeud-b', t + 2, 'Celui-ci attend son tour'),
  message('noeud-a', t + 3, 'un MOTINTERDIT venu d’un autre nœud'),
  message('noeud-b', t + 4, 'Retiré à la main'),
];
const lire = async () => (await request(app).get('/api/balades')).body;

beforeEach(() => {
  noeud = creerNoeud('noeud-b', { horloge });
  depot = new DepotIA(noeud.stockage.db);
  app = creerApiApplication(noeud, { filtre: creerFiltre(['motinterdit'], ['en finir']) });
  noeud.stockage.ajouterBloc(bloc(ZERO, 'noeud-a', t + 1000, messages), horloge.t);
  const resultat = (i: number, status: 'ok' | 'timeout', ai_values: string | null) => ({
    message_id: messages[i]!.id,
    block_index: 1,
    model_requested: 'm',
    model_used: 'm',
    prompt_version: 'p5',
    ai_values,
    raw_response: null,
    status,
    processed_at: horloge.t,
  });
  depot.enregistrer([
    resultat(0, 'ok', JSON.stringify(VALEURS)),
    resultat(1, 'timeout', null),
    resultat(4, 'ok', JSON.stringify(VALEURS)),
  ]);
  depot.masquer(messages[4]!.id, 'essai', horloge.t);
});

describe('GET /api/balades', () => {
  it('rend les messages dans l’ordre de la chaîne, avec leur état', async () => {
    const r = await lire();
    expect(r.hauteur).toBe(1);
    expect(r.messages.map((m: { id: string }) => m.id)).toEqual(messages.map((m) => m.id));
    expect(r.messages.map((m: { etat: string }) => m.etat)).toEqual([
      'lu',
      'echec',
      'attente',
      'masque',
      'masque',
    ]);
    expect(r.messages[0]).toMatchObject({
      valeurs: VALEURS,
      texte: 'Le canal était calme',
      bloc: 1,
    });
  });

  it('ne donne jamais le texte d’un message masqué, à la main ou par le filtre', async () => {
    const r = await request(app).get('/api/balades');
    expect(r.text).not.toMatch(/motinterdit/i);
    expect(r.text).not.toContain('Retiré');
    expect(r.body.messages[3]).not.toHaveProperty('texte');
    // ses valeurs restent : la balade suivante doit partir du même point
    expect(r.body.messages[4].valeurs).toEqual(VALEURS);
  });

  it('un message encore en file n’y est pas', async () => {
    await request(app).post('/api/messages').send({ texte: 'Pas encore dans un bloc' });
    expect((await lire()).messages).toHaveLength(5);
  });

  it('rien de nouveau : 304', async () => {
    const r = await request(app).get('/api/balades');
    const s = await request(app).get('/api/balades').set('If-None-Match', r.headers.etag!);
    expect(s.status).toBe(304);
  });
});
