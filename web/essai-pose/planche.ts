// Une planche : beaucoup de petits dessins (arbres, passants, mobilier) posés dans la ville, en un
// seul envoi à la carte graphique. Tous les dessins tiennent dans une image de jour et une de nuit ;
// chaque exemplaire est un rectangle tourné vers la caméra, qui en montre une case.
import * as THREE from 'three';
import { B, glsl } from './donnees';
import { GLSL_JOUR, U_JOUR } from './jour';

/** Cadre commun à tous les dessins d'une planche, en px du SVG (10 px par mètre, pied en 0,0). */
export interface Cadre {
  x: number;
  y: number;
  l: number;
  h: number;
}

/** Les SVG rangés en grille dans une seule image. */
async function imprimer(svgs: string[], colonnes: number, cadre: Cadre, k: number) {
  const lignes = Math.ceil(svgs.length / colonnes);
  const cases = svgs.map((s, i) => {
    const ouvre = s.indexOf('<svg');
    const fin = s.indexOf('>', ouvre);
    const style = /style="([^"]*)"/.exec(s.slice(ouvre, fin))?.[1] ?? '';
    const [x, y] = [(i % colonnes) * cadre.l, Math.floor(i / colonnes) * cadre.h];
    return (
      `<svg style="${style}" x="${x}" y="${y}" width="${cadre.l}" height="${cadre.h}" ` +
      `viewBox="${cadre.x} ${cadre.y} ${cadre.l} ${cadre.h}" ` +
      `stroke-linejoin="round" stroke-linecap="round">${s.slice(fin + 1)}`
    );
  });
  const [L, H] = [colonnes * cadre.l, lignes * cadre.h];
  const tout =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${L * k}" height="${H * k}" ` +
    `viewBox="0 0 ${L} ${H}">${cases.join('')}</svg>`;
  const img = new Image();
  const lien = URL.createObjectURL(new Blob([tout], { type: 'image/svg+xml' }));
  img.src = lien;
  try {
    await img.decode();
  } finally {
    URL.revokeObjectURL(lien);
  }
  const c = document.createElement('canvas');
  c.width = Math.round(L * k);
  c.height = Math.round(H * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;
  t.anisotropy = 2;
  return { t, grille: new THREE.Vector2(colonnes, lignes) };
}

/** Un endroit de la ville, fixe ou parcouru en va-et-vient de a à b. */
export interface Place {
  a: [number, number, number];
  b?: [number, number, number];
  quartier: number;
  /** Taille de cet exemplaire (1 : taille du dessin). */
  taille: number;
  /** Place de départ sur son trajet, 0 à 1. */
  phase?: number;
}

export interface Options {
  colonnes: number;
  cadre: Cadre;
  /** Px d'image par px de dessin. */
  nettete: number;
  /** Agrandissement : un peu plus grand que nature pour se lire. */
  echelle: number;
  /** Plus petit que mini px à l'écran, il grandit, jusqu'à « agrandi » fois au plus. */
  mini: number;
  agrandi: number;
  /** Au-delà (m), il disparaît. */
  loin: number;
  /** Clarté du dessin de nuit : les passants doivent rester lisibles, les arbres se fondre. */
  eclat: number;
}

/** Nombre de quartiers au plus (essai-ville/quartiers.ts). */
const QUARTIERS = 16;

export class Planche {
  readonly mesh: THREE.Mesh;
  /** Mètres parcourus par les passants de chaque quartier : l'allure change sans à-coup. */
  readonly pas: Float32Array;
  private readonly vu: THREE.InstancedBufferAttribute;
  /** Case voulue par exemplaire, -1 : absent. */
  private readonly but: Int16Array;
  private readonly marche: Uint8Array;
  private actif = true;

  static async creer(
    places: Place[],
    jour: string[],
    /** null : les dessins de jour, assombris. */
    nuit: string[] | null,
    o: Options,
    commun: { uPx: THREE.IUniform; uLampes: THREE.IUniform },
  ) {
    const [j, n] = await Promise.all(
      [jour, nuit].map((s) => s && imprimer(s, o.colonnes, o.cadre, o.nettete)),
    );
    return new Planche(places, j!.t, (n ?? j)!.t, j!.grille, o, commun);
  }

  private constructor(
    readonly places: Place[],
    jour: THREE.Texture,
    nuit: THREE.Texture,
    grille: THREE.Vector2,
    o: Options,
    commun: { uPx: THREE.IUniform; uLampes: THREE.IUniform },
  ) {
    const n = places.length;
    const a = new Float32Array(4 * n);
    const b = new Float32Array(4 * n);
    const c = new Float32Array(2 * n);
    places.forEach((p, i) => {
      const q = p.b ?? p.a;
      a.set([...p.a, p.phase ?? 0], 4 * i);
      b.set([...q, Math.hypot(q[0] - p.a[0], q[1] - p.a[1])], 4 * i);
      c.set([p.quartier, p.taille], 2 * i);
    });
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3),
    );
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    geo.instanceCount = n;
    geo.setAttribute('aA', new THREE.InstancedBufferAttribute(a, 4));
    geo.setAttribute('aB', new THREE.InstancedBufferAttribute(b, 4));
    geo.setAttribute('aC', new THREE.InstancedBufferAttribute(c, 2));
    // case montrée, présence (0 : caché, 1 : en place), marche (0 : immobile)
    this.vu = new THREE.InstancedBufferAttribute(new Float32Array(3 * n), 3);
    this.vu.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aVu', this.vu);
    this.but = new Int16Array(n).fill(-1);
    this.marche = new Uint8Array(n);
    this.pas = new Float32Array(QUARTIERS);

    const { cadre } = o;
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        ...U_JOUR,
        uPx: commun.uPx,
        uLampes: commun.uLampes,
        uJour: { value: jour },
        uNuit: { value: nuit },
        uGrille: { value: grille },
        uPas: { value: this.pas },
      },
      side: THREE.DoubleSide,
      alphaToCoverage: true,
      vertexShader: /* glsl */ `
        attribute vec4 aA;
        attribute vec4 aB;
        attribute vec2 aC;
        attribute vec3 aVu;
        uniform float uPx;
        uniform vec2 uGrille;
        uniform float uPas[${QUARTIERS}];
        uniform sampler2D uLampes;
        varying vec2 vUv;
        varying vec3 vJour;   // lumière reçue par le dessin de jour
        varying vec3 vNuit;   // réverbères, sur le dessin de jour
        varying float vPart;  // part de nuit
        varying vec4 vBrume;
        ${GLSL_JOUR}
        void main() {
          // va-et-vient le long du trottoir
          float L = aB.w;
          float s = L > 0.0 ? mod(aA.w * 2.0 + aVu.z * uPas[int(aC.x + 0.5)] / L, 2.0) : 0.0;
          vec3 lieu = mix(aA.xyz, aB.xyz, s < 1.0 ? s : 2.0 - s);
          vec4 pied = modelMatrix * vec4(lieu, 1.0);
          float d = distance(cameraPosition, pied.xyz);
          float vu = aVu.y * (1.0 - smoothstep(${(0.8 * o.loin).toFixed(1)}, ${o.loin.toFixed(1)}, d));
          if (vu < 0.02) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          float nature = ${(0.1 * o.echelle).toFixed(4)} * aC.y;
          float k = clamp(${o.mini.toFixed(1)} * uPx * d / ${cadre.h.toFixed(1)}, nature, nature * ${o.agrandi.toFixed(2)}) * vu;
          vec3 droite = normalize(vec3(viewMatrix[0][0], viewMatrix[1][0], 0.0) + vec3(1e-5, 0.0, 0.0));
          // vu de haut, un dessin debout s'écrase : il se penche un peu vers l'arrière
          vec3 haut = normalize(vec3(0.0, 0.0, 1.0) + 0.7 * vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]));
          // les dessins regardent à droite ; un passant regarde où il va
          vec3 sens = (modelMatrix * vec4((aB.xyz - aA.xyz) * (s < 1.0 ? 1.0 : -1.0), 0.0)).xyz;
          float cote = L > 0.0 && dot(sens, droite) < 0.0 ? -1.0 : 1.0;
          vec2 q = vec2(${cadre.x.toFixed(1)}, ${cadre.y.toFixed(1)}) + position.xy * vec2(${cadre.l.toFixed(1)}, ${cadre.h.toFixed(1)});
          vec3 p = pied.xyz + droite * q.x * cote * k - haut * q.y * k;
          float n = aVu.x;
          vUv = (vec2(mod(n, uGrille.x), floor(n / uGrille.x)) + position.xy) / uGrille;
          float nuit = quartierEn(lieu.xy).x;
          vec3 e = etats(nuit);
          float o = e.x > 0.01 ? ombreEn(lieu + vec3(0.0, 0.0, 3.0)) : 1.0;
          vPart = smoothstep(0.1, 0.75, nuit);
          vJour = mix(vec3(0.6, 0.64, 0.74), vec3(1.15, 1.1, 1.0), o);
          vNuit = textureLod(uLampes, (lieu.xy + ${B.toFixed(1)}) / ${(2 * B).toFixed(1)}, 1.0).rgb
                * 1.6 * smoothstep(0.2, 0.55, nuit);
          vBrume = vec4(brume(), 1.0 - exp(-d * densite()));
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uJour;
        uniform sampler2D uNuit;
        varying vec2 vUv;
        varying vec3 vJour;
        varying vec3 vNuit;
        varying float vPart;
        varying vec4 vBrume;
        void main() {
          vec4 j = texture2D(uJour, vUv);
          vec4 n = texture2D(uNuit, vUv);
          float a = mix(j.a, n.a, vPart);
          if (a < 0.25) discard;
          vec3 c = mix(j.rgb * vJour, n.rgb * ${glsl('#E8E4FF', o.eclat)}, vPart) + j.rgb * vNuit;
          gl_FragColor = vec4(mix(c, vBrume.rgb, vBrume.a), a);
        }`,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
  }

  /** Change ce que montre chaque exemplaire : sa case (ou null : absent), et s'il marche. */
  montrer(choisir: (p: Place, i: number) => { case: number; bouge?: boolean } | null) {
    this.places.forEach((p, i) => {
      const c = choisir(p, i);
      this.but[i] = c ? c.case : -1;
      this.marche[i] = c?.bouge ? 1 : 0;
    });
    this.actif = true;
  }

  /** Les changements se font en douceur : l'ancien dessin rentre dans le sol, le nouveau en sort. */
  animer(dt: number, vite: boolean) {
    if (!this.actif) return;
    this.actif = false;
    const v = this.vu.array as Float32Array;
    for (let i = 0; i < this.but.length; i++) {
      const but = this.but[i]!;
      const ici = v[3 * i]! === but && v[3 * i + 2]! === this.marche[i]!;
      let t = v[3 * i + 1]!;
      if (ici ? t === 1 : but < 0 && t === 0) continue;
      // chacun à son rythme : le quartier change par vagues, pas d'un coup
      const pas = vite ? 1 : dt * (0.5 + 1.5 * ((i * 0.618034) % 1));
      t = ici ? Math.min(1, t + pas) : Math.max(0, t - pas);
      if (t === 0 && but >= 0) {
        v[3 * i] = but;
        v[3 * i + 2] = this.marche[i]!;
      }
      if (vite && but >= 0) t = 1;
      v[3 * i + 1] = t;
      this.actif = true;
    }
    this.vu.needsUpdate = true;
  }
}
