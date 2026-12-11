// Le sol de nuit : une grille qui suit le relief, teintée par le plan (chaussées, eau, végétation),
// éclairée par les réverbères et par la lumière des balades. Chaussée un peu mouillée : elle renvoie
// davantage les lumières. L'eau de l'Orb et du canal reflète les berges en tremblant.
import * as THREE from 'three';
import { B, glsl } from './donnees';
import { GLSL_JOUR, GLSL_TETES, U_JOUR, U_TETES } from './jour';
import { altitude, GRILLE_SOL } from './relief';

export function construireSol(plan: THREE.Texture, lampes: THREE.Texture, traces: THREE.Texture) {
  const { E, N } = GRILLE_SOL;
  const g = new THREE.PlaneGeometry(2 * E, 2 * E, N, N);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setZ(i, altitude(p.getX(i), p.getY(i)) - 0.05);
  g.computeBoundingSphere();
  const uniforms = {
    ...U_JOUR,
    ...U_TETES,
    uPlan: { value: plan },
    uLampes: { value: lampes },
    uTraces: { value: traces },
    uTemps: { value: 0 },
    uCentre: { value: new THREE.Vector2() },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec3 vP;
      varying float vDist;
      void main() {
        vP = position;
        vec4 m = modelMatrix * vec4(position, 1.0);
        vDist = distance(m.xyz, cameraPosition);
        gl_Position = projectionMatrix * viewMatrix * m;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uPlan;
      uniform sampler2D uLampes;
      uniform sampler2D uTraces;
      uniform float uTemps;
      uniform vec2 uCentre;
      varying vec3 vP;
      varying float vDist;
      ${GLSL_JOUR}
      ${GLSL_TETES}
      // les ronds de la pluie : un par case, qui grandit et s'efface
      float ronds(vec2 p, float px) {
        float s = 0.0;
        for (int k = 0; k < 2; k++) {
          vec2 q = p * (k == 0 ? 0.42 : 0.61) + float(k) * 17.3;
          vec2 c = floor(q);
          float a = aleaJ(c);
          float t = fract(uJeuT * 0.55 + a);
          float r = length(fract(q) - 0.5 - 0.25 * (vec2(a, aleaJ(c + 5.0)) - 0.5));
          s += (1.0 - smoothstep(0.02, 0.06 + px * 0.4, abs(r - 0.42 * t))) * (1.0 - t) * smoothstep(0.0, 0.1, t);
        }
        return s * (1.0 - smoothstep(0.35, 0.9, px));
      }
      float h12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float bruit(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h12(i), h12(i + vec2(1, 0)), f.x), mix(h12(i + vec2(0, 1)), h12(i + vec2(1, 1)), f.x), f.y);
      }
      // bruit filtré : plus fin que le pixel, il devient sa moyenne (sinon, vu de loin et en
      // biais, il crée des vagues qui ondulent quand la caméra bouge)
      float bruitF(vec2 p) {
        vec2 w = fwidth(p);
        return mix(bruit(p), 0.5, smoothstep(0.25, 0.75, max(w.x, w.y)));
      }
      void main() {
        vec2 uv = (vP.xy + ${B.toFixed(1)}) / ${(2 * B).toFixed(1)};
        float dedans = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
        vec2 qe = quartierEn(vP.xy);
        vec3 e = etats(qe.x);
        float allumage = smoothstep(0.2, 0.55, qe.x);
        vec3 pl = texture2D(uPlan, uv).rgb * dedans;
        vec3 lamp = texture2D(uLampes, uv).rgb * dedans * allumage;
        vec3 tr = texture2D(uTraces, uv).rgb * dedans;
        float pave = smoothstep(0.18, 0.42, pl.r);
        float asphalte = smoothstep(0.6, 0.9, pl.r);
        float eau = smoothstep(0.4, 0.6, pl.g) * (1.0 - asphalte);
        float vert = pl.b;

        // matières : de jour leurs vraies teintes, la nuit plus sourdes
        // grain de la terre, discret : vu en biais, un bruit large s'étire en vagues
        float gr = 0.5 + (bruitF(vP.xy * 0.35) * 0.6 + bruitF(vP.xy * 0.05) * 0.4 - 0.5) * 0.55;
        vec3 terre = mix(mix(${glsl('#A99C84')}, ${glsl('#BBAE95')}, gr), mix(${glsl('#4B463E')}, ${glsl('#57524A')}, gr), e.z);
        vec3 herbe = mix(mix(${glsl('#6E8A4E')}, ${glsl('#5A7A42')}, gr), mix(${glsl('#26321F')}, ${glsl('#1D2819')}, gr), e.z);
        vec3 dalle = mix(${glsl('#C9BFAD')}, ${glsl('#625D57')}, e.z);
        vec3 enrobe = mix(${glsl('#6A6C72')}, ${glsl('#2E3036')}, e.z);
        vec3 alb = mix(terre, herbe, vert);
        alb = mix(alb, dalle, pave);
        alb = mix(alb, enrobe, asphalte);

        // l'émotion dominante du quartier, large et floue au sol, plus légère le jour
        vec4 emo = emotionEn(vP.xy, false);
        // la chaussée en prend moins : le tracé doit s'en détacher
        float k = emo.a * (1.0 - eau) * mix(0.7, 0.62, e.x) * (1.0 - 0.6 * asphalte);
        alb = teinter(alb, emo.rgb, k);
        // rue empruntée : la couleur de son dernier passage, de jour aussi
        vec4 rue = teinteRue(tr);
        alb = teinter(alb, rue.rgb, rue.a * 0.6 * e.x * (1.0 - eau));

        vec4 amb = ambianceEn(vP.xy);
        float mpx = max(fwidth(vP.x), fwidth(vP.y));
        // dégoût : la coulée arrive dans la rue et s'étale en flaques
        float flaque = 0.0;
        if (amb.w > 0.01) {
          float fn = bruitJ(vP.xy * 0.22) * 0.65 + bruitJ(vP.xy * 0.6 + 3.0) * 0.35;
          flaque = smoothstep(0.0, 0.08 + mpx * 0.2, fn - 1.08 + 0.62 * amb.w) * (1.0 - eau);
          alb = mix(alb, mix(${glsl('#5F7A1C')}, ${glsl('#9FB833')}, smoothstep(0.0, 0.25, fn - 1.0 + 0.62 * amb.w)), flaque);
        }
        // tristesse : le sol est trempé, plus sombre
        alb *= 1.0 - 0.45 * amb.x * (1.0 - eau);

        float o = e.x > 0.01 ? ombreEn(vP + vec3(0.0, 0.0, 0.3)) : 1.0;
        vec3 L = durcir(lumiereCiel(vec3(0.0, 0.0, 1.0), e, o), vP.xy, o, e);
        L *= 1.0 - 0.42 * amb.x * e.x;   // le nuage cache le soleil
        L += lueurFeu(amb.z, 0.0) * mix(1.9, 0.8, e.x);
        L = neutre(L, 0.8 * k * (1.0 - e.x));
        L += lamp * 20.0;
        vec3 lt = lueurTetes(vP, vec3(0.0, 0.0, 1.0)) * (1.0 - 0.85 * e.x);
        L += tr * 5.0 + lt * 9.0;
        vec3 col = alb * L + lueur(emo.rgb) * k * (0.07 * e.y + 0.08 * e.z);
        // chaussée mouillée la nuit : un reflet des lumières, moucheté
        float moir = 0.55 + 0.45 * bruitF(vP.xy * 0.9);
        col += (lamp * 0.9 + tr * 0.5 + lt * 0.8) * asphalte * moir * (1.0 - e.x);

        col += brume() * flaque * 0.12;
        // l'averse : un reflet du ciel et des ronds qui s'élargissent
        if (amb.x > 0.01) {
          vec3 ciel = ${glsl('#8FA3BC')} * 0.5 * e.x + ${glsl('#4458A8')} * 0.2 * e.y + ${glsl('#5A6EA8')} * 0.09 * e.z;
          col += ciel * amb.x * (0.35 + 0.9 * ronds(vP.xy, mpx)) * (1.0 - eau);
        }

        // eau : de jour le ciel et un peu de vert ; la nuit les reflets tremblés des berges
        if (eau > 0.01) {
          float onde = bruit(vec2(vP.x * 0.09, vP.y * 0.09 + uTemps * 0.25)) * 0.6 + bruitF(vP.xy * 0.4 + uTemps * 0.6) * 0.4;
          vec2 dec = vec2(onde - 0.5) * 0.004;
          vec3 refl = textureLod(uLampes, uv + dec, 2.5).rgb * allumage * 1.9 + textureLod(uTraces, uv + dec, 1.5).rgb * 1.2;
          vec3 jour = ${glsl('#4F7F86')} * (0.55 + 0.45 * o) * (0.75 + 0.5 * onde) + ${glsl('#B9CCE0')} * 0.12 * onde;
          vec3 crep = ${glsl('#2A2F5E', 0.5)} + ${glsl('#FF8E6A', 0.18)} * onde * onde;
          vec3 nuit = ${glsl('#0A0F22', 0.9)};
          vec3 ceau = jour * e.x + crep * e.y + nuit * e.z + refl * (0.35 + 0.9 * onde * onde);
          col = mix(col, ceau, eau);
        }
        col = brouillard(col, amb.y, vP.xy, 0.0, e);
        float bord = 1.0 - smoothstep(1350.0, 2000.0, distance(vP.xy, uCentre));
        col = mix(col * mix(0.2, 1.0, bord), mix(brume(), col, bord), e.x);
        float f = 1.0 - exp(-vDist * densite());
        gl_FragColor = vec4(mix(col, brume(), f), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  // après les bâtiments : le sol caché sous un toit n'est pas calculé pour rien
  mesh.renderOrder = 5;
  return { mesh, uniforms };
}

/** Têtes des réverbères : de petits points chauds, à 6,5 m, que le halo fait briller. */
export function construireTetes(
  lampes: { x: number; y: number; sorte: number; force: number }[],
  teintes: string[],
) {
  const pos = new Float32Array(lampes.length * 3);
  const coul = new Float32Array(lampes.length * 3);
  const cols = teintes.map((t) => new THREE.Color(t));
  lampes.forEach((l, i) => {
    pos.set([l.x, l.y, altitude(l.x, l.y) + (l.sorte === 2 ? 4.2 : 6.5)], 3 * i);
    const c = cols[l.sorte]!;
    coul.set([c.r * l.force, c.g * l.force, c.b * l.force], 3 * i);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aCoul', new THREE.BufferAttribute(coul, 3));
  const uniforms = {
    ...U_JOUR,
    uEchelle: { value: 800 },
    uCentre: { value: new THREE.Vector2() },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute vec3 aCoul;
      uniform float uEchelle;
      uniform vec2 uCentre;
      varying vec3 vC;
      ${GLSL_JOUR}
      void main() {
        float bord = 1.0 - smoothstep(1350.0, 2000.0, distance(position.xy, uCentre));
        float allumage = smoothstep(0.2, 0.55, quartierEn(position.xy).x);
        vec4 mv = viewMatrix * modelMatrix * vec4(position, 1.0);
        float d = -mv.z;
        float taille = uEchelle * 2.2 / d;
        // jamais moins de 4 px : un point plus petit scintille quand la caméra tourne ;
        // l'éclat baisse d'autant (même énergie)
        gl_PointSize = max(taille, 4.0);
        float k = min(1.0, taille / 4.0);
        vC = aCoul * (1.6 + 3.0 * k) * k * exp(-d * densite() * 0.6) * bord * bord * allumage;
        if (allumage < 0.01) gl_PointSize = 0.0;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vC;
      void main() {
        vec2 q = gl_PointCoord - 0.5;
        float r = length(q) * 2.0;
        float a = exp(-r * r * 5.0);
        gl_FragColor = vec4(vC * a, 1.0);
      }`,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  return { points: pts, uniforms };
}
