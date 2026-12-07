// Mode test du processus (spec v1.1, 10.2) : horloge injectée, chaîne et file chargées depuis un cas.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { chargerChaine } from '../src/commun/chaine-config.js';
import { horlogeDeTest, estModeTest, lireEtatDeTest } from '../src/noeud/mode-test.js';
import { BLOC1_SPEC, ESSAI, MESSAGE_SPEC, ZERO } from './aide/fabrique.js';

/** Un dossier de cas comme celui du dépôt commun : chaines.json et un cas. */
function dossierDeCas(cas: object, chaines: Record<string, unknown[]>): string {
  const d = mkdtempSync(join(tmpdir(), 'cas-'));
  writeFileSync(join(d, 'chaines.json'), JSON.stringify({ chaines }));
  writeFileSync(join(d, 'cas-99.json'), JSON.stringify(cas));
  return join(d, 'cas-99.json');
}

const CHAINES = { genese: [ZERO], 'genese+bloc1': [ZERO, BLOC1_SPEC] };

describe('mode test (10.2)', () => {
  it('sans réglage TEST_*, le nœud tourne normalement', () => {
    expect(estModeTest({})).toBe(false);
    expect(estModeTest({ TEST_DECALAGE: 10_000 })).toBe(true);
  });

  it('lit la chaîne, la file et l’heure du cas', () => {
    const fichier = dossierDeCas(
      {
        numero: 99,
        etat_initial: {
          chaine: 'genese+bloc1',
          file_d_attente: [MESSAGE_SPEC],
          heure_du_noeud: 1796889672000,
        },
      },
      CHAINES,
    );
    const e = lireEtatDeTest({ TEST_CAS: fichier }, ESSAI);
    expect(e.blocs.map((b) => b.hash)).toEqual([BLOC1_SPEC.hash]);
    expect(e.file.map((m) => m.id)).toEqual([MESSAGE_SPEC.id]);
    expect(e.horloge.maintenant()).toBe(1796889672000);
    expect(e.resume).toContain('cas 99');
  });

  it('TEST_HEURE et TEST_CHAINE remplacent ceux du cas', () => {
    const fichier = dossierDeCas(
      { etat_initial: { chaine: 'genese+bloc1', heure_du_noeud: 1796889672000 } },
      CHAINES,
    );
    const e = lireEtatDeTest(
      { TEST_CAS: fichier, TEST_HEURE: 1796889615000, TEST_CHAINE: 'genese' },
      ESSAI,
    );
    expect(e.blocs).toEqual([]);
    expect(e.horloge.maintenant()).toBe(1796889615000);
  });

  it('une chaîne fausse ou absente arrête le démarrage', () => {
    const faux = { ...BLOC1_SPEC, signature: MESSAGE_SPEC.signature };
    const fichier = dossierDeCas(
      { etat_initial: { chaine: 'fausse' } },
      { ...CHAINES, fausse: [ZERO, faux] },
    );
    expect(() => lireEtatDeTest({ TEST_CAS: fichier }, ESSAI)).toThrow(/BAD_SIGNATURE/);
    expect(() => lireEtatDeTest({ TEST_CAS: fichier, TEST_CHAINE: 'absente' }, ESSAI)).toThrow(
      /absente/,
    );
  });

  it('une chaîne datée après l’heure du nœud (+5 s) est refusée (3.2.9a)', () => {
    const fichier = dossierDeCas(
      { etat_initial: { chaine: 'genese+bloc1', heure_du_noeud: BLOC1_SPEC.timestamp - 6000 } },
      CHAINES,
    );
    expect(() => lireEtatDeTest({ TEST_CAS: fichier }, ESSAI)).toThrow(/BAD_TIMESTAMP/);
  });

  it('refusé sur la chaîne réelle', () => {
    const reelle = { ...ESSAI, nom: 'reelle' as const };
    expect(() => lireEtatDeTest({ TEST_HEURE: 1 }, reelle)).toThrow(/CHAINE=essai/);
    expect(chargerChaine('essai').nom).toBe('essai');
  });

  it('horloges : fixe, qui avance, décalée', async () => {
    expect(horlogeDeTest(1000, 'fixe').maintenant()).toBe(1000);
    const h = horlogeDeTest(1000, 'defile');
    await new Promise((r) => setTimeout(r, 30));
    expect(h.maintenant()).toBeGreaterThanOrEqual(1025);
    const d = lireEtatDeTest({ TEST_DECALAGE: 10_000 }, ESSAI).horloge.maintenant() - Date.now();
    expect(Math.abs(d - 10_000)).toBeLessThan(50);
  });
});
