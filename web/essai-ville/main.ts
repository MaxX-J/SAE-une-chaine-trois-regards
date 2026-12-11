// Essai du rendu de la ville en Three.js, caméra orthographique fixe (prototype, pas la version finale).
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource/atkinson-hyperlegible-next/400.css';
import '@fontsource/atkinson-hyperlegible-next/700.css';
import '@fontsource/jetbrains-mono/400.css';
import * as THREE from 'three';
import manifeste from '../../docs/bible-da/assets/batiments/manifest.json';
import { lireVille, lireToits, type Ville, type Couche, type Toits } from './lire-ville';
import {
  creerCamera,
  cadrer,
  ecartCalage,
  versSol,
  projeterSvg,
  placerMonde,
  type Vue,
} from './projection';
import { construireBatiments, type Batiments, type Teinte } from './batiments';
import { fichesBatiments, LIEUX, NOM_FAMILLE, type FicheBatiment } from './lieux';
import { construireSol, DEMI_CHAUSSEE, type Sol } from './sol';
import { construireTerrains, type Terrains } from './terrains';
import { construirePonts, type Ponts } from './ponts';
import { REPERES, position, retraits, type Retraits } from './reperes';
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
import { Reseau, zigzag } from './itineraire';
import { Traces, RuesColorees, type Trace } from './traces';
import { iso } from './geo';
import { PROPRE } from './propre';
import { MAQUETTE, creerMaquette, construireSocle, coinsSecteur } from './maquette';
import { DESSINS, dessinerVille, empreintes, ombresDessins, type VilleDessinee } from './ville-dessins';
import {
  EMOTIONS,
  EMOTION,
  FENETRE_NUIT,
  SAISON,
  SAISONS,
  MOTIF,
  hex,
  type Emotion,
} from './couleurs';

// Les SVG de withRen arrivent en texte, chacun dans son petit module chargé à la demande :
// la ville s'affiche sans les attendre, et aucune requête vers une URL data: (refusée en ligne).
const SVG = import.meta.glob<string>(
  [
    '../../docs/bible-da/assets/batiments/{reperes,vegetation}/*.svg',
    '../../docs/bible-da/assets/batiments/vie/**/*.svg',
    '../../docs/bible-da/assets/batiments/generiques/*.svg',
    './dessins/*.svg',
    './dessins/generiques/*.svg',
    './dessins/varies/*.svg',
  ],
  { query: '?raw', import: 'default' },
);
const svg = (f: string) => {
  const l = SVG[f.startsWith('./') ? f : `../../docs/bible-da/assets/batiments/${f}`];
  if (!l) throw new Error(`SVG introuvable : ${f}`);
  return l;
};

const params = new URLSearchParams(location.search);
const JEU = params.get('jeu') === 'commune' ? 'commune' : 'secteur';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const reduit = matchMedia('(prefers-reduced-motion: reduce)').matches;
const t0 = performance.now();
const temps: Record<string, number> = {};
const etape = (nom: string, debut: number) => (temps[nom] = performance.now() - debut);

// ---------- rendu ----------
THREE.ColorManagement.enabled = false;
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  stencil: true,
  powerPreference: 'high-performance',
});
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
renderer.setPixelRatio(Math.min(window.devicePixelRatio, Number(params.get('dpr') ?? 2)));
renderer.setClearColor(MAQUETTE ? 0x1c2140 : PROPRE ? 0xf6f1e6 : 0xefe8d8);
const AVEC_SOCLE = MAQUETTE && JEU === 'secteur';
const maquette = MAQUETTE ? creerMaquette(renderer) : null;
const conteneur = $('scene');
conteneur.appendChild(renderer.domElement);
const canvas = renderer.domElement;
canvas.tabIndex = 0;
canvas.setAttribute('role', 'img');
canvas.setAttribute(
  'aria-label',
  'Carte de Béziers en relief. Glisser pour se déplacer, molette ou pincement pour zoomer, flèches et touches plus et moins au clavier.',
);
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
const [vx0, vy0] = iso(3.2128, 43.3419); // entre la cathédrale, les halles et l'hôtel de ville
const vue: Vue = { cx: vx0, cy: vy0, zoom: 0.34 };
let vueEnsemble: Vue = { cx: 120, cy: 60, zoom: 0.045 };
let zoomMin = 0.03;
const ZOOM_MAX = 2.4;
let calage = false;

// Rendu à la demande : rien n'est redessiné tant que rien ne bouge.
let sale = true;
const demander = () => (sale = true);

// ---------- quartiers et messages simulés ----------
const quartiers = creerQuartiers();
type ModeLumiere = 'messages' | 'jour' | 'crepuscule' | 'nuit';
let modeLumiere: ModeLumiere = 'messages';
const lumiereCible = (q: Quartier) =>
  modeLumiere === 'messages' ? q.lumiere : { jour: 0, crepuscule: 0.5, nuit: 1 }[modeLumiere];

interface Message {
  emotion: Emotion;
  valence: number;
  intensite: number;
  energie: number;
  tension: number;
  absurdite: number;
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
let terrains: Terrains;
let reseau: Reseau;
let traces: Traces;
let rues: RuesColorees;
const groupes: GroupeSprites[] = [];
const platanes: GroupeSprites[] = [];
const incongrus: GroupeSprites[] = [];
const dessins: Dessin[] = [];
const calques = {
  arbres: new THREE.Group(),
  lampadaires: new THREE.Group(),
  vie: new THREE.Group(),
  incongrus: new THREE.Group(),
};
let octetsSvg = 0;
let octetsDonnees = 0;
let chargementFini = false;

// Les repères sont calés sur le vrai lieu (reperes.ts) : position, taille, ce qu'on retire dessous.
const NOMS_REPERES: Record<string, string> = Object.fromEntries(REPERES.map((r) => [r.id, r.nom]));
const posReperes = Object.fromEntries(REPERES.map((r) => [r.id, position(r)])) as Record<
  string,
  [number, number]
>;
const empriseM = Object.fromEntries(
  manifeste.reperes.map((r) => [r.id, r.emprise_m as [number, number]]),
) as Record<string, [number, number]>;
let retires: Retraits;
let ponts: Ponts;
/** Bâtiments des lieux importants (lieux.ts), par numéro de bâtiment. */
let fiches = new Map<number, FicheBatiment>();
/** Ombres portées des bâtiments dessinés (ville-dessins.ts). */
let ombresDessinees: THREE.Mesh | null = null;
let villeDessinee: VilleDessinee | null = null;

/**
 * En développement, le binaire tel quel. Dans la page compilée (en ligne, où un .bin n'est pas
 * servi), le même compressé (gzip) puis écrit en base64 dans un .txt ; le .bin en secours.
 */
async function chargerBinaire(nom: string): Promise<ArrayBuffer> {
  const base = `${import.meta.env.BASE_URL}essai-ville/donnees/${nom}`;
  const brut = async () => {
    const rep = await fetch(`${base}.bin`);
    if (!rep.ok || (rep.headers.get('content-type') ?? '').includes('html'))
      throw new Error(`${nom}.bin introuvable`);
    return rep.arrayBuffer();
  };
  if (import.meta.env.DEV) return brut();
  const rep = await fetch(`${base}.gz.b64.txt`);
  if (!rep.ok) return brut();
  const octets = Uint8Array.from(atob((await rep.text()).trim()), (c) => c.charCodeAt(0));
  const flux = new Blob([octets]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(flux).arrayBuffer();
}

function dire(texte: string) {
  $('chargementEtape').textContent = texte;
}

async function charger() {
  let d = performance.now();
  dire('Téléchargement des emprises OpenStreetMap…');
  const [buf, bufToits] = await Promise.all([
    chargerBinaire(JEU),
    chargerBinaire(`${JEU}-toits`).catch(() => null),
  ]);
  octetsDonnees = buf.byteLength + (bufToits?.byteLength ?? 0);
  etape('Téléchargement des emprises et des toits', d);
  d = performance.now();
  ville = lireVille(buf);
  const toits: Toits | null = bufToits ? lireToits(bufToits) : null;
  etape('Lecture des binaires', d);

  dire('Construction des volumes…');
  await new Promise(requestAnimationFrame);
  d = performance.now();
  const teintes: Teinte[] = manifeste.generiques.map((g) => ({
    mur: g.couleurs.wall,
    volet: g.couleurs.shut ?? '#7d97ab',
    toit: 'tile' in g.couleurs ? (g.couleurs as { tile: string }).tile : undefined,
  }));
  retires = retraits(ville.bat, ville.parc, (id) => empriseM[id]!);
  fiches = fichesBatiments(ville.bat);
  // retirés avant la ville en dessins : sous un repère, pas d'empreinte au sol
  const sousRepere = retires.batiments.slice();
  if (DESSINS)
    villeDessinee = dessinerVille(
      ville.bat,
      ville.route,
      retires.batiments,
      (b) => fiches.has(b),
      quartiers,
      posReperes['cathedrale-saint-nazaire']!,
    );
  bat = construireBatiments(ville.bat, toits, quartiers, teintes, retires.batiments, fiches);
  monde.add(bat.ombres, bat.mesh);
  if (villeDessinee) {
    ombresDessinees = ombresDessins(villeDessinee.boites, bat.uniforms.uLum!);
    monde.add(ombresDessinees);
  }
  etape(`Volumes, toits et ombres des bâtiments (${fiches.size} de lieux importants)`, d);
  d = performance.now();
  const bbox = bat.mesh.geometry.boundingBox!;
  ponts = construirePonts(ville.pont, quartiers, bat.uniforms.uLum!);
  monde.add(ponts.ombres, ponts.mesh);
  sol = construireSol(ville, quartiers, bbox, {
    sols: retires.sols,
    places: retires.places,
    surPont: ponts.surPont,
  }, AVEC_SOCLE ? coinsSecteur() : undefined, MAQUETTE && DESSINS ? empreintes(ville.bat, (b) => fiches.has(b) || sousRepere[b] === 1) : undefined);
  monde.add(sol.mesh);
  if (AVEC_SOCLE) monde.add(construireSocle(coinsSecteur()));
  etape('Sol, rues, eau, ponts', d);
  d = performance.now();
  terrains = construireTerrains(
    ville,
    quartiers,
    retires.sous,
    bat.uniforms.uLum!,
    REPERES.filter((r) => r.id === 'allees-paul-riquet').map(position),
  );
  monde.add(terrains.ombres, terrains.mesh);
  etape('Cimetières (tombes, chapelles, murs), arbres des bois, allées', d);
  d = performance.now();
  reseau = new Reseau(ville);
  traces = new Traces(quartiers, bat.uniforms.uLum!);
  rues = new RuesColorees(bat.uniforms.uLum!, quartiers);
  traces.altitude = rues.altitude = ponts.altitude;
  monde.add(rues.mesh, traces.groupe);
  indexerBatiments();
  etape('Réseau des rues', d);
  calculerVueEnsemble(bbox);
  if (params.has('ensemble')) Object.assign(vue, vueEnsemble);

  // 30 messages pour que la ville ne soit pas vide : tous plutôt heureux, la ville commence de jour
  const r = hasard(7);
  for (let i = 0; i < 30; i++) simulerMessage(r, { anime: false, valence: 0.2 + r() * 0.7 });
  majTraces();
  majQuartiers(true);
  premiereVille = performance.now();
  demander();
  $('chargement').dataset.etat = 'ville';
  dire('Chargement des dessins (repères, arbres, passants)…');

  d = performance.now();
  const charge = (id: string, f: { jour: string; nuit: string }, e: number) =>
    chargerDessin(id, svg(f.jour), svg(f.nuit), e).then((x) => {
      octetsSvg += x.octets;
      dessins.push(x);
      return x;
    });
  // les repères d'abord : c'est ce qu'on cherche en premier sur la carte
  // Seuls les repères « dessin » ont un sprite, agrandi à la taille du vrai bâtiment (même échelle
  // dans les trois directions : à l'écran, c'est le même dessin, plus grand autour de son ancre).
  const aDessiner = REPERES.filter((r) => r.mode === 'dessin');
  const reperes = await Promise.all(
    aDessiner.map((r) => {
      const m = manifeste.reperes.find((x) => x.id === r.id)!;
      const f = r.pivote
        ? { jour: `./dessins/${r.id}-pivote-jour.svg`, nuit: `./dessins/${r.id}-pivote-nuit.svg` }
        : m.fichiers;
      return charge(r.id, f, 1.5 * (r.echelle ?? 1));
    }),
  );
  reperes.forEach((dr, i) => {
    const r = aDessiner[i]!;
    const [x, y] = position(r);
    const g = groupeSprites(dr, [{ x, y, quartier: quartierDe(quartiers, x, y) }]);
    const k = r.echelle ?? 1;
    g.mesh.setMatrixAt(
      0,
      new THREE.Matrix4().makeTranslation(x, y, 0).scale(new THREE.Vector3(k, k, k)),
    );
    g.mesh.instanceMatrix.needsUpdate = true;
    monde.add(g.mesh);
    groupes.push(g);
  });
  majQuartiers(true);
  demander();
  etape(`Repères (${aDessiner.length} dessins, jour)`, d);

  // essai « ville en dessins » : les génériques de la bible à la place des volumes ordinaires
  if (villeDessinee) {
    d = performance.now();
    dire('Chargement des bâtiments dessinés…');
    const ids = [...villeDessinee.poses.keys()];
    const gen = await Promise.all(
      ids.map((id) =>
        charge(
          id,
          id.startsWith('v-')
            ? { jour: `./dessins/varies/${id}-jour.svg`, nuit: `./dessins/varies/${id}-nuit.svg` }
            : id.endsWith('-pivote')
              ? { jour: `./dessins/generiques/${id}-jour.svg`, nuit: `./dessins/generiques/${id}-nuit.svg` }
              : { jour: `generiques/${id}-jour.svg`, nuit: `generiques/${id}-nuit.svg` },
          2,
        ),
      ),
    );
    gen.forEach((dr, i) => {
      const g = groupeSprites(dr, villeDessinee!.poses.get(ids[i]!)!);
      monde.add(g.mesh);
      groupes.push(g);
    });
    majQuartiers(true);
    demander();
    etape(
      `Ville en dessins : ${villeDessinee.places} bâtiments génériques (${villeDessinee.commerces} à commerces), ${villeDessinee.caches} bâtiments ordinaires laissés vides ; hors des rues : ${villeDessinee.decales} décalés, ${villeDessinee.reduits} remplacés par un autre modèle ; ${villeDessinee.poses.size} modèles différents`,
      d,
    );
  }

  d = performance.now();
  const [vegetation, personnages, mobilier, inc, calageDessins] = await Promise.all([
    Promise.all(manifeste.vegetation.map((x) => charge(x.id, x.fichiers, 3))),
    Promise.all(manifeste.personnages.map((x) => charge(x.id, x.fichiers, 5))),
    Promise.all(
      manifeste.mobilier
        .filter((x) => !x.id.startsWith('lampadaire-'))
        .map((x) => charge(x.id, x.fichiers, 3)),
    ),
    Promise.all(manifeste.incongrus.map((x) => charge(x.id, x.fichiers, 3))),
    Promise.all(
      ['maison-ville-r2', 'maison-ville-r3'].map((id) =>
        chargerDessin(
          id,
          svg(`generiques/${id}-a-jour.svg`),
          svg(`generiques/${id}-a-nuit.svg`),
          3,
        ),
      ),
    ),
  ]);
  const lampadaire = vegetation.find((v) => v.id === 'lampadaire')!;
  const arbres = vegetation.filter((v) => v.id !== 'platane' && v.id !== 'lampadaire');
  const platDessins = mobilier.filter((m) => m.id.startsWith('platane-'));
  const autresMobilier = mobilier.filter((m) => !m.id.startsWith('platane-'));
  const decor = placerDecor(
    ville,
    quartiers,
    { platanes: DESSINS ? 3000 : 6000, lampadaires: 2500, parcs: 1500, passants: 3000, mobilier: 2000 },
    { parcs: arbres.length, passants: personnages.length, mobilier: autresMobilier.length },
  );
  // rien sous un dessin de repère ni sur un pont (le décor est posé à plat) ; les allées gagnent
  // leurs rangs de platanes, leurs bancs et leurs lampadaires
  const libre = (p: Pose) =>
    !retires.sous(p.x, p.y) && !ponts.surPont(p.x, p.y) && !villeDessinee?.sous(p.x, p.y);
  decor.platanes = [...decor.platanes, ...terrains.platanes].filter(libre);
  decor.lampadaires = [...decor.lampadaires, ...terrains.lampadaires].filter(libre);
  decor.arbresParcs = decor.arbresParcs.map((l) => l.filter(libre));
  decor.passants = decor.passants.map((l) => l.filter(libre));
  const iBanc = autresMobilier.findIndex((m) => m.id === 'banc');
  decor.mobilier = decor.mobilier.map((l, i) =>
    [...l, ...(i === iBanc ? terrains.bancs : [])].filter(libre),
  );
  for (const id of Object.keys(terrains.arbres))
    terrains.arbres[id] = terrains.arbres[id]!.filter(libre);
  decor.platanes.forEach((p) => (p.saison = SAISON[quartiers[p.quartier]!.emotion]));
  const ajouter = (calque: THREE.Group, dr: Dessin, poses: Pose[]) => {
    const g = groupeSprites(dr, poses);
    calque.add(g.mesh);
    groupes.push(g);
    return g;
  };
  for (const s of SAISONS) {
    const g = ajouter(
      calques.arbres,
      platDessins.find((m) => m.id === `platane-${s}`)!,
      decor.platanes,
    );
    g.uniforms.uSaison!.value = SAISONS.indexOf(s);
    platanes.push(g);
  }
  arbres.forEach((dr, i) =>
    ajouter(calques.arbres, dr, [...decor.arbresParcs[i]!, ...(terrains.arbres[dr.id] ?? [])]),
  );
  ajouter(calques.lampadaires, lampadaire, decor.lampadaires);
  personnages.forEach((dr, i) => ajouter(calques.vie, dr, decor.passants[i]!));
  autresMobilier.forEach((dr, i) => ajouter(calques.vie, dr, decor.mobilier[i]!));
  for (const dr of inc) {
    const g = groupeSprites(dr, [], 1, 64);
    calques.incongrus.add(g.mesh);
    groupes.push(g);
    incongrus.push(g);
  }
  monde.add(calques.arbres, calques.lampadaires, calques.vie, calques.incongrus);
  etape('Décor (arbres, lampadaires, passants, mobilier)', d);
  construireCalage(calageDessins);
  chargementFini = true;
  majQuartiers(true);
  premiere = performance.now();
  demander();
}
let premiere = 0;
let premiereVille = 0;

function calculerVueEnsemble(b: THREE.Box3) {
  let X0 = Infinity;
  let X1 = -Infinity;
  let Y0 = Infinity;
  let Y1 = -Infinity;
  for (const [x, y] of [
    [b.min.x, b.min.y],
    [b.max.x, b.min.y],
    [b.max.x, b.max.y],
    [b.min.x, b.max.y],
  ] as const) {
    const [X, Y] = projeterSvg(x, y, 0);
    X0 = Math.min(X0, X);
    X1 = Math.max(X1, X);
    Y0 = Math.min(Y0, Y);
    Y1 = Math.max(Y1, Y);
  }
  // le cadre des données est un carré tourné : on vise le losange utile, un peu serré
  const w = conteneur.clientWidth || 1200;
  const h = conteneur.clientHeight || 800;
  const zoom = Math.min(w / ((X1 - X0) * 0.62), h / ((Y1 - Y0) * 0.62));
  vueEnsemble = { cx: (b.min.x + b.max.x) / 2, cy: (b.min.y + b.max.y) / 2, zoom };
  zoomMin = zoom * 0.6;
}

// ---------- index des bâtiments, pour choisir les étapes ----------
const CASE = 60;
const grille = new Map<string, number[]>();
function indexerBatiments() {
  for (let b = 0; b < bat.n; b++) {
    if (!bat.visible[b]) continue;
    const k = `${Math.floor(bat.cx[b]! / CASE)},${Math.floor(bat.cy[b]! / CASE)}`;
    const l = grille.get(k);
    if (l) l.push(b);
    else grille.set(k, [b]);
  }
}
function batimentPres(x: number, y: number): number {
  const gx = Math.floor(x / CASE);
  const gy = Math.floor(y / CASE);
  let best = -1;
  let bd = Infinity;
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++)
      for (const b of grille.get(`${gx + i},${gy + j}`) ?? []) {
        const d = (bat.cx[b]! - x) ** 2 + (bat.cy[b]! - y) ** 2;
        if (d < bd) {
          bd = d;
          best = b;
        }
      }
  return best;
}

// ---------- calage : les volumes Three.js contre les SVG ----------
function construireCalage(dessinsCalage: Dessin[]) {
  const rect = (cx: number, cy: number, w: number, d: number) => [
    [cx - w / 2, cy - d / 2],
    [cx + w / 2, cy - d / 2],
    [cx + w / 2, cy + d / 2],
    [cx - w / 2, cy + d / 2],
  ];
  // maison de ville R+2 : 8 × 9 m, rez 3,4 m + 2 étages de 3 m ; R+3 : 7 × 10 m
  const formes = [
    { c: [0, 0], w: 8, d: 9, etages: 3, dessin: dessinsCalage[0]! },
    { c: [14, -14], w: 7, d: 10, etages: 4, dessin: dessinsCalage[1]! },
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
  const b = construireBatiments(
    couche,
    null,
    creerQuartiers(),
    [{ mur: '#d8a466', volet: '#7d97ab', toit: '#c46a43' }],
    new Uint8Array(couche.n),
  );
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

// ---------- une balade = un message ----------
interface Balade extends Trace {
  numero: number;
  quartier: string;
  distance: number;
  message: Message;
}
const balades: Balade[] = [];
const TRAINEE = PROPRE ? 7 : 24; // essai propre : la tête et ses 6 suivantes ; balades nettes ; les plus anciennes ne restent que dans la couleur des rues
let finBalade: [number, number] = posReperes['cathedrale-saint-nazaire']!;
const animations: { b: number; de: number; vers: number; t: number }[] = [];
const PLAFOND = 4; // étages gagnés au plus
const SANS_INCONGRU = new Set(['Cathédrale', 'Cimetière Vieux']); // ni culte ni mémoire

function simulerMessage(
  r: () => number,
  opts: { anime?: boolean; valence?: number } = {},
): Balade | null {
  const anime = opts.anime ?? true;
  const m: Message = {
    emotion: EMOTIONS[Math.floor(r() * EMOTIONS.length)]!,
    valence: opts.valence ?? r() * 2 - 1,
    intensite: 0.3 + r() * 0.7,
    energie: r(),
    tension: r() ** 1.3,
    absurdite: r(),
  };
  // l'énergie donne le nombre d'étapes (1 à 4) ; chaque étape est un bâtiment ou un repère proche
  const nb = 1 + Math.floor(m.energie * 3.999);
  let [x, y] = finBalade;
  const pts: [number, number][] = [];
  const etapes: [number, number][] = [];
  const visites: number[] = [];
  let distance = 0;
  for (let k = 0; k < nb; k++) {
    let cible: [number, number] | null = null;
    let b = -1;
    if (r() < 0.22) {
      // un repère à moins de 900 m
      const proches = Object.values(posReperes).filter(
        ([px, py]) => Math.hypot(px - x, py - y) < 600 && Math.hypot(px - x, py - y) > 60,
      );
      if (proches.length) cible = proches[Math.floor(r() * proches.length)]!;
    }
    for (let essai = 0; !cible && essai < 25; essai++) {
      const a = r() * Math.PI * 2;
      const dd = 90 + r() * 200;
      b = batimentPres(x + Math.cos(a) * dd, y + Math.sin(a) * dd);
      if (b >= 0) cible = [bat.cx[b]!, bat.cy[b]!];
    }
    if (!cible) continue;
    const noeuds = reseau.chemin(x, y, cible[0], cible[1]);
    if (noeuds.length < 2) continue;
    for (let i = 0; i < noeuds.length; i++) {
      const s = noeuds[i]!;
      const p: [number, number] = [reseau.xs[s]!, reseau.ys[s]!];
      if (i > 0) {
        const t = noeuds[i - 1]!;
        const cle = reseau.arete(t, s);
        rues.passer(cle, t, s, m.emotion, DEMI_CHAUSSEE[reseau.classe.get(cle) ?? 3] ?? 2.75);
        distance += Math.hypot(p[0] - reseau.xs[t]!, p[1] - reseau.ys[t]!);
      }
      if (i > 0 || !pts.length) pts.push(p);
    }
    const arrivee = pts[pts.length - 1]!;
    etapes.push(arrivee);
    if (b >= 0) visites.push(b);
    [x, y] = arrivee;
  }
  if (pts.length < 2) return null;
  finBalade = [x, y];
  // les quartiers traversés par les étapes reçoivent le message (20 derniers par quartier)
  const qs = new Set(etapes.map(([ex, ey]) => quartierDe(quartiers, ex, ey)));
  for (const qi of qs) {
    const ms = parQuartier[qi]!;
    ms.push(m);
    if (ms.length > 20) ms.shift();
    recalculerQuartier(quartiers[qi]!, ms);
  }
  // les bâtiments visités gagnent un étage, prennent une teinte chaude et allument leurs fenêtres
  for (const b of visites) {
    const de = bat.etat[b * 4]!;
    const vers = Math.min(PLAFOND, Math.round(de) + 1);
    if (anime && !reduit) animations.push({ b, de, vers, t: 0 });
    else bat.etat[b * 4] = vers;
    bat.etat[b * 4 + 1] = 1;
  }
  bat.texEtat.needsUpdate = true;
  const qFin = quartierDe(quartiers, x, y);
  // l'absurdité pose un objet incongru près de la dernière étape, jamais au culte ni à la mémoire
  if (m.absurdite > 0.8 && incongrus.length && !SANS_INCONGRU.has(quartiers[qFin]!.nom)) {
    const g = incongrus[Math.floor(r() * incongrus.length)]!;
    ajouterPose(g, { x: x + 3, y: y + 3, quartier: qFin });
  }
  const balade: Balade = {
    numero: balades.length + 1,
    pts: zigzag(pts, m.tension, hasard(balades.length * 7919 + 13)),
    lisse: pts,
    emotion: m.emotion,
    etapes,
    quartier: quartiers[qFin]!.nom,
    distance,
    message: m,
  };
  balades.push(balade);
  if (anime) {
    majTraces();
    majQuartiers(true);
    majCarte();
    demander();
  }
  return balade;
}

function majTraces() {
  rues.construire(reseau.xs, reseau.ys);
  traces.maj(voirBalades() ? balades.slice(-TRAINEE) : []);
}

// ---------- quartiers : lumière, émotion, fenêtres ----------
let spritesSales = true;
let nuitDemandee = false;
function majQuartiers(force = false) {
  if (!bat) return;
  const u = bat.uniforms;
  const lum = u.uLum!.value as Float32Array;
  const lumSol = sol.uniforms.uLum!.value as Float32Array;
  let sombre = false;
  quartiers.forEach((q, i) => {
    lum[i] = q.lumiereVue;
    lumSol[i] = q.lumiereVue;
    if (q.lumiereVue > 0.01 || lumiereCible(q) > 0) sombre = true;
    const [r, g, b] = hex(EMOTION[q.emotion]);
    // la colère ne teinte pas les toits (la tuile est déjà rouge) : elle passe au sol et aux rues
    (u.uEmo!.value as THREE.Vector4[])[i]!.set(r, g, b, q.emotion === 'colere' ? 0 : q.force);
    (sol.uniforms.uEmoSol!.value as THREE.Vector4[])[i]!.set(
      r,
      g,
      b,
      q.messages ? q.force * (q.emotion === 'colere' ? 0.24 : 0.14) : 0,
    );
    (u.uFen!.value as THREE.Vector3[])[i]!.set(...hex(FENETRE_NUIT[q.emotion]));
    (u.uAllume!.value as Float32Array)[i] = Math.min(0.85, (q.messages / 20) * 0.85);
  });
  if (sombre && !nuitDemandee && chargementFini) {
    // la nuit des dessins n'est rastérisée qu'ici, la première fois qu'un quartier s'assombrit
    nuitDemandee = true;
    void Promise.all(dessins.map((dr) => dr.chargerNuit())).then(() => {
      for (const g of groupes) g.uniforms.uNuit!.value = g.dessin.nuit;
      demander();
    });
  }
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
  demander();
}

// ---------- la carte de la dernière balade (écrite : la couleur ne suffit pas) ----------
const HUMEUR: Record<Emotion, string> = {
  joie: 'joyeuse',
  tristesse: 'triste',
  colere: 'en colère',
  peur: 'inquiète',
  surprise: 'surprise',
  degout: 'dégoûtée',
  neutre: 'calme',
};
const NOM_EMOTION: Record<Emotion, string> = {
  joie: 'Joie',
  tristesse: 'Tristesse',
  colere: 'Colère',
  peur: 'Peur',
  surprise: 'Surprise',
  degout: 'Dégoût',
  neutre: 'Neutre',
};
const lumiereMot = (s: number) => (s < 0.25 ? 'jour' : s < 0.75 ? 'crépuscule' : 'nuit');

/** Échantillon du motif, pour la légende et la carte (même dessin que le shader). */
function echantillon(e: Emotion, largeur = 44) {
  const c = EMOTION[e];
  const y = 8;
  const base = `x1="3" y1="${y}" x2="${largeur - 3}" y2="${y}" stroke-linecap="round"`;
  const trait = (w: number, dash = '') =>
    `<line ${base} stroke="#1C2140" stroke-width="${w + 3}" ${dash}/><line ${base} stroke="${c}" stroke-width="${w}" ${dash}/>`;
  let corps: string;
  if (e === 'joie') corps = trait(6);
  else if (e === 'neutre') corps = trait(3);
  else if (e === 'tristesse') corps = trait(4.5, 'stroke-dasharray="11 7"');
  else if (e === 'colere') corps = trait(4.5, 'stroke-dasharray="3 7"');
  else if (e === 'peur') corps = trait(4.5, 'stroke-dasharray="0.1 7"');
  else if (e === 'surprise') corps = trait(4.5, 'stroke-dasharray="9 6 0.1 6"');
  else
    corps = [y - 2.6, y + 2.6]
      .map(
        (yy) =>
          `<line x1="3" y1="${yy}" x2="${largeur - 3}" y2="${yy}" stroke="#1C2140" stroke-width="4.4" stroke-linecap="round"/><line x1="3" y1="${yy}" x2="${largeur - 3}" y2="${yy}" stroke="${c}" stroke-width="2" stroke-linecap="round"/>`,
      )
      .join('');
  return `<svg class="motif" width="${largeur}" height="16" viewBox="0 0 ${largeur} 16" aria-hidden="true">${corps}</svg>`;
}

function majCarte() {
  const b = balades[balades.length - 1];
  if (!b) return;
  const qi = quartierDe(quartiers, ...b.etapes[b.etapes.length - 1]!);
  const q = quartiers[qi]!;
  $('carteTitre').textContent = `Balade n° ${b.numero}`;
  $('carteEmotion').innerHTML =
    `${echantillon(b.emotion)}<span>${NOM_EMOTION[b.emotion]}</span><span class="discret">· ${MOTIF[b.emotion]}</span>`;
  const n = b.etapes.length;
  $('carteDetail').textContent =
    `${n} étape${n > 1 ? 's' : ''} · ${b.distance < 1000 ? `${Math.round(b.distance / 10) * 10} m` : `${(b.distance / 1000).toFixed(1).replace('.', ',')} km`} · tension ${Math.round(b.message.tension * 100)} %`;
  $('carteQuartier').textContent =
    `Quartier ${q.nom} : ${lumiereMot(lumiereCible(q))}, humeur ${HUMEUR[q.emotion]}.`;
}

function remplirLegende() {
  $('legende').innerHTML = EMOTIONS.map(
    (e) => `<li>${echantillon(e, 40)}<span>${NOM_EMOTION[e]}</span></li>`,
  ).join('');
}

/**
 * Essai propre : la légende sort de la carte balade et se pose en bas à droite, le zoom
 * au-dessus (grille d'écran de la bible). Sous 1 024 px, la mise en page d'avant reste.
 */
function grillePropre() {
  document.body.classList.toggle('propre', PROPRE);
  if (DESSINS) document.querySelector('.marque .sous')!.textContent = 'Essai de rendu : la ville en dessins';
  const dessins = $('dessins') as HTMLInputElement;
  dessins.checked = DESSINS;
  dessins.addEventListener('change', () => {
    if (dessins.checked) params.delete('bati');
    else params.set('bati', 'volumes');
    location.search = params.toString();
  });
  const bascule = $('propre') as HTMLInputElement;
  bascule.checked = PROPRE;
  bascule.addEventListener('change', () => {
    if (bascule.checked) params.delete('propre');
    else params.set('propre', '0');
    location.search = params.toString();
  });
  if (!PROPRE || !matchMedia('(min-width: 1024px)').matches) return;
  const coin = document.createElement('div');
  coin.className = 'coin';
  const boite = document.createElement('aside');
  boite.id = 'boiteLegende';
  boite.className = 'ui';
  boite.setAttribute('aria-label', 'Légende des émotions');
  boite.innerHTML = '<h2>Légende des émotions</h2>';
  boite.append($('legende'));
  coin.append(document.querySelector('.zoom')!, boite);
  document.body.append(coin);
}

// ---------- déplacements : glisser, molette, pincement, clavier ----------
let vol: { de: Vue; vers: Vue; t0: number; duree: number } | null = null;
function allerA(cible: Vue, duree = 750) {
  cible.zoom = THREE.MathUtils.clamp(cible.zoom, zoomMin, ZOOM_MAX);
  if (reduit) {
    Object.assign(vue, cible);
    vol = null;
  } else vol = { de: { ...vue }, vers: { ...cible }, t0: performance.now(), duree };
  demander();
}
function zoomerEn(px: number, py: number, facteur: number) {
  const w = conteneur.clientWidth;
  const h = conteneur.clientHeight;
  const [ax, ay] = versSol(vue, w, h, px, py);
  vue.zoom = THREE.MathUtils.clamp(vue.zoom * facteur, zoomMin, ZOOM_MAX);
  const [bx, by] = versSol(vue, w, h, px, py);
  vue.cx += ax - bx;
  vue.cy += ay - by;
  demander();
}
function deplacer(dx: number, dy: number) {
  // déplacement à l'écran -> déplacement au sol (inverse de la projection 2:1)
  const X = -dx / vue.zoom / 10;
  const Y = (-dy / vue.zoom / 10) * 2;
  vue.cx += (X + Y) / 2;
  vue.cy += (Y - X) / 2;
  demander();
}
const pointeurs = new Map<number, { x: number; y: number }>();
let glisse: { bouge: boolean; x: number; y: number } | null = null;
let pince: { d: number } | null = null;
canvas.addEventListener('pointerdown', (e) => {
  vol = null;
  canvas.setPointerCapture(e.pointerId);
  pointeurs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointeurs.size === 1) glisse = { bouge: false, x: e.clientX, y: e.clientY };
  if (pointeurs.size === 2) {
    const [a, b] = [...pointeurs.values()];
    pince = { d: Math.hypot(a!.x - b!.x, a!.y - b!.y) };
    if (glisse) glisse.bouge = true;
  }
  canvas.classList.add('saisi');
});
canvas.addEventListener('pointermove', (e) => {
  const p = pointeurs.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x;
  const dy = e.clientY - p.y;
  p.x = e.clientX;
  p.y = e.clientY;
  if (pointeurs.size === 2 && pince) {
    const [a, b] = [...pointeurs.values()];
    const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
    const rect = canvas.getBoundingClientRect();
    zoomerEn((a!.x + b!.x) / 2 - rect.left, (a!.y + b!.y) / 2 - rect.top, d / pince.d);
    pince.d = d;
    deplacer(dx / 2, dy / 2);
    return;
  }
  if (glisse && Math.hypot(e.clientX - glisse.x, e.clientY - glisse.y) > 4) glisse.bouge = true;
  deplacer(dx, dy);
});
const lacher = (e: PointerEvent) => {
  pointeurs.delete(e.pointerId);
  if (pointeurs.size < 2) pince = null;
  if (!pointeurs.size) {
    if (glisse && !glisse.bouge && e.type === 'pointerup') cliquer(e);
    glisse = null;
    canvas.classList.remove('saisi');
  }
};
canvas.addEventListener('pointerup', lacher);
canvas.addEventListener('pointercancel', lacher);
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    vol = null;
    // pincement du pavé tactile (ctrlKey) plus sensible que la molette
    const k = e.ctrlKey ? 0.012 : e.deltaMode === 1 ? 0.05 : 0.0018;
    zoomerEn(e.offsetX, e.offsetY, Math.exp(-e.deltaY * k));
  },
  { passive: false },
);
canvas.addEventListener('dblclick', (e) => {
  const w = conteneur.clientWidth;
  const h = conteneur.clientHeight;
  const [x, y] = versSol(vue, w, h, e.offsetX, e.offsetY);
  allerA({ cx: x, cy: y, zoom: vue.zoom * 2 }, 450);
});
canvas.addEventListener('keydown', (e) => {
  const pas = 120;
  const actions: Record<string, () => void> = {
    ArrowLeft: () => deplacer(pas, 0),
    ArrowRight: () => deplacer(-pas, 0),
    ArrowUp: () => deplacer(0, pas),
    ArrowDown: () => deplacer(0, -pas),
    '+': () => zoomer(1.6),
    '=': () => zoomer(1.6),
    '-': () => zoomer(1 / 1.6),
    '0': () => allerA({ ...vueEnsemble }),
  };
  const a = actions[e.key];
  if (a) {
    e.preventDefault();
    vol = null;
    a();
  }
});
function zoomer(f: number) {
  allerA({ cx: vue.cx, cy: vue.cy, zoom: vue.zoom * f }, 350);
}

const raycaster = new THREE.Raycaster();
function cliquer(e: PointerEvent) {
  if (!bat || calage) return;
  const rect = canvas.getBoundingClientRect();
  const ndc = new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1,
  );
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObject(bat.mesh, false)[0];
  if (!hit?.face) return;
  const b = Math.round(bat.mesh.geometry.getAttribute('aInfo').getX(hit.face.a));
  const de = bat.etat[b * 4]!;
  const vers = Math.min(PLAFOND, Math.round(de) + 1);
  if (reduit) bat.etat[b * 4] = vers;
  else animations.push({ b, de, vers, t: 0 });
  bat.etat[b * 4 + 1] = 1;
  bat.texEtat.needsUpdate = true;
  const f = fiches.get(b);
  const lieu = f ? LIEUX[f.lieu] : undefined;
  const gagne = `${vers} étage${vers > 1 ? 's' : ''} gagné${vers > 1 ? 's' : ''}`;
  annoncer(
    lieu
      ? `${lieu.nom} (famille ${NOM_FAMILLE[lieu.famille]})${lieu.ign?.hauteur ? `, ${String(lieu.ign.hauteur).replace('.', ',')} m selon l'IGN` : ''} : ${gagne}.`
      : `Bâtiment visité : ${bat.etages[b]} niveau${bat.etages[b]! > 1 ? 'x' : ''} d'origine, ${gagne}.`,
  );
  demander();
}

let minuteurAnnonce = 0;
function annoncer(t: string) {
  const el = $('annonce');
  el.textContent = t;
  el.hidden = false;
  clearTimeout(minuteurAnnonce);
  minuteurAnnonce = window.setTimeout(() => (el.hidden = true), 3500);
}

// ---------- mesures ----------
let compteur = 0;
let debutSeconde = performance.now();
let fpsAffiche = 0;
let derniereImage = 0;
let precedente = performance.now();
let mesure: { debut: number; phase: number; deltas: number[][] } | null = null;
const PHASES = [
  { nom: 'Vue d’ensemble, sans bouger', duree: 4000 },
  { nom: 'Déplacement, ville entière', duree: 5000 },
  { nom: 'Zoom jusqu’aux façades', duree: 5000 },
  { nom: 'Au zoom, déplacement + 2 messages/s', duree: 6000 },
];
function cameraMesure(phase: number, k: number) {
  const [cx0, cy0] = iso(3.214, 43.3415);
  const z0 = vueEnsemble.zoom;
  if (phase === 0) Object.assign(vue, vueEnsemble);
  if (phase === 1)
    Object.assign(vue, {
      cx: cx0 + Math.cos(k * 6.28) * 700,
      cy: cy0 + Math.sin(k * 6.28) * 700,
      zoom: z0 * 1.3,
    });
  if (phase === 2) Object.assign(vue, { cx: cx0, cy: cy0, zoom: z0 * Math.pow(1.2 / z0, k) });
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
  vol = null;
  mesure = { debut: performance.now(), phase: 0, deltas: PHASES.map(() => []) };
  $('rapport').textContent = 'Mesure en cours (20 s), ne touchez à rien…';
  $('reglages').dataset.mesure = '1';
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
  delete $('reglages').dataset.mesure;
  rapport(lignes);
}
function rapport(mesures: string[] = []) {
  const info = renderer.info.render;
  const sprites = groupes.reduce((s, g) => s + g.mesh.count, 0);
  const txt = [
    `Essai Three.js, ville de Béziers (${JEU})`,
    `Machine : ${navigator.userAgent.replace(/^Mozilla\/5.0 /, '')}`,
    `Carte graphique : ${GPU}`,
    `Écran : ${canvas.clientWidth} × ${canvas.clientHeight} px CSS, densité ${renderer.getPixelRatio()}`,
    `Bâtiments : ${bat.visible.reduce((s, v) => s + v, 0).toLocaleString('fr')} volumes, ${bat.triangles.toLocaleString('fr')} triangles (murs, toits à pans, cheminées) ; sol ${sol.triangles.toLocaleString('fr')} triangles ; cimetières ${terrains.tombes.toLocaleString('fr')} tombes et chapelles, ${terrains.triangles.toLocaleString('fr')} triangles`,
    `Sprites : ${sprites.toLocaleString('fr')} (10 repères, arbres, lampadaires, passants, mobilier)`,
    `Balades : ${balades.length}, ${rues.nombre.toLocaleString('fr')} tronçons de rue colorés`,
    `Dernière image : ${info.calls} appels de dessin, ${info.triangles.toLocaleString('fr')} triangles`,
    `Données : emprises et toits ${(octetsDonnees / 1e6).toFixed(2)} Mo, SVG ${(octetsSvg / 1e6).toFixed(2)} Mo`,
    ...Object.entries(temps).map(([k, v]) => `${k} : ${v.toFixed(0)} ms`),
    `Calage (écart caméra / formule des SVG) : ${ecart.toFixed(4)} px`,
    ...mesures,
  ].join('\n');
  $('rapport').textContent = txt;
  (window as unknown as { rapportEssai: string }).rapportEssai = txt;
  return txt;
}

// ---------- boucle : on ne redessine que si quelque chose a changé ----------
let ecart = 0;
let zoomAvant = -1;
const VISIBLE_DES = { arbres: 0.085, lampadaires: 0.2, vie: 0.28, incongrus: 0.16 };
const voir = (id: string) => $<HTMLInputElement>(id).checked;
const voirBalades = () => voir('voirBalades');

function boucle(maintenant: number) {
  requestAnimationFrame(boucle);
  const dt = Math.min(0.1, (maintenant - precedente) / 1000);
  precedente = maintenant;
  if (mesure) {
    const ecoule = maintenant - mesure.debut;
    let fin = 0;
    let phase = 0;
    while (phase < PHASES.length && ecoule > fin + PHASES[phase]!.duree)
      fin += PHASES[phase++]!.duree;
    if (phase >= PHASES.length) finirMesure();
    else {
      if (phase === mesure.phase && ecoule - fin > 300) mesure.deltas[phase]!.push(dt * 1000);
      mesure.phase = phase;
      cameraMesure(phase, (ecoule - fin) / PHASES[phase]!.duree);
      if (phase === 3 && maintenant - dernierMessageMesure > 500) {
        dernierMessageMesure = maintenant;
        simulerMessage(rMesure);
      }
    }
    sale = true;
  }
  if (vol) {
    const k = Math.min(1, (maintenant - vol.t0) / vol.duree);
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    vue.zoom = Math.exp(
      Math.log(vol.de.zoom) + (Math.log(vol.vers.zoom) - Math.log(vol.de.zoom)) * e,
    );
    vue.cx = vol.de.cx + (vol.vers.cx - vol.de.cx) * e;
    vue.cy = vol.de.cy + (vol.vers.cy - vol.de.cy) * e;
    if (k >= 1) vol = null;
    sale = true;
  }
  const w = conteneur.clientWidth;
  const h = conteneur.clientHeight;
  const dpr = renderer.getPixelRatio();
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    renderer.setSize(w, h);
    sale = true;
  }
  if (bat) {
    // lumière des quartiers : glisse en ~1 s (aussitôt si le visiteur demande moins de mouvement)
    let change = false;
    for (const q of quartiers) {
      const cible = lumiereCible(q);
      if (q.lumiereVue !== cible) {
        const d = cible - q.lumiereVue;
        q.lumiereVue = reduit || Math.abs(d) < dt ? cible : q.lumiereVue + Math.sign(d) * dt;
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
      sale = true;
    }
  }
  if (!sale) {
    if (maintenant - derniereImage > 600) $('fps').textContent = 'Au repos : aucune image calculée';
    return;
  }
  sale = false;
  if (bat) {
    bat.uniforms.uDetail!.value = voir('voirFacades') ? 1 : 0;
    bat.uniforms.uZoom!.value = vue.zoom;
    bat.ombres.visible = voir('voirOmbres');
    if (ombresDessinees) ombresDessinees.visible = bat.ombres.visible;
    const decor = voir('voirDecor');
    for (const [nom, z] of Object.entries(VISIBLE_DES))
      calques[nom as keyof typeof calques].visible = decor && vue.zoom > z;
    traces.cadrer(w, h, dpr, vue.zoom);
  }
  cadrer(camera, vue, w, h);
  if (vue.zoom !== zoomAvant) {
    ecart = ecartCalage(camera, vue, w, h);
    zoomAvant = vue.zoom;
    majBoutonsZoom();
  }
  if (maquette && !calage) {
    const nuit = quartiers.reduce((t, q) => t + q.lumiereVue, 0) / Math.max(1, quartiers.length);
    maquette.cadrer(w, h, dpr, vue.zoom, nuit);
    maquette.rendre(scene, camera);
  } else renderer.render(calage ? sceneCalage : scene, camera);
  derniereImage = maintenant;
  compteur++;
  if (maintenant - debutSeconde > 500) {
    fpsAffiche = (compteur * 1000) / (maintenant - debutSeconde);
    compteur = 0;
    debutSeconde = maintenant;
  }
  if (premiereVille) {
    temps['Première image de la ville (volumes, sans dessins)'] = performance.now() - t0;
    premiereVille = 0;
    $('chargement').dataset.etat = 'ville';
  }
  if (premiere) {
    temps['Tout chargé (avec les dessins)'] = performance.now() - t0;
    premiere = 0;
    rapport();
    $('chargement').dataset.etat = 'fini';
    document.body.dataset.pret = '1';
  }
  if (bat) {
    $('fps').textContent =
      `${fpsAffiche.toFixed(0)} i/s · ${renderer.info.render.calls} appels · ${(renderer.info.render.triangles / 1000).toFixed(0)} k triangles · zoom ${vue.zoom.toFixed(2)} · calage ${ecart.toFixed(3)} px`;
  }
}

function majBoutonsZoom() {
  $<HTMLButtonElement>('plus').disabled = vue.zoom >= ZOOM_MAX * 0.999;
  $<HTMLButtonElement>('moins').disabled = vue.zoom <= zoomMin * 1.001;
}

// ---------- interface ----------
const rUi = hasard(Date.now() & 0xffff);
$('message').onclick = () => simulerMessage(rUi);
$('dix').onclick = () => {
  for (let i = 0; i < 10; i++) simulerMessage(rUi, { anime: i === 9 });
  majTraces();
  majQuartiers(true);
  majCarte();
};
$('suivre').onclick = () => {
  const b = balades[balades.length - 1];
  if (!b) return;
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const [x, y] of b.pts) {
    const [X, Y] = projeterSvg(x, y, 0);
    x0 = Math.min(x0, X);
    x1 = Math.max(x1, X);
    y0 = Math.min(y0, Y);
    y1 = Math.max(y1, Y);
  }
  const zoom = Math.min(
    (conteneur.clientWidth * 0.6) / Math.max(x1 - x0, 1),
    (conteneur.clientHeight * 0.55) / Math.max(y1 - y0, 1),
    0.9,
  );
  // centre du cadre, ramené au sol (X = (x − y)·10, Y = (x + y)·5)
  const s = (y0 + y1) / 10;
  const dd = (x0 + x1) / 20;
  allerA({ cx: (s + dd) / 2, cy: (s - dd) / 2, zoom });
};
$('plus').onclick = () => zoomer(1.8);
$('moins').onclick = () => zoomer(1 / 1.8);
$('ensemble').onclick = () => allerA({ ...vueEnsemble }, 900);
const choix = $<HTMLSelectElement>('allerA');
choix.innerHTML =
  `<option value="">Aller à un repère…</option>` +
  Object.entries(NOMS_REPERES)
    .map(([id, nom]) => `<option value="${id}">${nom}</option>`)
    .join('');
choix.onchange = () => {
  const p = posReperes[choix.value];
  if (p) allerA({ cx: p[0], cy: p[1], zoom: 0.8 }, 1000);
  choix.value = '';
};
document.querySelectorAll<HTMLInputElement>('input[name="lumiere"]').forEach((el) => {
  el.onchange = () => {
    modeLumiere = el.value as ModeLumiere;
    majQuartiers(true);
    majCarte();
  };
});
for (const id of ['voirFacades', 'voirOmbres', 'voirDecor'])
  $(id).addEventListener('change', demander);
$('voirBalades').addEventListener('change', () => {
  majTraces();
  demander();
});
$('ouvrirReglages').onclick = () => {
  const p = $('reglages');
  p.hidden = !p.hidden;
  $('ouvrirReglages').setAttribute('aria-expanded', String(!p.hidden));
};
$('fermerReglages').onclick = () => $('ouvrirReglages').click();
$('pousser').onclick = () => {
  for (let i = 0; i < 300; i++) {
    const b = Math.floor(rUi() * bat.n);
    if (!bat.visible[b]) continue;
    const de = bat.etat[b * 4]!;
    animations.push({ b, de, vers: Math.min(PLAFOND, Math.round(de) + 1), t: 0 });
    bat.etat[b * 4 + 1] = 1;
  }
  demander();
};
$('calage').onclick = () => {
  calage = !calage;
  vol = null;
  Object.assign(vue, calage ? { cx: 1, cy: -13, zoom: 1.8 } : { cx: vx0, cy: vy0, zoom: 0.34 });
  $('calage').textContent = calage ? 'Revenir à la ville' : 'Vérifier le calage';
  $('legendeCalage').hidden = !calage;
  demander();
};
$('mesurer').onclick = lancerMesure;
$('copier').onclick = () => {
  navigator.clipboard?.writeText(rapport()).then(
    () => annoncer('Rapport copié.'),
    () => annoncer('Copie refusée : sélectionnez le texte du rapport.'),
  );
};
$('jeu').textContent =
  JEU === 'commune' ? 'Revenir au secteur (14 000)' : 'Toute la commune (39 000 bâtiments)';
$('jeu').onclick = () => {
  params.set('jeu', JEU === 'commune' ? 'secteur' : 'commune');
  location.search = params.toString();
};
remplirLegende();
grillePropre();
(window as unknown as { essai: unknown }).essai = {
  scene: () => scene,
  ville: () => ville,
  vue,
  lancerMesure,
  rapport,
  quartiers,
  allerA,
  demander,
  simulerMessage: () => simulerMessage(rUi),
  lumiere: (m: ModeLumiere) => {
    modeLumiere = m;
    for (const q of quartiers) q.lumiereVue = lumiereCible(q);
    majQuartiers(true);
  },
};

requestAnimationFrame(boucle);
charger()
  .then(() => {
    majCarte();
    if (params.has('calage')) $('calage').click();
    if (params.has('mesure')) lancerMesure();
  })
  .catch((e: unknown) => {
    $('chargement').dataset.etat = 'erreur';
    dire(`Erreur de chargement : ${String(e)}`);
    console.error(e);
  });
