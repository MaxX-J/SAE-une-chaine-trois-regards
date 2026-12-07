// Palier 1 de la spec (10) : les exemples de la section 2 retrouvés à l'identique.
import { describe, expect, it } from 'vitest';
import {
  construireBlocZero,
  creneau,
  empreinteCles,
  producteurDu,
} from '../src/commun/chaine-config.js';
import {
  hashBloc,
  idMessage,
  messagesHash,
  sha256Hex,
  texteCanoniqueBloc,
  texteCanoniqueMessage,
} from '../src/commun/empreinte.js';
import { clePriveeDepuisGraine, clePubliqueBase64, signer } from '../src/commun/signature.js';
import { BLOC1_SPEC, GRAINES, MESSAGE_SPEC } from './aide/fabrique.js';

describe('vecteurs de la spec, section 2', () => {
  it('bloc zéro : hash 9af1db54…652b08', () => {
    const zero = construireBlocZero(1796083200000);
    expect(zero.messages_hash).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
    expect(zero.hash).toBe('9af1db54d0c85ea360676841bb029ce5371987373ad199f80ba7d3f5ba652b08');
  });

  it('bloc zéro réel, calculé avec les clés de test (v1.1, 2.3.1) : ec91e835…', () => {
    const empreinte = empreinteCles({
      'noeud-a': '5bTCJXZw1DH2Dt/gc6q7I3azTjFG1HvkqFYZtrkYa4c=',
      'noeud-b': 'YEC7uOIARLnYMok+dtOkwb7wwfECNHtipPzsIFqQM0g=',
      'noeud-c': 'BE9363BJ5YM3PQ6iQI9srAtza72zGwqu09g9gb2614U=',
    });
    expect(empreinte).toBe('ee98b5f5955490f7d16442fd8071cfddfcc8f0561f239b4452c567f5db1ba1f9');
    expect(construireBlocZero(1796889600000, empreinte).hash).toBe(
      'ec91e835ee5a01baa0d962afa32d8b2a7270e5baeb1c24912866214adaef0a7f',
    );
  });

  it('empreinte du contenu du message de 2.1', () => {
    expect(sha256Hex(MESSAGE_SPEC.content)).toBe(
      '6ee194b701f6073d0200e38d314c14d9451c59bd946eeb640a0daea2127afc67',
    );
    expect(texteCanoniqueMessage(MESSAGE_SPEC)).toBe(
      'v1|message|noeud-a|1796889603000|6ee194b701f6073d0200e38d314c14d9451c59bd946eeb640a0daea2127afc67',
    );
  });

  it('id et signature du message de 2.1', () => {
    expect(idMessage(MESSAGE_SPEC)).toBe(MESSAGE_SPEC.id);
    expect(signer(MESSAGE_SPEC.id, clePriveeDepuisGraine(GRAINES['noeud-a']))).toBe(
      MESSAGE_SPEC.signature,
    );
  });

  it('bloc 1 de 2.2 : messages_hash, hash, signature', () => {
    expect(messagesHash([MESSAGE_SPEC.id])).toBe(BLOC1_SPEC.messages_hash);
    expect(texteCanoniqueBloc(BLOC1_SPEC)).toBe(
      'v1|block|1|1796889610000|9af1db54d0c85ea360676841bb029ce5371987373ad199f80ba7d3f5ba652b08|noeud-a|4960c0f56cd9d1c72f0cd9788cb50d3ddf89623a8bd6fe6fa4d86d2772d85cab',
    );
    expect(hashBloc(BLOC1_SPEC)).toBe(BLOC1_SPEC.hash);
    expect(signer(BLOC1_SPEC.hash, clePriveeDepuisGraine(GRAINES['noeud-a']))).toBe(
      BLOC1_SPEC.signature,
    );
  });

  it('exemple de 3.1 : un caractère modifié donne une autre empreinte', () => {
    expect(idMessage({ ...MESSAGE_SPEC, content: 'll pleut sur Béziers ce matin.' })).toBe(
      'b138a215d7d950cdaf13d96b9efad582f5a0c6c359dca73f97873863017b09cc',
    );
  });

  it('cas 19 : « Café à Béziers 🎨 »', () => {
    expect(
      idMessage({ node: 'noeud-a', timestamp: 1796889604000, content: 'Café à Béziers 🎨' }),
    ).toBe('cd52fdfe602e662dd141a704350ccdcf605089af37fc7c48f8768fcd4db7bd1d');
  });

  it('clés publiques de test (10.1)', () => {
    expect(clePubliqueBase64(clePriveeDepuisGraine(GRAINES['noeud-a']))).toBe(
      '5bTCJXZw1DH2Dt/gc6q7I3azTjFG1HvkqFYZtrkYa4c=',
    );
    expect(clePubliqueBase64(clePriveeDepuisGraine(GRAINES['noeud-b']))).toBe(
      'YEC7uOIARLnYMok+dtOkwb7wwfECNHtipPzsIFqQM0g=',
    );
    expect(clePubliqueBase64(clePriveeDepuisGraine(GRAINES['noeud-c']))).toBe(
      'BE9363BJ5YM3PQ6iQI9srAtza72zGwqu09g9gb2614U=',
    );
  });

  it('créneaux et producteurs (exemples de 3.2 et 4.2)', () => {
    expect(creneau(1796889610000)).toBe(89844480);
    expect(producteurDu(1796889610000)).toBe('noeud-a');
    expect(producteurDu(1796889620000)).toBe('noeud-b');
  });
});
