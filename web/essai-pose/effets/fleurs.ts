// Joie, première moitié : les toits se couvrent de fleurs. Des buissons en bouquets sur le toit, des
// plantes qui retombent sur les façades. Les six espèces sont dessinées ici une fois, au chargement,
// dans une seule image ; ce sont les fleurs du parterre peint sur le toit (parures.ts).
import * as THREE from 'three';
import type { Couche, Monde, SceneEnCours } from '../jeu';
import { hasard } from '../donnees';
import { GLSL_COMMUN, semer, Semis } from './commun';

const CASE = 256;
const COLONNES = 4;

type Pinceau = CanvasRenderingContext2D;
const ellipse = (
  c: Pinceau,
  x: number,
  y: number,
  rx: number,
  ry: number,
  a: number,
  f: string,
) => {
  c.fillStyle = f;
  c.beginPath();
  c.ellipse(x, y, rx, ry, a, 0, 7);
  c.fill();
};
/** Une couronne de pétales : n pétales de longueur l et de largeur e, puis le cœur. */
function corolle(
  c: Pinceau,
  x: number,
  y: number,
  a0: number,
  n: number,
  l: number,
  e: number,
  clair: string,
  sombre: string,
  coeur: string,
  rc: number,
) {
  for (let k = 0; k < n; k++) {
    const a = a0 + (k / n) * Math.PI * 2;
    const [px, py] = [x + Math.cos(a) * l * 0.55, y + Math.sin(a) * l * 0.5];
    ellipse(c, px, py, l * 0.55, e, a, k % 2 ? clair : sombre);
  }
  ellipse(c, x, y, rc, rc * 0.92, 0, coeur);
}
const FLEUR: ((c: Pinceau, x: number, y: number, r: () => number) => void)[] = [
  // bougainvillier : trois bractées de papier, par grappes serrées
  (c, x, y, r) => {
    for (let i = 0; i < 4; i++)
      corolle(
        c,
        x + (r() - 0.5) * 24,
        y + (r() - 0.5) * 20,
        r() * 6,
        3,
        14,
        8.5,
        '#E85BA0',
        '#C53580',
        '#FFF1DC',
        2.2,
      );
  },
  // coquelicot
  (c, x, y, r) => corolle(c, x, y, r() * 6, 4, 19, 15, '#F0653C', '#D94425', '#2B1C22', 5.5),
  // marguerite
  (c, x, y, r) => corolle(c, x, y, r() * 6, 11, 18, 4.6, '#FFFDF4', '#EAE4D4', '#F2B134', 6),
  // tournesol
  (c, x, y, r) => {
    corolle(c, x, y, r() * 6, 15, 24, 5.4, '#FFC640', '#E99B1E', '#5A3420', 11);
    ellipse(c, x - 2, y - 2, 6, 5.5, 0, '#7A4A2A');
  },
  // lavande : un épi
  (c, x, y, r) => {
    for (let i = 0; i < 9; i++)
      for (const s of [-1, 1])
        ellipse(
          c,
          x + s * (4.6 - i * 0.35) + (r() - 0.5) * 2,
          y + 16 - i * 5.4,
          4.2,
          3.2,
          s * 0.6,
          ['#8E6FC4', '#A98BDB', '#7453AB'][i % 3]!,
        );
  },
  // laurier-rose
  (c, x, y, r) => {
    for (let i = 0; i < 2; i++)
      corolle(
        c,
        x + (r() - 0.5) * 22,
        y + (r() - 0.5) * 18,
        r() * 6,
        5,
        15,
        7.6,
        '#F7B4C8',
        '#EC8FAC',
        '#FFE9B8',
        3.2,
      );
  },
];

/** Un buisson : des feuilles sombres en bas, claires en haut, puis ses fleurs. */
function buisson(c: Pinceau, espece: number, r: () => number) {
  const haut = [168, 196, 176, 214, 206, 178][espece]!;
  const fine = espece === 4 || espece === 5;
  const dans = () => {
    // un point du dôme (base en bas de la case)
    const a = Math.PI * r();
    const d = Math.sqrt(r());
    return [128 + Math.cos(a) * 112 * d, 250 - Math.sin(a) * (haut * 0.82) * d] as const;
  };
  const feuilles = Array.from({ length: 420 }, dans).sort((p, q) => p[1] - q[1]);
  // du fond vers l'avant : le haut du dôme est au soleil
  for (const [x, y] of feuilles) {
    const l = 24 + 26 * ((250 - y) / haut) + 10 * r();
    const h = espece === 4 ? 96 : 92 + 14 * r();
    ellipse(
      c,
      x,
      y,
      fine ? 15 : 12,
      fine ? 3 : 5.6,
      -Math.PI / 2 + (x - 128) / 110 + (r() - 0.5) * 1.5,
      `hsl(${h} ${espece === 4 ? 24 : 42}% ${l * (espece === 4 ? 1 : 0.82)}%)`,
    );
  }
  const n = [26, 24, 30, 13, 44, 26][espece]!;
  const fleurs = Array.from({ length: n }, (_, i) => {
    const a = Math.PI * (0.06 + 0.88 * ((i + 0.5) / n));
    const d = 0.35 + 0.68 * Math.sqrt(r());
    return [128 + Math.cos(a) * 100 * d, 244 - Math.sin(a) * (haut - 28) * d] as const;
  }).sort((p, q) => p[1] - q[1]);
  // les plus hautes sont au bout d'une tige
  if (espece === 1 || espece === 3 || espece === 4)
    for (const [x, y] of fleurs) {
      c.strokeStyle = '#5E8A3C';
      c.lineWidth = espece === 3 ? 5 : 2.6;
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(128 + (x - 128) * 0.8, y + 40, 128 + (x - 128) * 0.55, 246);
      c.stroke();
    }
  for (const [x, y] of fleurs) FLEUR[espece]!(c, x, y, r);
}

/** Des tiges fleuries qui retombent du toit. */
function cascade(c: Pinceau, espece: number, r: () => number) {
  for (let k = 0; k < 15; k++) {
    const x0 = 14 + (k / 14) * 228 + (r() - 0.5) * 10;
    const L = 80 + 160 * r() * (0.55 + 0.45 * Math.sin((k / 14) * Math.PI));
    const courbe = (r() - 0.5) * 40;
    const [f, g]: [readonly [number, number][], readonly [number, number][]] = [
      Array.from({ length: 34 }, () => {
        const t = Math.sqrt(r());
        return [x0 + courbe * t * t + (r() - 0.5) * 26, 4 + L * t];
      }),
      Array.from({ length: 7 }, () => {
        const t = 0.1 + 0.9 * r();
        return [x0 + courbe * t * t + (r() - 0.5) * 18, 6 + L * t];
      }),
    ];
    for (const [x, y] of f)
      ellipse(
        c,
        x,
        y,
        9,
        4.6,
        1.2 + (r() - 0.5) * 1.6,
        `hsl(${92 + 12 * r()} 42% ${24 + 20 * r()}%)`,
      );
    for (const [x, y] of g) FLEUR[espece]!(c, x, y, r);
  }
}

function herbier(): THREE.DataTexture {
  const toile = document.createElement('canvas');
  toile.width = CASE * COLONNES;
  toile.height = CASE * 2;
  const c = toile.getContext('2d')!;
  const r = hasard(2026);
  for (let i = 0; i < 8; i++) {
    c.save();
    c.translate((i % COLONNES) * CASE, Math.floor(i / COLONNES) * CASE);
    c.beginPath();
    c.rect(2, 2, CASE - 4, CASE - 4);
    c.clip();
    if (i < 6) buisson(c, i, r);
    else cascade(c, i === 6 ? 0 : 5, r);
    c.restore();
  }
  const { data } = c.getImageData(0, 0, toile.width, toile.height);
  // sous les bords transparents, du vert feuille et non du noir : pas de liseré sombre au loin
  for (let i = 0; i < data.length; i += 4)
    if (data[i + 3]! < 4) [data[i], data[i + 1], data[i + 2]] = [86, 122, 60];
  const t = new THREE.DataTexture(
    new Uint8Array(data),
    toile.width,
    toile.height,
    THREE.RGBAFormat,
  );
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

const FRAGMENT = /* glsl */ `
  uniform sampler2D uHerbier;
  varying vec2 vUv;
  varying vec4 vLum;
  ${GLSL_COMMUN}
  void main() {
    vec4 t = texture2D(uHerbier, vUv);
    // de loin, la moyenne rendrait la plante transparente : on resserre le bord sur un pixel
    float a = clamp((t.a - 0.45) / max(fwidth(t.a), 0.08) + 0.5, 0.0, 1.0);
    if (a < 0.2) discard;
    gl_FragColor = vec4(mix(t.rgb * vLum.rgb, brume(), vLum.a), a);
  }`;
const GLSL_LUMIERE = /* glsl */ `
  // lumière reçue au pied et en haut de la plante ; le soir, les fleurs gardent un peu d'éclat
  vec4 eclairer(vec3 p, vec3 n, float h, vec3 m) {
    vec3 e = etats(quartierEn(p.xy).x);
    vec3 L = lumiereCiel(n, e, e.x > 0.01 ? ombreEn(p + vec3(0.0, 0.0, 1.0)) : 1.0) * mix(0.62, 1.12, h);
    L *= 1.0 - 0.4 * ambianceEn(p.xy).x * e.x;
    L += vec3(1.0, 0.78, 0.5) * (0.3 * e.y + 0.24 * e.z);
    return vec4(L, 1.0 - exp(-distance(m, cameraPosition) * densite()));
  }`;

export class Fleurs implements Couche {
  private readonly buissons: Semis;
  private readonly cascades: Semis;
  readonly objet = new THREE.Group();

  constructor() {
    const uHerbier = { value: herbier() };
    this.buissons = new Semis(
      { aPos: 3, aVar: 4 },
      {
        alphaToCoverage: true,
        uniforms: { uHerbier },
        vertexShader: /* glsl */ `
          attribute vec3 aPos;
          attribute vec4 aVar;   // bâtiment, taille (m), graine, espèce
          varying vec2 vUv;
          varying vec4 vLum;
          ${GLSL_COMMUN}
          ${GLSL_LUMIERE}
          void main() {
            float g = aVar.z;
            // chacune éclot à son tour
            float k = smoothstep(0.0, 0.35, jeuDe(aVar.x).w * 1.3 - g);
            if (k < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
            vec3 p = surMaison(aVar.x, aPos - vec3(0.0, 0.0, 0.25));
            vec3 m = (modelMatrix * vec4(p, 1.0)).xyz;
            float d = distance(cameraPosition, m);
            float r = max(aVar.y, 5.0 * uPx * d) * k;
            vec2 q = vec2((position.x - 0.5) * (fract(g * 57.0) > 0.5 ? 1.0 : -1.0), position.y);
            vec3 haut = normalize(vec3(0.0, 0.0, 1.0) + 0.55 * hautEcran());
            m += droiteEcran() * (q.x + 0.05 * q.y * q.y * sin(uJeuT * 1.2 + g * 40.0)) * r + haut * q.y * r;
            vUv = (vec2(mod(aVar.w, 4.0), floor(aVar.w / 4.0)) + vec2(position.x, 1.0 - position.y)) / vec2(4.0, 2.0);
            vLum = eclairer(p, vec3(0.0, 0.0, 1.0), position.y, m);
            gl_Position = projectionMatrix * viewMatrix * vec4(m, 1.0);
          }`,
        fragmentShader: FRAGMENT,
      },
    );
    this.cascades = new Semis(
      { aPos: 3, aMur: 4, aVar: 4 },
      {
        alphaToCoverage: true,
        uniforms: { uHerbier },
        vertexShader: /* glsl */ `
          attribute vec3 aPos;
          attribute vec4 aMur;   // direction du mur, normale
          attribute vec4 aVar;   // bâtiment, largeur, longueur, graine (+ 10 : l'autre espèce)
          varying vec2 vUv;
          varying vec4 vLum;
          ${GLSL_COMMUN}
          ${GLSL_LUMIERE}
          void main() {
            float g = fract(aVar.w);
            float k = smoothstep(0.0, 0.4, jeuDe(aVar.x).w * 1.4 - g);
            if (k < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
            // elle pousse vers le bas, un peu décollée du mur
            float bas = (1.0 - position.y) * k;
            vec3 p = aPos + vec3(aMur.xy * (position.x - 0.5) * aVar.y, -bas * aVar.z);
            p.xy += aMur.zw * (0.35 + 0.25 * sin(3.14 * bas) + 0.08 * bas * sin(uJeuT * 0.9 + g * 30.0));
            p = surMaison(aVar.x, p);
            vec3 m = (modelMatrix * vec4(p, 1.0)).xyz;
            vUv = (vec2(aVar.w >= 10.0 ? 3.0 : 2.0, 1.0) + vec2(position.x, 1.0 - position.y)) / vec2(4.0, 2.0);
            vLum = eclairer(p + vec3(aMur.zw, 0.0), normalize(vec3(aMur.zw, 0.6)), position.y, m);
            gl_Position = projectionMatrix * viewMatrix * vec4(m, 1.0);
          }`,
        fragmentShader: FRAGMENT,
      },
    );
    this.objet.add(this.buissons.mesh, this.cascades.mesh);
  }

  poser(enCours: readonly SceneEnCours[], monde: Monde) {
    const touffes: number[][] = [];
    const tombantes: number[][] = [];
    const { bati } = monde;
    for (const { scene, maisons } of enCours) {
      if (scene.emotion !== 'joie') continue;
      for (const b of maisons) {
        const r = hasard(b * 11 + 3);
        // trois espèces par toit : un jardin, pas un échantillonnage
        const palette = [0, 1, 2].map(() => Math.floor(r() * 6));
        const n = Math.round(Math.min(46, 5 + bati.aire[b]! / 6));
        for (const p of semer(monde.toit(b), n, b * 3 + 2)) {
          const espece = palette[Math.floor(r() * 3)]!;
          touffes.push([...p, b + 1, 2.3 + 1.5 * r(), r(), espece]);
        }
        const haut = bati.haut[b]!;
        for (const m of bati.murs(b)) {
          const L = Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]);
          const [ux, uy] = [(m.b[0] - m.a[0]) / L, (m.b[1] - m.a[1]) / L];
          for (let d = 1.6; d < L - 1.2; d += 2.5 + 1.5 * r()) {
            if (r() < 0.22) continue;
            const long = Math.min(0.55 * (haut - bati.sol[b]!), 2.2 + 3.4 * r() * r());
            tombantes.push([
              ...[m.a[0] + ux * d, m.a[1] + uy * d, haut + 0.15],
              ...[ux, uy, m.n[0], m.n[1]],
              ...[b + 1, 2.8 + r(), long, 0.98 * r() + (b % 2 ? 10 : 0)],
            ]);
          }
        }
      }
    }
    this.buissons.poser(touffes);
    this.cascades.poser(tombantes);
  }
}
