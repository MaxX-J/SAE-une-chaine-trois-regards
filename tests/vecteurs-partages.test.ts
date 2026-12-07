// Rejoue nos cas partagés (tests/vectors/cas-*.json) contre notre nœud, sur HTTP, à l'heure simulée.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { idMessage } from '../src/commun/empreinte.js';
import type { Bloc } from '../src/commun/types.js';
import { creerApiNoeud } from '../src/noeud/routes.js';
import { HorlogeReglable, creerNoeud } from './aide/fabrique.js';

const dossier = fileURLToPath(new URL('./vectors/', import.meta.url));
const fichiers = readdirSync(dossier).filter((f) => /^cas-\d+\.json$/.test(f));

interface Cas {
  cas: number;
  titre: string;
  heure_simulee: number;
  chaine: Bloc[];
  etapes?: {
    requete: { route: string; corps: object };
    attendu: { http: number; status?: string; error?: string };
  }[];
  calcul?: { entree: { node: string; timestamp: number; content: string }; id: string };
}

describe('nos cas partagés', () => {
  it('il y a nos sept cas', () => expect(fichiers).toHaveLength(7));

  for (const f of fichiers) {
    const c = JSON.parse(readFileSync(dossier + f, 'utf8')) as Cas;
    it(`cas ${c.cas} : ${c.titre}`, async () => {
      if (c.calcul) expect(idMessage(c.calcul.entree)).toBe(c.calcul.id);
      const noeud = creerNoeud('noeud-b', { horloge: new HorlogeReglable(c.heure_simulee) });
      for (const b of c.chaine) noeud.stockage.ajouterBloc(b, 0);
      const api = creerApiNoeud(noeud);
      for (const e of c.etapes ?? []) {
        const r = await request(api).post(e.requete.route).send(e.requete.corps);
        expect(r.status).toBe(e.attendu.http);
        expect(r.body).toEqual(
          e.attendu.error
            ? { error: e.attendu.error, detail: expect.any(String) }
            : { status: e.attendu.status },
        );
      }
    });
  }
});
