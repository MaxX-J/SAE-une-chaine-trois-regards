// A01 : règles du champ message côté navigateur (web/src/texte.ts), identiques à celles du nœud.
import { describe, expect, it } from 'vitest';
import { TEXTES_REFUS as TEXTES_SERVEUR } from '../src/application/filtre.js';
import { REFUS_DU_TEXTE, TEXTES_REFUS } from '../web/src/refus.js';
import { erreurLocale, longueur, preparer, sansRetourALaLigne } from '../web/src/texte.js';

describe('champ message', () => {
  it('compte les points de code : 280 emojis tiennent, 281 non', () => {
    expect(longueur('🎨'.repeat(280))).toBe(280);
    expect('🎨'.repeat(280).length).toBe(560);
    expect(erreurLocale('🎨'.repeat(280))).toBeNull();
    expect(erreurLocale('🎨'.repeat(281))).toBe('longueur');
  });

  it('un retour à la ligne devient une espace, les espaces de bord partent', () => {
    expect(sansRetourALaLigne('un\ndeux\r\ntrois')).toBe('un deux trois');
    expect(preparer('  Bonjour\n ')).toBe('Bonjour');
    expect(erreurLocale('Il pleut\nsur Béziers')).toBeNull();
  });

  it('vide ou que des espaces : refusé', () => {
    expect(erreurLocale('')).toBe('longueur');
    expect(erreurLocale('   ')).toBe('longueur');
  });

  it('met le texte en NFC comme le nœud', () => {
    expect(preparer('Café')).toBe('Café');
  });
});

describe('textes de refus de la page', () => {
  it('sont ceux de la charte, mot pour mot, comme le serveur', () => {
    expect(TEXTES_REFUS).toEqual(TEXTES_SERVEUR);
  });

  it('seuls les refus du texte s’affichent sous le champ', () => {
    expect([...REFUS_DU_TEXTE].sort()).toEqual(['coordonnee', 'lien', 'longueur', 'mot']);
  });
});
