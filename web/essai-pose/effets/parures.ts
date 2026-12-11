// Ce que les scènes peignent sur les maisons : toits fleuris (joie), suie (après la colère),
// coulée verte (dégoût), motte de terre (maisons arrachées du sol). Du GLSL seulement, lu par bati.ts.
// Chaque motif est accroché à la maison au repos : il la suit quand elle saute ou ondule.
import { glsl } from '../donnees';

/** Les fleurs des toits : bougainvillier, coquelicot, marguerite, tournesol, lavande, laurier-rose. */
export const FLEURS = ['#D9488F', '#E4572E', '#FBF6E9', '#F2B134', '#8E6FC4', '#F2A0B8'] as const;

export const GLSL_PARURES = /* glsl */ `
  const vec3 FLEURS[${FLEURS.length}] = vec3[${FLEURS.length}](${FLEURS.map((c) => glsl(c)).join(', ')});

  // une couche de fleurs à cinq pétales, une par case : couleur et présence
  vec4 corolles(vec2 p, float pas, float px, float g) {
    vec2 c = floor(p / pas);
    vec2 a = vec2(aleaJ(c + g), aleaJ(c + g + 41.0));
    vec2 q = (fract(p / pas) - 0.5 - 0.36 * (a - 0.5)) * pas;
    float r = length(q);
    float an = atan(q.y, q.x) + a.x * 6.28;
    float R = pas * (0.36 + 0.1 * a.y) * (0.8 + 0.2 * cos(an * 5.0));
    float k = 1.0 - smoothstep(R - px, R + px, r);
    // un parterre par espèce : de loin, de grandes taches de couleur ; de près, des fleurs
    vec2 m = floor(p / 4.6 + 0.5 * vec2(bruitJ(p * 0.3), bruitJ(p * 0.3 + 9.0)) + g);
    float t = fract(aleaJ(m) + (a.x > 0.82 ? 0.37 : 0.0));
    vec3 col = FLEURS[int(t * ${FLEURS.length}.0)] * (0.8 + 0.35 * a.y);
    col = mix(col * 0.82, col * 1.08, smoothstep(0.1 * R, R, r));
    float coeur = 1.0 - smoothstep(0.24 * R - px, 0.24 * R + px, r);
    col = mix(col, t > 0.33 && t < 0.5 ? ${glsl('#F2B134')} : ${glsl('#6B3A22')}, coeur);
    return vec4(col, k);
  }
  vec3 parterre(vec2 p, float px) {
    vec3 vert = mix(${glsl('#4E7A34')}, ${glsl('#7FA84A')}, bruitJ(p * 0.9) * 0.6 + bruitJ(p * 3.1) * 0.4);
    vec4 a = corolles(p, 1.9, px, 3.0);
    vec4 b = corolles(p + 0.7, 1.15, px, 17.0);
    vec3 c = mix(vert, b.rgb, b.a);
    return mix(c, a.rgb, a.a);
  }

  // la suie : des langues noires qui montent, plus épaisses vers le toit
  float suieEn(float x, float haut, float total, float g) {
    float n = bruitJ(vec2(x * 0.55 + g * 50.0, haut * 0.16)) * 0.6 + bruitJ(vec2(x * 1.7, haut * 0.5 + g * 9.0)) * 0.4;
    return smoothstep(0.1, 0.75, n + 0.55 * smoothstep(0.1, 1.0, haut / max(total, 1.0)));
  }

  // maximum adouci : deux coulées voisines se rejoignent comme un liquide
  float fondre(float a, float b, float k) {
    float h = clamp(0.5 + 0.5 * (a - b) / k, 0.0, 1.0);
    return mix(b, a, h) + k * h * (1.0 - h);
  }
  // épaisseur de la coulée en un point du mur (x le long du mur, y sous le toit) ; négative : dehors
  float couleeEn(vec2 q, float g) {
    float d = 0.9 + 0.45 * sin(q.x * 0.8 + g * 40.0) + 0.25 * sin(q.x * 2.1 + g * 9.0) - q.y;
    float c0 = floor(q.x / 1.8);
    for (int i = -1; i <= 1; i++) {
      float c = c0 + float(i);
      float a = aleaJ(vec2(c, g * 97.0));
      float b = aleaJ(vec2(c + 7.0, g * 31.0));
      // elle descend et remonte un peu, très lentement
      float L = 1.2 + 8.5 * a * a + (0.5 + 1.2 * b) * sin(uJeuT * (0.25 + 0.25 * b) + a * 20.0);
      float w = 0.34 + 0.3 * b;
      float x = abs(q.x - (c + 0.5 + 0.5 * (b - 0.5)) * 1.8);
      float fil = w * (0.62 + 0.38 * smoothstep(L - 2.2, L, q.y));   // la goutte au bout est plus large
      d = fondre(d, fil - length(vec2(x, max(q.y - L, 0.0))), 0.4);
    }
    return d;
  }
  // vert acide dans l'épaisseur, plus sombre au bord : la teinte du dégoût dans la palette
  vec3 matiereCoulee(float ep) {
    return mix(${glsl('#6F8E1F')}, ${glsl('#ABC43A')}, smoothstep(0.0, 0.6, ep));
  }
`;
