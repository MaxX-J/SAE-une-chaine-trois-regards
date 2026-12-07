// Rejoue les cas au format commun (spec v1.1, 10.2) contre notre nœud :
// - nos cas (tests/vectors/), toujours ;
// - ceux du dépôt commun si VECTEURS_COMMUNS donne le chemin de son dossier tests/vectors
//   (par exemple : VECTEURS_COMMUNS=../sae501-chaine-commune/tests/vectors npm test).
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { idMessage } from '../src/commun/empreinte.js';
import { estRejouable, lireDossier, rejouer } from './aide/rejeu.js';

const NOS_CAS = [11, 12, 13, 14, 16, 17, 18, 19, 28, 29, 31, 34];
const nous = lireDossier(fileURLToPath(new URL('./vectors/', import.meta.url)));

describe('nos cas partagés (format commun)', () => {
  it('nos douze cas sont là : vecteurs 11 à 14, 17 à 19, 28, 29, 31 et scénarios 16, 34', () => {
    expect(nous.cas.map((c) => c.numero)).toEqual(NOS_CAS);
    for (const c of nous.cas) {
      expect(c.version_spec).toBe('1.1');
      expect(c.type).toBe([16, 34].includes(c.numero) ? 'scenario' : 'requete');
    }
  });

  for (const c of nous.cas.filter(estRejouable)) {
    it(`cas ${c.numero} : ${c.nom}`, async () => {
      expect(await rejouer(c, nous.chaines)).toEqual([]);
    });
  }

  it('cas 19 : l’id recalculé est celui de la spec', () => {
    const c = nous.cas.find((x) => x.numero === 19) as unknown as {
      calcul: { entree: { node: string; timestamp: number; content: string }; id: string };
    };
    expect(idMessage(c.calcul.entree)).toBe(c.calcul.id);
  });
});

const dossierCommun = process.env.VECTEURS_COMMUNS;
describe.runIf(dossierCommun)('cas du dépôt commun', () => {
  const commun = lireDossier(dossierCommun ?? '.');
  for (const c of commun.cas.filter(estRejouable)) {
    it(`cas ${c.numero} : ${c.nom}`, async () => {
      expect(await rejouer(c, commun.chaines)).toEqual([]);
    });
  }
});
