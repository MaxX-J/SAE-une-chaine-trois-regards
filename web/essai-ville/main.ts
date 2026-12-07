// Essai du rendu de la ville en Three.js, caméra orthographique fixe (prototype, pas la version finale).
import * as THREE from 'three';
import manifeste from '../../docs/bible-da/assets/batiments/manifest.json';
import { lireVille, type Ville, type Couche } from './lire-ville';
import {
  creerCamera,
  cadrer,
  ecartCalage,
  versEcran,
  versSol,
  placerMonde,
  type Vue,
} from './projection';
import { construireBatiments, type Batiments, type Teinte } from './batiments';
import { construireSol, type Sol } from './sol';
import {
  chargerDessin,
  groupeSprites,
  ajouterPose,
  type Dessin,
  type GroupeSprites,
  type Pose,
} from './sprites';
import { placerDecor, hasard } from './decor';
import { creerQuartiers, quartierDe, type Quartier } from './quartiers';
import { iso } from './geo';
import { EMOTIONS, EMOTION, FENETRE_NUIT, SAISON, SAISONS, hex, type Emotion } from './couleurs';

const SVG = import.meta.glob(
  [
    '../../docs/bible-da/assets/batiments/{reperes,vegetation}/*.svg',
    '../../docs/bible-da/assets/batiments/vie/**/*.svg',
    '../../docs/bible-da/assets/batiments/generiques/maison-ville-r{2,3}-a-*.svg',
  ],
  { query: '?url', import: 'default', eager: true },
) as Record<string, string>;
const svg = (f: string) => {
  const u = SVG[`../../docs/bible-da/assets/batiments/${f}`];
  if (!u) throw new Error(`SVG introuvable : ${f}`);
  return u;
};

const params = new URLSearchParams(location.search);
const JEU = params.get('jeu') === 'commune' ? 'commune' : 'secteur';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const t0 = performance.now();
const temps: Record<string, number> = {};
const etape = (nom: string, debut: number) => (temps[nom] = performance.now() - debut);

// ---------- rendu ----------
THREE.ColorManagement.enabled = false;
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(Math.min(window.devicePixelRatio, Number(params.get('dpr') ?? 2)));
renderer.setClearColor(0xf6f1e6);
$('scene').appendChild(renderer.domElement);
const gl = renderer.getContext();
const infoGpu = gl.getExtension('WEBGL_debug_renderer_info');
const GPU = infoGpu ? String(gl.getParameter(infoGpu.UNMASKED_RENDERER_WEBGL)) : 'inconnu';

const scene = new THREE.Scene();
const monde = new THREE.Group();
placerMonde(monde);
scene.add(monde);
const sceneCalage = new THREE.Scene();
const mondeCalage = new THREE.Group();
placerMonde(mondeCalage);
sceneCalage.add(mondeCalage);
const camera = creerCamera();
const vue: Vue = { cx: 120, cy: 60, zoom: 0.045 };
let calage = false;

// ---------- quartiers et messages simulés ----------
const quartiers = creerQuartiers();
interface Message {
  emotion: Emotion;
  valence: number;
  intensite: number;
}
const parQuartier: Message[][] = quartiers.map(() => []);

function recalculerQuartier(q: Quartier, ms: Message[]) {
  if (!ms.length) return;
  const val = ms.reduce((s, m) => s + m.valence, 0) / ms.length;
  q.lumiere = val >= 0.12 ? 0 : val <= -0.12 ? 1 : 0.5;
  const compte = new Map<Emotion, number>();
  let meilleure: Emotion = 'neutre';
  let max = 0;
  ms.forEach((m) => {
    const c = (compte.get(m.emotion) ?? 0) + 1;
    compte.set(m.emotion, c);
    if (c >= max) {
      max = c;
      meilleure = m.emotion; // à égalité, la plus récente
    }
  });
  q.emotion = meilleure;
  q.force = ms.reduce((s, m) => s + m.intensite, 0) / ms.length;
  q.messages = ms.length;
}

// ---------- chargement ----------
let ville: Ville;
let bat: Batiments;
let sol: Sol;
const groupes: GroupeSprites[] = [];
const platanes: GroupeSprites[] = [];
const incongrus: GroupeSprites[] = [];
let groupeDecor: THREE.Group | undefined;
let octetsSvg = 0;
let octetsDonnees = 0;

const REPERES: Record<string, [number, number]> = {
  'cathedrale-saint-nazaire': [43.3415, 3.21005],
  'hotel-de-ville': [43.34299, 3.21357],
  halles: [43.34357, 3.21218],
  'allees-paul-riquet': [43.34213, 3.21749],
  'pont-vieux': [43.3392, 3.20773],
  gare: [43.3361, 3.21878],
  'cimetiere-vieux': [43.35053, 3.21379],
  polygone: [43.33555, 3.22552],
  arenes: [43.34341, 3.22877],
  'ecluses-fonseranes': [43.3303, 3.19864],
};

async function charger() {
  let d = performance.now();
  const base = `${import.meta.env.BASE_URL}essai-ville/donnees/${JEU}`;
  let rep = await fetch(`${base}.bin`);
  let buf: ArrayBuffer;
  if (rep.ok) buf = await rep.arrayBuffer();
  else {
    // version en ligne (artefact) : le même binaire, écrit en base64 dans un .txt
    rep = await fetch(`${base}.b64.txt`);
    const b = atob((await rep.text()).trim());
    buf = Uint8Array.from(b, (c) => c.charCodeAt(0)).buffer;
  }
  octetsDonnees = buf.byteLength;
  etape('Téléchargement des emprises', d);
  d = performance.now();
  ville = lireVille(buf);
  etape('Lecture du binaire', d);

  // 60 messages au hasard pour que la ville ne soit pas vide au départ
  const r = hasard(7);
  for (let i = 0; i < 60; i++) simulerMessage(r, false);

  d = performance.now();
  const teintes: Teinte[] = manifeste.generiques.map((g) => ({
    mur: g.couleurs.wall,
    volet: g.couleurs.shut ?? '#7d97ab',
    toit: 'tile' in g.couleurs ? (g.couleurs as { tile: string }).tile : undefined,
  }));
  const exclusions = manifeste.reperes.map((rp) => {
    const [lat, lon] = REPERES[rp.id]!;
    const [x, y] = iso(lon, lat);
    return { x, y, demiX: rp.emprise_m[0]! / 2, demiY: rp.emprise_m[1]! / 2 };
  });
  bat = construireBatiments(ville.bat, quartiers, teintes, exclusions);
  monde.add(bat.mesh);
  etape('Volumes des bâtiments', d);
  d = performance.now();
  bat.mesh.geometry.computeBoundingBox();
  sol = construireSol(ville, quartiers, bat.mesh.geometry.boundingBox!);
  monde.add(sol.mesh);
  etape('Sol, rues, eau', d);
  majQuartiers(true);
  premiereVille = performance.now(); // la ville s'affiche sans attendre les sprites

  d = performance.now();
  const charge = (id: string, f: { jour: string; nuit: string }, e: number) =>
    chargerDessin(id, svg(f.jour), svg(f.nuit), e).then((x) => ((octetsSvg += x.octets), x));
  const [reperes, vegetation, personnages, mobilier, inc, calageDessins] = await Promise.all([
    Promise.all(manifeste.reperes.map((x) => charge(x.id, x.fichiers, 2))),
    Promise.all(
      manifeste.vegetation
        .filter((x) => x.id !== 'platane' && x.id !== 'lampadaire')
        .map((x) => charge(x.id, x.fichiers, 4)),
    ),
    Promise.all(manifeste.personnages.map((x) => charge(x.id, x.fichiers, 6))),
    Promise.all(
      manifeste.mobilier
        .filter((x) => !x.id.startsWith('lampadaire-g'))
        .map((x) => charge(x.id, x.fichiers, 4)),
    ),
    Promise.all(manifeste.incongrus.map((x) => charge(x.id, x.fichiers, 4))),
    Promise.all(
      ['maison-ville-r2', 'maison-ville-r3'].map((id) =>
        charge(id, { jour: `generiques/${id}-a-jour.svg`, nuit: `generiques/${id}-a-nuit.svg` }, 3),
      ),
    ),
  ]);
  etape('Rastérisation des SVG', d);
  d = performance.now();
  for (const dr of reperes) {
    const [lat, lon] = REPERES[dr.id]!;
    const [x, y] = iso(lon, lat);
    const g = groupeSprites(dr, [{ x, y, quartier: quartierDe(quartiers, x, y) }]);
    monde.add(g.mesh);
    groupes.push(g);
  }
  const decorG = new THREE.Group();
  groupeDecor = decorG;
  monde.add(decorG);
  const platDessins = mobilier.filter((m) => m.id.startsWith('platane-'));
  const autresMobilier = mobilier.filter((m) => !m.id.startsWith('platane-'));
  const decor = placerDecor(
    ville,
    quartiers,
    { platanes: 6000, parcs: 1500, passants: 4000, mobilier: 2500 },
    { parcs: vegetation.length, passants: personnages.length, mobilier: autresMobilier.length },
  );
  decor.platanes.forEach((p) => (p.saison = SAISON[quartiers[p.quartier]!.emotion]));
  for (const s of SAISONS) {
    const dr = platDessins.find((m) => m.id === `platane-${s}`)!;
    const g = groupeSprites(dr, decor.platanes);
    g.uniforms.uSaison!.value = SAISONS.indexOf(s);
    platanes.push(g);
  }
  const ajouterGroupe = (dr: Dessin, poses: Pose[]) => {
    const g = groupeSprites(dr, poses);
    decorG.add(g.mesh);
    groupes.push(g);
  };
  platanes.forEach((g) => {
    decorG.add(g.mesh);
    groupes.push(g);
  });
  vegetation.forEach((dr, i) => ajouterGroupe(dr, decor.arbresParcs[i]!));
  personnages.forEach((dr, i) => ajouterGroupe(dr, decor.passants[i]!));
  autresMobilier.forEach((dr, i) => ajouterGroupe(dr, decor.mobilier[i]!));
  for (const dr of inc) {
    const g = groupeSprites(dr, [], 1, 64);
    decorG.add(g.mesh);
    groupes.push(g);
    incongrus.push(g);
  }
  etape('Sprites (repères et décor)', d);
  construireCalage(calageDessins);
  majQuartiers(true);
  premiere = performance.now();
}
let premiere = 0;
let premiereVille = 0;

// ---------- calage : les volumes Three.js contre les SVG ----------
function construireCalage(dessins: Dessin[]) {
  const rect = (cx: number, cy: number, w: number, d: number) => [
    [cx - w / 2, cy - d / 2],
    [cx + w / 2, cy - d / 2],
    [cx + w / 2, cy + d / 2],
    [cx - w / 2, cy + d / 2],
  ];
  // maison de ville R+2 : 8 × 9 m, rez 3,4 m + 2 étages de 3 m ; R+3 : 7 × 10 m, rez 3,5 m (ici 3,4)
  const formes = [
    { c: [0, 0], w: 8, d: 9, etages: 3, dessin: dessins[0]! },
    { c: [14, -14], w: 7, d: 10, etages: 4, dessin: dessins[1]! },
  ];
  const pts: number[] = [];
  const debut = [0];
  const attr: number[] = [];
  for (const f of formes) {
    for (const p of rect(f.c[0]!, f.c[1]!, f.w, f.d)) pts.push(...p);
    debut.push(pts.length / 2);
    attr.push(f.etages);
  }
  const couche: Couche = {
    n: formes.length,
    debut: Uint32Array.from(debut),
    attr: Uint16Array.from(attr),
    pts: Float32Array.from(pts),
  };
  const qs = creerQuartiers();
  const b = construireBatiments(
    couche,
    qs,
    [{ mur: '#d8a466', volet: '#7d97ab', toit: '#c46a43' }],
    [],
  );
  b.uniforms.uDetail!.value = 1;
  mondeCalage.add(b.mesh);
  const lignes: number[] = [];
  for (const f of formes) {
    const h = 3.4 + 3 * (f.etages - 1);
    const r = rect(f.c[0]!, f.c[1]!, f.w, f.d);
    for (let i = 0; i < 4; i++) {
      const [ax, ay] = r[i]!;
      const [bx, by] = r[(i + 1) % 4]!;
      lignes.push(ax!, ay!, 0, bx!, by!, 0, ax!, ay!, h, bx!, by!, h, ax!, ay!, 0, ax!, ay!, h);
    }
    const g = groupeSprites(f.dessin, [{ x: f.c[0]!, y: f.c[1]!, quartier: 0 }], 0.55);
    g.mesh.renderOrder = 30;
    (g.mesh.material as THREE.ShaderMaterial).depthTest = false;
    mondeCalage.add(g.mesh);
  }
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute(lignes, 3));
  const ls = new THREE.LineSegments(
    lg,
    new THREE.LineBasicMaterial({ color: 0x140f1e, depthTest: false }),
  );
  ls.renderOrder = 40;
  mondeCalage.add(ls);
  const plan = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 200),
    new THREE.MeshBasicMaterial({ color: 0xf6f1e6, depthWrite: false }),
  );
  mondeCalage.add(plan);
}

// ---------- simulation d'un message ----------
interface Balade {
  pts: [number, number][];
  emotion: Emotion;
}
const balades: Balade[] = [];
let finBalade: [number, number] = iso(3.21005, 43.3415);
const animations: { b: number; de: number; vers: number; t: number }[] = [];

function simulerMessage(r: () => number, visible = true) {
  const qi = Math.floor(r() * quartiers.length);
  const emotion = EMOTIONS[Math.floor(r() * EMOTIONS.length)]!;
  const m: Message = { emotion, valence: r() * 2 - 1, intensite: 0.25 + r() * 0.75 };
  const ms = parQuartier[qi]!;
  ms.push(m);
  if (ms.length > 20) ms.shift();
  recalculerQuartier(quartiers[qi]!, ms);
  if (!visible || !bat) return;
  // 1 à 3 étapes dans le quartier : les bâtiments visités gagnent un étage et s'allument
  const etapes: [number, number][] = [finBalade];
  const nb = 1 + Math.floor(r() * 3);
  for (let k = 0, essais = 0; k < nb && essais < 4000; essais++) {
    const b = Math.floor(r() * bat.n);
    if (!bat.visible[b] || bat.quartier[b] !== qi) continue;
    k++;
    const de = bat.etat[b * 4]!;
    if (de < 4) animations.push({ b, de, vers: de + 1, t: 0 });
    bat.etat[b * 4 + 1] = 1;
    etapes.push([bat.cx[b]!, bat.cy[b]!]);
  }
  if (etapes.length > 1) {
    balades.push({ pts: etapes, emotion });
    finBalade = etapes[etapes.length - 1]!;
    if (r() < 0.25 && incongrus.length) {
      const g = incongrus[Math.floor(r() * incongrus.length)]!;
      const [x, y] = finBalade;
      ajouterPose(g, { x: x + 6, y: y + 6, quartier: qi });
    }
  }
  bat.texEtat.needsUpdate = true;
  majQuartiers(true);
}

// ---------- mise à jour des quartiers (jour, crépuscule, nuit ; émotion) ----------
let spritesSales = true;
function majQuartiers(force = false) {
  if (!bat) return;
  const u = bat.uniforms;
  const lum = u.uLum!.value as Float32Array;
  const lumSol = sol.uniforms.uLum!.value as Float32Array;
  quartiers.forEach((q, i) => {
    lum[i] = q.lumiereVue;
    lumSol[i] = q.lumiereVue;
    const [r, g, b] = hex(EMOTION[q.emotion]);
    // la colère ne teinte pas les toits (la tuile est déjà rouge) : elle passe au sol et dans les rues
    (u.uEmo!.value as THREE.Vector4[])[i]!.set(r, g, b, q.emotion === 'colere' ? 0 : q.force);
    (sol.uniforms.uEmoSol!.value as THREE.Vector4[])[i]!.set(
      r,
      g,
      b,
      q.force * (q.emotion === 'colere' ? 0.32 : 0.2),
    );
    (u.uFen!.value as THREE.Vector3[])[i]!.set(...hex(FENETRE_NUIT[q.emotion]));
    (u.uAllume!.value as Float32Array)[i] = Math.min(0.85, (q.messages / 20) * 0.85);
  });
  if (force) spritesSales = true;
  if (spritesSales) {
    for (const g of groupes) {
      g.poses.forEach((p, i) => (g.etat.array[i] = quartiers[p.quartier]!.lumiereVue));
      g.etat.needsUpdate = true;
    }
    for (const g of platanes) {
      const s = g.mesh.geometry.getAttribute('aSaison') as THREE.InstancedBufferAttribute;
      g.poses.forEach((p, i) => (s.array[i] = SAISON[quartiers[p.quartier]!.emotion]));
      s.needsUpdate = true;
    }
    spritesSales = false;
  }
}

// ---------- interaction : glisser pour se déplacer, molette pour zoomer, clic pour faire pousser ----------
const canvas = renderer.domElement;
let glisse: { x: number; y: number; cx: number; cy: number; bouge: boolean } | null = null;
canvas.addEventListener('pointerdown', (e) => {
  glisse = { x: e.clientX, y: e.clientY, cx: vue.cx, cy: vue.cy, bouge: false };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!glisse) return;
  const dx = e.clientX - glisse.x;
  const dy = e.clientY - glisse.y;
  if (Math.hypot(dx, dy) > 4) glisse.bouge = true;
  // déplacement écran -> déplacement au sol (inverse de la projection 2:1)
  const X = -dx / vue.zoom / 10;
  const Y = (-dy / vue.zoom / 10) * 2;
  vue.cx = glisse.cx + (X + Y) / 2;
  vue.cy = glisse.cy + (Y - X) / 2;
});
canvas.addEventListener('pointerup', (e) => {
  if (glisse && !glisse.bouge) cliquer(e);
  glisse = null;
});
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const [ax, ay] = versSol(vue, w, h, e.offsetX, e.offsetY);
    vue.zoom = THREE.MathUtils.clamp(vue.zoom * Math.exp(-e.deltaY * 0.0015), 0.02, 4);
    const [bx, by] = versSol(vue, w, h, e.offsetX, e.offsetY);
    vue.cx += ax - bx;
    vue.cy += ay - by;
  },
  { passive: false },
);
const raycaster = new THREE.Raycaster();
function cliquer(e: PointerEvent) {
  if (!bat || calage) return;
  const ndc = new THREE.Vector2(
    (e.offsetX / canvas.clientWidth) * 2 - 1,
    -(e.offsetY / canvas.clientHeight) * 2 + 1,
  );
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObject(bat.mesh, false)[0];
  if (!hit?.face) return;
  const b = Math.round(bat.mesh.geometry.getAttribute('aInfo').getX(hit.face.a));
  const de = bat.etat[b * 4]!;
  animations.push({ b, de, vers: Math.min(de + 1, 10), t: 0 });
  bat.etat[b * 4 + 1] = 1;
  bat.texEtat.needsUpdate = true;
  $('etat').textContent =
    `Bâtiment ${b} : ${bat.etages[b]} niveaux d'origine, +${Math.min(de + 1, 10)} étage(s)`;
}

// ---------- couche SVG des balades, par-dessus le canevas ----------
const calqueBalades = $('balades') as unknown as SVGSVGElement;
function dessinerBalades(w: number, h: number) {
  calqueBalades.setAttribute('viewBox', `0 0 ${w} ${h}`);
  if (calage || !$<HTMLInputElement>('voirBalades').checked) {
    calqueBalades.innerHTML = '';
    return;
  }
  const recentes = balades.slice(-12);
  let html = '';
  recentes.forEach((b, i) => {
    const d = b.pts
      .map(
        ([x, y], k) =>
          `${k ? 'L' : 'M'}${versEcran(vue, w, h, x, y)
            .map((v) => v.toFixed(1))
            .join(' ')}`,
      )
      .join(' ');
    const derniere = i === recentes.length - 1;
    const ep = derniere ? 5 : 2.5;
    const op = 0.35 + (0.65 * (i + 1)) / recentes.length;
    html += `<path d="${d}" stroke="#1C2140" stroke-width="${ep + 2.5}" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity="${op * 0.8}"/>`;
    html += `<path d="${d}" stroke="${EMOTION[b.emotion]}" stroke-width="${ep}" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity="${op}"/>`;
    if (derniere) {
      const [px, py] = versEcran(vue, w, h, ...b.pts[b.pts.length - 1]!);
      html += `<circle cx="${px}" cy="${py}" r="7" fill="${EMOTION[b.emotion]}" stroke="#1C2140" stroke-width="2"/>`;
    }
  });
  calqueBalades.innerHTML = html;
}

// ---------- mesures ----------
let derniere = performance.now();
let fpsAffiche = 0;
let compteur = 0;
let debutSeconde = performance.now();
let mesure: { debut: number; phase: number; deltas: number[][] } | null = null;
const PHASES = [
  { nom: 'Vue d’ensemble, sans bouger', duree: 4000 },
  { nom: 'Déplacement, ville entière', duree: 5000 },
  { nom: 'Zoom jusqu’aux façades', duree: 5000 },
  { nom: 'Au zoom, déplacement + 2 messages/s', duree: 6000 },
];
function cameraMesure(phase: number, k: number) {
  const [cx0, cy0] = iso(3.214, 43.3415);
  if (phase === 0) Object.assign(vue, { cx: 120, cy: 60, zoom: 0.045 });
  if (phase === 1)
    Object.assign(vue, {
      cx: cx0 + Math.cos(k * 6.28) * 700,
      cy: cy0 + Math.sin(k * 6.28) * 700,
      zoom: 0.05,
    });
  if (phase === 2) Object.assign(vue, { cx: cx0, cy: cy0, zoom: 0.05 * Math.pow(1.2 / 0.05, k) });
  if (phase === 3)
    Object.assign(vue, {
      cx: cx0 + Math.cos(k * 6.28) * 120,
      cy: cy0 + Math.sin(k * 6.28) * 120,
      zoom: 1.2,
    });
}
const rMesure = hasard(99);
let dernierMessageMesure = 0;
function lancerMesure() {
  mesure = { debut: performance.now(), phase: 0, deltas: PHASES.map(() => []) };
  $('rapport').textContent = 'Mesure en cours (20 s), ne touchez à rien…';
}
function finirMesure() {
  if (!mesure) return;
  const lignes = mesure.deltas.map((ds, i) => {
    const tri = [...ds].sort((a, b) => a - b);
    const moy = ds.reduce((s, x) => s + x, 0) / Math.max(1, ds.length);
    const p95 = tri[Math.floor(tri.length * 0.95)] ?? 0;
    return `${PHASES[i]!.nom} : ${(1000 / moy).toFixed(0)} i/s en moyenne, 95 % des images en moins de ${p95.toFixed(1)} ms`;
  });
  const tout = mesure.deltas.flat();
  const moy = tout.reduce((s, x) => s + x, 0) / tout.length;
  lignes.push(`Ensemble : ${(1000 / moy).toFixed(0)} i/s en moyenne`);
  mesure = null;
  rapport(lignes);
}
function rapport(mesures: string[] = []) {
  const info = renderer.info.render;
  const txt = [
    `Essai Three.js, ville de Béziers (${JEU})`,
    `Machine : ${navigator.userAgent.replace(/^Mozilla\/5.0 /, '')}`,
    `Carte graphique : ${GPU}`,
    `Écran : ${canvas.clientWidth} × ${canvas.clientHeight} px CSS, densité ${renderer.getPixelRatio()}`,
    `Bâtiments : ${bat.visible.reduce((s, v) => s + v, 0).toLocaleString('fr')} volumes, ${bat.triangles.toLocaleString('fr')} triangles ; sol ${sol.triangles.toLocaleString('fr')} triangles`,
    `Sprites : ${groupes.reduce((s, g) => s + g.mesh.count, 0)} (repères, arbres, passants, mobilier)`,
    `Dernière image : ${info.calls} appels de dessin, ${info.triangles.toLocaleString('fr')} triangles`,
    `Données : emprises ${(octetsDonnees / 1e6).toFixed(2)} Mo, SVG ${(octetsSvg / 1e6).toFixed(2)} Mo`,
    ...Object.entries(temps).map(([k, v]) => `${k} : ${v.toFixed(0)} ms`),
    `Calage (écart caméra / formule des SVG) : ${ecart.toFixed(4)} px`,
    ...mesures,
  ].join('\n');
  $('rapport').textContent = txt;
  (window as unknown as { rapportEssai: string }).rapportEssai = txt;
  return txt;
}

// ---------- boucle ----------
let ecart = 0;
let zoomAvant = -1;
function boucle(maintenant: number) {
  requestAnimationFrame(boucle);
  const dt = Math.min(0.1, (maintenant - derniere) / 1000);
  if (mesure) {
    const ecoule = maintenant - mesure.debut;
    let fin = 0;
    let phase = 0;
    while (phase < PHASES.length && ecoule > fin + PHASES[phase]!.duree)
      fin += PHASES[phase++]!.duree;
    if (phase >= PHASES.length) finirMesure();
    else {
      if (phase === mesure.phase && ecoule - fin > 300)
        mesure.deltas[phase]!.push(maintenant - derniere);
      mesure.phase = phase;
      cameraMesure(phase, (ecoule - fin) / PHASES[phase]!.duree);
      if (phase === 3 && maintenant - dernierMessageMesure > 500) {
        dernierMessageMesure = maintenant;
        simulerMessage(rMesure);
      }
    }
  }
  derniere = maintenant;
  compteur++;
  if (maintenant - debutSeconde > 1000) {
    fpsAffiche = (compteur * 1000) / (maintenant - debutSeconde);
    compteur = 0;
    debutSeconde = maintenant;
  }
  const w = $('scene').clientWidth;
  const h = $('scene').clientHeight;
  if (
    canvas.width !== Math.round(w * renderer.getPixelRatio()) ||
    canvas.height !== Math.round(h * renderer.getPixelRatio())
  ) {
    renderer.setSize(w, h);
  }
  if (bat) {
    // lumière des quartiers : glisse en ~1 s
    let change = false;
    for (const q of quartiers) {
      if (q.lumiereVue !== q.lumiere) {
        const d = q.lumiere - q.lumiereVue;
        q.lumiereVue = Math.abs(d) < dt ? q.lumiere : q.lumiereVue + Math.sign(d) * dt;
        change = true;
      }
    }
    if (change) {
      spritesSales = true;
      majQuartiers();
    }
    // étages qui poussent
    if (animations.length) {
      for (const a of animations) {
        a.t = Math.min(1, a.t + dt / 0.8);
        const k = 1 - Math.pow(1 - a.t, 3);
        bat.etat[a.b * 4] = a.de + (a.vers - a.de) * k;
      }
      for (let i = animations.length - 1; i >= 0; i--)
        if (animations[i]!.t >= 1) animations.splice(i, 1);
      bat.texEtat.needsUpdate = true;
    }
    bat.uniforms.uDetail!.value = $<HTMLInputElement>('voirFacades').checked
      ? THREE.MathUtils.smoothstep(vue.zoom, 0.28, 0.6)
      : 0;
    if (groupeDecor)
      groupeDecor.visible = $<HTMLInputElement>('voirDecor').checked && vue.zoom > 0.16;
  }
  cadrer(camera, vue, w, h);
  if (vue.zoom !== zoomAvant) {
    ecart = ecartCalage(camera, vue, w, h);
    zoomAvant = vue.zoom;
  }
  renderer.render(calage ? sceneCalage : scene, camera);
  if (premiereVille) {
    temps['Première image de la ville (volumes, sans sprites)'] = performance.now() - t0;
    premiereVille = 0;
  }
  if (premiere) {
    temps['Tout chargé (avec les sprites)'] = performance.now() - t0;
    premiere = 0;
    rapport();
    document.body.dataset.pret = '1';
  }
  dessinerBalades(w, h);
  if (bat) {
    $('fps').textContent =
      `${fpsAffiche.toFixed(0)} i/s · ${renderer.info.render.calls} appels · ${(renderer.info.render.triangles / 1000).toFixed(0)} k triangles · zoom ${vue.zoom.toFixed(2)} · calage ${ecart.toFixed(3)} px`;
  }
}

// ---------- boutons ----------
const rUi = hasard(Date.now() & 0xffff);
$('message').onclick = () => simulerMessage(rUi);
$('dix').onclick = () => {
  for (let i = 0; i < 10; i++) simulerMessage(rUi);
};
$('pousser').onclick = () => {
  for (let i = 0; i < 300; i++) {
    const b = Math.floor(rUi() * bat.n);
    if (!bat.visible[b]) continue;
    const de = bat.etat[b * 4]!;
    animations.push({ b, de, vers: Math.min(de + 1, 10), t: 0 });
    bat.etat[b * 4 + 1] = 1;
  }
};
for (const [id, l] of [
  ['jour', 0],
  ['crepuscule', 0.5],
  ['nuit', 1],
] as const) {
  $(id).onclick = () => {
    quartiers.forEach((q) => (q.lumiere = l));
  };
}
$('melanger').onclick = () => {
  quartiers.forEach((q) => {
    q.lumiere = [0, 0.5, 1][Math.floor(rUi() * 3)]!;
    q.emotion = EMOTIONS[Math.floor(rUi() * EMOTIONS.length)]!;
    q.force = 0.4 + rUi() * 0.6;
  });
  majQuartiers(true);
};
$('calage').onclick = () => {
  calage = !calage;
  Object.assign(vue, calage ? { cx: 1, cy: -13, zoom: 1.8 } : { cx: 120, cy: 60, zoom: 0.045 });
  $('calage').textContent = calage ? 'Revenir à la ville' : 'Vérifier le calage';
  $('legende').hidden = !calage;
};
$('centre').onclick = () => {
  const [x, y] = iso(3.2165, 43.3423); // allées Paul-Riquet et hôtel de ville
  Object.assign(vue, { cx: x, cy: y, zoom: 0.9 });
};
$('ensemble').onclick = () => Object.assign(vue, { cx: 120, cy: 60, zoom: 0.045 });
$('mesurer').onclick = lancerMesure;
$('copier').onclick = () => {
  navigator.clipboard?.writeText(rapport()).then(
    () => ($('etat').textContent = 'Rapport copié.'),
    () => ($('etat').textContent = 'Copie refusée : sélectionnez le texte du rapport.'),
  );
};
$('jeu').textContent = JEU === 'commune' ? 'Secteur seul (14 000)' : 'Toute la commune (39 000)';
$('jeu').onclick = () => {
  params.set('jeu', JEU === 'commune' ? 'secteur' : 'commune');
  location.search = params.toString();
};
(window as unknown as { essai: unknown }).essai = {
  vue,
  lancerMesure,
  rapport,
  quartiers,
  simulerMessage: () => simulerMessage(rUi),
};

requestAnimationFrame(boucle);
charger()
  .then(() => {
    if (params.has('calage')) $('calage').click();
    if (params.has('mesure')) lancerMesure();
  })
  .catch((e: unknown) => {
    $('rapport').textContent = `Erreur de chargement : ${String(e)}`;
    console.error(e);
  });
