// Cathédrale Saint-Nazaire, modélisée pièce par pièce (09/12, demande de Rahim : « un gros niveau
// de détail / fidélité pour les bâtiments importants »).
// Calage : emprise OSM et BD TOPO de l'IGN (hauteurs : corps 24 m, tour nord-ouest 37 m,
// sacristie 11 m), vue aérienne IGN, photos (Wikimedia Commons). Repère local : u le long de l'axe
// de la nef vers l'abside (12° au sud de l'est), v vers le nord, z depuis le sol de la nef.
// Les cotes qui ne viennent pas d'une source (hauteurs des baies, du clocher, de la rosace) sont
// estimées sur photo.
import * as THREE from 'three';
import { versDonnees, versEstNord } from '../donnees';
import { altitude } from '../relief';
import { aire, contourArc, M, Maille, materiauMonument } from './kit';

type V2 = [number, number];

const E0 = -319.796;
const N0 = 56.393;
const ANGLE = (-12 * Math.PI) / 180;
const CA = Math.cos(ANGLE);
const SA = Math.sin(ANGLE);

const BAS = -7; // pied des murs : le terrain descend vers l'Orb à l'ouest et au sud
// façade et nef
const UF = -27.2; // nu de la façade
const UT = -21.0; // arrière du massif de façade
const UN = -24.6; // début du vaisseau (derrière le portail)
const NS = -11.4; // murs hauts de la nef
const NN = 7.4;
const CS = -14.2; // murs des chapelles
const CN = 10.8;
// transept
const TR0 = -9.6;
const TR1 = 4.4;
const TS = -21.8;
const TN = 17.6;
// chœur et abside
const CHS = -11.5;
const CHN = 7.1;
const UAB = 19.5;
const VAB = -2.2;
const RAB = 9.3;
const NAB = 7; // pans de l'abside
const HN = 20; // haut des murs de la nef et du transept (photo de la façade sud)
const HC = 23.5; // haut des murs du chœur
// clocher
const CL: [number, number, number, number] = [6.6, 7.1, 17.6, 18.1];
const CLC: V2 = [(CL[0] + CL[2]) / 2, (CL[1] + CL[3]) / 2];

/** données -> repère de la cathédrale */
function local(x: number, y: number): V2 {
  const [e, n] = versEstNord(x, y);
  const de = e - E0;
  const dn = n - N0;
  return [CA * de + SA * dn, -SA * de + CA * dn];
}

/** Les bâtiments ordinaires dont le centre tombe ici sont remplacés par le modèle. */
export function couvreCathedrale(x: number, y: number) {
  const [u, v] = local(x, y);
  return (u > -29.5 && u < 35 && v > -23 && v < 21) || (u > -33 && u < 9.5 && v > -57 && v < -14);
}

const rect = (u0: number, v0: number, u1: number, v1: number): V2[] => [
  [u0, v0],
  [u1, v0],
  [u1, v1],
  [u0, v1],
];
const ang = (n: V2) => Math.atan2(n[1], n[0]);

export function construireCathedrale(lampes: THREE.Texture, traces: THREE.Texture) {
  const [x0, y0] = versDonnees(E0, N0);
  const z0 = altitude(x0, y0);
  const m = new Maille({ e0: E0, n0: N0, angle: ANGLE, z0 });

  // ---------- pièces communes ----------
  /** contrefort à ressaut (glacis), pinacle et gargouille, contre un mur de normale n */
  const contrefort = (
    u: number,
    v: number,
    n: V2,
    larg: number,
    saillie: number,
    z1: number,
    z2: number,
    pinacle = true,
    gargouille = true,
    zb = BAS,
  ) => {
    const a = ang(n);
    const t: V2 = [-n[1], n[0]];
    const P = (p: number, l: number, z: number): [number, number, number] => [
      u + n[0] * p + t[0] * l,
      v + n[1] * p + t[1] * l,
      z,
    ];
    m.boite(u + (n[0] * saillie) / 2, v + (n[1] * saillie) / 2, saillie, larg, zb, z1, a);
    const s2 = saillie * 0.6;
    const l2 = larg * 0.86;
    // glacis du ressaut
    const g = saillie - s2;
    const lg = Math.hypot(1, g);
    m.face(
      P(saillie, larg / 2, z1),
      P(saillie, -larg / 2, z1),
      P(s2, -larg / 2, z1 + 1.0),
      P(s2, larg / 2, z1 + 1.0),
      M.pierre,
      [n[0] / lg, n[1] / lg, g / lg],
    );
    m.tri(P(saillie, larg / 2, z1), P(s2, larg / 2, z1), P(s2, larg / 2, z1 + 1.0), M.pierre);
    m.tri(P(saillie, -larg / 2, z1), P(s2, -larg / 2, z1 + 1.0), P(s2, -larg / 2, z1), M.pierre);
    m.boite(u + (n[0] * s2) / 2, v + (n[1] * s2) / 2, s2, l2, z1, z2, a);
    if (pinacle) {
      const c = P(s2 / 2, 0, 0);
      m.boite(c[0], c[1], 0.8, 0.8, z2, z2 + 2.3, a);
      m.pyramide(c[0], c[1], 1.0, z2 + 2.3, z2 + 5.2, M.pierre, a);
      // fleurons aux angles du pinacle
      for (const [p, l] of [
        [-0.42, -0.42],
        [0.42, -0.42],
        [0.42, 0.42],
        [-0.42, 0.42],
      ] as const) {
        const f = P(s2 / 2 + p, l, 0);
        m.pyramide(f[0], f[1], 0.26, z2 + 2.3, z2 + 3.1, M.pierre, a);
      }
    } else {
      m.face(
        P(s2, l2 / 2, z2),
        P(s2, -l2 / 2, z2),
        P(0, -l2 / 2, z2 + s2 * 0.9),
        P(0, l2 / 2, z2 + s2 * 0.9),
        M.pierre,
        [0.67 * n[0], 0.67 * n[1], 0.74],
      );
    }
    if (gargouille) m.barre(P(s2 - 0.2, 0, z2 - 1.4), P(s2 + 1.4, 0, z2 - 1.1), 0.32, M.pierre);
  };

  /** mâchicoulis : corbeaux, parapet en avancée, merlons, le long d'un mur a→b (extérieur à droite) */
  const machicoulis = (a: V2, b: V2, z: number, avance = 0.6, etendre = 0) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const d: V2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    const n: V2 = [d[1], -d[0]];
    const ad = ang(d);
    const k = Math.max(2, Math.round(L / 0.95));
    for (let i = 0; i < k; i++) {
      const s = ((i + 0.5) * L) / k;
      m.boite(
        a[0] + d[0] * s + (n[0] * avance) / 2,
        a[1] + d[1] * s + (n[1] * avance) / 2,
        0.36,
        avance,
        z - 1.0,
        z,
        ad,
      );
      m.pyramide(
        a[0] + d[0] * s + n[0] * avance * 0.5,
        a[1] + d[1] * s + n[1] * avance * 0.5,
        0.36,
        z - 1.0,
        z - 1.5,
        M.pierre,
        ad,
      );
    }
    const ep = avance + 0.4;
    const off = (avance - 0.4) / 2;
    m.boite(
      (a[0] + b[0]) / 2 + n[0] * off,
      (a[1] + b[1]) / 2 + n[1] * off,
      L + 2 * etendre,
      ep,
      z,
      z + 1.3,
      ad,
    );
    const a2: V2 = [a[0] - d[0] * etendre + n[0] * avance, a[1] - d[1] * etendre + n[1] * avance];
    const b2: V2 = [b[0] + d[0] * etendre + n[0] * avance, b[1] + d[1] * etendre + n[1] * avance];
    m.creneaux(a2, b2, z + 1.3, 1.3, 0.5, 2.0, 1.15);
  };

  /** couronnement d'une tour carrée (polygone dans le sens trigonométrique) */
  const couronnement = (poly: V2[], z: number) => {
    for (let i = 0; i < poly.length; i++)
      machicoulis(poly[i]!, poly[(i + 1) % poly.length]!, z, 0.6, 0.6);
  };

  /** décor sur la face i d'un polygone (normale extérieure), à s m du sommet i */
  const surFace = (
    poly: V2[],
    i: number,
    s: number | null,
    z: number,
    w: number,
    h: number,
    mat: number,
    d = 0.06,
  ) => {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const dd: V2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    const sens = aire(poly) > 0 ? 1 : -1;
    const n: V2 = [dd[1] * sens, -dd[0] * sens];
    const ss = s ?? L / 2;
    m.decor(a[0] + dd[0] * ss, a[1] + dd[1] * ss, n, z, w, h, mat, d);
  };

  /** balustrade sur le pourtour d'un polygone, en retrait de r vers l'intérieur */
  const balustrades = (poly: V2[], z: number, aretes: number[] | null = null, r = 0.12) => {
    const sens = aire(poly) > 0 ? 1 : -1;
    for (let i = 0; i < poly.length; i++) {
      if (aretes && !aretes.includes(i)) continue;
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const nl: V2 = [(-(b[1] - a[1]) / L) * sens, ((b[0] - a[0]) / L) * sens];
      m.balustrade([a[0] + nl[0] * r, a[1] + nl[1] * r], [b[0] + nl[0] * r, b[1] + nl[1] * r], z);
    }
  };

  /** toit à deux pans de dalles de pierre, faîtage le long de u */
  const toitU = (u0: number, u1: number, v0: number, v1: number, z: number, zf: number) => {
    const vm = (v0 + v1) / 2;
    m.face([u0, v0, z], [u1, v0, z], [u1, vm, zf], [u0, vm, zf], M.dalles);
    m.face([u1, v1, z], [u0, v1, z], [u0, vm, zf], [u1, vm, zf], M.dalles);
  };
  /** toit à deux pans, faîtage le long de v, avec ses pignons */
  const toitV = (
    v0: number,
    v1: number,
    u0: number,
    u1: number,
    z: number,
    zf: number,
    pignons = true,
  ) => {
    const um = (u0 + u1) / 2;
    m.face([u1, v0, z], [u1, v1, z], [um, v1, zf], [um, v0, zf], M.dalles);
    m.face([u0, v1, z], [u0, v0, z], [um, v0, zf], [um, v1, zf], M.dalles);
    if (pignons)
      for (const v of [v0, v1]) {
        if (v === v0) m.tri([u0, v, z], [u1, v, z], [um, v, zf + 0.35], M.pierre);
        else m.tri([u1, v, z], [u0, v, z], [um, v, zf + 0.35], M.pierre);
        m.boite(um, v, 0.7, 0.7, zf + 0.2, zf + 1.6);
        m.pyramide(um, v, 0.9, zf + 1.6, zf + 3.8);
      }
  };

  // ---------- façade ouest : un seul mur fortifié (25 m), tourelles d'angle, rosace de 9 m sous un
  // grand arc, portail à voussures sous un gâble (photos de face : parapet à 28-30 m, tourelles à 36-38 m)
  {
    const a: V2 = [UF, 11.3];
    const b: V2 = [UF, CS];
    const L = 11.3 - CS;
    const d: V2 = [0, -1];
    const n: V2 = [-1, 0];
    const P = (s: number, z: number, p: number): [number, number, number] => [
      a[0] + d[0] * s - n[0] * p,
      a[1] + d[1] * s - n[1] * p,
      z,
    ];
    const sc = 11.3 + 1.0; // axe du portail et de la rosace (v = −1)
    const rs = [2.9, 2.4, 1.95, 1.55];
    const hp = 4.0;
    const zP = 28;
    // grand arc en plein cintre de 10,9 m, creusé de 0,9 m, rosace au fond
    const R = 5.45;
    const zN0 = 12.9;
    const zA = 19.75;
    const prN = 0.9;
    const niche: V2[] = [
      [sc - R, zN0],
      [sc - R, zA],
    ];
    for (let i = 1; i < 14; i++) {
      const t = Math.PI - (Math.PI * i) / 14;
      niche.push([sc + R * Math.cos(t), zA + R * Math.sin(t)]);
    }
    niche.push([sc + R, zA], [sc + R, zN0]);
    m.murProfil(
      a,
      b,
      [
        [0, BAS],
        [L, BAS],
        [L, zP],
        [0, zP],
      ],
      M.pierre,
      [contourArc(sc, rs[0]!, 0, hp), niche],
    );
    for (let j = 0; j + 1 < niche.length; j++) {
      const [s0, t0] = niche[j]!;
      const [s1, t1] = niche[j + 1]!;
      const l = Math.hypot(s1 - s0, t1 - t0) || 1;
      const ns = (t1 - t0) / l;
      const nz = -(s1 - s0) / l;
      m.face(P(s0, t0, 0), P(s1, t1, 0), P(s1, t1, prN), P(s0, t0, prN), M.pierre, [
        d[0] * ns,
        d[1] * ns,
        nz,
      ]);
    }
    m.face(
      P(sc - R, zN0, 0),
      P(sc - R, zN0, prN),
      P(sc + R, zN0, prN),
      P(sc + R, zN0, 0),
      M.pierre,
      [0, 0, 1],
    );
    m.murProfil(a, b, niche, M.pierre, [], -prN);
    m.decor(UF + prN, -1.0, n, 18.1 - 4.5, 9.0, 9.0, M.rosace, 0.06);
    // massifs derrière la façade et dessus
    m.prisme(rect(UF + 0.05, 4.5, UT, 11.3), BAS, zP, M.pierre, M.pierre);
    m.prisme(rect(UF + 0.05, CS, UT, -6.5), BAS, zP, M.pierre, M.pierre);
    m.dalle(rect(UF, -6.5, UN, 4.5), zP, M.pierre);
    // portail
    m.voussures(a, b, sc, rs, 2.4, hp, 0);
    m.dalle(rect(UF, -1.0 - rs[0]!, UF + 2.4, -1.0 + rs[0]!), 0.01, M.pierre);
    const zG = 11.9;
    m.gable(a, b, sc, rs[0]!, hp, 0, zG, 0.4, 0.5);
    // les rampants du gâble se croisent au-dessus de sa pointe
    const lg = Math.hypot(rs[0]! + 0.5, zG - hp);
    const ds = ((rs[0]! + 0.5) / lg) * 1.5;
    const dz = ((zG - hp) / lg) * 1.5;
    m.barre(P(sc, zG, -0.2), P(sc + ds, zG + dz, -0.2), 0.32, M.pierre);
    m.barre(P(sc, zG, -0.2), P(sc - ds, zG + dz, -0.2), 0.32, M.pierre);
    for (const k of [-1, 1]) {
      const c = P(sc + k * (rs[0]! + 1.6), 0, 0);
      m.decor(c[0], c[1], n, 0.4, 2.4, 2.8, M.arcature, 0.05);
    }
    m.boite(UF - 0.45, -1.0, 0.9, 7.6, BAS, 0, 0);
    m.boite(UF - 0.9, -1.0, 1.8, 7.6, BAS, -0.3, 0);
    // frise sous la rosace, cordon, petites fenêtres
    const fr = P(sc, 0, 0);
    m.decor(fr[0], fr[1], n, 11.95, 2 * R, 0.95, M.arcature, 0.04);
    m.cordon(a, b, zN0, 0.3, 0.35);
    for (const s of [3.6, 21.9])
      for (const z of [6.0, 13.6, 19.8]) {
        const c = P(s, 0, 0);
        m.decor(c[0], c[1], n, z, 0.8, 1.4, M.fenetre);
      }
    // parapet crénelé sur mâchicoulis entre les tourelles
    machicoulis([UF, 3.9], [UF, -4.9], zP - 0.4, 0.5);
    // tourelles d'angle : au nord, chapeau mouluré ; au sud, crénelée
    const tN = rect(UF, 3.9, UF + 6.0, 11.3);
    m.prisme(tN, zP, 35.0, M.pierre, M.pierre);
    m.prisme(rect(UF - 0.3, 3.6, UF + 6.3, 11.6), 35.0, 35.5, M.pierre, M.pierre);
    m.prisme(rect(UF + 0.5, 4.4, UF + 5.5, 10.8), 35.5, 36.4, M.pierre, M.pierre);
    const tS = rect(UF, CS, UF + 6.5, -4.9);
    m.prisme(tS, zP, 35.6, M.pierre, M.pierre);
    couronnement(tS, 35.0);
    surFace(tN, 3, null, 30.2, 0.8, 1.4, M.fenetre);
    surFace(tS, 3, null, 30.2, 0.8, 1.4, M.fenetre);
    surFace(tS, 0, null, 30.6, 0.8, 1.4, M.fenetre);
    for (const z of [8, 16, 23])
      surFace(rect(UF + 0.05, CS, UT, -6.5), 0, null, z, 0.8, 1.4, M.fenetre);
    // échauguette en encorbellement contre la tourelle sud
    {
      const [u, v, r] = [UF + 0.3, -4.4, 0.95];
      m.cylindre(u, v, r, 26.6, 31.2, 12);
      m.pyramide(u, v, 1.6, 26.6, 25.2, M.pierre);
      for (let i = 0; i < 5; i++) {
        const t = (i / 5) * Math.PI * 2 + 0.3;
        m.boite(
          u + Math.cos(t) * (r - 0.15),
          v + Math.sin(t) * (r - 0.15),
          0.3,
          0.55,
          31.2,
          32.1,
          t,
        );
      }
      m.decor(u - r, v, n, 28.5, 0.25, 1.1, M.meurtriere, 0.05);
    }
  }

  // tourelles rondes crénelées aux angles de la nef et du transept (photos sud et ouest)
  const tourelle = (u: number, v: number, r: number, z1: number) => {
    m.cylindre(u, v, r, BAS, z1, 16);
    const k = Math.round((r * 2 * Math.PI) / 0.8);
    for (let i = 0; i < k; i++) {
      const t = (i / k) * Math.PI * 2;
      m.boite(u + Math.cos(t) * (r + 0.2), v + Math.sin(t) * (r + 0.2), 0.45, 0.3, z1 - 0.9, z1, t);
    }
    m.cylindre(u, v, r + 0.4, z1, z1 + 1.0, 18);
    const km = Math.max(5, Math.round(k / 2.6));
    for (let i = 0; i < km; i++) {
      const t = (i / km) * Math.PI * 2;
      m.boite(
        u + Math.cos(t) * (r + 0.2),
        v + Math.sin(t) * (r + 0.2),
        0.45,
        0.85,
        z1 + 1.0,
        z1 + 2.1,
        t,
      );
    }
    for (const [t, z] of [
      [Math.PI, 14],
      [Math.PI * 0.5, 18],
      [-Math.PI * 0.5, 18],
      [Math.PI, 22],
    ] as const)
      m.decor(
        u + Math.cos(t) * r,
        v + Math.sin(t) * r,
        [Math.cos(t), Math.sin(t)],
        z,
        0.28,
        1.4,
        M.meurtriere,
        0.08,
      );
  };
  tourelle(-10.8, 9.2, 1.7, 27.5);
  tourelle(-10.8, -13.0, 1.65, 24.8);

  // ---------- nef (deux travées) : chapelles basses à fenêtres carrées et balustrade sur corbeaux,
  // vaisseau haut à grandes baies, pile centrale à pinacle (photo de la façade sud)
  m.prisme(rect(UN, NS, TR0, NN), BAS, HN, M.pierre, null);
  const chapS = rect(-23.1, TS, TR0, NS); // chapelles sud et bâtiment bas jusqu'au cloître, d'un seul tenant
  const chapN = rect(UT, NN, TR0, CN);
  const zCh = 11.5;
  m.prisme(chapS, -14, zCh, M.pierre, M.pierre);
  m.prisme(chapN, BAS, zCh, M.pierre, M.pierre);
  for (const [c, i] of [
    [chapS, 0],
    [chapN, 2],
  ] as [V2[], number][]) {
    const a = c[i]!;
    const b = c[(i + 1) % 4]!;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const d: V2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    const n: V2 = [d[1], -d[0]];
    const k = Math.round(L / 0.95);
    for (let j = 0; j < k; j++) {
      const s0 = ((j + 0.5) * L) / k;
      m.boite(
        a[0] + d[0] * s0 + n[0] * 0.2,
        a[1] + d[1] * s0 + n[1] * 0.2,
        0.3,
        0.4,
        zCh - 0.8,
        zCh - 0.2,
        ang(d),
      );
    }
    m.boite(
      (a[0] + b[0]) / 2 + n[0] * 0.15,
      (a[1] + b[1]) / 2 + n[1] * 0.15,
      L,
      0.6,
      zCh - 0.2,
      zCh,
      ang(d),
    );
    m.balustrade(
      [a[0] + n[0] * 0.3, a[1] + n[1] * 0.3],
      [b[0] + n[0] * 0.3, b[1] + n[1] * 0.3],
      zCh,
      1.0,
      0.2,
    );
    for (const u of [-19.0, -15.3, -11.6]) m.decor(u, a[1], n, 4.2, 1.1, 2.3, M.fenetre);
  }
  // annexe au nord de la nef
  const annexe = rect(UT, CN, -8.8, 16.9);
  m.prisme(annexe, BAS, 9.5, M.pierre, M.pierre);
  balustrades(annexe, 9.5, [2, 3]);
  surFace(annexe, 2, 3.5, 3.0, 1.4, 3.2, M.lancette);
  surFace(annexe, 2, 8.5, 3.0, 1.4, 3.2, M.lancette);
  for (const u of [-18.15, -12.45]) {
    m.decor(u, NS, [0, -1], 12.9, 3.4, 6.3, M.lancette);
    m.decor(u, NN, [0, 1], 12.9, 3.4, 6.3, M.lancette);
  }
  // pile centrale de chaque côté : pinacle élancé, fleurons, gargouille
  for (const [vh, s] of [
    [NS, -1],
    [NN, 1],
  ] as [number, number][]) {
    const u = -15.3;
    const v = vh + s * 0.45;
    m.boite(u, v, 1.0, 0.9, zCh, HN + 1.2);
    m.boite(u, v, 0.75, 0.75, HN + 1.2, HN + 2.6);
    m.pyramide(u, v, 0.95, HN + 2.6, HN + 6.4);
    for (const [p, q] of [
      [-0.42, -0.42],
      [0.42, -0.42],
      [0.42, 0.42],
      [-0.42, 0.42],
    ] as const)
      m.pyramide(u + p, v + q, 0.24, HN + 2.6, HN + 3.5);
    m.barre([u, v, HN - 0.7], [u, v + s * 1.6, HN - 0.4], 0.3, M.pierre);
  }
  m.cordon([UN, NS], [TR0, NS], HN - 0.5, 0.3, 0.4);
  m.cordon([TR0, NN], [UN, NN], HN - 0.5, 0.3, 0.4);
  m.balustrade([UN, NS + 0.12], [TR0, NS + 0.12], HN);
  m.balustrade([TR0, NN - 0.12], [UN, NN - 0.12], HN);
  toitU(UN, TR0 + 0.5, NS, NN, HN, HN + 2.8);

  // ---------- transept ----------
  const transept = rect(TR0, TS, TR1, TN);
  m.prisme(transept, BAS, HN, M.pierre, null);
  toitV(TS, TN, TR0, TR1, HN, HN + 3.0);
  m.balustrade([TR0 + 0.12, TS], [TR0 + 0.12, NS], HN);
  m.balustrade([TR0 + 0.12, NN], [TR0 + 0.12, TN], HN);
  m.balustrade([TR1 - 0.12, TS], [TR1 - 0.12, CHS], HN);
  m.balustrade([TR1 - 0.12, CHN], [TR1 - 0.12, TN], HN);
  m.cordon([TR0, TN], [TR0, TS], HN - 0.55, 0.3, 0.4);
  m.cordon([TR1, TS], [TR1, CHS], HN - 0.55, 0.3, 0.4);
  // bouts du transept : grandes baies, portail nord sous un gâble
  m.decor(-2.6, TS, [0, -1], 8.0, 4.0, 10.5, M.lancette);
  m.decor(-2.6, TN, [0, 1], 9.6, 3.8, 9.0, M.lancette);
  {
    const a: V2 = [TR1, TN];
    const b: V2 = [TR0, TN];
    const sc = TR1 + 2.6;
    m.murProfil(
      a,
      b,
      [
        [sc - 1.75, 0],
        [sc + 1.75, 0],
        [sc + 1.75, 3.8],
        [sc, 6.8],
        [sc - 1.75, 3.8],
      ],
      M.sombre,
      [],
      0.08,
    );
    m.decor(-2.6, TN, [0, 1], 0, 2.6, 3.7, M.porte, 0.14);
    m.gable(a, b, sc, 1.75, 3.8, 0, 8.4, 0.45, 0.6);
    for (let i = 0; i < 3; i++)
      m.boite(-2.6, TN + 0.5 + i * 0.4, 4.6, 0.4 + 0.8 * (2 - i), BAS, -0.3 * i, 0);
  }
  m.decor(TR0, -17.9, [-1, 0], 9.0, 1.8, 5.2, M.romane);
  m.decor(TR1, -16.6, [1, 0], 10.0, 1.8, 5.2, M.romane);
  m.decor(TR0, 14.2, [-1, 0], 11.0, 1.8, 5.2, M.romane);
  m.decor(TR1, 12.4, [1, 0], 13.0, 1.6, 4.8, M.romane);
  for (const [v0, n] of [
    [TS, [0, -1]],
    [TN, [0, 1]],
  ] as [number, V2][])
    for (const u of [TR0 + 0.75, TR1 - 0.75]) contrefort(u, v0, n, 1.3, 1.5, 9, 18);

  // ---------- chœur et abside à sept pans ----------
  const abside: V2[] = [];
  for (let k = 0; k <= NAB; k++) {
    const t = -Math.PI / 2 + (k * Math.PI) / NAB;
    abside.push([UAB + RAB * Math.cos(t), VAB + RAB * Math.sin(t)]);
  }
  const choeur: V2[] = [[TR1, CHS], ...abside, [TR1, CHN]];
  m.prisme(choeur, BAS, HC, M.pierre, null);
  // baies hautes (deux lancettes et oculus), appui, corniche, balustrades à deux niveaux
  for (const u of [8.2, 15.7]) m.decor(u, CHS, [0, -1], 7.2, 3.0, 14.0, M.lancette);
  for (let k = 0; k < NAB; k++) {
    surFace(choeur, k + 1, null, 7.2, 2.5, 14.0, M.lancette, 0.07);
    const a = abside[k]!;
    const b = abside[k + 1]!;
    const t = -Math.PI / 2 + ((k + 0.5) * Math.PI) / NAB;
    const n: V2 = [Math.cos(t), Math.sin(t)];
    const o = 0.55;
    m.cordon(a, b, 5.9, 0.6, 0.35);
    m.balustrade(
      [a[0] + n[0] * o, a[1] + n[1] * o],
      [b[0] + n[0] * o, b[1] + n[1] * o],
      6.25,
      0.85,
      0.18,
    );
  }
  m.cordon([TR1, CHS], [UAB, CHS], 5.9, 0.6, 0.35);
  m.balustrade([TR1, CHS - 0.55], [UAB, CHS - 0.55], 6.25, 0.85, 0.18);
  for (let i = 0; i + 1 < choeur.length; i++)
    m.cordon(choeur[i]!, choeur[i + 1]!, HC - 0.55, 0.3, 0.4);
  balustrades(choeur, HC, [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  for (let k = 1; k < NAB; k++) {
    const t = -Math.PI / 2 + (k * Math.PI) / NAB;
    contrefort(abside[k]![0], abside[k]![1], [Math.cos(t), Math.sin(t)], 1.15, 2.4, 10, HC - 1.5);
  }
  for (const u of [12.0, UAB]) contrefort(u, CHS, [0, -1], 1.15, 2.2, 10, HC - 1.5);
  // couverture : deux pans sur le chœur, sept pans sur l'abside
  toitU(TR1, UAB, CHS, CHN, HC, HC + 3.4);
  for (let k = 0; k < NAB; k++) {
    const a = abside[k]!;
    const b = abside[k + 1]!;
    m.tri([a[0], a[1], HC], [b[0], b[1], HC], [UAB, VAB, HC + 3.4], M.dalles);
  }

  // ---------- clocher roman (43 m, campanile de fer jusqu'à 52 m) : baies jumelles à abat-sons,
  // corniche, galerie d'arcatures, baie en plein cintre (photo de loin depuis l'ouest)
  {
    const [u0, v0, u1, v1] = CL;
    const tour = rect(u0, v0, u1, v1);
    const W = u1 - u0;
    const zH = 43.0;
    m.prisme(tour, BAS, zH, M.pierre, M.pierre);
    for (let i = 0; i < 4; i++) {
      const a = tour[i]!;
      const b = tour[(i + 1) % 4]!;
      for (const [z, sa, h] of [
        [12, 0.25, 0.35],
        [18.1, 0.25, 0.3],
        [25.2, 0.35, 0.4],
        [31.6, 0.35, 0.4],
        [32.7, 0.5, 0.45],
        [42.5, 0.45, 0.5],
      ] as const)
        m.cordon(a, b, z, sa, h);
      surFace(tour, i, null, 25.65, W - 0.4, 5.9, M.arcature, 0.05);
      for (const ds of [-2.4, 2.4]) surFace(tour, i, W / 2 + ds, 34.0, 2.4, 7.2, M.abatSon, 0.05);
      surFace(tour, i, W / 2, 33.3, 0.6, 8.4, M.pierre, 0.3);
      if (i !== 0) surFace(tour, i, null, 18.6, 1.5, 5.6, M.romane);
    }
    surFace(tour, 2, null, 13.0, 3.2, 3.2, M.horloge, 0.1);
    surFace(tour, 2, null, 12.7, 3.8, 3.8, M.sombre, 0.06);
    // corniche, parapet plein, tourelle d'escalier crénelée
    const corn = rect(u0 - 0.45, v0 - 0.45, u1 + 0.45, v1 + 0.45);
    m.prisme(corn, zH, zH + 0.4, M.pierre, M.pierre);
    for (let i = 0; i < 4; i++) {
      const a = corn[i]!;
      const b = corn[(i + 1) % 4]!;
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const d: V2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
      const nl: V2 = [-d[1], d[0]];
      m.boite(
        (a[0] + b[0]) / 2 + nl[0] * 0.22,
        (a[1] + b[1]) / 2 + nl[1] * 0.22,
        L,
        0.44,
        zH + 0.4,
        zH + 1.4,
        ang(d),
      );
    }
    const [tu, tv] = [u1 - 1.6, v0 + 1.6];
    m.boite(tu, tv, 2.6, 2.6, zH + 0.4, 46.0);
    for (const [p, q] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const)
      m.boite(tu + p * 1.0, tv + q * 1.0, 0.6, 0.6, 46.0, 46.8);
    m.decor(tu, tv - 1.3, [0, -1], 44.4, 0.5, 0.9, M.fenetre);
    // campanile de fer forgé
    const [cu, cv] = CLC;
    const zc = zH + 0.4;
    const r = 1.7;
    const coins: V2[] = [
      [cu - r, cv - r],
      [cu + r, cv - r],
      [cu + r, cv + r],
      [cu - r, cv + r],
    ];
    for (let i = 0; i < 4; i++) {
      const [a, b] = [coins[i]!, coins[(i + 1) % 4]!];
      m.barre([a[0], a[1], zc], [a[0], a[1], zc + 5.0], 0.16, M.fer);
      m.barre([a[0], a[1], zc + 5.0], [b[0], b[1], zc + 5.0], 0.12, M.fer);
      m.barre([a[0], a[1], zc + 1.4], [b[0], b[1], zc + 1.4], 0.1, M.fer);
      const mi: [number, number, number] = [
        cu + (a[0] - cu) * 0.55,
        cv + (a[1] - cv) * 0.55,
        zc + 6.5,
      ];
      m.barre([a[0], a[1], zc + 5.0], mi, 0.12, M.fer);
      m.barre(mi, [cu, cv, zc + 7.3], 0.12, M.fer);
    }
    m.barre([cu, cv, zc + 7.2], [cu, cv, zc + 8.9], 0.12, M.fer);
    m.barre([cu - 0.45, cv, zc + 8.3], [cu + 0.45, cv, zc + 8.3], 0.1, M.fer);
    m.cylindre(cu, cv, 0.75, zc + 2.4, zc + 3.6, 10, M.fer, M.fer);
    m.cylindre(cu, cv, 0.45, zc + 3.6, zc + 4.0, 10, M.fer, M.fer);
  }
  // corps bas entre le transept, le clocher et la sacristie
  const remplO = rect(TR1, CHN, CL[0], CL[3]);
  const remplE: V2[] = [
    [CL[2], CHN],
    [UAB, CHN],
    [22.48, 10.3],
    [22.44, 13.84],
    [19.05, CL[3]],
    [CL[2], CL[3]],
  ];
  m.prisme(remplO, BAS, 12, M.pierre, M.pierre);
  m.prisme(remplE, BAS, 12, M.pierre, M.pierre);
  balustrades(remplO, 12, [2]);
  balustrades(remplE, 12, [1, 2, 3, 4]);
  surFace(remplE, 2, null, 4, 1.4, 4, M.lancette);

  // ---------- sacristie (11 m, terrasse à balustrade) ----------
  {
    const sac: V2[] = [
      [17.58, 18.45],
      [20.17, 17.27],
      [22.97, 15.62],
      [24.71, 13.13],
      [26.78, 9.1],
      [29.44, 4.67],
      [32.96, 7.34],
      [33.38, 8.25],
      [32.68, 18.88],
      [32.24, 19.49],
      [21.16, 18.39],
    ];
    m.prisme(sac, BAS, 10.2, M.pierre, M.pierre);
    balustrades(sac, 10.2, null, 0.15);
    for (let i = 0; i < sac.length; i++)
      m.cordon(sac[i]!, sac[(i + 1) % sac.length]!, 9.7, 0.25, 0.35);
    surFace(sac, 7, 3.0, 3.2, 1.5, 4.2, M.lancette);
    surFace(sac, 7, 7.5, 3.2, 1.5, 4.2, M.lancette);
    surFace(sac, 9, 3.5, 3.2, 1.5, 4.2, M.lancette);
    surFace(sac, 9, 7.5, 3.2, 1.5, 4.2, M.lancette);
    surFace(sac, 5, null, 3.2, 1.2, 3.0, M.lancette);
  }

  // ---------- cloître : quatre galeries d'arcades autour du préau, 5 m plus bas ----------
  {
    const zc = -5;
    const [cu0, cv0, cu1, cv1] = [-29.5, -53.2, 6.5, -21.6];
    const [pu0, pv0, pu1, pv1] = [-24.9, -48.6, 1.9, -26.2];
    const zt = 3.0;
    m.prisme(rect(cu0, cv0, cu1, cv1), -14, zt, M.pierre, null);
    for (const r of [
      rect(cu0, cv0, cu1, pv0),
      rect(cu0, pv1, cu1, cv1),
      rect(cu0, pv0, pu0, pv1),
      rect(pu1, pv0, cu1, pv1),
    ])
      m.dalle(r, zt, M.pierre);
    // murs du préau (tournés vers le préau), arcades, contreforts
    const preau: V2[] = [
      [pu0, pv1],
      [pu1, pv1],
      [pu1, pv0],
      [pu0, pv0],
    ];
    for (let i = 0; i < 4; i++) {
      const a = preau[i]!;
      const b = preau[(i + 1) % 4]!;
      m.mur(a, b, zc - 0.4, zt);
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const d: V2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
      const n: V2 = [d[1], -d[0]];
      const k = Math.round(L / 3.8);
      const p = L / k;
      for (let j = 0; j < k; j++) {
        const s = (j + 0.5) * p;
        m.decor(a[0] + d[0] * s, a[1] + d[1] * s, n, zc - 0.4, p - 0.8, 6.0, M.arcade, 0.05);
      }
      for (let j = 1; j < k; j++) {
        const s = j * p;
        contrefort(
          a[0] + d[0] * s,
          a[1] + d[1] * s,
          n,
          0.75,
          0.85,
          zc + 3.2,
          zt - 0.6,
          false,
          false,
          zc - 0.4,
        );
      }
      m.cordon(a, b, zt - 0.45, 0.25, 0.35);
    }
    balustrades(
      [
        [pu0, pv0],
        [pu1, pv0],
        [pu1, pv1],
        [pu0, pv1],
      ],
      zt,
      null,
      -0.15,
    );
    m.dalle(rect(pu0, pv0, pu1, pv1), zc - 0.4, M.cour);
    m.cylindre((pu0 + pu1) / 2, (pv0 + pv1) / 2, 0.9, zc - 0.4, zc + 0.5, 12);
    for (const u of [-27.5, -22, -16.5, -11, -5.5, 0, 4.5])
      contrefort(u, cv0, [0, -1], 0.8, 0.9, -2, 1.6, false, false, -14);
    for (const v of [-49, -43.5, -38, -32.5, -27])
      contrefort(cu0, v, [-1, 0], 0.8, 0.9, -2, 1.6, false, false, -14);
    m.balustrade([cu0 + 0.15, cv0 + 0.15], [cu1 - 0.15, cv0 + 0.15], zt, 0.9);
    m.balustrade([cu0 + 0.15, cv0 + 0.15], [cu0 + 0.15, cv1 - 0.15], zt, 0.9);
    for (const u of [-24.5, -13.5, -2.5]) m.decor(u, cv0, [0, -1], -3.0, 0.9, 2.2, M.fenetre);
    // coin nord-ouest, contre la tour sud-ouest
    m.prisme(rect(cu0, cv1, -23.1, CS), -14, zt, M.pierre, M.pierre);
  }

  const geo = m.geometrie();
  const { mat, uniforms } = materiauMonument(lampes, traces, z0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return {
    mesh,
    uniforms,
    /** sommet du clocher, pour le nom */
    sommet: m.versDonnees(CLC[0], CLC[1], 50),
  };
}
