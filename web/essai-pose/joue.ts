// Ce que joue chaque bâtiment, côté carte graphique : un petit tableau de valeurs par bâtiment
// (une case d'une texture), et la fonction GLSL qui déforme la ville d'après ces valeurs.
// La même fonction sert aux murs, aux ombres et à tout ce qui est accroché aux maisons (flammes,
// fleurs, lampions) : ce qui est posé sur un toit bouge avec lui.
import * as THREE from 'three';
import { TEMPS, GLSL_TEMPS } from './jour';
import { TOUR } from './scenes';

/** Côté des textures : un bâtiment par case (la case 0 reste vide, le bâtiment b est en b + 1). */
export const COTE = 128;
export const ETAGE = 3.0;

function table() {
  const valeurs = new Float32Array(COTE * COTE * 4);
  const t = new THREE.DataTexture(valeurs, COTE, COTE, THREE.RGBAFormat, THREE.FloatType);
  t.needsUpdate = true;
  return { valeurs, t };
}
/** étages gagnés, visite, centre (x, y) */
export const ETAT = table();
/** scène qui dessine ce bâtiment (0 : la ville), suie, feu, fleurs */
export const JEU_A = table();
/** peur, fonte, saut, onde */
export const JEU_B = table();
/** rang (s), envol (m), direction de la rue (x, y), ou l'écart autour d'un géant (m) */
export const JEU_C = table();
/** sol (altitude), hauteur, rayon, graine : ne change pas */
export const JEU_S = table();

export const U_JEU = {
  uJeuT: TEMPS,
  uEtat: { value: ETAT.t },
  uJeuA: { value: JEU_A.t },
  uJeuB: { value: JEU_B.t },
  uJeuC: { value: JEU_C.t },
  uJeuS: { value: JEU_S.t },
};

/** Même calcul qu'en GLSL, au repos : le point d'accroche sur la maison, sans déformation. */
export const GLSL_JEU = /* glsl */ `
  ${GLSL_TEMPS}
  uniform highp sampler2D uEtat;
  uniform highp sampler2D uJeuA;
  uniform highp sampler2D uJeuB;
  uniform highp sampler2D uJeuC;
  uniform highp sampler2D uJeuS;
  ivec2 caseEtat(float b) { int i = int(b + 0.5); return ivec2(i % ${COTE}, i / ${COTE}); }

  struct Corps { vec4 e; vec4 b; vec4 c; vec4 s; };
  Corps corpsDe(float b) {
    ivec2 k = caseEtat(b);
    return Corps(texelFetch(uEtat, k, 0), texelFetch(uJeuB, k, 0), texelFetch(uJeuC, k, 0), texelFetch(uJeuS, k, 0));
  }

  // un saut : la maison se tasse, s'élève, retombe, se tasse encore (x : hauteur, y : tassement)
  vec2 sautDe(float t) {
    float x = clamp((t - 0.2) / 1.05, 0.0, 1.0);
    float tasse = smoothstep(0.0, 0.14, t) * (1.0 - smoothstep(0.18, 0.34, t))
                + 0.8 * smoothstep(1.2, 1.3, t) * (1.0 - smoothstep(1.34, 1.75, t));
    return vec2(4.0 * x * (1.0 - x), tasse - 0.5 * smoothstep(0.0, 0.2, x) * (1.0 - smoothstep(0.5, 0.9, x)));
  }

  // la ville joue : déplace un point d'un bâtiment (repère des données)
  vec3 deformer(Corps k, vec3 p) {
    float H = max(k.s.y + k.e.x * ${ETAGE.toFixed(1)}, 3.0);
    vec2 o = k.e.ba;
    vec2 q = p.xy - o;
    float h = p.z - k.s.x;
    float u = clamp(h / H, 0.0, 1.4);
    float v = max(h, 0.0);
    float g = k.s.w * 6.2832;
    vec2 d = vec2(0.0);
    float leve = min(h, 0.0);

    // peur : étirée, amaigrie, un peu tordue
    float pe = k.b.x;
    if (pe > 0.0) {
      q *= 1.0 - pe * (0.34 + 0.12 * min(u, 1.0));
      v *= 1.0 + pe * (1.25 + 0.6 * k.s.w);
      d += pe * min(0.16 * H, 3.0) * u * vec2(sin(u * 3.4 + g), cos(u * 2.7 + g));
    }
    // dégoût : le toit s'affaisse, le ventre gonfle, le pied s'étale
    float fo = k.b.y;
    if (fo > 0.0) {
      float um = min(u, 1.0);
      vec2 s = vec2(cos(g), sin(g));
      v *= 1.0 - fo * (0.34 + 0.02 * sin(uJeuT * 0.6 + g)) * um;
      q *= 1.0 + fo * (0.26 * (1.0 - um) * (1.0 - um) + 0.2 * sin(3.1416 * um) - 0.1 * um);
      v -= fo * um * clamp(dot(q, s), -7.0, 7.0) * 0.24;
      d += fo * um * um * min(0.2 * H, 3.2) * s;
    }
    // tension : elle ondule et se penche au-dessus de la rue
    float w = k.b.w;
    if (w > 0.0) {
      vec2 lat = vec2(-k.c.w, k.c.z);
      float pied = smoothstep(0.0, 0.4, u);
      // la même vague court d'une façade à l'autre, le long de la rue
      float onde = u * 6.3 - uJeuT * 1.1 + dot(o, lat) * 0.09;
      d += w * k.c.zw * (min(0.2 * H, 4.2) * u * u + min(0.09 * H, 1.5) * pied * cos(onde));
      d += w * lat * min(0.14 * H, 2.4) * pied * sin(onde);
      q *= 1.0 + w * 0.08 * pied * sin(onde + 0.8);
      v *= 1.0 + 0.15 * w;
    }
    // surprise : elle saute à son tour (son ombre, calculée une seule fois, reste au sol)
    #ifdef OMBRE
    float sa = 0.0;
    #else
    float sa = k.b.z;
    #endif
    if (sa > 0.0) {
      vec2 s = sautDe(mod(uJeuT - k.c.x, ${TOUR.toFixed(1)}));
      v *= 1.0 - 0.2 * sa * s.y;
      q *= 1.0 + 0.1 * sa * s.y;
      leve += sa * s.x * (4.0 + 0.6 * H);
    }
    // absurdité : arrachée du sol, elle flotte (c.y : hauteur en mètres) et tourne lentement
    float en = smoothstep(0.0, 6.0, k.c.y);
    if (en > 0.0) {
      float a = en * (0.14 * sin(g * 3.0) + 0.1 * sin(uJeuT * 0.21 + g));
      q = mat2(cos(a), sin(a), -sin(a), cos(a)) * q;
      leve += en * (clamp(dot(q, vec2(cos(g), sin(g))), -12.0, 12.0) * 0.12 + 1.4 * sin(uJeuT * 0.45 + g));
      leve += k.c.y;
      // autour d'un géant, elle s'écarte aussi (c.zw, en mètres)
      if (k.b.w <= 0.0) d += k.c.zw * smoothstep(8.0, 30.0, k.c.y);
    }
    return vec3(o + q + d, k.s.x + v + leve);
  }
`;
