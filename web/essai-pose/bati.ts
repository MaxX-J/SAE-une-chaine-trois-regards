// Bâtiments de nuit : les vraies emprises extrudées (tous les murs, la caméra tourne), les toits
// à pans précalculés, les clochers relevés par l'IGN. Le shader allume les fenêtres une à une :
// la lumière des balades réveille les étages qu'elle frôle. Les monuments sont mis en lumière par
// des projecteurs au pied des murs, comme la cathédrale au-dessus de l'Orb.
import * as THREE from 'three';
import type { Couche, Toits } from '../essai-ville/lire-ville';
import { LIEUX, type Clocher } from '../essai-ville/lieux';
import { aleatoire, B, glsl } from './donnees';
import { altitude } from './relief';

export const REZ = 3.4;
export const ETAGE = 3.0;
const PENTE = 0.32;
const T_MAX = 4.2;
/** Familles de lieux mises en lumière. */
const ECLAIRES = new Set(['culte', 'art', 'repere', 'fete']);

class Tampon {
  pos: number[] = [];
  nor: number[] = [];
  mur: number[] = [];
  info: number[] = [];
  index: number[] = [];
  v = 0;
  /** u le long du mur, v hauteur au-dessus du sol du bâtiment, projecteur (0-1), longueur du mur */
  sommet(x: number, y: number, z: number, n: number[], mur: number[], info: number[]) {
    this.pos.push(x, y, z);
    this.nor.push(n[0]!, n[1]!, n[2]!);
    this.mur.push(mur[0]!, mur[1]!, mur[2]!, mur[3]!);
    this.info.push(info[0]!, info[1]!, info[2]!, info[3]!);
    return this.v++;
  }
  quad(a: number, b: number, c: number, d: number) {
    this.index.push(a, b, c, a, c, d);
  }
}

function couper(p: number[][], tmax: number) {
  const bas: number[][] = [];
  const haut: number[][] = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % p.length]!;
    const aBas = a[2]! <= tmax;
    const bBas = b[2]! <= tmax;
    if (aBas) bas.push(a);
    else haut.push(a);
    if (aBas !== bBas) {
      const k = (tmax - a[2]!) / (b[2]! - a[2]!);
      const m = [a[0]! + (b[0]! - a[0]!) * k, a[1]! + (b[1]! - a[1]!) * k, tmax];
      bas.push(m);
      haut.push(m);
    }
  }
  return { bas, haut };
}

function trianguler(p: number[][]) {
  if (p.length < 3) return [];
  if (p.length === 3) return [[0, 1, 2]];
  return THREE.ShapeUtils.triangulateShape(
    p.map((q) => new THREE.Vector2(q[0], q[1])),
    [],
  );
}

function dansPoly(c: Couche, b: number, x: number, y: number) {
  let dans = false;
  const a = c.debut[b]!;
  const z = c.debut[b + 1]!;
  for (let i = a, j = z - 1; i < z; j = i++) {
    const xi = c.pts[2 * i]!;
    const yi = c.pts[2 * i + 1]!;
    const xj = c.pts[2 * j]!;
    const yj = c.pts[2 * j + 1]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dans = !dans;
  }
  return dans;
}

export interface Fiche {
  h: number | null;
  eclaire: boolean;
  plat: boolean;
  clochers: Clocher[];
  nom: string;
}

/** Les lieux importants (lieux.json), y compris les repères dessinés, retrouvés dans les emprises. */
export function fiches(c: Couche): Map<number, Fiche> {
  const boites = new Float32Array(c.n * 4);
  for (let b = 0; b < c.n; b++) {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = c.debut[b]!; i < c.debut[b + 1]!; i++) {
      x0 = Math.min(x0, c.pts[2 * i]!);
      x1 = Math.max(x1, c.pts[2 * i]!);
      y0 = Math.min(y0, c.pts[2 * i + 1]!);
      y1 = Math.max(y1, c.pts[2 * i + 1]!);
    }
    boites.set([x0, y0, x1, y1], 4 * b);
  }
  const out = new Map<number, Fiche>();
  for (const l of LIEUX) {
    for (const p of l.batiments) {
      for (let b = 0; b < c.n; b++) {
        if (p.x < boites[4 * b]! || p.x > boites[4 * b + 2]!) continue;
        if (p.y < boites[4 * b + 1]! || p.y > boites[4 * b + 3]!) continue;
        if (!dansPoly(c, b, p.x, p.y)) continue;
        out.set(b, {
          h: p.h,
          eclaire: ECLAIRES.has(l.famille),
          plat: l.forme_toit === 'plat',
          clochers: p.principal ? l.clochers : [],
          nom: l.nom,
        });
        break;
      }
    }
  }
  return out;
}

export interface Bati {
  mesh: THREE.Mesh;
  uniforms: Record<string, THREE.IUniform>;
  cx: Float32Array;
  cy: Float32Array;
  haut: Float32Array;
}

export function construireBati(
  c: Couche,
  toits: Toits | null,
  lieux: Map<number, Fiche>,
  lampes: THREE.Texture,
  traces: THREE.Texture,
): Bati {
  const T = new Tampon();
  const cx = new Float32Array(c.n);
  const cy = new Float32Array(c.n);
  const haut = new Float32Array(c.n);
  for (let b = 0; b < c.n; b++) {
    const d0 = c.debut[b]!;
    const k = c.debut[b + 1]! - d0;
    const pt = (i: number) => [c.pts[2 * (d0 + (i % k))]!, c.pts[2 * (d0 + (i % k)) + 1]!] as const;
    let sx = 0;
    let sy = 0;
    let aire = 0;
    let zMin = Infinity;
    for (let i = 0; i < k; i++) {
      const [x0, y0] = pt(i);
      const [x1, y1] = pt(i + 1);
      sx += x0;
      sy += y0;
      aire += (x0 * y1 - x1 * y0) / 2;
      zMin = Math.min(zMin, altitude(x0, y0));
    }
    cx[b] = sx / k;
    cy[b] = sy / k;
    const f = lieux.get(b);
    const etages = Math.max(1, c.attr[b]! & 255);
    const h = f?.h ?? REZ + ETAGE * (etages - 1);
    // sol de référence : l'altitude au centre ; le haut du bâtiment est plat, le bas suit la pente
    const z0 = Math.max(zMin, altitude(cx[b]!, cy[b]!) - 2);
    const zh = z0 + h;
    haut[b] = zh;
    const projecteur = f?.eclaire ? 1 : 0;
    const gB = aleatoire(b);
    const sens = aire >= 0 ? 1 : -1;

    // --- murs ---
    for (let i = 0; i < k; i++) {
      const [ax, ay] = pt(i);
      const [bx, by] = pt(i + 1);
      const L = Math.hypot(bx - ax, by - ay);
      if (L < 0.05) continue;
      const n = [((by - ay) / L) * sens, (-(bx - ax) / L) * sens, 0];
      const gM = aleatoire(b * 131 + i);
      const za = altitude(ax, ay) - 1.5;
      const zb = altitude(bx, by) - 1.5;
      const inf = [h, gM, gB, 0];
      const s0 = T.sommet(ax, ay, za, n, [0, za - z0, projecteur, L], inf);
      const s1 = T.sommet(bx, by, zb, n, [L, zb - z0, projecteur, L], inf);
      const s2 = T.sommet(bx, by, zh, n, [L, h, projecteur, L], inf);
      const s3 = T.sommet(ax, ay, zh, n, [0, h, projecteur, L], inf);
      T.quad(s0, s1, s2, s3);
    }

    // --- toit ---
    const nf = toits ? toits.faces[toits.debutFaces[b]!]! : 0;
    if (toits && nf > 0 && !f?.plat) {
      let o = toits.debutFaces[b]! + 1;
      const n0 = toits.debutNoeuds[b]!;
      const sommetDe = (j: number) => {
        if (j < k) return [...pt(j), 0];
        const m = 3 * (n0 + j - k);
        return [toits.noeuds[m]!, toits.noeuds[m + 1]!, toits.noeuds[m + 2]!];
      };
      for (let fa = 0; fa < nf; fa++) {
        const m = toits.faces[o++]!;
        const idx = Array.from(toits.faces.subarray(o, o + m));
        o += m;
        const poly = idx.map(sommetDe);
        const { bas, haut: terrasse } = couper(poly, T_MAX);
        for (const [partie, plat] of [
          [bas, false],
          [terrasse, true],
        ] as const) {
          if (partie.length < 3) continue;
          let nx = 0;
          let ny = 0;
          let nz = 0;
          for (let a = 0; a < partie.length; a++) {
            const p = partie[a]!;
            const r = partie[(a + 1) % partie.length]!;
            const pz = plat ? 0 : p[2]! * PENTE;
            const rz = plat ? 0 : r[2]! * PENTE;
            nx += (p[1]! - r[1]!) * (pz + rz);
            ny += (pz - rz) * (p[0]! + r[0]!);
            nz += (p[0]! - r[0]!) * (p[1]! + r[1]!);
          }
          const ln = Math.hypot(nx, ny, nz) || 1;
          const s = nz < 0 ? -1 : 1;
          const nn = [(s * nx) / ln, (s * ny) / ln, (s * nz) / ln];
          const base = T.v;
          for (const p of partie) {
            const t = Math.min(p[2]!, T_MAX);
            T.sommet(p[0]!, p[1]!, zh + t * PENTE, nn, [0, h + t * PENTE, projecteur, 0], [
              h,
              0,
              gB,
              plat ? 2 : 1,
            ]);
          }
          for (const tri of trianguler(partie))
            T.index.push(base + tri[0]!, base + tri[1]!, base + tri[2]!);
        }
      }
    } else {
      const base = T.v;
      const contour: number[][] = [];
      for (let i = 0; i < k; i++) {
        const [x, y] = pt(i);
        contour.push([x, y, 0]);
        T.sommet(x, y, zh, [0, 0, 1], [0, h, projecteur, 0], [h, 0, gB, 2]);
      }
      for (const tri of trianguler(contour))
        T.index.push(base + tri[0]!, base + tri[1]!, base + tri[2]!);
    }

    // --- clochers ---
    if (f?.clochers.length) {
      // orientés comme le plus long côté du bâtiment
      let best = 0;
      let ang = 0;
      for (let i = 0; i < k; i++) {
        const [ax, ay] = pt(i);
        const [bx, by] = pt(i + 1);
        const L = Math.hypot(bx - ax, by - ay);
        if (L > best) {
          best = L;
          ang = Math.atan2(by - ay, bx - ax);
        }
      }
      for (const cl of f.clochers) clocher(T, cl, ang, gB, z0);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(T.pos, 3));
  g.setAttribute('aN', new THREE.Float32BufferAttribute(T.nor, 3));
  g.setAttribute('aMur', new THREE.Float32BufferAttribute(T.mur, 4));
  g.setAttribute('aInfo', new THREE.Float32BufferAttribute(T.info, 4));
  g.setIndex(T.v > 65535 ? new THREE.Uint32BufferAttribute(T.index, 1) : T.index);
  g.computeBoundingSphere();
  const uniforms = {
    uLampes: { value: lampes },
    uTraces: { value: traces },
    uTemps: { value: 0 },
    uDensite: { value: 1 / 9000 },
    uBrume: { value: new THREE.Color('#141631') },
    uCentre: { value: new THREE.Vector2() },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  return { mesh, uniforms, cx, cy, haut };
}

/** Une tour carrée et sa couverture (pavillon, flèche, terrasse, cône, coupole). */
function clocher(T: Tampon, c: Clocher, ang: number, gB: number, zSol: number) {
  const z0 = Math.min(zSol, altitude(c.x, c.y)) - 1;
  const zh = zSol + c.h;
  const r = c.cote / 2;
  const co = Math.cos(ang);
  const si = Math.sin(ang);
  const coin = (a: number, b: number) => [c.x + a * co - b * si, c.y + a * si + b * co];
  const coins = [coin(-r, -r), coin(r, -r), coin(r, r), coin(-r, r)];
  const h = zh - zSol;
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = coins[i]!;
    const [bx, by] = coins[(i + 1) % 4]!;
    const L = Math.hypot(bx! - ax!, by! - ay!);
    const n = [(by! - ay!) / L, -(bx! - ax!) / L, 0];
    const inf = [h, aleatoire(i + 7), gB, 0];
    const s0 = T.sommet(ax!, ay!, z0, n, [0, z0 - zSol, 1, L], inf);
    const s1 = T.sommet(bx!, by!, z0, n, [L, z0 - zSol, 1, L], inf);
    const s2 = T.sommet(bx!, by!, zh, n, [L, h, 1, L], inf);
    const s3 = T.sommet(ax!, ay!, zh, n, [0, h, 1, L], inf);
    T.quad(s0, s1, s2, s3);
  }
  const pointe =
    c.forme === 'fleche'
      ? (c.fleche ?? c.cote * 2.4)
      : c.forme === 'cone'
        ? (c.fleche ?? c.cote * 1.2)
        : c.forme === 'pavillon'
          ? c.cote * 0.32
          : c.forme === 'coupole'
            ? r
            : 0;
  if (pointe <= 0) {
    const base = T.v;
    for (const [x, y] of coins) T.sommet(x!, y!, zh, [0, 0, 1], [0, h, 1, 0], [h, 0, gB, 2]);
    T.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    return;
  }
  // pyramide (ou cône à 8 pans), tuiles pour le pavillon, pierre sinon
  const pans = c.forme === 'pavillon' || c.forme === 'fleche' ? 4 : 8;
  const sommet = [c.x, c.y, zh + pointe];
  for (let i = 0; i < pans; i++) {
    const a0 = ang + (i / pans) * Math.PI * 2 - (pans === 4 ? Math.PI * 0.75 : 0);
    const a1 = ang + ((i + 1) / pans) * Math.PI * 2 - (pans === 4 ? Math.PI * 0.75 : 0);
    const rr = pans === 4 ? r * Math.SQRT2 : r;
    const p0 = [c.x + Math.cos(a0) * rr, c.y + Math.sin(a0) * rr, zh];
    const p1 = [c.x + Math.cos(a1) * rr, c.y + Math.sin(a1) * rr, zh];
    const e1 = [p1[0]! - p0[0]!, p1[1]! - p0[1]!, 0];
    const e2 = [sommet[0]! - p0[0]!, sommet[1]! - p0[1]!, sommet[2]! - p0[2]!];
    let n = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
    const ln = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
    n = n.map((v) => v / ln);
    if (n[2]! < 0) n = n.map((v) => -v);
    const type = c.forme === 'pavillon' ? 1 : 3;
    const a = T.sommet(p0[0]!, p0[1]!, zh, n, [0, h, 1, 0], [h, 0, gB, type]);
    const b = T.sommet(p1[0]!, p1[1]!, zh, n, [0, h, 1, 0], [h, 0, gB, type]);
    const s = T.sommet(sommet[0]!, sommet[1]!, sommet[2]!, n, [0, h + pointe, 1, 0], [h, 0, gB, type]);
    T.index.push(a, b, s);
  }
}

const VERTEX = /* glsl */ `
  attribute vec3 aN;
  attribute vec4 aMur;
  attribute vec4 aInfo;
  varying vec3 vP;
  varying vec3 vN;
  varying vec4 vMur;
  varying vec4 vInfo;
  varying float vDist;
  void main() {
    vP = position;
    vN = aN;
    vMur = aMur;
    vInfo = aInfo;
    vec4 m = modelMatrix * vec4(position, 1.0);
    vDist = distance(m.xyz, cameraPosition);
    gl_Position = projectionMatrix * viewMatrix * m;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform sampler2D uLampes;
  uniform sampler2D uTraces;
  uniform float uTemps;
  uniform float uDensite;
  uniform vec3 uBrume;
  uniform vec2 uCentre;
  varying vec3 vP;
  varying vec3 vN;
  varying vec4 vMur;
  varying vec4 vInfo;
  varying float vDist;

  float h13(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  vec2 uvSol(vec2 p) { return (p + ${B.toFixed(1)}) / ${(2 * B).toFixed(1)}; }

  void main() {
    float type = vInfo.w;
    vec3 n = normalize(vN);
    float gB = vInfo.z;
    float v = vMur.y;
    float hv = max(v, 0.0);
    float projecteur = vMur.z;

    vec3 alb;
    if (type < 0.5) alb = mix(${glsl('#B9AE98')}, ${glsl('#D2C6AE')}, gB);
    else if (type < 1.5) alb = mix(${glsl('#A4583A')}, ${glsl('#7E4430')}, fract(gB * 7.3));
    else if (type < 2.5) alb = mix(${glsl('#8E8A84')}, ${glsl('#6F6E70')}, fract(gB * 3.1));
    else alb = ${glsl('#C9C0AE')};

    // ciel de nuit et lune (froids)
    float lune = max(dot(n, normalize(vec3(0.78, 0.07, 0.62))), 0.0);
    vec3 L = ${glsl('#1D2550', 0.55)} * (0.55 + 0.45 * n.z) + ${glsl('#5A6EA8', 0.32)} * lune;

    // réverbères et balades : lus un peu devant le mur (côté rue)
    vec2 ps = vP.xy + n.xy * 3.5;
    vec3 lamp = texture2D(uLampes, uvSol(ps)).rgb;
    vec3 tr = texture2D(uTraces, uvSol(ps)).rgb;
    float mur = type < 0.5 ? 1.0 : 0.22;
    L += lamp * 7.0 * exp(-hv / 5.0) * mur;
    L += tr * 5.0 * exp(-hv / 14.0) * (type < 0.5 ? 1.0 : 0.6);
    vec3 col = alb * L;
    vec3 emis = vec3(0.0);

    // pied des murs plus sombre (contact avec le sol)
    if (type < 0.5) col *= 0.55 + 0.45 * smoothstep(-0.5, 2.5, v);

    if (projecteur > 0.5) {
      // mise en lumière : projecteurs au pied, cônes nets en bas, lumière fondue en haut
      if (type < 0.5) {
        float cone = pow(0.5 + 0.5 * cos(6.2832 * vMur.x / 5.5), 3.0);
        float bas = exp(-hv / 7.0);
        float haut = smoothstep(0.0, 1.0, hv / max(vInfo.x, 1.0));
        float k = 0.12 + 0.75 * mix(1.0, cone, bas) * (0.25 + 0.9 * bas) * (1.0 - 0.55 * haut);
        emis += alb * ${glsl('#FFC48A')} * k;
      } else {
        emis += alb * ${glsl('#FFB070')} * 0.28;
      }
    } else if (type < 0.5) {
      // fenêtres
      float hTot = vInfo.x;
      float gM = vInfo.y;
      float Lm = vMur.w;
      float cw = 3.0 + 0.8 * fract(gM * 13.7);
      float nc = floor(Lm / cw);
      float u = vMur.x - 0.5 * (Lm - nc * cw);
      float et = v < ${REZ.toFixed(1)} ? 0.0 : 1.0 + floor((v - ${REZ.toFixed(1)}) / ${ETAGE.toFixed(1)});
      float bas = et < 0.5 ? 0.0 : ${REZ.toFixed(1)} + (et - 1.0) * ${ETAGE.toFixed(1)};
      float hc = et < 0.5 ? ${REZ.toFixed(1)} : ${ETAGE.toFixed(1)};
      float fv = (v - bas) / hc;
      float colonne = floor(u / cw);
      float fu = fract(u / cw);
      float du = fwidth(vMur.x) / cw;
      float dv = fwidth(v) / hc;
      bool boutique = et < 0.5 && fract(gB * 5.3) < 0.55;
      float u0 = boutique ? 0.08 : 0.28;
      float v0 = boutique ? 0.06 : 0.24;
      float v1 = boutique ? 0.74 : 0.82;
      float fen = smoothstep(u0 - du, u0 + du, fu) * (1.0 - smoothstep(1.0 - u0 - du, 1.0 - u0 + du, fu))
                * smoothstep(v0 - dv, v0 + dv, fv) * (1.0 - smoothstep(v1 - dv, v1 + dv, fv));
      float valide = step(0.0, u) * step(u, nc * cw) * step(0.0, v) * step(v, hTot - 0.6) * step(0.5, nc);
      fen *= valide;
      // réveil : la lumière des balades, prise large
      vec3 ev = textureLod(uTraces, uvSol(vP.xy), 3.0).rgb;
      float w = clamp(dot(ev, vec3(0.35, 0.5, 0.15)) * 9.0, 0.0, 1.0);
      float p = boutique ? 0.5 + 0.4 * w : 0.11 + 0.6 * w;
      float hw = h13(vec3(gM * 97.0, et, colonne));
      float allume = step(hw, p);
      float hc2 = h13(vec3(colonne + 3.0, et * 1.7, gM * 31.0));
      vec3 cf = hc2 < 0.58 ? ${glsl('#FFB25E')} : hc2 < 0.86 ? ${glsl('#FFDDA6')} : hc2 < 0.96 ? ${glsl('#C6D6FF')} : ${glsl('#6C8BFF')} * (0.55 + 0.45 * sin(uTemps * 9.0 + hc2 * 80.0));
      if (boutique) cf = ${glsl('#FFE3BC')};
      // les fenêtres réveillées prennent un peu de la couleur de la balade
      float lev = max(max(ev.r, ev.g), ev.b);
      if (lev > 1e-4) cf = mix(cf, ev / lev * 1.1, 0.4 * w);
      float intens = (boutique ? 1.6 : 1.0 + 1.3 * h13(vec3(colonne, et, gM))) ;
      vec3 e = cf * intens * allume * fen;
      // vitre éteinte : un peu plus sombre que le mur, un reflet du ciel
      col = mix(col, col * 0.45 + ${glsl('#1A2140', 0.25)}, fen * (1.0 - allume));
      // de loin, la moyenne (pas de scintillement)
      vec3 moyen = ${glsl('#FFC27E')} * p * 0.24 * 1.55 * valide;
      float loin = smoothstep(0.3, 0.75, max(du, dv));
      emis += mix(e, moyen, loin);
    }

    // au-delà du cadre (≈ 1,7 km du centre), la ville s'éteint peu à peu : un rond, pas un losange
    float bord = 1.0 - smoothstep(1350.0, 2000.0, distance(vP.xy, uCentre));
    col *= mix(0.15, 1.0, bord);
    emis *= bord * bord;
    float f = 1.0 - exp(-vDist * uDensite);
    vec3 c = mix(col, uBrume, f) + emis * (1.0 - 0.75 * f);
    gl_FragColor = vec4(c, 1.0);
  }
`;
