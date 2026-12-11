// Les quatre objets incongrus de la bible (piano, baignoire, taureau, poisson volant), modélisés en
// volume. Unités : des mètres à taille réelle, posés sur z = 0, tournés vers +x. geants.ts les
// agrandit à la taille d'un immeuble.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Objet } from '../balades';
import { hasard } from '../donnees';

type P3 = [number, number, number];

/** Une pièce : sa forme, sa couleur, son brillant (0 mat, 1 laqué) et sa part mobile (nageoires). */
function piece(g: THREE.BufferGeometry, couleur: string, brillant = 0.2, mobile = 0) {
  const s = g.index ? g : g.setIndex([...Array(g.attributes.position!.count).keys()]);
  if (!s.attributes.normal) s.computeVertexNormals();
  for (const nom of Object.keys(s.attributes))
    if (nom !== 'position' && nom !== 'normal') s.deleteAttribute(nom);
  const n = s.attributes.position!.count;
  const c = new THREE.Color(couleur);
  const coul = new Float32Array(3 * n);
  const mat = new Float32Array(2 * n);
  for (let i = 0; i < n; i++) {
    coul.set([c.r, c.g, c.b], 3 * i);
    mat.set([brillant, mobile], 2 * i);
  }
  s.setAttribute('aCoul', new THREE.BufferAttribute(coul, 3));
  s.setAttribute('aMat', new THREE.BufferAttribute(mat, 2));
  return s;
}

/**
 * Une forme organique : des anneaux elliptiques le long d'une courbe, reliés en peau lisse.
 * Chaque anneau : centre, demi-largeur (travers), demi-hauteur. Les deux bouts sont fermés.
 */
function peau(anneaux: [P3, number, number][], cotes = 16, finesse = 5): THREE.BufferGeometry {
  const axe = new THREE.CatmullRomCurve3(
    anneaux.map(([c]) => new THREE.Vector3(...c)),
    false,
    'centripetal',
  );
  const n = (anneaux.length - 1) * finesse;
  const pos: number[] = [];
  const index: number[] = [];
  const rayon = (t: number, k: 1 | 2) => {
    // même interpolation lisse que l'axe, entre quatre anneaux voisins
    const u = t * (anneaux.length - 1);
    const i = Math.min(anneaux.length - 2, Math.floor(u));
    const f = u - i;
    const v = (j: number) => anneaux[Math.min(anneaux.length - 1, Math.max(0, j))]![k];
    const [a, b, c, d] = [v(i - 1), v(i), v(i + 1), v(i + 2)];
    const lisse =
      b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
    return Math.max(0.0005, lisse);
  };
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = t * (anneaux.length - 1);
    const k = Math.min(anneaux.length - 2, Math.floor(u));
    const c = axe.getPoint((k + (u - k)) / (anneaux.length - 1));
    const d = axe.getTangent(t);
    const travers = new THREE.Vector3(-d.y, d.x, 0);
    if (travers.lengthSq() < 1e-4) travers.set(0, 1, 0);
    travers.normalize();
    const haut = new THREE.Vector3().crossVectors(d, travers).normalize();
    const [rl, rh] = [rayon(t, 1), rayon(t, 2)];
    for (let j = 0; j < cotes; j++) {
      const a = (j / cotes) * Math.PI * 2;
      const p = c
        .clone()
        .addScaledVector(travers, Math.cos(a) * rl)
        .addScaledVector(haut, Math.sin(a) * rh);
      pos.push(p.x, p.y, p.z);
      if (i < n) {
        const [p0, p1] = [i * cotes + j, i * cotes + ((j + 1) % cotes)];
        index.push(p0, p1, p0 + cotes, p1, p1 + cotes, p0 + cotes);
      }
    }
  }
  for (const [i, sens] of [
    [0, 1],
    [n, -1],
  ] as const) {
    const c = axe.getPoint(i / n);
    const m = pos.length / 3;
    pos.push(c.x, c.y, c.z);
    for (let j = 0; j < cotes; j++) {
      const [a, b] = [i * cotes + j, i * cotes + ((j + 1) % cotes)];
      if (sens > 0) index.push(m, b, a);
      else index.push(m, a, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Une plaque découpée, avec ses bords arrondis, à plat (épaisseur vers le haut). */
function plaque(contour: THREE.Shape, epaisseur: number, biseau = 0.01, trous: THREE.Path[] = []) {
  contour.holes = trous;
  return new THREE.ExtrudeGeometry(contour, {
    depth: epaisseur - 2 * biseau,
    bevelEnabled: biseau > 0,
    bevelThickness: biseau,
    bevelSize: biseau,
    bevelSegments: 2,
    curveSegments: 18,
  }).translate(0, 0, biseau);
}
const tourner = (profil: [number, number][], n = 18) =>
  new THREE.LatheGeometry(
    profil.map(([r, z]) => new THREE.Vector2(r, z)),
    n,
  ).rotateX(Math.PI / 2);
const boite = (x: number, y: number, z: number, r = 0.01) => new RoundedBoxGeometry(x, y, z, 2, r);
const assembler = (l: THREE.BufferGeometry[]) => {
  const g = mergeGeometries(l.map((x) => (x.index ? x.toNonIndexed() : x)));
  g.computeBoundingSphere();
  return g;
};

// ---------- piano à queue : le clavier regarde +x, la queue part vers −x ----------
function contourPiano(marge = 0) {
  const m = marge;
  const s = new THREE.Shape();
  // côté des graves droit (y négatif), côté des aigus en courbe
  s.moveTo(0.02 - m, -0.75 + m);
  s.lineTo(0.02 - m, 0.75 - m);
  s.lineTo(-0.45, 0.75 - m);
  s.bezierCurveTo(-1.05, 0.74 - m, -1.0, 0.12 - m, -1.5, 0.08 - m);
  s.bezierCurveTo(-1.95, 0.06 - m, -2.2 + m, -0.1, -2.2 + m, -0.38);
  s.bezierCurveTo(-2.2 + m, -0.62, -2.06 + m, -0.75 + m, -1.82, -0.75 + m);
  s.lineTo(0.02 - m, -0.75 + m);
  return s;
}
function piano() {
  const LAQUE = '#14121A';
  const OR = '#D9A441';
  const l: THREE.BufferGeometry[] = [];
  // la caisse : une ceinture creuse, la table d'harmonie et le cadre doré dedans
  l.push(
    piece(
      plaque(contourPiano(), 0.31, 0.012, [contourPiano(0.05)]).translate(0, 0, 0.66),
      LAQUE,
      1,
    ),
  );
  l.push(piece(plaque(contourPiano(0.03), 0.05, 0).translate(0, 0, 0.66), LAQUE, 0.8));
  l.push(piece(plaque(contourPiano(0.05), 0.02, 0).translate(0, 0, 0.83), '#B9793A', 0.4));
  l.push(
    piece(plaque(contourPiano(0.07), 0.02, 0.006, [trouCadre()]).translate(0, 0, 0.87), OR, 0.8),
  );
  const r = hasard(5);
  for (let i = 0; i < 4; i++)
    l.push(
      piece(
        boite(1.15 - 0.22 * i, 0.028, 0.03, 0.008)
          .rotateZ(0.07)
          .translate(-0.95 + 0.1 * i, -0.55 + 0.27 * i, 0.895),
        OR,
        0.8,
      ),
    );
  for (let i = 0; i < 44; i++) {
    const y = -0.66 + (i / 43) * 1.3;
    const long = THREE.MathUtils.lerp(1.72, 0.32, (i / 43) ** 0.72);
    l.push(
      piece(
        new THREE.CylinderGeometry(0.0028, 0.0028, long, 4)
          .rotateZ(Math.PI / 2 + 0.05)
          .translate(-0.3 - long / 2, y, 0.905),
        i < 14 ? '#C98A4A' : '#E6E4DE',
        0.9,
      ),
    );
  }
  // les marteaux et le sommier
  l.push(piece(boite(0.16, 1.36, 0.05).translate(-0.2, 0, 0.9), LAQUE, 0.9));
  for (let i = 0; i < 44; i++)
    l.push(
      piece(
        new THREE.CylinderGeometry(0.007, 0.007, 0.05, 5)
          .rotateX(Math.PI / 2)
          .translate(-0.2 + 0.05 * (r() - 0.5), -0.64 + (i / 43) * 1.28, 0.94),
        '#E6E4DE',
        0.9,
      ),
    );
  // le clavier
  l.push(piece(boite(0.34, 1.5, 0.1, 0.02).translate(0.16, 0, 0.71), LAQUE, 1));
  for (const s of [-1, 1])
    l.push(piece(boite(0.34, 0.11, 0.17, 0.03).translate(0.16, s * 0.695, 0.82), LAQUE, 1));
  l.push(piece(boite(0.03, 1.28, 0.16, 0.01).rotateY(-0.16).translate(0.0, 0, 0.86), LAQUE, 1));
  l.push(piece(boite(0.012, 1.24, 0.02, 0.004).translate(0.016, 0, 0.79), '#A11F2C', 0.1));
  const blanches = 29;
  const pas = 1.26 / blanches;
  for (let i = 0; i < blanches; i++) {
    const y = -0.63 + pas * (i + 0.5);
    l.push(piece(boite(0.27, pas * 0.92, 0.035, 0.005).translate(0.175, y, 0.785), '#FBF7EC', 0.7));
    if (i < blanches - 1 && ![2, 6].includes(i % 7))
      l.push(
        piece(
          boite(0.17, pas * 0.55, 0.035, 0.006).translate(0.125, y + pas / 2, 0.815),
          LAQUE,
          0.8,
        ),
      );
  }
  // le couvercle ouvert, sa béquille, le pupitre et sa partition
  const ouvert = plaque(contourPiano(-0.02), 0.03, 0.008)
    .translate(0, 0.77, 0)
    .rotateX(0.72)
    .translate(0, -0.77, 0.985);
  l.push(piece(ouvert, LAQUE, 1));
  l.push(
    piece(
      new THREE.CylinderGeometry(0.013, 0.013, 1.0, 8)
        .rotateX(Math.PI / 2)
        .rotateX(-0.12)
        .translate(-0.62, 0.63, 1.46),
      OR,
      0.8,
    ),
  );
  l.push(piece(boite(0.02, 0.8, 0.3, 0.01).rotateY(-0.32).translate(-0.12, 0, 1.08), LAQUE, 1));
  for (const s of [-1, 1])
    l.push(
      piece(
        boite(0.008, 0.26, 0.3, 0.003)
          .rotateY(-0.32)
          .rotateZ(s * 0.05)
          .translate(-0.1, s * 0.135, 1.1),
        '#FFFDF4',
        0.05,
      ),
    );
  for (const s of [-1, 1])
    for (let i = 0; i < 6; i++)
      l.push(
        piece(
          boite(0.004, 0.2, 0.008, 0.001)
            .rotateY(-0.32)
            .translate(-0.093 - (i - 2.5) * 0.013, s * 0.135, 1.1 + (i - 2.5) * 0.04),
          '#5C5A66',
          0,
        ),
      );
  // trois pieds tournés, des roulettes, la lyre des pédales
  const pied: [number, number][] = [
    [0, 0.06],
    [0.035, 0.06],
    [0.045, 0.1],
    [0.03, 0.14],
    [0.05, 0.3],
    [0.075, 0.5],
    [0.05, 0.53],
    [0.085, 0.56],
    [0.085, 0.66],
    [0, 0.66],
  ];
  for (const [x, y] of [
    [-0.18, -0.6],
    [-0.18, 0.6],
    [-1.85, -0.4],
  ] as const) {
    l.push(piece(tourner(pied).translate(x, y, 0), LAQUE, 1));
    l.push(
      piece(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 12).translate(x, y, 0.035), OR, 0.8),
    );
  }
  for (const s of [-1, 1])
    l.push(
      piece(
        boite(0.03, 0.03, 0.5, 0.01)
          .rotateX(s * 0.08)
          .translate(-0.28, s * 0.07, 0.4),
        LAQUE,
        1,
      ),
    );
  l.push(piece(boite(0.1, 0.3, 0.05, 0.015).translate(-0.28, 0, 0.14), LAQUE, 1));
  for (const y of [-0.08, 0, 0.08])
    l.push(piece(boite(0.16, 0.035, 0.012, 0.005).translate(-0.17, y, 0.12), OR, 0.9));
  return assembler(l);
}
function trouCadre() {
  const t = new THREE.Path();
  t.moveTo(-0.42, 0.55);
  t.bezierCurveTo(-0.9, 0.5, -0.9, 0.02, -1.42, -0.06);
  t.bezierCurveTo(-1.8, -0.1, -2.0, -0.25, -1.98, -0.42);
  t.bezierCurveTo(-1.96, -0.58, -1.85, -0.62, -1.7, -0.62);
  t.lineTo(-0.42, -0.62);
  t.lineTo(-0.42, 0.55);
  return t;
}

// ---------- baignoire à pattes de lion, son bain moussant et son canard ----------
function baignoire() {
  const l: THREE.BufferGeometry[] = [];
  const EMAIL = '#F7F4EC';
  const LAITON = '#D9A441';
  // coupe de la cuve : un ovale qui grandit vers le haut, plus relevé côté dossier (−x)
  const cuve = (marge: number, dehors: boolean) => {
    const niveaux = 14;
    const N = 40;
    const pos: number[] = [];
    const index: number[] = [];
    for (let i = 0; i <= niveaux; i++) {
      const t = i / niveaux;
      const e = Math.sqrt(Math.sin((t * Math.PI) / 2));
      for (let j = 0; j < N; j++) {
        const a = (j / N) * Math.PI * 2;
        const [ca, sa] = [Math.cos(a), Math.sin(a)];
        const ovale = (v: number) => Math.sign(v) * Math.abs(v) ** 0.8;
        const x = ovale(ca) * (0.36 + 0.46 * e - marge);
        const y = ovale(sa) * (0.2 + 0.19 * e - marge);
        const releve = 0.14 * Math.max(0, -ca) ** 2 * t * t;
        pos.push(x, y, 0.17 + marge + t * (0.45 - marge) + releve);
        if (i < niveaux) {
          const [p, q] = [i * N + j, i * N + ((j + 1) % N)];
          if (dehors) index.push(p, q, p + N, q, q + N, p + N);
          else index.push(p, p + N, q, q, p + N, q + N);
        }
      }
    }
    const c = pos.length / 3;
    pos.push(0, 0, 0.17 + marge);
    for (let j = 0; j < N; j++) index.push(...(dehors ? [c, (j + 1) % N, j] : [c, j, (j + 1) % N]));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  };
  l.push(piece(cuve(0, true), '#2E8C93', 0.9));
  l.push(piece(cuve(0.03, false), EMAIL, 0.9));
  // le rebord roulé
  const bord: THREE.Vector3[] = [];
  for (let j = 0; j < 48; j++) {
    const a = (j / 48) * Math.PI * 2;
    const ovale = (v: number) => Math.sign(v) * Math.abs(v) ** 0.8;
    const ca = Math.cos(a);
    bord.push(
      new THREE.Vector3(
        ovale(ca) * 0.81,
        ovale(Math.sin(a)) * 0.38,
        0.625 + 0.14 * Math.max(0, -ca) ** 2,
      ),
    );
  }
  l.push(
    piece(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bord, true), 96, 0.034, 10, true),
      EMAIL,
      0.95,
    ),
  );
  // quatre pattes de lion
  for (const sx of [-1, 1])
    for (const sy of [-1, 1]) {
      const [x, y] = [sx * 0.46, sy * 0.24];
      l.push(
        piece(
          peau(
            [
              [[x * 0.9, y * 0.75, 0.3], 0.05, 0.03],
              [[x * 1.02, y * 1.02, 0.2], 0.06, 0.045],
              [[x * 1.08, y * 1.15, 0.1], 0.03, 0.03],
              [[x * 1.12, y * 1.25, 0.05], 0.035, 0.035],
            ],
            10,
          ),
          LAITON,
          0.85,
        ),
      );
      l.push(
        piece(
          new THREE.SphereGeometry(0.045, 12, 8)
            .scale(1.25, 1.1, 0.8)
            .translate(x * 1.16, y * 1.32, 0.034),
          LAITON,
          0.85,
        ),
      );
      for (const k of [-1, 0, 1])
        l.push(
          piece(
            new THREE.SphereGeometry(0.017, 8, 6).translate(
              x * 1.16 + sx * 0.045,
              y * 1.32 + k * 0.026,
              0.02,
            ),
            LAITON,
            0.85,
          ),
        );
    }
  // la robinetterie, côté +x
  const col = new THREE.CatmullRomCurve3(
    (
      [
        [0.72, 0, 0.6],
        [0.73, 0, 0.86],
        [0.66, 0, 0.98],
        [0.54, 0, 0.95],
        [0.5, 0, 0.84],
      ] as P3[]
    ).map((p) => new THREE.Vector3(...p)),
  );
  l.push(piece(new THREE.TubeGeometry(col, 28, 0.022, 10), LAITON, 0.9));
  l.push(
    piece(new THREE.CylinderGeometry(0.03, 0.03, 0.34, 10).translate(0.73, 0, 0.7), LAITON, 0.9),
  );
  for (const s of [-1, 1]) {
    l.push(
      piece(
        new THREE.CylinderGeometry(0.008, 0.008, 0.1, 6).translate(0.73, s * 0.17, 0.74),
        LAITON,
        0.9,
      ),
    );
    l.push(
      piece(
        new THREE.CylinderGeometry(0.008, 0.008, 0.1, 6)
          .rotateX(Math.PI / 2)
          .translate(0.73, s * 0.19, 0.74),
        LAITON,
        0.9,
      ),
    );
    l.push(
      piece(
        new THREE.SphereGeometry(0.022, 10, 8).translate(0.73, s * 0.17, 0.74),
        s > 0 ? '#E4572E' : '#4D96FF',
        0.7,
      ),
    );
  }
  // l'eau, la mousse qui déborde, le canard
  l.push(
    piece(
      new THREE.CircleGeometry(1, 40).scale(0.76, 0.34, 1).translate(0, 0, 0.56),
      '#6FC3D6',
      0.9,
    ),
  );
  const r = hasard(19);
  for (let i = 0; i < 90; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r());
    const t = 0.035 + 0.06 * r() * r();
    const [x, y] = [-0.22 + Math.cos(a) * 0.5 * d, Math.sin(a) * 0.31 * d];
    l.push(
      piece(
        new THREE.SphereGeometry(t, 10, 7).translate(x, y, 0.575 + 0.09 * (1 - d) + t * 0.3),
        i % 7 === 0 ? '#E3D8F7' : '#FFFFFF',
        0.45,
      ),
    );
  }
  for (let i = 0; i < 16; i++) {
    const t = 0.03 + 0.035 * r();
    l.push(
      piece(
        new THREE.SphereGeometry(t, 10, 7).translate(
          -0.5 + 0.5 * r(),
          -0.4 - 0.03 * r(),
          0.64 - 0.28 * r() * r(),
        ),
        '#FFFFFF',
        0.45,
      ),
    );
  }
  const J = '#FFD23F';
  l.push(
    piece(
      peau(
        [
          [[0.17, 0.02, 0.66], 0.005, 0.005],
          [[0.2, 0.02, 0.63], 0.05, 0.035],
          [[0.29, 0.02, 0.61], 0.085, 0.06],
          [[0.37, 0.02, 0.62], 0.06, 0.055],
          [[0.41, 0.02, 0.63], 0.01, 0.01],
        ],
        14,
      ),
      J,
      0.5,
    ),
  );
  l.push(piece(new THREE.SphereGeometry(0.055, 16, 12).translate(0.36, 0.02, 0.71), J, 0.5));
  l.push(
    piece(
      new THREE.SphereGeometry(0.026, 10, 8).scale(1.3, 1, 0.5).translate(0.418, 0.02, 0.7),
      '#F2762E',
      0.4,
    ),
  );
  for (const s of [-1, 1])
    l.push(
      piece(
        new THREE.SphereGeometry(0.009, 8, 6).translate(0.398, 0.02 + s * 0.03, 0.728),
        '#1B1630',
        0.9,
      ),
    );
  return assembler(l);
}

// ---------- taureau camarguais, tête basse, prêt à partir ----------
function taureau() {
  const l: THREE.BufferGeometry[] = [];
  const ROBE = '#2A1D1C';
  const CORNE = '#E9DDC3';
  // le corps : croupe, ventre, bosse du garrot, encolure
  l.push(
    piece(
      peau(
        [
          [[-1.02, 0, 1.02], 0.05, 0.08],
          [[-0.95, 0, 1.02], 0.21, 0.25],
          [[-0.7, 0, 1.02], 0.3, 0.34],
          [[-0.3, 0, 0.96], 0.31, 0.33],
          [[0.1, 0, 0.98], 0.33, 0.37],
          [[0.42, 0, 1.06], 0.33, 0.43],
          [[0.68, 0, 1.12], 0.27, 0.39],
          [[0.92, 0, 1.08], 0.21, 0.29],
          [[1.1, 0, 1.0], 0.16, 0.21],
        ],
        22,
      ),
      ROBE,
      0.45,
    ),
  );
  // la tête, plus large au front, et le mufle
  l.push(
    piece(
      peau(
        [
          [[1.0, 0, 1.12], 0.08, 0.1],
          [[1.1, 0, 1.1], 0.16, 0.17],
          [[1.24, 0, 1.0], 0.15, 0.16],
          [[1.4, 0, 0.84], 0.1, 0.115],
          [[1.5, 0, 0.74], 0.1, 0.095],
          [[1.55, 0, 0.69], 0.05, 0.05],
        ],
        18,
      ),
      ROBE,
      0.45,
    ),
  );
  l.push(
    piece(
      new THREE.SphereGeometry(0.095, 16, 12).scale(0.65, 1, 0.8).translate(1.515, 0, 0.72),
      '#4A3735',
      0.6,
    ),
  );
  for (const s of [-1, 1]) {
    l.push(
      piece(
        new THREE.SphereGeometry(0.02, 8, 6).scale(0.6, 1, 1).translate(1.575, s * 0.042, 0.74),
        '#120C10',
        0.3,
      ),
    );
    // les cornes en lyre, pointes sombres
    const c = new THREE.CatmullRomCurve3(
      (
        [
          [1.12, 0.1, 1.2],
          [1.14, 0.25, 1.24],
          [1.2, 0.35, 1.36],
          [1.23, 0.33, 1.54],
          [1.2, 0.27, 1.68],
        ] as P3[]
      ).map(([x, y, z]) => new THREE.Vector3(x, s * y, z)),
    );
    const pts = [0, 0.25, 0.5, 0.75, 1].map((t) => c.getPoint(t).toArray() as P3);
    l.push(
      piece(
        peau(
          [
            [pts[0]!, 0.052, 0.052],
            [pts[1]!, 0.05, 0.05],
            [pts[2]!, 0.042, 0.042],
            [pts[3]!, 0.027, 0.027],
            [pts[4]!, 0.004, 0.004],
          ],
          12,
        ),
        CORNE,
        0.7,
      ),
    );
    l.push(
      piece(
        peau(
          [
            [c.getPoint(0.86).toArray() as P3, 0.021, 0.021],
            [c.getPoint(0.94).toArray() as P3, 0.0135, 0.0135],
            [c.getPoint(1.0).toArray() as P3, 0.004, 0.004],
          ],
          10,
        ),
        '#3A2A22',
        0.7,
      ),
    );
    // l'oreille, l'œil
    l.push(
      piece(
        peau(
          [
            [[1.07, s * 0.14, 1.14], 0.02, 0.02],
            [[1.04, s * 0.24, 1.14], 0.028, 0.06],
            [[1.0, s * 0.35, 1.1], 0.004, 0.008],
          ],
          10,
        ),
        ROBE,
        0.3,
      ),
    );
    l.push(
      piece(new THREE.SphereGeometry(0.026, 10, 8).translate(1.27, s * 0.135, 1.04), '#120C10', 1),
    );
    // les pattes : avant et arrière, avec l'épaule, la cuisse et le jarret
    const avance = s > 0 ? 0.14 : -0.04;
    l.push(
      piece(
        peau(
          [
            [[0.5, s * 0.17, 1.0], 0.11, 0.17],
            [[0.52 + avance * 0.3, s * 0.2, 0.72], 0.1, 0.13],
            [[0.55 + avance * 0.8, s * 0.19, 0.44], 0.06, 0.068],
            [[0.54 + avance, s * 0.185, 0.36], 0.062, 0.068],
            [[0.54 + avance, s * 0.18, 0.18], 0.042, 0.046],
            [[0.55 + avance, s * 0.18, 0.08], 0.055, 0.06],
          ],
          14,
        ),
        ROBE,
        0.45,
      ),
    );
    l.push(
      piece(
        tourner(
          [
            [0, 0],
            [0.072, 0],
            [0.056, 0.09],
            [0, 0.09],
          ],
          12,
        )
          .scale(1.2, 1, 1)
          .translate(0.57 + avance, s * 0.18, 0),
        '#120C10',
        0.6,
      ),
    );
    const recul = s > 0 ? -0.1 : 0.06;
    l.push(
      piece(
        peau(
          [
            [[-0.7, s * 0.15, 1.05], 0.14, 0.24],
            [[-0.68, s * 0.2, 0.78], 0.13, 0.19],
            [[-0.76 + recul * 0.6, s * 0.19, 0.5], 0.062, 0.085],
            [[-0.8 + recul, s * 0.185, 0.42], 0.06, 0.07],
            [[-0.73 + recul, s * 0.18, 0.2], 0.042, 0.048],
            [[-0.7 + recul, s * 0.18, 0.08], 0.055, 0.06],
          ],
          14,
        ),
        ROBE,
        0.45,
      ),
    );
    l.push(
      piece(
        tourner(
          [
            [0, 0],
            [0.072, 0],
            [0.056, 0.09],
            [0, 0.09],
          ],
          12,
        )
          .scale(1.2, 1, 1)
          .translate(-0.68 + recul, s * 0.18, 0),
        '#120C10',
        0.6,
      ),
    );
  }
  // la queue et son toupet
  l.push(
    piece(
      peau(
        [
          [[-1.0, 0, 1.16], 0.035, 0.035],
          [[-1.12, 0.02, 1.06], 0.026, 0.026],
          [[-1.14, 0.06, 0.72], 0.018, 0.018],
          [[-1.1, 0.12, 0.44], 0.016, 0.016],
        ],
        8,
      ),
      ROBE,
      0.4,
    ),
  );
  l.push(
    piece(
      peau(
        [
          [[-1.1, 0.12, 0.46], 0.016, 0.016],
          [[-1.09, 0.13, 0.36], 0.042, 0.042],
          [[-1.06, 0.15, 0.2], 0.004, 0.004],
        ],
        8,
      ),
      '#120C10',
      0.2,
    ),
  );
  // la cocarde de la course camarguaise : un ruban rouge entre les cornes
  l.push(
    piece(
      new THREE.SphereGeometry(0.045, 12, 8).scale(1, 1, 0.8).translate(1.13, 0, 1.28),
      '#E4322B',
      0.3,
    ),
  );
  for (const s of [-1, 1])
    l.push(
      piece(
        peau(
          [
            [[1.13, 0, 1.28], 0.012, 0.02],
            [[1.12, s * 0.07, 1.31], 0.01, 0.045],
            [[1.11, s * 0.13, 1.27], 0.006, 0.03],
          ],
          8,
        ),
        '#E4322B',
        0.3,
      ),
    );
  return assembler(l);
}

// ---------- poisson volant : ses grandes nageoires battent (aMat.y) ----------
function poisson() {
  const l: THREE.BufferGeometry[] = [];
  const corps = peau(
    [
      [[1.02, 0, 0.0], 0.01, 0.02],
      [[0.94, 0, 0.01], 0.075, 0.09],
      [[0.72, 0, 0.03], 0.15, 0.19],
      [[0.35, 0, 0.04], 0.18, 0.24],
      [[-0.1, 0, 0.03], 0.15, 0.21],
      [[-0.5, 0, 0.02], 0.085, 0.13],
      [[-0.78, 0, 0.02], 0.04, 0.07],
      [[-0.9, 0, 0.02], 0.02, 0.07],
    ],
    28,
    8,
  );
  piece(corps, '#2B7FB8', 0.9);
  // dos bleu, flancs turquoise à écailles, ventre argenté
  const [p, c] = [corps.attributes.position!, corps.attributes.aCoul!];
  const teintes = ['#1F5FA8', '#2FA6B8', '#F4EBD8', '#F7B4C8'].map((x) => new THREE.Color(x));
  const t = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const h = THREE.MathUtils.clamp((p.getZ(i) - 0.03) / 0.22, -1, 1);
    if (h > 0) t.lerpColors(teintes[1]!, teintes[0]!, THREE.MathUtils.smoothstep(h, 0.1, 0.8));
    else t.lerpColors(teintes[1]!, teintes[2]!, THREE.MathUtils.smoothstep(-h, 0.05, 0.6));
    c.setXYZ(i, t.r, t.g, t.b);
  }
  l.push(corps);
  // une nageoire : un éventail de rayons, mince, plissé entre deux rayons
  const eventail = (
    base: P3,
    rayons: P3[],
    epais: number,
    couleur: string,
    bout: string,
    mobile: number,
  ) => {
    const pos: number[] = [];
    const coul: number[] = [];
    const index: number[] = [];
    const n = 5;
    const [ca, cb] = [new THREE.Color(couleur), new THREE.Color(bout)];
    rayons.forEach((r, i) => {
      for (let k = 0; k <= n; k++) {
        const u = k / n;
        const creux = i % 2 ? epais * u : -epais * u;
        pos.push(base[0] + r[0] * u, base[1] + r[1] * u, base[2] + r[2] * u + creux);
        t.lerpColors(ca, cb, u * u);
        coul.push(t.r, t.g, t.b);
        if (i < rayons.length - 1 && k < n) {
          const q = i * (n + 1) + k;
          index.push(q, q + 1, q + n + 1, q + 1, q + n + 2, q + n + 1);
        }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    piece(g, couleur, 0.6, mobile);
    g.setAttribute('aCoul', new THREE.Float32BufferAttribute(coul, 3));
    return g;
  };
  for (const s of [-1, 1]) {
    // les ailes : larges comme celles d'un oiseau
    l.push(
      eventail(
        [0.5, s * 0.14, 0.06],
        Array.from({ length: 13 }, (_, i) => {
          const a = 0.25 + (i / 12) * 1.75;
          const L = 1.35 - 0.62 * (i / 12) ** 1.4;
          return [Math.cos(a) * L * 0.9 - 0.15, s * Math.sin(a) * L, 0.1 * Math.sin(a)] as P3;
        }),
        0.014,
        '#E4572E',
        '#FFC640',
        s,
      ),
    );
    l.push(
      eventail(
        [-0.25, s * 0.08, -0.08],
        Array.from({ length: 6 }, (_, i) => {
          const a = 0.9 + (i / 5) * 1.1;
          return [Math.cos(a) * 0.3 - 0.1, s * Math.sin(a) * 0.32, -0.12] as P3;
        }),
        0.008,
        '#E4572E',
        '#FFC640',
        s * 0.4,
      ),
    );
    l.push(
      piece(
        new THREE.SphereGeometry(0.052, 16, 12).translate(0.8, s * 0.115, 0.07),
        '#FFFFFF',
        0.9,
      ),
    );
    l.push(
      piece(
        new THREE.SphereGeometry(0.031, 12, 10).translate(0.815, s * 0.147, 0.073),
        '#1B1630',
        1,
      ),
    );
  }
  // dorsale et queue fourchue, dans le plan vertical
  const debout = (base: P3, rayons: [number, number][]) =>
    eventail(
      base,
      rayons.map(([x, z]) => [x, 0, z] as P3),
      0,
      '#E4572E',
      '#FFC640',
      0,
    ).scale(1, 1, 1);
  l.push(
    debout(
      [0.1, 0, 0.2],
      [
        [0.05, 0.1],
        [-0.05, 0.24],
        [-0.18, 0.28],
        [-0.32, 0.24],
        [-0.46, 0.14],
        [-0.55, 0.02],
      ],
    ),
  );
  l.push(
    debout(
      [-0.82, 0, 0.02],
      [
        [-0.42, 0.46],
        [-0.38, 0.34],
        [-0.28, 0.18],
        [-0.2, 0.06],
        [-0.2, -0.05],
        [-0.3, -0.22],
        [-0.44, -0.44],
        [-0.54, -0.6],
      ],
    ),
  );
  return assembler(l);
}

/** Échelle : un piano de 2,20 m devient long de 22 m, aussi grand que les immeubles voisins. */
export const ECHELLE: Record<Objet, number> = {
  piano: 10,
  baignoire: 13,
  taureau: 9.5,
  'poisson-volant': 11,
};
export const MODELES: Record<Objet, () => THREE.BufferGeometry> = {
  piano,
  baignoire,
  taureau,
  'poisson-volant': poisson,
};
