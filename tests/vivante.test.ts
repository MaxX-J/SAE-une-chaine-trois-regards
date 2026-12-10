// Arbres, passants et mobilier selon l'humeur d'un quartier : web/essai-pose/vivante.ts.
import { describe, expect, it } from 'vitest';
import { etatQuartier, type Emotion, type Valeurs } from '../web/essai-pose/balades.js';
import {
  allure,
  meuble,
  MOBILIER,
  partDehors,
  passant,
  saisonDe,
} from '../web/essai-pose/vivante.js';

const v = (emotion: Emotion, energie = 0.5, intensite = 0.5): Valeurs => ({
  lieu: 'repere',
  lieu_secondaire: 'aucun',
  emotion,
  valence: 0,
  intensite,
  energie,
  tension: 0,
  absurdite: 0,
});
const quartier = (emotion: Emotion, energie?: number, intensite?: number) =>
  etatQuartier([v(emotion, energie, intensite)]);
const VIDE = etatQuartier([]);
const dixieme = (i: number) => (i + 0.5) / 10;

describe('la ville vivante', () => {
  it.each([
    ['joie', 'printemps'],
    ['surprise', 'printemps'],
    ['neutre', 'ete'],
    ['colere', 'automne'],
    ['degout', 'automne'],
    ['tristesse', 'hiver'],
    ['peur', 'hiver'],
  ] as const)('%s : arbres en %s', (emotion, saison) => {
    expect(saisonDe(quartier(emotion))).toBe(saison);
  });

  it('sans message : arbres en été, presque personne, aucun habit d’émotion', () => {
    expect(saisonDe(VIDE)).toBe('ete');
    expect(partDehors(VIDE)).toBeLessThan(partDehors(quartier('neutre', 0)));
    expect(passant(VIDE, { rang: 0, habit: 0, pose: 0 })?.habit).toBeNull();
  });

  it('plus d’énergie : plus de passants, plus rapides', () => {
    const [calme, vif] = [quartier('joie', 0), quartier('joie', 1)];
    expect(partDehors(vif)).toBeGreaterThan(partDehors(calme));
    expect(partDehors(vif)).toBeLessThanOrEqual(1);
    expect(allure(vif)).toBeGreaterThan(allure(calme));
    expect(passant(vif, { rang: 0, habit: 0, pose: 0.5 })?.pose).toBe('course');
    expect(passant(calme, { rang: 0.9, habit: 0, pose: 0 })).toBeNull();
  });

  it('les passants portent la couleur du quartier et prennent la pose de l’émotion', () => {
    const q = quartier('tristesse');
    const tous = Array.from({ length: 100 }, (_, i) =>
      passant(q, { rang: 0, habit: dixieme(i % 10), pose: dixieme(Math.floor(i / 10)) }),
    );
    expect(tous.filter((p) => p?.habit === 'tristesse')).toHaveLength(60);
    expect(tous.filter((p) => p?.pose === 'tristesse')).toHaveLength(40);
    // une pose d'émotion se tient sur place
    expect(tous.every((p) => p?.pose !== 'tristesse' || !p.bouge)).toBe(true);
  });

  it('plus d’intensité : un décor plus dense, choisi par l’émotion', () => {
    const compter = (intensite: number) =>
      Array.from({ length: 10 }, (_, i) => meuble(quartier('joie', 0, intensite), dixieme(i), 0))
        .length -
      Array.from({ length: 10 }, (_, i) =>
        meuble(quartier('joie', 0, intensite), dixieme(i), 0),
      ).filter((m) => m === null).length;
    expect(compter(1)).toBeGreaterThan(compter(0));
    for (const e of Object.keys(MOBILIER) as Emotion[])
      for (const choix of [0, 0.5, 0.999])
        expect(MOBILIER[e]).toContain(meuble(quartier(e, 0, 1), 0, choix));
  });
});
