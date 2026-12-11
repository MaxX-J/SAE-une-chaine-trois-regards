// Tristesse : il pleut sur le quartier et l'eau monte dans les rues.
// Les gouttes sont des traits fins qui tombent en boucle ; l'eau est une nappe posée un peu au-dessus
// du sol dessiné, donc les maisons et les trottoirs en sortent naturellement.
import * as THREE from 'three';
import type { Couche, Monde, SceneEnCours } from '../jeu';
import { glsl, hasard } from '../donnees';
import { altitude, altitudeSol } from '../relief';
import { ecartScene, type Scene } from '../scenes';
import { FONDU, GLSL_COMMUN, Semis, U_COMMUNS } from './commun';

/** Hauteur de chute (m) : la base des nuages. */
const CHUTE = 84;
/** L'eau monte selon la taille de la scène (m). */
const NIVEAU = { maison: 1.6, rue: 2.8, pate: 4.2 } as const;

/** Points d'une zone, au hasard, de « bord » mètres plus large que la scène. */
function* dansLaZone(s: Scene, R: number, nombre: number, r: () => number) {
  for (let k = 0, essais = 0; k < nombre && essais < nombre * 4; essais++) {
    const x = Math.min(s.ax, s.bx) - R + r() * (Math.abs(s.bx - s.ax) + 2 * R);
    const y = Math.min(s.ay, s.by) - R + r() * (Math.abs(s.by - s.ay) + 2 * R);
    if (ecartScene(s, x, y) > R) continue;
    k++;
    yield [x, y] as const;
  }
}

export class Pluie implements Couche {
  private readonly gouttes = new Semis(
    { aPos: 3, aVar: 2 },
    {
      ...FONDU,
      vertexShader: /* glsl */ `
        attribute vec3 aPos;
        attribute vec2 aVar;   // départ, vitesse
        varying vec3 vUv;
        varying vec3 vCoul;
        ${GLSL_COMMUN}
        void main() {
          float k = ambianceEn(aPos.xy).x;
          if (k < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float t = fract(uJeuT * aVar.y + aVar.x);
          // une averse un peu penchée, la même pente partout
          vec3 chute = vec3(0.16, 0.1, -1.0);
          vec3 haut = aPos - chute * ${CHUTE.toFixed(1)};
          float L = 7.5;
          vec3 a = haut + chute * (t * ${CHUTE.toFixed(1)});
          vec3 m = (modelMatrix * vec4(a, 1.0)).xyz;
          vec3 dir = normalize(mat3(modelMatrix) * chute);
          float d = distance(cameraPosition, m);
          // au moins un pixel de large ; plus fine que cela, elle pâlit au lieu de clignoter
          float l = max(0.07, 0.75 * uPx * d);
          vec3 cote = normalize(cross(dir, cameraPosition - m));
          m += cote * (position.x - 0.5) * 2.0 * l - dir * position.y * L;
          vec3 e = etats(quartierEn(aPos.xy).x);
          vCoul = ${glsl('#DCE6F5')} * (1.05 * e.x + 0.5 * e.y + 0.34 * e.z);
          vUv = vec3(position.xy, k * min(1.0, 0.16 / l) * smoothstep(0.0, 0.06, t));
          gl_Position = projectionMatrix * viewMatrix * vec4(m, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vUv;
        varying vec3 vCoul;
        void main() {
          // plus nette en bas, elle s'efface vers le haut
          float a = vUv.z * (1.0 - vUv.y) * (1.0 - abs(vUv.x * 2.0 - 1.0));
          gl_FragColor = vec4(vCoul * a, a * 0.7);
        }`,
    },
  );
  /** De loin, les gouttes ne se voient plus : des rideaux gris tombent des nuages. */
  private readonly rideaux = new Semis(
    { aPos: 3, aVar: 2 },
    {
      ...FONDU,
      vertexShader: /* glsl */ `
        attribute vec3 aPos;
        attribute vec2 aVar;   // graine, largeur
        varying vec3 vUv;
        varying vec3 vCoul;
        ${GLSL_COMMUN}
        void main() {
          float k = smoothstep(0.05, 0.6, ambianceEn(aPos.xy).x);
          vec3 m = (modelMatrix * vec4(aPos, 1.0)).xyz;
          vec3 vue = cameraPosition - m;
          float d = length(vue);
          // d'en haut, un rideau n'a pas de sens ; de tout près, on voit les gouttes
          k *= (1.0 - smoothstep(0.75, 0.95, vue.z / d)) * smoothstep(90.0, 260.0, d);
          if (k < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vec3 pente = mat3(modelMatrix) * vec3(-0.16, -0.1, 0.0);
          m += droiteEcran() * (position.x - 0.5) * aVar.y
             + (vec3(0.0, 0.0, 1.0) + pente) * position.y * ${CHUTE.toFixed(1)};
          vec3 e = etats(quartierEn(aPos.xy).x);
          vCoul = ${glsl('#8E9DB8')} * 0.75 * e.x + ${glsl('#6A6AA0')} * 0.35 * e.y + ${glsl('#4A5A92')} * 0.3 * e.z;
          vUv = vec3(position.x + aVar.x, position.y, k);
          gl_Position = projectionMatrix * viewMatrix * vec4(m, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vUv;
        varying vec3 vCoul;
        ${GLSL_COMMUN}
        void main() {
          float x = fract(vUv.x);
          float n = bruitJ(vec2(vUv.x * 26.0, vUv.y * 2.2 + uJeuT * 2.6)) * 0.6
                  + bruitJ(vec2(vUv.x * 61.0, vUv.y * 4.0 + uJeuT * 4.4)) * 0.4;
          float a = vUv.z * smoothstep(0.0, 0.3, x) * (1.0 - smoothstep(0.7, 1.0, x));
          a *= smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.85, 1.0, vUv.y));
          a *= 0.42 * smoothstep(0.25, 0.8, n);
          gl_FragColor = vec4(vCoul * a, a);
        }`,
    },
  );
  private readonly eau = new THREE.Mesh(new THREE.BufferGeometry(), matiereEau());
  readonly objet = new THREE.Group();

  constructor() {
    this.eau.frustumCulled = false;
    this.eau.visible = false;
    // avant les chemins (10), pour qu'ils restent lisibles par-dessus
    this.eau.renderOrder = 4;
    this.gouttes.mesh.renderOrder = 8;
    this.rideaux.mesh.renderOrder = 7;
    this.objet.add(this.eau, this.rideaux.mesh, this.gouttes.mesh);
  }

  poser(enCours: readonly SceneEnCours[], _: Monde) {
    const tristes = enCours.filter((e) => e.scene.emotion === 'tristesse').map((e) => e.scene);
    const lignes: number[][] = [];
    const voiles: number[][] = [];
    for (const s of tristes) {
      const r = hasard(parseInt(s.id.slice(0, 7), 16) + 3 * s.etape);
      const R = Math.max(1.2 * s.r + 8, 38);
      const long = Math.hypot(s.bx - s.ax, s.by - s.ay);
      const n = Math.min(2200, Math.round((R * (3.14 * R + 2 * long)) / 13));
      for (const [x, y] of dansLaZone(s, R, n, r))
        lignes.push([x, y, altitude(x, y), r(), 0.62 + 0.2 * r()]);
      const nv = Math.min(16, 4 + Math.round((R * (R + long)) / 1100));
      for (const [x, y] of dansLaZone(s, 0.8 * R, nv, r))
        voiles.push([x, y, altitude(x, y), Math.floor(r() * 64), 0.55 * R + 12]);
    }
    this.gouttes.poser(lignes);
    this.rideaux.poser(voiles);
    this.inonder(tristes);
  }

  /** Une seule nappe pour toutes les scènes : là où deux se touchent, l'eau la plus haute l'emporte. */
  private inonder(scenes: readonly Scene[]) {
    const PAS = 5;
    const cases = new Map<string, [number, number]>();
    const rayon = (s: Scene) => Math.max(1.2 * s.r + 6, 30);
    for (const s of scenes) {
      const R = rayon(s);
      for (
        let i = Math.floor((Math.min(s.ax, s.bx) - R) / PAS);
        i <= Math.ceil((Math.max(s.ax, s.bx) + R) / PAS);
        i++
      )
        for (
          let j = Math.floor((Math.min(s.ay, s.by) - R) / PAS);
          j <= Math.ceil((Math.max(s.ay, s.by) + R) / PAS);
          j++
        )
          if (ecartScene(s, (i + 0.5) * PAS, (j + 0.5) * PAS) < R + PAS)
            cases.set(`${i},${j}`, [i, j]);
    }
    const pts: number[] = [];
    const num = new Map<string, number>();
    const index: number[] = [];
    const sommet = (i: number, j: number) => {
      const k = `${i},${j}`;
      let n = num.get(k);
      if (n !== undefined) return n;
      const [x, y] = [i * PAS, j * PAS];
      // la profondeur décroît vers le bord de la zone : l'eau s'y perd dans la rue, sans marche
      let p = 0;
      for (const s of scenes) {
        const d = ecartScene(s, x, y) / rayon(s);
        p = Math.max(p, NIVEAU[s.portee] * (1 - THREE.MathUtils.smoothstep(d, 0.5, 1)));
      }
      n = pts.length / 4;
      pts.push(x, y, altitudeSol(x, y), p);
      num.set(k, n);
      return n;
    };
    for (const [i, j] of cases.values()) {
      const [a, b, c, d] = [sommet(i, j), sommet(i + 1, j), sommet(i + 1, j + 1), sommet(i, j + 1)];
      index.push(a, b, c, a, c, d);
    }
    this.eau.geometry.dispose();
    const g = new THREE.BufferGeometry();
    // x, y, altitude du sol, profondeur voulue : une seule donnée par sommet
    const a = new THREE.InterleavedBuffer(new Float32Array(pts), 4);
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(a, 3, 0));
    g.setAttribute('aProf', new THREE.InterleavedBufferAttribute(a, 1, 3));
    g.setIndex(index);
    this.eau.geometry = g;
    this.eau.visible = index.length > 0;
  }
}

function matiereEau() {
  return new THREE.ShaderMaterial({
    ...FONDU,
    side: THREE.DoubleSide,
    uniforms: U_COMMUNS,
    vertexShader: /* glsl */ `
      attribute float aProf;
      varying vec3 vP;
      varying float vProf;
      varying vec3 vCam;
      ${GLSL_COMMUN}
      void main() {
        // l'eau monte quand la scène arrive, redescend quand elle s'efface
        float k = smoothstep(0.0, 0.75, ambianceEn(position.xy).x);
        vProf = aProf * k;
        vP = position + vec3(0.0, 0.0, vProf - 0.05);
        vCam = (modelMatrix * vec4(cameraPosition, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(vP, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vP;
      varying float vProf;
      varying vec3 vCam;
      ${GLSL_COMMUN}
      // les gouttes : un anneau par case, qui s'ouvre puis disparaît (pente de la surface)
      vec2 anneaux(vec2 p, float graine) {
        vec2 c = floor(p);
        vec2 s = vec2(0.0);
        for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
          vec2 q = c + vec2(i, j);
          float a = aleaJ(q + graine);
          float t = fract(uJeuT * 0.55 + a);
          vec2 d = p - q - 0.5 - 0.35 * (vec2(aleaJ(q + 7.0), aleaJ(q + 13.0)) - 0.5);
          float l = length(d);
          float o = (l - t * 0.75) * 16.0;
          s += d / max(l, 0.02) * sin(clamp(o, -3.14, 3.14)) * (1.0 - t) * (1.0 - t) * step(abs(o), 3.14);
        }
        return s;
      }
      void main() {
        if (vProf < 0.06) discard;
        vec3 vue = vP - vCam;
        float d = length(vue);
        vue /= d;
        float pres = 1.0 - smoothstep(350.0, 900.0, d);
        // la surface : des vaguelettes lentes, et les ronds de la pluie quand on est près
        vec2 q = vP.xy;
        vec2 pente = 0.05 * vec2(
          sin(q.x * 0.55 + uJeuT * 0.9 + 2.0 * bruitJ(q * 0.15)) + 0.6 * sin(q.y * 0.9 - uJeuT * 1.1),
          cos(q.y * 0.5 - uJeuT * 0.8 + 2.0 * bruitJ(q * 0.15 + 9.0)) + 0.6 * cos(q.x * 0.8 + uJeuT));
        if (pres > 0.0) pente += pres * 0.16 * (anneaux(q * 0.4, 1.0) + anneaux(q * 0.63 + 5.0, 3.0));
        vec3 n = normalize(vec3(pente, 1.0));
        vec3 e = etats(quartierEn(q).x);
        float o = e.x > 0.01 ? ombreEn(vP + vec3(0.0, 0.0, 0.5)) : 1.0;
        // au ras de l'eau on voit le ciel, d'en haut on voit le fond
        float f = 0.06 + 0.94 * pow(1.0 - max(dot(n, -vue), 0.0), 4.0);
        vec3 fond = mix(${glsl('#8DB9D2')}, ${glsl('#2F78B4')}, smoothstep(0.2, 3.4, vProf))
                  * (e.x * (0.6 + 0.35 * o) + 0.34 * e.y + 0.2 * e.z);
        // des bandes d'écume fines, poussées par le courant
        float ec = bruitJ(q * vec2(0.22, 0.22) + vec2(uJeuT * 0.12, 0.0)) - bruitJ(q * 0.5 - uJeuT * 0.08);
        fond += 0.14 * (1.0 - smoothstep(0.0, 0.05 + 0.5 * fwidth(ec), abs(ec))) * (e.x + 0.25);
        vec3 ciel = ${glsl('#B7C6DA')} * 0.85 * e.x + ${glsl('#7F6FA8')} * 0.4 * e.y + ${glsl('#33427C')} * 0.4 * e.z;
        vec3 c = mix(fond, ciel, f);
        vec3 r = reflect(vue, n);
        c += ${glsl('#FFE9C8')} * pow(max(dot(r, normalize(mix(LUNE, SOLEIL, e.x))), 0.0), 60.0) * (0.5 * e.x * o + 0.1 * e.y + 0.25 * e.z);
        c = mix(c, brume(), 1.0 - exp(-d * densite()));
        // le bord de la nappe se perd dans la rue ; un liseré clair dit où elle s'arrête
        float a = smoothstep(0.06, 0.7, vProf) * mix(0.8, 0.95, f);
        gl_FragColor = vec4(c * a, a);
      }`,
  });
}
