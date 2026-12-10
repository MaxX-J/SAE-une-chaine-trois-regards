// Lecture sans IA d'un message écrit dans l'essai : web/essai-pose/lecture.ts.
import { describe, expect, it } from 'vitest';
import { schemaValeurs } from '../src/ia/prompt.js';
import { lireSansIA } from '../web/essai-pose/lecture.js';

describe('lecture sans IA', () => {
  it.each([
    ['je vais marier ma meilleure amie', 'joie', 'fete'],
    ['Je ne suis pas content', 'tristesse', 'repere'],
    ['J’aime pas les épinards', 'tristesse', 'repere'],
    ['Mon chien me manque', 'tristesse', 'nature'],
    ['J’en ai marre de ce patron', 'colere', 'commerce'],
    ['J’ai peur de rater mon examen', 'peur', 'savoir'],
    ['Waouh, il neige sur la plage', 'surprise', 'eau'],
    ['Les poubelles puent dans ma rue', 'degout', 'repere'],
    ['Je suis mort de rire', 'joie', 'repere'],
    ['🎉', 'joie', 'repere'],
    ['Je vais dans la cuisine', 'neutre', 'habitat'],
    ['Le train de 18 h a du retard.', 'neutre', 'repere'],
    ['asdf 12345', 'neutre', 'repere'],
  ])('« %s » : %s, %s', (texte, emotion, lieu) => {
    expect(lireSansIA(texte)).toMatchObject({ emotion, lieu });
  });

  it('donne toujours des valeurs permises par la charte', () => {
    for (const t of [
      '',
      '!!!!',
      'SUPER GÉNIAL !!! on danse',
      'Et si un dragon criait ?',
      '💔 trop dur',
    ])
      expect(schemaValeurs.safeParse(lireSansIA(t)).success).toBe(true);
  });

  it('entend la force et l’absurde', () => {
    expect(lireSansIA('je suis heureux').intensite).toBe(0.5);
    expect(lireSansIA('je suis trop heureux !').intensite).toBe(1);
    expect(lireSansIA('un dragon mange à la cantine').absurdite).toBe(1);
  });
});
