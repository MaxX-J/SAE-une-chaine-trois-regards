// Les sprites : les SVG de withRen, rastérisés une fois, posés debout dans un plan vertical
// parallèle à l'écran et ancrés au centre de leur emprise au sol (le point (0,0) du viewBox).
// Comme la caméra ne tourne jamais, le dessin tombe pixel pour pixel sur la projection.
// Les arbres, passants et objets du même dessin sont dessinés en un seul appel (InstancedMesh).
import * as THREE from 'three';
import { U, ZK } from './projection';
import { hex, CREPUSCULE } from './couleurs';

export interface Dessin {
  id: string;
  jour: THREE.Texture;
  nuit: THREE.Texture;
  /** viewBox du SVG, en px : x, y, largeur, hauteur. */
  vb: [number, number, number, number];
  octets: number;
}

async function rasteriser(url: string, echelle: number) {
  const texte = await (await fetch(url)).text();
  const m = /viewBox=["']([^"']+)["']/.exec(texte);
  if (!m) throw new Error(`viewBox absent : ${url}`);
  const vb = m[1]!
    .trim()
    .split(/[\s,]+/)
    .map(Number) as [number, number, number, number];
  const blob = new Blob([texte], { type: 'image/svg+xml' });
  const lien = URL.createObjectURL(blob);
  const img = new Image();
  img.decoding = 'async';
  img.src = lien;
  await img.decode();
  const w = Math.max(1, Math.round(vb[2] * echelle));
  const h = Math.max(1, Math.round(vb[3] * echelle));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.drawImage(img, 0, 0, w, h);
  URL.revokeObjectURL(lien);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return { tex, vb, octets: texte.length };
}

/** echelle : px de texture par px de SVG (2 = net jusqu'au zoom 2). */
export async function chargerDessin(
  id: string,
  urlJour: string,
  urlNuit: string,
  echelle: number,
): Promise<Dessin> {
  const [j, n] = await Promise.all([rasteriser(urlJour, echelle), rasteriser(urlNuit, echelle)]);
  return { id, jour: j.tex, nuit: n.tex, vb: j.vb, octets: j.octets + n.octets };
}

/** Quadrilatère debout : l'horizontale de l'écran est (1, −1, 0)/√2, la verticale est z. */
export function geometrieDessin(vb: [number, number, number, number]) {
  const [vx, vy, vw, vh] = vb;
  const kh = 1 / (Math.SQRT2 * U); // m le long de l'horizontale par px
  const kz = 1 / (U * ZK); // m de hauteur par px
  const coin = (px: number, py: number) => {
    const t = px * kh;
    return [t / Math.SQRT2, -t / Math.SQRT2, -py * kz];
  };
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [...coin(vx, vy), ...coin(vx + vw, vy), ...coin(vx + vw, vy + vh), ...coin(vx, vy + vh)],
      3,
    ),
  );
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2));
  g.setIndex([0, 2, 1, 0, 3, 2]);
  return g;
}

export interface Pose {
  x: number;
  y: number;
  quartier: number;
  saison?: number;
}

export interface GroupeSprites {
  mesh: THREE.InstancedMesh;
  poses: Pose[];
  dessin: Dessin;
  etat: THREE.InstancedBufferAttribute;
  uniforms: Record<string, THREE.IUniform>;
}

const C = hex(CREPUSCULE)
  .map((x) => x.toFixed(4))
  .join(', ');

export function groupeSprites(
  d: Dessin,
  poses: Pose[],
  opacite = 1,
  capacite = poses.length,
): GroupeSprites {
  const geo = geometrieDessin(d.vb);
  const etat = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, capacite)), 1);
  etat.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aEtat', etat);
  const saison = new Float32Array(Math.max(1, capacite));
  poses.forEach((p, i) => (saison[i] = p.saison ?? 0));
  geo.setAttribute('aSaison', new THREE.InstancedBufferAttribute(saison, 1));
  const uniforms: Record<string, THREE.IUniform> = {
    uJour: { value: d.jour },
    uNuit: { value: d.nuit },
    uSaison: { value: -1 },
    uOpacite: { value: opacite },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    alphaToCoverage: opacite >= 1,
    transparent: opacite < 1,
    depthWrite: opacite >= 1,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute float aEtat;
      attribute float aSaison;
      uniform float uSaison;
      varying vec2 vUv;
      flat varying float vEtat;
      void main() {
        vUv = uv;
        vEtat = aEtat;
        if (uSaison >= 0.0 && abs(aSaison - uSaison) > 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform sampler2D uJour;
      uniform sampler2D uNuit;
      uniform float uOpacite;
      varying vec2 vUv;
      flat varying float vEtat;
      void main() {
        vec4 j = texture2D(uJour, vUv);
        vec4 c = vec4(mix(j.rgb, vec3(${C}), 0.38), j.a);
        vec4 col = vEtat <= 0.5 ? mix(j, c, vEtat * 2.0) : mix(c, texture2D(uNuit, vUv), vEtat * 2.0 - 1.0);
        if (col.a < 0.02) discard;
        gl_FragColor = vec4(col.rgb, col.a * uOpacite);
      }`,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, capacite));
  mesh.count = poses.length;
  const m = new THREE.Matrix4();
  poses.forEach((p, i) => mesh.setMatrixAt(i, m.makeTranslation(p.x, p.y, 0)));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  return { mesh, poses, dessin: d, etat, uniforms };
}

/** Ajoute une pose (objet incongru, passant…) sans reconstruire le groupe. */
export function ajouterPose(g: GroupeSprites, p: Pose) {
  if (g.mesh.count >= g.mesh.instanceMatrix.count) return false;
  const i = g.mesh.count++;
  g.poses.push(p);
  g.mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(p.x, p.y, 0));
  g.mesh.instanceMatrix.needsUpdate = true;
  return true;
}
