// Essai « ville en dessins » (09/12, demande de Rahim) : la ville ordinaire n'est plus faite de
// volumes OSM mais des bâtiments génériques SVG de la bible (assets/batiments/generiques), posés
// moins densément. Les lieux importants (lieux.ts) et les repères gardent leur rendu ; chaque
// bâtiment qui abrite un commerce (Overture places, commerces.json) reçoit un immeuble à commerces.
// ?bati=volumes rend la ville en volumes, comme avant.
import donnees from './commerces.json';
import catalogue from './dessins/varies/catalogue.json';
import type { Couche } from './lire-ville';
import { aire, dansPolygone, polygoneDe } from './reperes';
import { aleatoire } from './batiments';
import { iso } from './geo';
import { quartierDe, type Quartier } from './quartiers';
import type { Pose } from './sprites';
import * as THREE from 'three';
import { MAQUETTE } from './maquette';
import { DEMI_CHAUSSEE } from './sol';

export const DESSINS = new URLSearchParams(location.search).get('bati') !== 'volumes';
/** Catalogue varié (outils/varier.py) en plus des 30 génériques ; ?varies=0 = les 30 seuls, comme avant. */
const VARIES = new URLSearchParams(location.search).get('varies') !== '0';

/** Côté de la case (m) : un bâtiment dessiné par case au plus. */
const CASE = 17;
/** Emprise du générique (m), x puis y (generiques.py, FOOT). */
const EMPRISE: Record<string, [number, number]> = {
  'maison-ville-r2': [8, 9],
  'maison-ville-r3': [7, 10],
  'maison-etroite': [4.6, 9],
  'immeuble-commerce': [12, 11],
  'immeuble-bourgeois': [16, 13],
  'maison-angle': [10, 10],
  'maison-faubourg': [7, 8],
  'maison-maitre': [12, 13],
  residence: [24, 12],
  chai: [22, 12],
};

/** Hauteur au faîte (m), d'après generiques.py : rez + étages × hauteur d'étage, plus le toit. */
const HAUT: Record<string, number> = {
  'maison-ville-r2': 11.5,
  'maison-ville-r3': 14.5,
  'maison-etroite': 14,
  'immeuble-commerce': 15.5,
  'immeuble-bourgeois': 20.5,
  'maison-angle': 12,
  'maison-faubourg': 8,
  'maison-maitre': 10,
  residence: 22.5,
  chai: 8.5,
};



/**
 * Tronçons de rue (classes 1 à 5 : routes, rues, dessertes, rues piétonnes) rangés par case,
 * avec leur demi-largeur de chaussée, pour ne pas poser un dessin dessus.
 */
function indexRues(route: Couche) {
  const C = 25;
  const cases = new Map<string, number[]>(); // ax, ay, bx, by, demi-largeur
  for (let e = 0; e < route.n; e++) {
    const cl = route.attr[e]!;
    if (cl > 5) continue;
    const w = (DEMI_CHAUSSEE[cl] ?? 2) + (cl <= 4 ? 0.6 : 0.3);
    for (let i = route.debut[e]!; i < route.debut[e + 1]! - 1; i++) {
      const ax = route.pts[2 * i]!;
      const ay = route.pts[2 * i + 1]!;
      const bx = route.pts[2 * i + 2]!;
      const by = route.pts[2 * i + 3]!;
      const x0 = Math.floor((Math.min(ax, bx) - w) / C);
      const x1 = Math.floor((Math.max(ax, bx) + w) / C);
      const y0 = Math.floor((Math.min(ay, by) - w) / C);
      const y1 = Math.floor((Math.max(ay, by) + w) / C);
      for (let gx = x0; gx <= x1; gx++)
        for (let gy = y0; gy <= y1; gy++) {
          const k = `${gx},${gy}`;
          (cases.get(k) ?? cases.set(k, []).get(k)!).push(ax, ay, bx, by, w);
        }
    }
  }
  /** Vrai si le rectangle centré en (x, y), de demi-côtés hx, hy, mord sur une chaussée. */
  return (x: number, y: number, hx: number, hy: number) => {
    const vus = new Set<number[]>();
    for (let gx = Math.floor((x - hx) / C); gx <= Math.floor((x + hx) / C); gx++)
      for (let gy = Math.floor((y - hy) / C); gy <= Math.floor((y + hy) / C); gy++) {
        const l = cases.get(`${gx},${gy}`);
        if (!l || vus.has(l)) continue;
        vus.add(l);
        for (let i = 0; i < l.length; i += 5) {
          const w = l[i + 4]!;
          // segment contre le rectangle grossi de la demi-largeur (Liang-Barsky)
          if (coupe(l[i]! - x, l[i + 1]! - y, l[i + 2]! - x, l[i + 3]! - y, hx + w, hy + w)) return true;
        }
      }
    return false;
  };
}

/** Le segment (a, b) traverse-t-il le rectangle [-hx, hx] × [-hy, hy] ? */
function coupe(ax: number, ay: number, bx: number, by: number, hx: number, hy: number) {
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dy = by - ay;
  const p = [-dx, dx, -dy, dy];
  const q = [ax + hx, hx - ax, ay + hy, hy - ay];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i]! < 0) return false;
    } else {
      const t = q[i]! / p[i]!;
      if (p[i]! < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
      if (t0 > t1) return false;
    }
  }
  return true;
}

/** Petits décalages essayés quand un dessin mord sur une rue (m), du plus court au plus long. */
const DECALAGES: [number, number][] = [[0, 0]];
for (const r of [1.5, 3, 4.5, 6])
  for (let k = 0; k < 8; k++)
    DECALAGES.push([Math.round(r * Math.cos((k * Math.PI) / 4) * 10) / 10, Math.round(r * Math.sin((k * Math.PI) / 4) * 10) / 10]);

export interface VilleDessinee {
  /** id du dessin (« immeuble-commerce-b ») vers ses poses. */
  poses: Map<string, Pose[]>;
  places: number;
  commerces: number;
  caches: number;
  /** Vrai si (x, y) tombe sur un bâtiment dessiné : ni arbre ni passant. */
  sous: (x: number, y: number) => boolean;
  /** Emprise au sol (m, repère monde) et hauteur de chaque dessin, pour les ombres portées. */
  boites: { x: number; y: number; w: number; d: number; h: number; q: number }[];
  /** Dessins décalés pour ne pas mordre sur une rue, et remplacés par une maison plus petite. */
  decales: number;
  reduits: number;
}

/** Un modèle posable : emprise au sol dans le repère monde (w le long de x, d le long de y). */
interface Modele {
  id: string;
  famille: string;
  w: number;
  d: number;
  h: number;
  commerce: boolean;
}

const FAMILLE_BIBLE: Record<string, string> = {
  'maison-ville-r2': 'ville',
  'maison-ville-r3': 'ville',
  'maison-etroite': 'etroite',
  'immeuble-commerce': 'immeuble',
  'immeuble-bourgeois': 'immeuble',
  'maison-angle': 'ville',
  'maison-faubourg': 'faubourg',
  'maison-maitre': 'faubourg',
  residence: 'recent',
  chai: 'chai',
};
const COMMERCE_BIBLE = new Set(['immeuble-commerce', 'immeuble-bourgeois', 'maison-angle']);

/** Les 30 génériques de la bible, chacun dans ses deux sens, et le catalogue varié. */
const MODELES: Modele[] = (() => {
  const l: Modele[] = [];
  for (const [type, [W, D]] of Object.entries(EMPRISE))
    for (const v of 'abc')
      for (const pivote of [false, true])
        l.push({
          id: `${type}-${v}${pivote ? '-pivote' : ''}`,
          famille: FAMILLE_BIBLE[type]!,
          w: pivote ? D : W,
          d: pivote ? W : D,
          h: HAUT[type]!,
          commerce: COMMERCE_BIBLE.has(type),
        });
  if (VARIES) for (const m of catalogue) l.push({ id: m.id, famille: m.famille, w: m.w, d: m.d, h: m.h, commerce: m.commerce });
  return l;
})();

/**
 * Modèles qui conviennent au vrai bâtiment, du meilleur au moins bon : famille selon le quartier
 * (vieux centre, faubourgs, périphérie) et les commerces, puis emprise la plus proche de celle du
 * vrai bâtiment (boîte englobante dans le repère monde, ce qui choisit aussi le sens), avec un peu
 * de hasard pour que deux voisins semblables ne prennent pas le même dessin.
 */
const usage = new Map<string, number>();
function modelesPour(bx: number, by: number, a: number, dCentre: number, commerce: boolean, graine: number) {
  // emprise visée : l'aire du vrai bâtiment, avec les proportions de sa boîte englobante (la boîte
  // d'un contour biscornu ou en biais est bien plus grande que le bâtiment)
  const k = Math.sqrt(Math.max(a, 20) / Math.max(bx * by, 1));
  bx *= k;
  by *= k;
  const familles =
    dCentre < 900
      ? ['etroite', 'ville', 'immeuble']
      : dCentre < 1800
        ? ['ville', 'faubourg', 'immeuble', ...(a > 450 ? ['recent', 'chai'] : [])]
        : ['faubourg', 'ville', ...(a > 400 ? ['recent', 'chai'] : [])];
  const l = MODELES.filter((m) => (commerce ? m.commerce : familles.includes(m.famille)))
    .map((m, i) => {
      const trop = Math.max(0, m.w - bx - 2) + Math.max(0, m.d - by - 2);
      // un modèle déjà beaucoup posé recule : la variété l'emporte sur l'ajustement au mètre près
      const deja = 0.12 * (usage.get(m.id) ?? 0);
      return { m, note: Math.abs(m.w - bx) + Math.abs(m.d - by) + 2 * trop + 3 * aleatoire(graine * 31 + i) + deja };
    })
    .sort((p, q) => p.note - q.note)
    .map((x) => x.m);
  // parmi les cinq meilleurs, un au hasard d'abord ; puis les autres, du meilleur au moins bon
  const n = Math.floor(aleatoire(graine + 911) * Math.min(5, l.length));
  return [l[n]!, ...l.slice(0, n), ...l.slice(n + 1, 12)];
}


/**
 * Choisit les bâtiments dessinés et marque tous les bâtiments ordinaires comme retirés des volumes
 * (dans « retires »). Les lieux importants (« garder ») restent en volume.
 */
export function dessinerVille(
  bat: Couche,
  route: Couche,
  retires: Uint8Array,
  garder: (b: number) => boolean,
  quartiers: Quartier[],
  centre: [number, number],
): VilleDessinee {
  usage.clear();
  const surRue = indexRues(route);
  let decales = 0;
  let reduits = 0;
  // commerces indexés par case
  const comm = new Map<string, [number, number][]>();
  for (const c of donnees.commerces) {
    const p = iso(c.lon, c.lat);
    const k = `${Math.floor(p[0] / CASE)},${Math.floor(p[1] / CASE)}`;
    (comm.get(k) ?? comm.set(k, []).get(k)!).push(p);
  }
  const cands: { b: number; x: number; y: number; a: number; commerce: boolean; bx: number; by: number }[] = [];
  for (let b = 0; b < bat.n; b++) {
    if (retires[b] || garder(b)) continue;
    const P = polygoneDe(bat, b);
    let x = 0;
    let y = 0;
    for (const [px, py] of P) {
      x += px!;
      y += py!;
    }
    x /= P.length;
    y /= P.length;
    const a = aire(P);
    const gx = Math.floor(x / CASE);
    const gy = Math.floor(y / CASE);
    let commerce = false;
    for (let i = -1; i <= 1 && !commerce; i++)
      for (let j = -1; j <= 1 && !commerce; j++)
        for (const [cx, cy] of comm.get(`${gx + i},${gy + j}`) ?? [])
          if (dansPolygone(P, cx, cy)) commerce = true;
    retires[b] = 1;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [px, py] of P) {
      x0 = Math.min(x0, px!);
      x1 = Math.max(x1, px!);
      y0 = Math.min(y0, py!);
      y1 = Math.max(y1, py!);
    }
    if (a >= 35 || commerce) cands.push({ b, x, y, a, commerce, bx: x1 - x0, by: y1 - y0 });
  }
  // les commerces d'abord, puis les plus grands : un dessin par case, sans chevauchement
  cands.sort((p, q) => Number(q.commerce) - Number(p.commerce) || q.a - p.a);
  const pris = new Map<string, { x: number; y: number; r: number }[]>();
  const poses = new Map<string, Pose[]>();
  const cases = new Set<string>();
  const boites: VilleDessinee['boites'] = [];
  let commerces = 0;
  for (const c of cands) {
    const gx = Math.floor(c.x / CASE);
    const gy = Math.floor(c.y / CASE);
    const k = `${gx},${gy}`;
    if (cases.has(k)) continue;
    // Un dessin ne doit pas mordre sur une chaussée : on le décale un peu (6 m au plus) ; s'il
    // ne trouve pas de place, on essaie le modèle suivant (souvent plus petit), sinon on renonce.
    const choix = modelesPour(c.bx, c.by, c.a, Math.hypot(c.x - centre[0], c.y - centre[1]), c.commerce, c.b);
    let place: { m: Modele; x: number; y: number; r: number } | null = null;
    for (const m of choix.slice(0, 8)) {
      const r = Math.hypot(m.w, m.d) / 2;
      for (const [dx, dy] of DECALAGES) {
        const x = c.x + dx;
        const y = c.y + dy;
        if (surRue(x, y, m.w / 2, m.d / 2)) continue;
        let libre = true;
        for (let i = -1; i <= 1 && libre; i++)
          for (let j = -1; j <= 1 && libre; j++)
            for (const o of pris.get(`${gx + i},${gy + j}`) ?? [])
              if (Math.hypot(o.x - x, o.y - y) < (o.r + r) * 0.8) libre = false;
        if (!libre) continue;
        place = { m, x, y, r };
        break;
      }
      if (place) break;
    }
    if (!place) continue;
    if (place.m !== choix[0]) reduits++;
    else if (place.x !== c.x || place.y !== c.y) decales++;
    const { m, x, y, r } = place;
    cases.add(k);
    (pris.get(k) ?? pris.set(k, []).get(k)!).push({ x, y, r });
    const q = quartierDe(quartiers, x, y);
    (poses.get(m.id) ?? poses.set(m.id, []).get(m.id)!).push({ x, y, quartier: q });
    usage.set(m.id, (usage.get(m.id) ?? 0) + 1);
    boites.push({ x, y, w: m.w, d: m.d, h: m.h, q });
    if (c.commerce) commerces++;
  }
  let places = 0;
  for (const l of poses.values()) places += l.length;
  const sous = (x: number, y: number) => {
    const gx = Math.floor(x / CASE);
    const gy = Math.floor(y / CASE);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const o of pris.get(`${gx + i},${gy + j}`) ?? [])
          if (Math.hypot(o.x - x, o.y - y) < o.r * 0.85) return true;
    return false;
  };
  return { poses, places, commerces, caches: cands.length - places, sous, boites, decales, reduits };
}

/** Allongement des ombres portées : 0,26 dans la bible (iso.py) ; soleil de fin d'après-midi dans la maquette. */
export const OMBRE_LONGUE = MAQUETTE ? 0.62 : 0.26;

/**
 * Ombres portées des bâtiments dessinés, au sol : l'enveloppe de l'emprise et de l'emprise
 * décalée à l'opposé de la lumière (comme iso.py, Scene.shadow, avec un soleil plus bas).
 * Même pochoir que les ombres des volumes : un pixel n'est assombri qu'une fois.
 */
export function ombresDessins(boites: VilleDessinee['boites'], uLum: THREE.IUniform): THREE.Mesh {
  const pos: number[] = [];
  const qs: number[] = [];
  const k = OMBRE_LONGUE;
  for (const b of boites) {
    const w = b.w / 2;
    const d = b.d / 2;
    const o = b.h * k;
    // emprise (sens trigonométrique) puis la même décalée de (+o, -o) : enveloppe à six sommets
    const P = [
      [b.x - w, b.y - d],
      [b.x - w + o, b.y - d - o],
      [b.x + w + o, b.y - d - o],
      [b.x + w + o, b.y + d - o],
      [b.x + w, b.y + d],
      [b.x - w, b.y + d],
    ];
    for (let i = 1; i < 5; i++)
      for (const j of [0, i, i + 1]) {
        pos.push(P[j]![0]!, P[j]![1]!, 0);
        qs.push(b.q);
      }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aQ', new THREE.Float32BufferAttribute(qs, 1));
  const mesh = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      uniforms: { uLum },
      vertexShader: /* glsl */ `
        attribute float aQ;
        flat varying int vQ;
        void main() {
          vQ = int(aQ + 0.5);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform float uLum[${(uLum.value as Float32Array).length}];
        flat varying int vQ;
        void main() {
          float a = ${MAQUETTE ? '0.2' : '0.16'} * (1.0 - smoothstep(0.35, 0.9, uLum[vQ]));
          if (a < 0.003) discard;
          gl_FragColor = vec4(0.169, 0.141, 0.251, a);
        }`,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      stencilWrite: true,
      stencilRef: 1,
      stencilFunc: THREE.NotEqualStencilFunc,
      stencilZPass: THREE.ReplaceStencilOp,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return mesh;
}

/** Maquette : contours des bâtiments ordinaires, pour le plan imprimé au sol (sol.ts). */
export function empreintes(bat: Couche, garder: (b: number) => boolean): number[][][] {
  const r: number[][][] = [];
  for (let b = 0; b < bat.n; b++) if (!garder(b)) r.push(polygoneDe(bat, b));
  return r;
}
