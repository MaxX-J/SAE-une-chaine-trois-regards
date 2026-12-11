// Petits dessins posés dans la ville, debout et tournés vers la caméra :
// - l'objet incongru d'un message absurde (piano, baignoire, taureau, poisson volant, dessinés par
//   withRen), près d'une étape ; il reste dans la ville ;
// - le volet fermé d'un message masqué : sa balade a disparu, le volet dit qu'il était là.
import * as THREE from 'three';
import { OBJETS, type Balade, type Objet } from './balades';
import { B } from './donnees';
import { GLSL_JOUR, U_JOUR } from './jour';
import { altitude } from './relief';

const SVG = import.meta.glob<string>(
  '../../docs/bible-da/assets/batiments/vie/incongrus/*-{jour,nuit}.svg',
  { query: '?raw', import: 'default' },
);
const DOSSIER = '../../docs/bible-da/assets/batiments/vie/incongrus/';

/** Deux persiennes closes, au gris « masqué » de la palette. */
const VOLET = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-20 -62 40 64">
  <rect x="-18" y="-60" width="36" height="46" rx="2" fill="#F6F1E6" stroke="#1C2140" stroke-width="3"/>
  <path d="M-14-56H-1.5V-18H-14ZM1.5-56H14V-18H1.5Z" fill="#B8B4AB" stroke="#1C2140" stroke-width="2"/>
  <path d="M-12-50h8.5M-12-44h8.5M-12-38h8.5M-12-32h8.5M-12-26h8.5M3.5-50H12M3.5-44H12M3.5-38H12M3.5-32H12M3.5-26H12" stroke="#5C5A66" stroke-width="2"/>
  <path d="M0-14V0" stroke="#1C2140" stroke-width="3"/>
</svg>`;

async function rasteriser(texte: string) {
  const vb = /viewBox=["']([^"']+)["']/
    .exec(texte)![1]!
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const [vx, vy, vw, vh] = vb as [number, number, number, number];
  const img = new Image();
  const lien = URL.createObjectURL(new Blob([texte], { type: 'image/svg+xml' }));
  img.src = lien;
  try {
    await img.decode();
  } finally {
    URL.revokeObjectURL(lien);
  }
  const k = 256 / Math.max(vw, vh);
  const c = document.createElement('canvas');
  c.width = Math.round(vw * k);
  c.height = Math.round(vh * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, boite: new THREE.Vector4(vx, vy, vw, vh) };
}

class Pancartes {
  readonly mesh: THREE.Mesh;
  private geo = new THREE.InstancedBufferGeometry();
  constructor(
    jour: THREE.Texture,
    nuit: THREE.Texture,
    boite: THREE.Vector4,
    /** m : taille d'un pixel du dessin ; plus petit à l'écran que mini px, il est agrandi ;
     *  au-delà de loin (m), il s'efface */
    o: { echelle: number; mini: number; loin: number },
    private readonly uPx: THREE.IUniform,
  ) {
    this.geo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3),
    );
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        ...U_JOUR,
        uPx: this.uPx,
        uJour: { value: jour },
        uNuit: { value: nuit },
        uBoite: { value: boite },
        uTaille: { value: new THREE.Vector3(o.echelle, o.mini, o.loin) },
      },
      side: THREE.DoubleSide,
      alphaToCoverage: true,
      vertexShader: /* glsl */ `
        attribute vec3 aLieu;
        uniform float uPx;
        uniform vec4 uBoite;
        uniform vec3 uTaille;
        varying vec2 vUv;
        varying float vVu;
        varying float vNuit;
        ${GLSL_JOUR}
        void main() {
          vec4 pied = modelMatrix * vec4(aLieu, 1.0);
          float d = distance(cameraPosition, pied.xyz);
          float k = max(uTaille.x, uTaille.y * uPx * d / uBoite.w);
          vec3 droite = normalize(vec3(viewMatrix[0][0], viewMatrix[1][0], 0.0) + vec3(1e-5, 0.0, 0.0));
          vec2 q = uBoite.xy + position.xy * uBoite.zw;   // px du SVG, y vers le bas
          vec3 p = pied.xyz + droite * q.x * k + vec3(0.0, 0.0, -q.y * k);
          vUv = vec2(position.x, 1.0 - position.y);
          vVu = 1.0 - smoothstep(uTaille.z * 0.75, uTaille.z, d);
          vNuit = quartierEn(aLieu.xy).x;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uJour;
        uniform sampler2D uNuit;
        varying vec2 vUv;
        varying float vVu;
        varying float vNuit;
        void main() {
          vec4 j = texture2D(uJour, vUv);
          vec4 n = texture2D(uNuit, vUv);
          vec4 c = mix(j, n, vNuit);
          c.a *= vVu;
          if (c.a < 0.3) discard;
          gl_FragColor = vec4(c.rgb * 1.15, c.a);
        }`,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
  }

  poser(lieux: [number, number][]) {
    const l = lieux.filter(([x, y]) => Math.abs(x) < B && Math.abs(y) < B);
    const a = new Float32Array(l.length * 3);
    l.forEach(([x, y], i) => a.set([x, y, altitude(x, y)], 3 * i));
    this.geo.setAttribute('aLieu', new THREE.InstancedBufferAttribute(a, 3));
    this.geo.instanceCount = l.length;
    this.mesh.visible = l.length > 0;
  }
}

export class Objets {
  readonly groupe = new THREE.Group();
  readonly uPx: THREE.IUniform = { value: 0.001 };
  private pancartes = new Map<Objet | 'volet', Pancartes>();

  async charger() {
    const v = await rasteriser(VOLET);
    this.ajouter(
      'volet',
      new Pancartes(v.tex, v.tex, v.boite, { echelle: 0.1, mini: 26, loin: 5200 }, this.uPx),
    );
    await Promise.all(
      OBJETS.map(async (o) => {
        const [j, n] = await Promise.all(
          ['jour', 'nuit'].map(async (m) => rasteriser(await SVG[`${DOSSIER}${o}-${m}.svg`]!())),
        );
        // 10 px de dessin par mètre (assets) ; un peu plus grand que nature pour se lire au zoom
        const p = new Pancartes(
          j!.tex,
          n!.tex,
          j!.boite,
          { echelle: 0.14, mini: 30, loin: 2100 },
          this.uPx,
        );
        this.ajouter(o, p);
      }),
    );
  }

  private ajouter(nom: Objet | 'volet', p: Pancartes) {
    this.pancartes.set(nom, p);
    this.groupe.add(p.mesh);
    p.poser([]);
  }

  montrer(balades: readonly Balade[]) {
    const lieux = new Map<Objet | 'volet', [number, number][]>();
    const noter = (nom: Objet | 'volet', l: [number, number]) =>
      lieux.set(nom, [...(lieux.get(nom) ?? []), l]);
    for (const b of balades) {
      if (b.message.etat === 'masque') {
        const e = b.etapes[0];
        if (e) noter('volet', [e.px, e.py]);
      }
      for (const { etape, objet } of b.objets) {
        const e = b.etapes[etape]!;
        // sur le trottoir, du côté du lieu visité
        const d = Math.hypot(e.x - e.px, e.y - e.py) || 1;
        const r = Math.min(5.5, d);
        noter(objet, [e.px + ((e.x - e.px) * r) / d, e.py + ((e.y - e.py) * r) / d]);
      }
    }
    for (const [nom, p] of this.pancartes) p.poser(lieux.get(nom) ?? []);
  }
}
