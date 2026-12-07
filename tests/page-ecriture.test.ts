// A01 : règles du champ message côté navigateur (web/src/texte.ts), identiques à celles du nœud.
import { describe, expect, it } from 'vitest';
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
