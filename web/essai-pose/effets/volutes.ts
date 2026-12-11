// Les volutes : la fumée des incendies, les nuages de la tristesse, la brume de la peur. Une même
// matière, des boules de vapeur éclairées par le soleil, chacune avec son mouvement.
import * as THREE from 'three';
import type { Couche, Monde, SceneEnCours } from '../jeu';
import { glsl, hasard } from '../donnees';
import { altitude } from '../relief';
import { ecartScene } from '../scenes';
import { FONDU, GLSL_COMMUN, semer, Semis } from './commun';

const FUMEE = 0;
const NUAGE = 1;
const BRUME = 2;

/** Quatre bouffées de vapeur dans une image : relief (R, V : pente, A : matière), dessinées une fois. */
function dessinerBouffees(): THREE.DataTexture {
  const N = 128;
  const r = hasard(77);
  const image = new Uint8Array(4 * N * 2 * N * 2);
  for (let v = 0; v < 4; v++) {
    // une grosse boule entourée de plus petites : le contour d'un vrai cumulus
    const boules = Array.from({ length: 26 }, (_, i) => {
      const a = r() * Math.PI * 2;
      const d = i ? 0.2 + 0.4 * r() : 0;
      return { x: Math.cos(a) * d, y: Math.sin(a) * d * 0.85, r: i ? 0.14 + 0.16 * r() : 0.52 };
    });
    const h = new Float32Array(N * N);
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const [x, y] = [(i / (N - 1)) * 2 - 1, (j / (N - 1)) * 2 - 1];
        let s = 0;
        for (const b of boules) {
          const d2 = ((x - b.x) ** 2 + (y - b.y) ** 2) / (b.r * b.r);
          if (d2 < 1) s = Math.max(s, (b.r * 0.9 + 0.25) * Math.sqrt(1 - d2));
        }
        h[j * N + i] = s;
      }
    // adouci deux fois : de la vapeur, pas des billes
    for (let k = 0; k < 2; k++) {
      const c = Float32Array.from(h);
      for (let j = 2; j < N - 2; j++)
        for (let i = 2; i < N - 2; i++) {
          let s = 0;
          for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) s += c[(j + b) * N + i + a]!;
          h[j * N + i] = s / 25;
        }
    }
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const lu = (a: number, b: number) =>
          h[Math.min(N - 1, Math.max(0, b)) * N + Math.min(N - 1, Math.max(0, a))]!;
        const o = 4 * ((Math.floor(v / 2) * N + j) * 2 * N + (v % 2) * N + i);
        image[o] = 128 + 127 * Math.max(-1, Math.min(1, (lu(i - 1, j) - lu(i + 1, j)) * 9));
        image[o + 1] = 128 + 127 * Math.max(-1, Math.min(1, (lu(i, j - 1) - lu(i, j + 1)) * 9));
        image[o + 2] = 255 * Math.min(1, h[j * N + i]!);
        image[o + 3] = 255 * Math.min(1, h[j * N + i]! * 2.4);
      }
  }
  const t = new THREE.DataTexture(image, 2 * N, 2 * N, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export class Volutes implements Couche {
  private readonly semis = new Semis(
    { aPos: 3, aVar: 4 },
    {
      ...FONDU,
      uniforms: { uBouffees: { value: dessinerBouffees() } },
      vertexShader: /* glsl */ `
        attribute vec3 aPos;
        attribute vec4 aVar;   // sorte, rayon (m), graine, bâtiment
        varying vec2 vUv;
        varying vec4 vCoul;    // couleur à l'ombre, opacité
        varying vec3 vClair;   // ce que le soleil ajoute
        varying vec3 vVers;    // le soleil, vu de l'écran
        ${GLSL_COMMUN}
        void main() {
          float g = aVar.z;
          float r = aVar.y;
          vec3 p = aPos;
          float a;
          float plat = 1.0;
          vec3 e = etats(quartierEn(aPos.xy).x);
          vec3 sombre;
          vec3 clair;
          if (aVar.x < 0.5) {
            // fumée : elle naît sur le toit en feu, monte, s'étale, part dans le vent
            float feu = jeuDe(aVar.w).z;
            float t = fract(uJeuT / 11.0 + g);
            p = surMaison(aVar.w, aPos);
            p += vec3(0.75, 0.45, 0.0) * 24.0 * t * t + vec3(0.0, 0.0, 4.0 + 60.0 * pow(t, 0.85));
            p.xy += 2.5 * vec2(sin(t * 5.0 + g * 40.0), cos(t * 4.0 + g * 23.0)) * t;
            r *= 0.4 + 1.5 * t;
            a = feu * smoothstep(0.0, 0.14, t) * (1.0 - smoothstep(0.5, 1.0, t));
            vec3 braise = vec3(0.9, 0.16, 0.02) * exp(-t * 11.0);
            sombre = (mix(${glsl('#1E1B1C')}, ${glsl('#4A4648')}, t) * (0.55 * e.x + 0.24 * e.y + 0.1 * e.z)) + braise * 0.7;
            clair = mix(${glsl('#5C5452')}, ${glsl('#A39B95')}, t) * (0.6 * e.x + 0.12 * e.y + 0.04 * e.z);
          } else if (aVar.x < 1.5) {
            // nuage : il dérive à peine au-dessus du quartier triste
            a = smoothstep(0.02, 0.5, ambianceEn(aPos.xy).x) * 0.86;
            p += 4.0 * vec3(sin(uJeuT * 0.11 + g * 30.0), cos(uJeuT * 0.09 + g * 17.0), 0.35 * sin(uJeuT * 0.2 + g * 9.0));
            plat = 0.72;
            sombre = ${glsl('#4D566B')} * (0.6 * e.x) + ${glsl('#3B4272')} * 0.4 * e.y + ${glsl('#1B2142')} * 0.55 * e.z;
            clair = ${glsl('#A9B4C9')} * (0.55 * e.x) + ${glsl('#B98AA8')} * 0.22 * e.y + ${glsl('#6F7FB4')} * 0.12 * e.z;
          } else {
            // brume : des nappes basses qui glissent entre les maisons
            a = smoothstep(0.02, 0.7, ambianceEn(aPos.xy).y) * 0.34;
            p.xy += 9.0 * vec2(sin(uJeuT * 0.07 + g * 30.0), cos(uJeuT * 0.06 + g * 19.0));
            plat = 0.42;
            sombre = ${glsl('#A79FBA')} * 0.8 * e.x + ${glsl('#4E4173')} * 0.7 * e.y + ${glsl('#38325F')} * 0.75 * e.z;
            clair = ${glsl('#E6E0EE')} * (0.3 * e.x) + ${glsl('#8E7CB4')} * 0.15 * e.y + ${glsl('#6A62A0')} * 0.12 * e.z;
          }
          vec3 m = (modelMatrix * vec4(p, 1.0)).xyz;
          vec3 vue = m - cameraPosition;
          float d = length(vue);
          // vu d'en haut, ou de tout près, il ne doit pas cacher la ville
          if (aVar.x > 0.5) {
            a *= 1.0 - smoothstep(0.78, 0.95, abs(vue.z) / d);
            a *= smoothstep(60.0, 190.0, d);
          } else a *= smoothstep(15.0, 60.0, d);
          if (a < 0.004) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          // chaque bouffée tourne un peu, pour qu'on ne reconnaisse pas le dessin
          float an = g * 6.2832 * (aVar.x < 0.5 ? 1.0 : 0.12);
          vec2 q = mat2(cos(an), sin(an), -sin(an), cos(an)) * (position.xy * 2.0 - 1.0);
          m += (droiteEcran() * q.x + hautEcran() * q.y * plat) * r;
          float n = floor(fract(g * 7.0) * 4.0);
          vUv = (position.xy + vec2(mod(n, 2.0), floor(n / 2.0))) * 0.5;
          vec3 s = mat3(viewMatrix) * mat3(modelMatrix) * normalize(mix(LUNE, SOLEIL, e.x));
          vVers = vec3(transpose(mat2(cos(an), sin(an), -sin(an), cos(an))) * s.xy, s.z);
          float f = 1.0 - exp(-d * densite());
          vCoul = vec4(mix(sombre, brume(), f), a);
          vClair = clair * (1.0 - f);
          gl_Position = projectionMatrix * viewMatrix * vec4(m, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uBouffees;
        varying vec2 vUv;
        varying vec4 vCoul;
        varying vec3 vClair;
        varying vec3 vVers;
        void main() {
          vec4 t = texture2D(uBouffees, vUv);
          float a = smoothstep(0.0, 0.75, t.b) * vCoul.a;
          if (a < 0.004) discard;
          vec3 n = vec3(t.rg * 2.0 - 1.0, 0.0);
          n.z = sqrt(max(0.05, 1.0 - dot(n.xy, n.xy)));
          float l = clamp(0.5 + 0.6 * dot(n, vVers), 0.0, 1.0);
          gl_FragColor = vec4((vCoul.rgb + vClair * l) * a, a);
        }`,
    },
  );
  readonly objet: THREE.Object3D = this.semis.mesh;

  constructor() {
    this.semis.mesh.renderOrder = 7;
  }

  poser(enCours: readonly SceneEnCours[], monde: Monde) {
    const lignes: number[][] = [];
    for (const { scene: s, maisons } of enCours) {
      const r = hasard(parseInt(s.id.slice(0, 7), 16) + s.etape);
      if (s.emotion === 'colere') {
        // une colonne de fumée par maison, mais pas pour toutes : on garde les flammes visibles
        const n = maisons.length < 4 ? 11 : 7;
        maisons.forEach((b, i) => {
          if (maisons.length > 8 && i % 2) return;
          const [p] = semer(monde.toit(b), 1, b);
          if (p)
            for (let k = 0; k < n; k++)
              lignes.push([...p, FUMEE, 8 + 5 * r(), (k + r() * 0.7) / n, b + 1]);
        });
      }
      if (s.emotion !== 'tristesse' && s.emotion !== 'peur') continue;
      // réparties dans la zone : un nuage au-dessus, ou des nappes au ras des rues
      const nuage = s.emotion === 'tristesse';
      const R = nuage ? Math.max(s.r * 0.95, 30) : Math.max(s.r * 1.1, 30);
      const long = Math.hypot(s.bx - s.ax, s.by - s.ay);
      const nombre = Math.round(nuage ? 12 + (R * (R + long)) / 420 : 6 + (R * (R + long)) / 520);
      for (let k = 0, essais = 0; k < Math.min(46, nombre) && essais < 400; essais++) {
        const x = Math.min(s.ax, s.bx) - R + r() * (Math.abs(s.bx - s.ax) + 2 * R);
        const y = Math.min(s.ay, s.by) - R + r() * (Math.abs(s.by - s.ay) + 2 * R);
        const d = ecartScene(s, x, y) / R;
        if (d > 1) continue;
        k++;
        // plus épais au milieu
        const h = nuage ? 84 + 20 * (1 - d * d) * r() : 5 + 9 * r();
        const rayon = nuage ? 15 + 15 * (1 - d) + 6 * r() : 17 + 12 * r();
        lignes.push([x, y, altitude(x, y) + h, nuage ? NUAGE : BRUME, rayon, r(), 0]);
      }
    }
    this.semis.poser(lignes);
  }
}
