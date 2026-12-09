// Essai de style « pose longue » (09/12, demande de Rahim : un style plus poussé, plus osé).
// La ville de Béziers la nuit, vue de drone. Chaque message est une balade : une lumière portée
// à hauteur de main parcourt les vraies rues, et l'appareil, en pose longue, garde son sillage.
// Toutes les balades forment une seule image : la ville se dessine en lumière, message après message.
// Là où une balade passe, elle éclaire les façades et réveille des fenêtres.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { EMOTIONS, type Emotion } from '../essai-ville/couleurs';
import { Reseau, zigzag } from '../essai-ville/itineraire';
import { creerQuartiers, quartierDe } from '../essai-ville/quartiers';
import { REPERES, position } from '../essai-ville/reperes';
import { construireBati, fiches } from './bati';
import { construireCathedrale, couvreCathedrale } from './monuments/cathedrale';
import { LumiereTraces, peindreLampes, peindrePlan, poserLampes, TEINTE_LAMPE } from './cartes';
import { construireCiel, ETALON } from './ciel';
import { chargerVille, hasard, placerMonde, versDonnees, versEstNord } from './donnees';
import { MAX_TETES, nuitEnJs, SOLEIL, U_JOUR, U_TETES } from './jour';
import { altitude, poserRelief } from './relief';
import { construireSol, construireTetes } from './sol';
import { construireEtoiles, LUMIERE, morceau, Rubans, sillage, tete, type Sillage } from './traces';

const $ = (id: string) => document.getElementById(id)!;
const reduit = matchMedia('(prefers-reduced-motion: reduce)').matches;
const NOM: Record<Emotion, string> = {
  joie: 'Joie',
  tristesse: 'Tristesse',
  colere: 'Colère',
  peur: 'Peur',
  surprise: 'Surprise',
  degout: 'Dégoût',
  neutre: 'Neutre',
};
const RYTHME: Record<Emotion, string> = {
  joie: 'lumière continue, épaisse',
  tristesse: 'clignote lentement',
  colere: 'clignote vite',
  peur: 'éclats brefs',
  surprise: 'long, bref',
  degout: 'deux lumières',
  neutre: 'lumière continue, fine',
};
/** Motif en SVG pour la légende et la carte (même rythme que le shader). */
function motifSvg(e: Emotion, l = 56) {
  const c = LUMIERE[e];
  const base = `stroke="${c}" stroke-linecap="round" fill="none" style="filter:drop-shadow(0 0 3px ${c})"`;
  const tirets: Partial<Record<Emotion, string>> = {
    tristesse: '14 6',
    colere: '5 5',
    peur: '0.1 6',
    surprise: '11 5 0.1 5',
  };
  const ep = e === 'joie' ? 4 : e === 'neutre' ? 1.6 : 2.6;
  const ligne =
    e === 'degout'
      ? `<path d="M3 7H${l - 3}M3 13H${l - 3}" ${base} stroke-width="2"/>`
      : `<path d="M4 10H${l - 4}" ${base} stroke-width="${ep}" ${tirets[e] ? `stroke-dasharray="${tirets[e]}"` : ''}/>`;
  return `<svg viewBox="0 0 ${l} 20" width="${l}" height="20" aria-hidden="true">${ligne}</svg>`;
}

// ---------- rendu ----------
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
$('scene').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(28, 1, 4, 40000);
camera.up.set(0, 0, 1);
const monde = new THREE.Group();
placerMonde(monde);
scene.add(monde);
const ciel = construireCiel();
scene.add(ciel.mesh);

const cible = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, cible);
composer.addPass(new RenderPass(scene, camera));
const halo = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.45, 0.95);
// halation de pellicule : les grands halos tirent vers le rouge-orangé
const teintes = [
  [1, 1, 1],
  [1, 0.97, 0.94],
  [1, 0.88, 0.78],
  [1, 0.76, 0.62],
  [1, 0.66, 0.52],
];
halo.bloomTintColors.forEach((v, i) => v.set(...(teintes[i] as [number, number, number])));
composer.addPass(halo);
composer.addPass(new OutputPass());
const etalon = new ShaderPass(ETALON);
composer.addPass(etalon);

const controles = new OrbitControls(camera, renderer.domElement);
controles.enableDamping = true;
controles.dampingFactor = 0.06;
controles.minDistance = 120;
controles.maxDistance = 6500;
controles.maxPolarAngle = 1.36;
controles.minPolarAngle = 0.12;
controles.screenSpacePanning = false;
controles.autoRotate = !reduit;
controles.autoRotateSpeed = 0.18;
controles.zoomToCursor = true;

/** Point des données -> monde (est, nord, haut). */
function versMonde(x: number, y: number, z = 0) {
  const [e, n] = versEstNord(x, y);
  return new THREE.Vector3(e, n, z);
}

function taille() {
  const w = innerWidth;
  const h = innerHeight;
  renderer.setSize(w, h);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const pr = renderer.getPixelRatio();
  halo.resolution.set((w * pr) / 2, (h * pr) / 2);
  (etalon.uniforms.uTaille!.value as THREE.Vector2).set(w * pr, h * pr);
}
addEventListener('resize', taille);
taille();

// ---------- état ----------
const posReperes = Object.fromEntries(REPERES.map((r) => [r.id, position(r)])) as Record<
  string,
  [number, number]
>;
const centre = posReperes['hotel-de-ville']!;
let reseau: Reseau;
let cx: Float32Array;
let cy: Float32Array;
let grille: Map<string, number[]>;
const quartiers = creerQuartiers();
/** Valences des 20 derniers messages de chaque quartier, et nuit affichée (qui rejoint la cible). */
const humeurs = quartiers.map(() => ({ valences: [] as number[], vue: 0 }));
/** Pour la démonstration : chaque quartier a une humeur de départ, les messages tirent autour. */
const BIAIS: Record<string, number> = {
  Cathédrale: -0.35,
  'Hôtel de ville': 0.0,
  Halles: 0.3,
  'Allées Paul-Riquet': 0.25,
  'Pont-Vieux': -0.4,
  Gare: 0.05,
  'Cimetière Vieux': -0.5,
  Polygone: 0.35,
  Arènes: 0.1,
  Fonseranes: 0.3,
  'Faubourg nord-est': -0.2,
  'Plateau des Poètes': 0.4,
  'Rive gauche': -0.25,
  Sud: 0.0,
};
type Mode = 'messages' | 'jour' | 'crepuscule' | 'nuit';
let mode: Mode = 'messages';
const MOT_ETAT = ['au jour', 'au crépuscule', 'à la nuit'];
/** 0 jour, 0,5 crépuscule, 1 nuit (bible : seuils ±0,12, sans message : jour). */
function cibleNuit(i: number) {
  if (mode !== 'messages') return { jour: 0, crepuscule: 0.5, nuit: 1 }[mode];
  const v = humeurs[i]!.valences;
  if (!v.length) return 0;
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  return m >= 0.12 ? 0 : m <= -0.12 ? 1 : 0.5;
}
const lumiere = new LumiereTraces();
const rubans = new Rubans();
const etoiles = construireEtoiles();
const sillages: Sillage[] = [];
const infos = new Map<
  Sillage,
  {
    etapes: number;
    quartier: string;
    duree: number;
    valence: number;
    avant: number;
    apres: number;
    moyenne: number;
  }
>();
let finBalade: [number, number] = posReperes['cathedrale-saint-nazaire']!;
const r = hasard(501);
let suivre = false;
let auto = true;
let prochain = 0;
const RUBANS_MAX = 160;
let solU: Record<string, THREE.IUniform>;
let batiU: Record<string, THREE.IUniform>;
let tetesU: Record<string, THREE.IUniform>;
let villeG: unknown = null; // pour les essais
const horloge = new THREE.Timer();
let t = 0;

function batimentPres(x: number, y: number) {
  const gx = Math.floor(x / 50);
  const gy = Math.floor(y / 50);
  let best = -1;
  let bd = 45 * 45;
  for (let a = -1; a <= 1; a++)
    for (let b = -1; b <= 1; b++)
      for (const i of grille.get(`${gx + a},${gy + b}`) ?? []) {
        const d = (cx[i]! - x) ** 2 + (cy[i]! - y) ** 2;
        if (d < bd) {
          bd = d;
          best = i;
        }
      }
  return best;
}

/** Un message : émotion et valeurs au hasard, une balade de 1 à 4 étapes depuis la fin de la précédente. */
function simuler(debut: number | null): Sillage | null {
  const emotion = EMOTIONS[Math.floor(r() * EMOTIONS.length)]!;
  const q0 = quartierDe(quartiers, ...finBalade);
  const valence = THREE.MathUtils.clamp(
    (BIAIS[quartiers[q0]!.nom] ?? 0) + (r() - 0.5) * 1.1,
    -1,
    1,
  );
  const intensite = 0.35 + r() * 0.65;
  const energie = r();
  const tension = r() ** 1.3;
  const nb = 1 + Math.floor(energie * 3.999);
  let [x, y] = finBalade;
  // ne pas s'éloigner du cœur de la ville : au-delà de 1,6 km, on revient vers le centre
  if (Math.hypot(x - centre[0], y - centre[1]) > 1600) [x, y] = centre;
  const pts: [number, number][] = [];
  let etapes = 0;
  const arrets: [number, number][] = [];
  for (let k = 0; k < nb; k++) {
    let cibleB: [number, number] | null = null;
    if (r() < 0.22) {
      const proches = Object.values(posReperes).filter(
        ([px, py]) => Math.hypot(px - x, py - y) < 650 && Math.hypot(px - x, py - y) > 60,
      );
      if (proches.length) cibleB = proches[Math.floor(r() * proches.length)]!;
    }
    for (let essai = 0; !cibleB && essai < 25; essai++) {
      const a = r() * Math.PI * 2;
      const dd = 110 + r() * 260;
      const b = batimentPres(x + Math.cos(a) * dd, y + Math.sin(a) * dd);
      if (b >= 0) cibleB = [cx[b]!, cy[b]!];
    }
    if (!cibleB) continue;
    const noeuds = reseau.chemin(x, y, cibleB[0], cibleB[1]);
    if (noeuds.length < 2) continue;
    for (let i = 0; i < noeuds.length; i++) {
      const s = noeuds[i]!;
      if (i > 0 || !pts.length) pts.push([reseau.xs[s]!, reseau.ys[s]!]);
    }
    etapes++;
    [x, y] = pts[pts.length - 1]!;
    arrets.push([x, y]);
  }
  if (pts.length < 2) return null;
  finBalade = [x, y];
  const tracé = zigzag(pts, tension, hasard(sillages.length * 7919 + 13));
  const ordre = sillages.length + 1;
  // durée de la pose : 5 à 15 s selon la longueur et l'énergie
  let L = 0;
  for (let i = 1; i < tracé.length; i++)
    L += Math.hypot(tracé[i]![0] - tracé[i - 1]![0], tracé[i]![1] - tracé[i - 1]![1]);
  const duree = THREE.MathUtils.clamp(L / (70 + 110 * energie), 5, 15);
  const s = sillage(tracé, emotion, ordre, debut ?? -1e6, duree, 0.75 + 0.5 * intensite);
  if (!s) return null;
  sillages.push(s);
  // les quartiers des étapes reçoivent le message (20 derniers) : jour, crépuscule ou nuit
  const qFin = quartierDe(quartiers, x, y);
  const avant = cibleNuit(qFin);
  for (const qi of new Set(arrets.map(([ex, ey]) => quartierDe(quartiers, ex, ey)))) {
    const vs = humeurs[qi]!.valences;
    vs.push(valence);
    if (vs.length > 20) vs.shift();
  }
  const apres = cibleNuit(qFin);
  const vq = humeurs[qFin]!.valences;
  const moyenne = vq.length ? vq.reduce((a, b) => a + b, 0) / vq.length : 0;
  infos.set(s, { etapes, quartier: quartiers[qFin]!.nom, duree, valence, avant, apres, moyenne });
  if (debut === null) {
    // déjà posée : toute sa lumière d'un coup
    lumiere.ajouter(morceau(s, 0, s.longueur), LUMIERE[s.emotion], s.force);
    s.verse = s.longueur;
  }
  return s;
}

function majRubans() {
  rubans.construire(sillages.slice(-RUBANS_MAX));
  rubans.uniforms.uDernier!.value = sillages.length;
}

function nouveauMessage() {
  const s = simuler(reduit ? null : t + 0.2);
  if (!s) return;
  majRubans();
  majCarte(s);
  lumiere.envoyer();
}

function majCarte(s: Sillage) {
  const inf = infos.get(s)!;
  $('carteNumero').textContent = `Pose n° ${s.ordre}`;
  $('carteEmotion').innerHTML =
    `${motifSvg(s.emotion, 64)}<span>${NOM[s.emotion]}</span><span class="discret">${RYTHME[s.emotion]}</span>`;
  const km = (s.longueur / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 });
  $('carteDetail').textContent =
    `${km} km · ${inf.etapes} étape${inf.etapes > 1 ? 's' : ''} · vers ${inf.quartier}`;
  const val = inf.valence.toLocaleString('fr-FR', {
    maximumFractionDigits: 2,
    signDisplay: 'always',
  });
  const etat = MOT_ETAT[Math.round(inf.apres * 2)]!;
  const moy = inf.moyenne.toLocaleString('fr-FR', {
    maximumFractionDigits: 2,
    signDisplay: 'always',
  });
  // la règle de la bible porte sur la moyenne des 20 derniers messages du quartier
  $('carteQuartier').textContent =
    mode !== 'messages'
      ? `Valence ${val} · lumière imposée : ${MOT_ETAT[Math.round(cibleNuit(0) * 2)]}`
      : `Valence ${val} · moyenne ${inf.quartier} ${moy} : ${inf.apres !== inf.avant ? 'passe' : 'reste'} ${etat}`;
  $('cartePose').textContent = `pose de ${Math.round(inf.duree)} s · f/16 · ISO 100`;
}

// ---------- chargement ----------
async function charger() {
  $('chargementEtape').textContent = 'Téléchargement de la ville…';
  const reliefs = import.meta.glob('./relief.json', { eager: true, import: 'default' });
  poserRelief((reliefs['./relief.json'] as { n: number; b: number; z: number[] }) ?? null);
  const { ville, toits } = await chargerVille();
  villeG = ville;
  $('chargementEtape').textContent = 'Allumage des rues…';
  await new Promise(requestAnimationFrame);
  const plan = peindrePlan(ville);
  const lampes = poserLampes(ville, posReperes['cathedrale-saint-nazaire']!);
  const texLampes = peindreLampes(lampes, Object.values(posReperes));
  const sol = construireSol(plan, texLampes, lumiere.texture);
  solU = sol.uniforms;
  monde.add(sol.mesh);
  const tetes = construireTetes(lampes, TEINTE_LAMPE);
  tetesU = tetes.uniforms;
  monde.add(tetes.points);
  for (const u of [solU, tetesU]) (u.uCentre!.value as THREE.Vector2).set(...centre);
  $('chargementEtape').textContent = 'Construction des façades…';
  await new Promise(requestAnimationFrame);
  const bati = construireBati(
    ville.bat,
    toits,
    fiches(ville.bat),
    texLampes,
    lumiere.texture,
    couvreCathedrale,
  );
  batiU = bati.uniforms;
  (batiU.uCentre!.value as THREE.Vector2).set(...centre);
  cx = bati.cx;
  cy = bati.cy;
  monde.add(bati.mesh);
  // monuments modélisés pièce par pièce
  const cathedrale = construireCathedrale(texLampes, lumiere.texture);
  (cathedrale.uniforms.uCentre.value as THREE.Vector2).set(...centre);
  monde.add(cathedrale.mesh);
  bati.reperes.set('cathedrale-saint-nazaire', cathedrale.sommet);
  rendreOmbres([bati.mesh.geometry, cathedrale.mesh.geometry]);
  poserNoms(bati.reperes);
  grille = new Map();
  for (let i = 0; i < cx.length; i++) {
    const k = `${Math.floor(cx[i]! / 50)},${Math.floor(cy[i]! / 50)}`;
    const l = grille.get(k);
    if (l) l.push(i);
    else grille.set(k, [i]);
  }
  reseau = new Reseau(ville);
  monde.add(rubans.mesh, etoiles.points);

  // la ville a déjà reçu des messages : 40 poses déjà faites
  const avant = Number(new URLSearchParams(location.search).get('avant') ?? 40);
  for (let i = 0; i < avant; i++) simuler(null);
  majRubans();
  lumiere.envoyer();
  if (sillages.length) majCarte(sillages[sillages.length - 1]!);

  // cadrage de départ : depuis l'ouest-sud-ouest, au-dessus de l'Orb, vers la cathédrale et le centre
  const c = versMonde(centre[0] - 120, centre[1] + 60, altitude(centre[0], centre[1]));
  controles.target.copy(c);
  vue(-0.88, -0.48, 0.5, 2700);
  $('chargement').dataset.etat = 'fini';
  document.body.dataset.pret = '1';
  prochain = 1.5;
}

/** Place la caméra : direction (est, nord) depuis la cible, élévation (rad), distance (m). */
function vue(de: number, dn: number, elev: number, dist: number) {
  const l = Math.hypot(de, dn) || 1;
  const off = new THREE.Vector3(
    (de / l) * Math.cos(elev) * dist,
    (dn / l) * Math.cos(elev) * dist,
    Math.sin(elev) * dist,
  );
  camera.position.copy(controles.target).add(off);
  camera.lookAt(controles.target);
  controles.update();
}

// ---------- ombre du soleil (le jour) : une carte de profondeur vue du soleil, faite une fois ----------
function rendreOmbres(geos: THREE.BufferGeometry[]) {
  const taille = Math.min(4096, renderer.capabilities.maxTextureSize);
  const rt = new THREE.WebGLRenderTarget(taille, taille);
  rt.depthTexture = new THREE.DepthTexture(taille, taille);
  rt.depthTexture.type = THREE.UnsignedIntType;
  const R = 2150;
  const cam = new THREE.OrthographicCamera(-R, R, R, -R, 3000, 11000);
  const c = versMonde(centre[0], centre[1], 30);
  const [se, sn] = versEstNord(SOLEIL.x, SOLEIL.y);
  cam.position.copy(c).addScaledVector(new THREE.Vector3(se, sn, SOLEIL.z).normalize(), 7000);
  cam.up.set(0, 0, 1);
  cam.lookAt(c);
  cam.updateMatrixWorld();
  const g = new THREE.Group();
  placerMonde(g);
  const noir = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false });
  for (const geo of geos) g.add(new THREE.Mesh(geo, noir));
  const sc = new THREE.Scene();
  sc.add(g);
  sc.updateMatrixWorld(true);
  renderer.setRenderTarget(rt);
  renderer.clear();
  renderer.render(sc, cam);
  renderer.setRenderTarget(null);
  U_JOUR.uOmbre.value = rt.depthTexture;
  U_JOUR.uOmbreMat.value
    .multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
    .multiply(g.matrixWorld);
  U_JOUR.uTexel.value = 1 / taille;
}

// ---------- noms des repères ----------
const noms: { el: HTMLElement; p: THREE.Vector3 }[] = [];
function poserNoms(sommets: Map<string, [number, number, number]>) {
  const boite = $('noms');
  for (const r of REPERES) {
    const s = sommets.get(r.id);
    const [x, y] = posReperes[r.id]!;
    const z = s ? s[2] + 6 : altitude(x, y) + 24;
    const el = document.createElement('div');
    el.className = 'nom-lieu';
    el.innerHTML = `<span>${r.nom}</span>`;
    boite.appendChild(el);
    noms.push({ el, p: versMonde(s?.[0] ?? x, s?.[1] ?? y, z) });
  }
}
const proj = new THREE.Vector3();
function majNoms() {
  const w = innerWidth;
  const h = innerHeight;
  for (const { el, p } of noms) {
    proj.copy(p).project(camera);
    const d = camera.position.distanceTo(p);
    const vis = proj.z < 1;
    // s'efface près des bords de l'écran (pas de nom coupé)
    const bordX = 1 - THREE.MathUtils.smoothstep(Math.abs(proj.x), 0.78, 0.9);
    const bordY = 1 - THREE.MathUtils.smoothstep(Math.abs(proj.y), 0.8, 0.95);
    const a = vis ? (1 - THREE.MathUtils.smoothstep(d, 4200, 6500)) * bordX * bordY : 0;
    el.style.opacity = a.toFixed(2);
    if (a > 0)
      el.style.transform = `translate(${((proj.x + 1) / 2) * w}px, ${((1 - proj.y) / 2) * h}px)`;
  }
}

// ---------- boucle ----------
let dernierEnvoi = 0;
let repos = 0;
let fige = false; // pour les essais : le temps s'arrête
const tmp = new THREE.Vector3();
function image() {
  requestAnimationFrame(image);
  horloge.update();
  const dt = fige ? (horloge.getDelta(), 0) : Math.min(0.1, horloge.getDelta());
  t += dt;
  if (!reseau) {
    composer.render();
    return;
  }
  // messages automatiques : la ville vit seule
  if (auto && t > prochain) {
    nouveauMessage();
    prochain = t + 9 + r() * 6;
  }
  // lumière versée par les balades en cours, têtes
  const pos = etoiles.points.geometry.attributes.position as THREE.BufferAttribute;
  const coul = etoiles.points.geometry.attributes.aCoul as THREE.BufferAttribute;
  let n = 0;
  let suivie: [number, number, number] | null = null;
  for (let i = sillages.length - 1; i >= 0 && i >= sillages.length - 12; i--) {
    const s = sillages[i]!;
    const dh = Math.min(s.longueur, (t - s.tDebut) * s.vitesse);
    if (dh > s.verse + 6) {
      lumiere.ajouter(morceau(s, s.verse, dh), LUMIERE[s.emotion], s.force);
      s.verse = dh;
    }
    const p = tete(s, t);
    if (p && n < etoiles.max) {
      pos.setXYZ(n, p[0], p[1], p[2]);
      const c = new THREE.Color(LUMIERE[s.emotion]);
      coul.setXYZ(n, c.r, c.g, c.b);
      if (n < MAX_TETES) {
        // la lueur naît et s'éteint en douceur aux deux bouts de la balade
        const f = Math.min(1, dh / 30, (s.longueur - dh) / 30) * (0.6 + 0.4 * s.force);
        U_TETES.uTeteP.value[n]!.set(p[0], p[1], p[2], Math.max(0, f));
        U_TETES.uTeteC.value[n]!.set(c.r, c.g, c.b);
      }
      n++;
      if (!suivie) suivie = p;
    }
  }
  for (let i = n; i < MAX_TETES; i++) U_TETES.uTeteP.value[i]!.w = 0;
  pos.needsUpdate = true;
  coul.needsUpdate = true;
  etoiles.points.geometry.setDrawRange(0, n);
  if (t - dernierEnvoi > 0.12) {
    lumiere.envoyer();
    dernierEnvoi = t;
  }
  // suivre la lumière
  if (suivre && suivie) {
    tmp.copy(versMonde(suivie[0], suivie[1], suivie[2]));
    const avant = controles.target.clone();
    controles.target.lerp(tmp, 1 - Math.exp(-dt * 1.6));
    camera.position.add(controles.target.clone().sub(avant));
    const d = camera.position.distanceTo(controles.target);
    if (d > 760) {
      const dir = camera.position.clone().sub(controles.target).normalize();
      camera.position
        .copy(controles.target)
        .addScaledVector(dir, d + (760 - d) * (1 - Math.exp(-dt)));
    }
  }
  // jour, crépuscule, nuit : chaque quartier rejoint son état en quelques secondes
  const uq = U_JOUR.uQ.value;
  quartiers.forEach((q, i) => {
    const hq = humeurs[i]!;
    hq.vue += (cibleNuit(i) - hq.vue) * (1 - Math.exp(-dt * (reduit ? 50 : 0.9)));
    uq[i]!.set(q.x, q.y, hq.vue, Math.min(1, hq.valences.length / 20));
  });
  U_JOUR.uNbQ.value = quartiers.length;
  const [tx, ty] = versDonnees(controles.target.x, controles.target.y);
  const ng = nuitEnJs(tx, ty);
  U_JOUR.uNuitG.value += (ng - U_JOUR.uNuitG.value) * (1 - Math.exp(-dt * 1.5));
  const kn = THREE.MathUtils.smoothstep(U_JOUR.uNuitG.value, 0, 0.6);
  halo.strength = 0.2 + 0.4 * kn;
  halo.threshold = 1.7 - 0.75 * kn;
  majNoms();
  // la cible reste au-dessus de la ville
  const lim = 2000;
  controles.target.x = THREE.MathUtils.clamp(controles.target.x, -lim, lim);
  controles.target.y = THREE.MathUtils.clamp(controles.target.y, -lim, lim);
  repos += dt;
  controles.autoRotate = !reduit && repos > 6;
  controles.update(dt);
  // plan proche réglé sur la distance : la précision de profondeur suit la caméra
  // (sinon, de loin, deux faces à quelques centimètres se disputent le pixel et clignotent)
  const proche = THREE.MathUtils.clamp(camera.position.distanceTo(controles.target) * 0.1, 4, 150);
  if (Math.abs(proche - camera.near) > 0.5) {
    camera.near = proche;
    camera.updateProjectionMatrix();
  }

  ciel.mesh.position.copy(camera.position);
  ciel.uniforms.uTemps.value = t;
  rubans.uniforms.uTemps!.value = t;
  rubans.uniforms.uPx!.value =
    (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) /
    (innerHeight * renderer.getPixelRatio());
  etoiles.uniforms.uTemps.value = t;
  etoiles.uniforms.uTaille.value =
    (innerHeight * renderer.getPixelRatio()) /
    (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  etoiles.uniforms.uPr.value = renderer.getPixelRatio();
  solU.uTemps!.value = t;
  batiU.uTemps!.value = t;
  tetesU.uEchelle!.value =
    (innerHeight * renderer.getPixelRatio()) /
    (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
  etalon.uniforms.uTemps!.value = t;
  composer.render();
}
controles.addEventListener('start', () => {
  repos = 0;
  suivre = false;
  majBoutons();
});
controles.addEventListener('end', () => (repos = 0));

// ---------- interface ----------
function majBoutons() {
  $('suivre').setAttribute('aria-pressed', String(suivre));
  $('auto').setAttribute('aria-pressed', String(auto));
}
$('message').addEventListener('click', () => {
  nouveauMessage();
  prochain = t + 12;
});
$('dix').addEventListener('click', () => {
  for (let i = 0; i < 10; i++) {
    const s = simuler(reduit ? null : t + 0.2 + i * 0.6);
    if (s) majCarte(s);
  }
  majRubans();
  prochain = t + 14;
});
$('suivre').addEventListener('click', () => {
  suivre = !suivre;
  repos = 0;
  majBoutons();
});
$('auto').addEventListener('click', () => {
  auto = !auto;
  majBoutons();
});
for (const el of document.querySelectorAll<HTMLInputElement>('input[name="lumiere"]'))
  el.addEventListener('change', () => {
    if (el.checked) mode = el.value as Mode;
    if (sillages.length) majCarte(sillages[sillages.length - 1]!);
  });
$('legende').innerHTML = EMOTIONS.map((e) => `<li>${motifSvg(e)}<span>${NOM[e]}</span></li>`).join(
  '',
);
majBoutons();

// pour les captures et les essais
Object.assign(window, {
  pose: {
    vue,
    cible: (x: number, y: number) => controles.target.copy(versMonde(x, y, altitude(x, y))),
    avancer: (s: number) => (t += s),
    message: nouveauMessage,
    suivre: (v: boolean) => (suivre = v),
    mode: (m: Mode) => {
      mode = m;
      for (const h of humeurs) h.vue = { messages: h.vue, jour: 0, crepuscule: 0.5, nuit: 1 }[m];
      U_JOUR.uNuitG.value = { messages: U_JOUR.uNuitG.value, jour: 0, crepuscule: 0.5, nuit: 1 }[m];
    },
    humeurs: () => quartiers.map((q, i) => [q.nom, humeurs[i]!.valences.length, cibleNuit(i)]),
    auto: (v: boolean) => (auto = v),
    figer: (v: boolean) => (fige = v),
    ville: () => villeG,
    reperes: posReperes,
    etalon,
    halo,
    monde,
    camera,
    controles,
  },
});

charger().catch((e) => {
  console.error(e);
  $('chargement').dataset.etat = 'erreur';
  $('chargementEtape').textContent = `Erreur : ${(e as Error).message}`;
});
image();
