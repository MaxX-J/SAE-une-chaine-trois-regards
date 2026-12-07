// API de l'application (A02) : filtre de la charte, limite par visiteur, signature et suivi.
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { creerApiApplication } from '../src/application/api.js';
import { creerFiltre } from '../src/application/filtre.js';
import { verifierMessage } from '../src/noeud/validation.js';
import type { Noeud } from '../src/noeud/noeud.js';
import { ESSAI, ZERO, HorlogeReglable, bloc, creerNoeud } from './aide/fabrique.js';

let noeud: Noeud;
let horloge: HorlogeReglable;
let app: ReturnType<typeof creerApiApplication>;

beforeEach(() => {
  horloge = new HorlogeReglable();
  noeud = creerNoeud('noeud-b', { horloge });
  app = creerApiApplication(noeud, { filtre: creerFiltre(['motinterdit'], ['en finir']) });
});

const ecrire = (texte: string, extra: object = {}, cookie?: string) => {
  const r = request(app)
    .post('/api/messages')
    .send({ texte, ...extra });
  return cookie ? r.set('Cookie', cookie) : r;
};

describe('écriture', () => {
  it('un message écrit arrive dans la file, signé par noeud-b, en NFC', async () => {
    const r = await ecrire('Café au soleil');
    expect(r.status).toBe(201);
    expect(r.body.etat).toBe('en_attente');
    const [m] = noeud.filePourPairs();
    expect(m).toMatchObject({
      id: r.body.id,
      node: 'noeud-b',
      content: 'Café au soleil',
      timestamp: horloge.t,
    });
    expect(verifierMessage(m, ESSAI)).toEqual({ ok: true });
    expect(r.headers['set-cookie']?.[0]).toMatch(/^visiteur=/);
  });

  it('accents et emojis en UTF-8 arrivent intacts, sans « � »', async () => {
    const texte = 'Essai à deux, ça marche 🌧️ déjà';
    expect((await ecrire(texte)).status).toBe(201);
    expect(noeud.filePourPairs()[0]?.content).toBe(texte);
  });

  it('un corps qui n’est pas en UTF-8 est refusé, rien n’est signé', async () => {
    // « à » en windows-1252 : l'octet e0 seul, ce qu'envoyait curl depuis Git Bash le 07/12.
    // Sans serialize, supertest réécrirait le Buffer en JSON ({"type":"Buffer",...}).
    const r = await request(app)
      .post('/api/messages')
      .set('Content-Type', 'application/json')
      .serialize((octets) => octets)
      .send(Buffer.from('{"texte":"Essai à deux"}', 'latin1'));
    expect(r.status).toBe(400);
    expect(r.body.raison).toBe('encodage');
    expect(r.body.texte).toMatch(/UTF-8/);
    expect(noeud.stockage.tailleFile()).toBe(0);
    // Un JSON cassé suit toujours le chemin habituel d'Express.
    const casse = await request(app)
      .post('/api/messages')
      .set('Content-Type', 'application/json')
      .send('{"texte":');
    expect(casse.status).toBe(400);
    expect(casse.body.raison).toBeUndefined();
  });

  it('horodatage strictement croissant dans la même milliseconde', async () => {
    const a = await ecrire('Un');
    const b = await ecrire('Deux');
    expect(b.body.timestamp).toBe(a.body.timestamp + 1);
  });

  it('refus de la charte : lien, coordonnée, mot de la liste, longueur', async () => {
    expect((await ecrire('va voir https://exemple.org')).body.raison).toBe('lien');
    expect((await ecrire('écris-moi a@b.fr')).body.raison).toBe('coordonnee');
    expect((await ecrire('appelle le 06 12 34 56 78')).body.raison).toBe('coordonnee');
    const mot = await ecrire('un MOTINTERDIT ici');
    expect(mot.status).toBe(422);
    expect(mot.body.texte).not.toMatch(/motinterdit/i);
    expect((await ecrire('')).status).toBe(400);
    expect((await ecrire('x'.repeat(281))).status).toBe(400);
    expect((await ecrire(' espace au début')).status).toBe(400);
    expect(noeud.stockage.tailleFile()).toBe(0);
  });

  it('mots d’aide : 3114 d’abord, puis envoi possible avec confirmation', async () => {
    const r = await ecrire('je veux en finir');
    expect(r.status).toBe(409);
    expect(r.body.texte).toContain('3114');
    expect((await ecrire('je veux en finir', { confirmer: true })).status).toBe(201);
  });

  it('5 messages par 10 s et par visiteur', async () => {
    const premier = await ecrire('Message 0');
    const cookie = premier.headers['set-cookie']![0]!.split(';')[0]!;
    for (let i = 1; i < 5; i++) expect((await ecrire(`Message ${i}`, {}, cookie)).status).toBe(201);
    const r = await ecrire('Message 5', {}, cookie);
    expect(r.status).toBe(429);
    horloge.t += 10_001;
    expect((await ecrire('Message 6', {}, cookie)).status).toBe(201);
  });
});

describe('filtre des numéros de téléphone (charte, partie 4)', () => {
  const filtre = creerFiltre([], []);
  it.each([
    '06 12 34 56 78',
    '0612345678',
    'appelle-moi au 06.12.34.56.78 ce soir',
    '07-12-34-56-78',
    '+33 6 12 34 56 78',
    '+33612345678',
    '0033 6 12 34 56 78',
    '+33 (0)6 12 34 56 78',
    '+44 20 7946 0958',
  ])('« %s » est une coordonnée', (texte) => {
    expect(filtre.verifier(texte)).toBe('coordonnee');
  });
  it.each([
    'Rendez-vous le 10.12.2026 à 18.30 devant le théâtre',
    'On a gagné 3-2, 1500 personnes au stade',
    'Les années 2024 2025 2026 passent trop vite',
    'Il fait 12 degrés à 8 h 45, 10 12 2026',
    'Bus 12 puis 16, arrêt 4',
  ])('« %s » passe', (texte) => {
    expect(filtre.verifier(texte)).toBeNull();
  });
});

describe('suivi', () => {
  it('en attente, dans un bloc, confirmé', async () => {
    const r = await ecrire('Suivi');
    const id = r.body.id as string;
    expect((await request(app).get(`/api/messages/${id}`)).body.etat).toBe('en_attente');
    const [m] = noeud.filePourPairs();
    const b1 = bloc(ZERO, 'noeud-a', horloge.t, [m!]);
    noeud.stockage.ajouterBloc(b1, horloge.t);
    expect((await request(app).get(`/api/messages/${id}`)).body).toMatchObject({
      etat: 'dans_un_bloc',
      block_index: 1,
    });
    expect((await request(app).get(`/api/messages/${'0'.repeat(64)}`)).status).toBe(404);
  });
});
