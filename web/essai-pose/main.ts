// Essai de style « pose longue » (09/12, demande de Rahim : un style plus poussé, plus osé).
// La ville de Béziers vue de drone. Chaque message est une balade : une lumière portée à hauteur de
// main parcourt les vraies rues, et l'appareil, en pose longue, garde son sillage.
//
// Reprise du 10/12 (MaxX-J) : l'essai suit maintenant les règles de la bible DA, partie 6.
// Ce fichier assemble. Les règles sont dans balades.ts, les messages dans source.ts, les effets sur
// la ville dans effets.ts, les tracés dans traces.ts et les textes dans interface.ts.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource/atkinson-hyperlegible-next/400.css';
import '@fontsource/atkinson-hyperlegible-next/700.css';
import '@fontsource/jetbrains-mono/400.css';
import { Reseau } from '../essai-ville/itineraire';
import { creerQuartiers, quartierDe } from '../essai-ville/quartiers';
import { REPERES, position } from '../essai-ville/reperes';
import { erreurLocale, longueur, LONGUEUR_MAX, preparer, sansRetourALaLigne } from '../src/texte';
import { Chaine, compte, tracer, type Balade, type MessageOeuvre, type Rues } from './balades';
import { construireBati, fiches, type Bati } from './bati';
import { DEMI, LumiereRues, peindreLampes, peindrePlan, poserLampes, TEINTE_LAMPE } from './cartes';
import { construireCiel, ETALON } from './ciel';
import { B, chargerVille, lin, placerMonde, versDonnees, versEstNord } from './donnees';
import { Effets, type Lumiere } from './effets';
import { U_PX } from './effets/commun';
import { Confettis } from './effets/confettis';
import { Faisceaux } from './effets/faisceaux';
import { Flammes } from './effets/flammes';
import { Fleurs } from './effets/fleurs';
import { Geants } from './effets/geants';
import { Lampions } from './effets/lampions';
import { Pluie } from './effets/pluie';
import { Volutes } from './effets/volutes';
import { Jeu, MAISON_MIN } from './jeu';
import {
  $,
  ecrireLegende,
  etapeChargement,
  majListe,
  majQuartiers,
  montrerCarte,
  montrerStatut,
  ouvrirTiroir,
  type Tiroir,
} from './interface';
import { MAX_TETES, nuitEnJs, SOLEIL, TEMPS, U_JOUR, U_TETES } from './jour';
import { lieuxDeBalade, nomQuartier } from './lieux-balade';
import { construireCathedrale, couvreCathedrale } from './monuments/cathedrale';
import { Objets } from './objets';
import { EXPOSITION, TRACE_NUIT } from './palette';
import { altitude, poserRelief } from './relief';
import { ecartLumieres, etapePrincipale, TRAINEE, vie as vieDe, vitesseLumieres } from './scenes';
import { construireSol, construireTetes } from './sol';
import { enAttenteDUnBloc, lectureEssai, lireChaine, messageEcrit, messageInvente } from './source';
import { Vie } from './vie';
import {
  construireEtoiles,
  ecartAuTrace,
  Etapes,
  point,
  Rubans,
  sillage,
  tete,
  type Sillage,
} from './traces';

const reduit = matchMedia('(prefers-reduced-motion: reduce)').matches;
const demande = new URLSearchParams(location.search);

// ---------- rendu ----------
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = EXPOSITION;
const canevas = renderer.domElement;
canevas.tabIndex = 0;
canevas.setAttribute('role', 'application');
canevas.setAttribute(
  'aria-label',
  'Béziers en trois dimensions. Les flèches déplacent la vue. La liste des balades dit la même chose en texte.',
);
$('scene').appendChild(canevas);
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
// seule l'image de la ville a besoin de bords lissés, pas l'étape de couleur qui suit
composer.renderTarget1.samples = 0;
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

const controles = new OrbitControls(camera, canevas);
controles.enableDamping = true;
controles.dampingFactor = 0.06;
controles.minDistance = 120;
controles.maxDistance = 6500;
controles.maxPolarAngle = 1.36;
controles.minPolarAngle = 0.12;
controles.screenSpacePanning = false;
controles.autoRotateSpeed = 0.18;
controles.zoomToCursor = true;
controles.keyPanSpeed = 24;
controles.listenToKeyEvents(canevas);

/** Point des données -> monde (est, nord, haut). */
function versMonde(x: number, y: number, z = 0) {
  const [e, n] = versEstNord(x, y);
  return new THREE.Vector3(e, n, z);
}

const ordinateur = matchMedia('(min-width: 1024px)');
function taille() {
  const w = innerWidth;
  const h = innerHeight;
  renderer.setSize(w, h);
  composer.setSize(w, h);
  camera.aspect = w / h;
  // le centre de l'image est le centre de ce qui reste visible, entre les panneaux
  const p = $('panneau').getBoundingClientRect();
  const droite = $('legende').getBoundingClientRect().left;
  if (ordinateur.matches) camera.setViewOffset(w, h, (w - p.right - droite) / 2, 0, w, h);
  else camera.setViewOffset(w, h, 0, Math.min(h * 0.4, h - p.top) / 2, w, h);
  camera.updateProjectionMatrix();
  const pr = renderer.getPixelRatio();
  halo.resolution.set((w * pr) / 2, (h * pr) / 2);
  (etalon.uniforms.uTaille!.value as THREE.Vector2).set(w * pr, h * pr);
}
addEventListener('resize', taille);

/**
 * Machine lente (moins de 28 images par seconde, sur 60 images) : bords lissés deux fois moins
 * finement, puis image un peu plus petite. On ne remonte pas, pour ne pas osciller.
 */
let niveau = 0;
let lentes: number[] = [];
function alleger(dt: number) {
  if (niveau >= 2 || document.hidden || dt <= 0) return;
  lentes.push(dt);
  if (lentes.length < 60) return;
  const mediane = lentes.sort((a, b) => a - b)[30]!;
  lentes = [];
  // au-delà d'un quart de seconde, c'est le navigateur qui ralentit un onglet caché
  if (mediane < 1 / 28 || mediane > 0.25) return;
  niveau++;
  if (niveau === 1) {
    composer.renderTarget2.samples = 2;
    composer.renderTarget2.dispose();
  } else {
    const pr = renderer.getPixelRatio() * 0.85;
    renderer.setPixelRatio(pr);
    composer.setPixelRatio(pr);
    taille();
  }
}

// ---------- état ----------
const posReperes = Object.fromEntries(REPERES.map((r) => [r.id, position(r)])) as Record<
  string,
  [number, number]
>;
const centre = posReperes['hotel-de-ville']!;
const quartiers = creerQuartiers();
let chaine: Chaine;
let rues: Rues;
let lumiere: LumiereRues;
let effets: Effets;
let bati: Bati;
let jeu: Jeu;
const objets = new Objets();
const vie = new Vie();
const rubans = new Rubans();
const etoiles = construireEtoiles();
const etapesVues = new Etapes();
const faisceaux = new Faisceaux();

let inventes = true;
let messages: MessageOeuvre[] = [];
/** Un sillage par balade de la chaîne (null : masquée ou sans chemin). */
const sillages: (Sillage | null)[] = [];
/** Les balades qui se dessinent en ce moment. */
const enRoute = new Set<Sillage>();
let choisie: string | null = null;

let pret = false;
let suivre = false;
let tourner = !reduit;
// un nombre demandé (?avant=) : la ville reste à ce nombre, pour comparer les paliers de la bible
let auto = !demande.has('avant');
let prochain = 0;
let t = 0;
const horloge = new THREE.Timer();
let solU: Record<string, THREE.IUniform>;
let tetesU: Record<string, THREE.IUniform>;

const baladeDe = (id: string | null) =>
  id === null ? undefined : chaine.balades.find((b) => b.message.id === id);

/** La dernière balade dessinée : le seul tracé fort quand rien n'est choisi. */
function derniere(): Sillage | null {
  let attente: Sillage | null = null;
  for (let i = sillages.length - 1; i >= 0; i--) {
    const s = sillages[i];
    if (!s) continue;
    if (s.balade.message.etat !== 'attente') return s;
    attente ??= s;
  }
  return attente;
}

/**
 * La chaîne a changé : nouveau message, message enfin lu, masqué, ou fourche. Seules les balades
 * à partir de la première différence sont refaites. « animer » : les nouvelles se dessinent.
 */
function appliquer(nouveaux: MessageOeuvre[], animer: boolean) {
  messages = nouveaux;
  const avant = new Map(chaine.balades.map((b) => [b.message.id, b.message.etat]));
  const anciennes = [...chaine.balades];
  const depuis = chaine.maj(messages);
  if (depuis === anciennes.length && depuis === chaine.balades.length) {
    // rien à redessiner, mais « confirmé » a pu changer
    majTextes();
    return;
  }
  for (const s of enRoute) if (s.ordre > depuis) enRoute.delete(s);
  sillages.length = depuis;
  const partantes = new Set<string>();
  let k = 0;
  for (const b of chaine.balades.slice(depuis)) {
    if (b.message.etat === 'masque' || b.noeuds.length < 2) {
      sillages.push(null);
      continue;
    }
    // nouvelle, ou enfin lue par l'IA : la lumière part ; seulement déplacée : elle est déjà posée
    const etatAvant = avant.get(b.message.id);
    const part =
      animer && !reduit && (!etatAvant || (etatAvant === 'attente' && b.message.etat === 'lu'));
    const { tension, energie } = b.valeurs;
    const duree = THREE.MathUtils.clamp(b.distance / (70 + 110 * energie), 5, 15);
    const points = tracer(b.noeuds, rues, tension, b.message.id);
    const s = sillage(b, points, part ? t + 0.2 + 0.6 * k++ : -1e6, duree);
    sillages.push(s);
    if (s && part) {
      enRoute.add(s);
      partantes.add(b.message.id);
    }
  }
  effets.changer(chaine.balades, depuis, partantes, anciennes.slice(depuis).some(compte));
  lumiere.envoyer();
  if (choisie && !baladeDe(choisie)) choisie = null;
  effets.regarder(choisie);
  majTraces();
  majTextes();
}

/** Les rubans : la traînée, et la balade choisie même si elle est ancienne. */
function majTraces() {
  const fin = derniere();
  const c = baladeDe(choisie);
  const sChoisi = c ? (sillages[c.ordre - 1] ?? null) : null;
  const vus = sillages.filter(
    (s): s is Sillage => !!s && (s === sChoisi || s.ordre > (fin?.ordre ?? 0) - TRAINEE),
  );
  // la balade choisie est dessinée en dernier, par-dessus les autres
  vus.sort((a, b) => Number(a === sChoisi) - Number(b === sChoisi) || a.ordre - b.ordre);
  rubans.construire(vus);
  etapesVues.montrer(sChoisi ?? fin);
  if (sChoisi) rubans.uniforms.uChoisi!.value = sChoisi.ordre;
  // un faisceau sur le lieu de chaque balade visible ; un seul est fort
  const fort = sChoisi ?? fin;
  faisceaux.montrer(
    vus
      .filter((s) => s.balade.message.etat === 'lu')
      .map((s) => {
        const k = etapePrincipale(s.balade);
        const e = s.balade.etapes[k]!;
        const age = Math.max(0, (fin?.ordre ?? 0) - s.ordre);
        return {
          id: s.balade.message.id,
          x: e.x,
          y: e.y,
          z: altitude(e.x, e.y),
          couleur: COUL_TETE[s.balade.valeurs.emotion],
          but: s === fort ? 1 : (sChoisi ? 0.08 : 0.2) * vieDe(age),
          arrivee: s.tDebut + s.arrets[k]! / s.vitesse,
        };
      }),
  );
}

function majTextes() {
  const b = baladeDe(choisie) ?? null;
  const q = b ? effets.quartier(b) : 0;
  montrerCarte(b, {
    inventes,
    vide: !chaine.balades.length,
    quartier: { nom: quartiers[q]!.nom, etat: effets.etats[q]! },
  });
  majListe(chaine.balades, choisie, (id) => choisir(id, true));
  majQuartiers(quartiers.map((x, i) => ({ nom: x.nom, etat: effets.etats[i]! })));
}

/** Choisit une balade : elle passe devant, épaisse, avec ses épingles ; les autres s'effacent. */
function choisir(id: string | null, cadrer: boolean) {
  choisie = id;
  effets.regarder(id);
  majTraces();
  majTextes();
  const b = baladeDe(id);
  // sur ordinateur, la liste reste ouverte à côté de la carte
  if (!ordinateur.matches) ouvrirTiroir(b ? 'carte' : null);
  if (b && cadrer) cadrerSur(b);
  history.replaceState(
    null,
    '',
    b ? `#balade=${b.message.id}` : location.pathname + location.search,
  );
}

// ---------- caméra ----------

let vol: { de: THREE.Vector3; a: THREE.Vector3; d0: number; d1: number; t: number } | null = null;
function aller(a: THREE.Vector3, distance: number) {
  vol = {
    de: controles.target.clone(),
    a,
    d0: camera.position.distanceTo(controles.target),
    d1: THREE.MathUtils.clamp(distance, controles.minDistance, controles.maxDistance),
    t: reduit ? 1 : 0,
  };
  repos = 0;
}
function cadrerSur(b: Balade) {
  const s = sillages[b.ordre - 1];
  const pts = s
    ? Array.from(s.d, (_, i) => versMonde(s.pts[3 * i]!, s.pts[3 * i + 1]!, s.pts[3 * i + 2]!))
    : b.etapes.map((e) => versMonde(e.px, e.py, altitude(e.px, e.py)));
  if (!pts.length) return;
  const boite = new THREE.Box3().setFromPoints(pts);
  const rayon = boite.getSize(new THREE.Vector3()).length() / 2;
  aller(boite.getCenter(new THREE.Vector3()), Math.max(450, rayon * 4.2));
}
function volAvance(dt: number) {
  if (!vol) return;
  vol.t = Math.min(1, vol.t + dt / 1.4);
  const k = THREE.MathUtils.smootherstep(vol.t, 0, 1);
  const dir = camera.position.clone().sub(controles.target).normalize();
  controles.target.lerpVectors(vol.de, vol.a, k);
  camera.position
    .copy(controles.target)
    .addScaledVector(dir, THREE.MathUtils.lerp(vol.d0, vol.d1, k));
  if (vol.t >= 1) vol = null;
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
const vueEnsemble = () => versMonde(centre[0] - 120, centre[1] + 60, altitude(...centre));
const DISTANCE = 2700;

// ---------- chargement ----------

async function charger() {
  await etapeChargement('terrain');
  // le relief peut manquer : la ville est alors plate
  const reliefs = import.meta.glob('./relief.json', { eager: true, import: 'default' });
  poserRelief((reliefs['./relief.json'] as { n: number; b: number; z: number[] }) ?? null);
  const { ville, toits } = await chargerVille();
  const reseau = new Reseau(ville);
  lumiere = new LumiereRues(reseau);
  const plan = peindrePlan(ville);
  const lampes = poserLampes(ville, posReperes['cathedrale-saint-nazaire']!);
  const texLampes = peindreLampes(lampes, Object.values(posReperes));
  const sol = construireSol(plan, texLampes, lumiere.texture);
  solU = sol.uniforms;
  const tetes = construireTetes(lampes, TEINTE_LAMPE);
  tetesU = tetes.uniforms;
  for (const u of [solU, tetesU]) (u.uCentre!.value as THREE.Vector2).set(...centre);
  monde.add(sol.mesh, tetes.points);

  await etapeChargement('chantier');
  bati = construireBati(
    ville.bat,
    toits,
    fiches(ville.bat),
    texLampes,
    lumiere.texture,
    couvreCathedrale,
  );
  (bati.uniforms.uCentre!.value as THREE.Vector2).set(...centre);
  monde.add(bati.mesh);

  await etapeChargement('facades');
  // monuments modélisés pièce par pièce
  const cathedrale = construireCathedrale(texLampes, lumiere.texture);
  (cathedrale.uniforms.uCentre.value as THREE.Vector2).set(...centre);
  monde.add(cathedrale.mesh);
  await objets.charger();
  monde.add(
    objets.groupe,
    vie.groupe,
    rubans.objet,
    etoiles.points,
    etapesVues.points,
    faisceaux.groupe,
  );

  await etapeChargement('habitants');
  const pres = chercheurDeBatiments(bati);
  rues = {
    xs: reseau.xs,
    ys: reseau.ys,
    chemin: (ax, ay, bx, by) => reseau.chemin(ax, ay, bx, by),
    demi: (a, b) => DEMI[reseau.classe.get(reseau.arete(a, b)) ?? 5] ?? 2.5,
  };
  const { lieux, pris, recueillis } = lieuxDeBalade(ville, centre, quartiers, (x, y) =>
    pres(x, y, 30),
  );
  // ni un lieu déjà nommé, ni un abri de jardin
  const pasUnLogement = new Set(pris);
  bati.aire.forEach((a, b) => {
    if (a < MAISON_MIN) pasUnLogement.add(b);
  });
  const [cx, cy] = posReperes['cathedrale-saint-nazaire']!;
  chaine = new Chaine({
    rues,
    lieux,
    depart: { nom: 'Cathédrale Saint-Nazaire', famille: 'culte', x: cx, y: cy, batiment: -1 },
    logement(x, y) {
      const b = pres(x, y, 45, pasUnLogement);
      if (b < 0 || Math.hypot(x - centre[0], y - centre[1]) > 1750) return null;
      const [bx, by] = [bati.cx[b]!, bati.cy[b]!];
      const nom = nomQuartier(quartiers[quartierDe(quartiers, bx, by)]!);
      return { nom, famille: 'habitat', x: bx, y: by, batiment: b };
    },
  });
  const ombreChangee = () => {
    ombreAFaire = true;
  };
  const couches = [
    new Flammes(),
    new Volutes(),
    new Pluie(),
    new Confettis(),
    new Fleurs(),
    new Lampions(),
    new Geants(),
  ];
  jeu = new Jeu(bati, ville, rues, recueillis, couches, ombreChangee);
  monde.add(jeu.groupe);
  const noir = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, colorWrite: false });
  preparerOmbres(
    new THREE.Mesh(bati.mesh.geometry, bati.ombre),
    new THREE.Mesh(cathedrale.mesh.geometry, noir),
    jeu.ombres,
  );
  effets = new Effets(quartiers, rues, lumiere, objets, vie, jeu, bati.poserEtages, ombreChangee);

  // la vraie chaîne si un nœud répond, sinon des messages inventés (et la page le dit)
  const forces = demande.has('avant') || demande.get('source') === 'essai';
  const lus = forces ? null : await lireChaine();
  inventes = !lus;
  const avant = Math.min(2000, Math.max(0, Number(demande.get('avant') ?? 40) || 0));
  appliquer(lus ?? Array.from({ length: avant }, (_, i) => messageInvente(i)), false);
  rubans.uniforms.uDernier!.value = derniere()?.ordre ?? 0;
  effets.animer(0, true);
  majSource(true);
  $('ecrire').hidden = !inventes;
  $('versEcriture').hidden = inventes;
  for (const b of document.querySelectorAll<HTMLElement>('[data-essai]')) b.hidden = !inventes;

  // cadrage de départ : depuis l'ouest-sud-ouest, au-dessus de l'Orb, vers la cathédrale et le centre
  taille();
  controles.target.copy(vueEnsemble());
  vue(-0.88, -0.48, 0.5, DISTANCE);
  U_JOUR.uNuitG.value = nuitEnJs(
    effets.vus,
    ...versDonnees(controles.target.x, controles.target.y),
  );
  pret = true;
  lireAdresse();
  $('chargement').dataset.etat = 'fini';
  prochain = t + 4;
  // arbres, passants et mobilier arrivent ensuite : la ville ne les attend pas
  vie
    .charger(ville, quartiers, centre, posReperes['allees-paul-riquet']!, {
      uPx: objets.uPx,
      uLampes: { value: texLampes },
    })
    .catch((e: unknown) => console.warn('La ville reste sans passants.', e));
  if (!inventes) setInterval(() => void relire(), 5000);
}

/** Le bâtiment le plus proche d'un point, à moins de « rayon » mètres, ou -1. */
function chercheurDeBatiments({ cx, cy, exclu }: Bati) {
  const CASE = 50;
  const grille = new Map<string, number[]>();
  for (let i = 0; i < cx.length; i++) {
    if (exclu[i]) continue;
    const k = `${Math.floor(cx[i]! / CASE)},${Math.floor(cy[i]! / CASE)}`;
    const l = grille.get(k);
    if (l) l.push(i);
    else grille.set(k, [i]);
  }
  return (x: number, y: number, rayon: number, sauf?: Set<number>) => {
    const gx = Math.floor(x / CASE);
    const gy = Math.floor(y / CASE);
    let best = -1;
    let bd = rayon * rayon;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (const i of grille.get(`${gx + a},${gy + b}`) ?? []) {
          if (sauf?.has(i)) continue;
          const d = (cx[i]! - x) ** 2 + (cy[i]! - y) ** 2;
          if (d < bd) {
            bd = d;
            best = i;
          }
        }
    return best;
  };
}

// ---------- ombre du soleil (le jour) : une carte de profondeur vue du soleil ----------

/** À refaire quand des bâtiments ont grandi ou changé de forme, deux fois par seconde au plus. */
let ombreAFaire = false;
let derniereOmbre = 0;
let rendreOmbres = () => {};
function preparerOmbres(...objets: THREE.Object3D[]) {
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
  g.add(...objets);
  const sc = new THREE.Scene();
  sc.add(g);
  sc.updateMatrixWorld(true);
  U_JOUR.uOmbre.value = rt.depthTexture;
  U_JOUR.uOmbreMat.value
    .multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
    .multiply(g.matrixWorld);
  U_JOUR.uTexel.value = 1 / taille;
  rendreOmbres = () => {
    ombreAFaire = false;
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(sc, cam);
    renderer.setRenderTarget(null);
  };
  rendreOmbres();
}

// ---------- les messages ----------

let dernierBloc = 0;
function majSource(repond: boolean) {
  dernierBloc = messages.reduce((m, x) => Math.max(m, x.bloc ?? 0), dernierBloc);
  $('source').hidden = inventes;
  $('source').textContent = repond
    ? `Messages de la chaîne, jusqu’au bloc ${dernierBloc}.`
    : `Le nœud ne répond plus. La ville montre la chaîne jusqu’au bloc ${dernierBloc}.`;
}
async function relire() {
  const lus = await lireChaine();
  if (lus) appliquer(lus, true);
  majSource(lus !== null);
}

/** Des messages inventés de plus, à la suite des autres. */
function inventer(n: number) {
  const debut = messages.length;
  appliquer([...messages, ...Array.from({ length: n }, (_, i) => messageInvente(debut + i))], true);
}

const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** L'essai joue la vie d'un message : en attente, dans un bloc (trait fin gris), lu (sans IA). */
async function ecrire(texte: string) {
  const m = await messageEcrit(texte, messages.length);
  montrerStatut('en_attente', 'Ton message attend un bloc.');
  await attendre(2500);
  const dansUnBloc = { ...m, bloc: (messages[messages.length - 1]?.bloc ?? 0) + 1 };
  appliquer([...messages, dansUnBloc], true);
  choisir(m.id, true);
  montrerStatut('bloc', 'Son chemin est tracé, en gris.');
  await attendre(5000);
  appliquer(
    messages.map((x) => (x.id === m.id ? lectureEssai(dansUnBloc) : x)),
    true,
  );
  montrerStatut('essai', 'Il prend ses couleurs.');
}

/** #balade=<id> : arrive de la page d'écriture, ou d'un lien partagé. */
function lireAdresse() {
  const id = /^#balade=([0-9a-f]{64})$/.exec(location.hash)?.[1];
  if (!id || id === choisie) return;
  if (baladeDe(id)) choisir(id, true);
  else if (!inventes)
    void enAttenteDUnBloc(id).then((oui) => {
      if (oui) montrerStatut('en_attente', 'Ton message attend un bloc.');
    });
}
addEventListener('hashchange', () => pret && lireAdresse());

// ---------- boucle ----------
let dernierEnvoi = 0;
let repos = 0;
let fige = false; // pour les essais : le temps s'arrête
let textesAFaire = false;
const tmp = new THREE.Vector3();
const COUL_TETE = Object.fromEntries(
  Object.entries(TRACE_NUIT).map(([e, c]) => [e, lin(c)]),
) as Record<keyof typeof TRACE_NUIT, THREE.Vector3>;

/** Les balades en route : leur tête, la lumière qu'elles versent, les étapes qu'elles atteignent. */
function avancerBalades(dt: number) {
  const pos = etoiles.points.geometry.attributes.position as THREE.BufferAttribute;
  const coul = etoiles.points.geometry.attributes.aCoul as THREE.BufferAttribute;
  let n = 0;
  let suivie: [number, number, number] | null = null;
  for (const s of enRoute) {
    const dh = (t - s.tDebut) * s.vitesse;
    if (dh < 0) continue;
    const etapes = s.arrets.filter((d) => d <= dh + 0.01).length;
    const avant = effets.etats;
    effets.avancer(s.balade, dh / s.longueur, etapes);
    if (effets.etats !== avant) textesAFaire = true;
    const p = tete(s, t);
    if (!p) {
      enRoute.delete(s);
      continue;
    }
    if (n >= etoiles.max || s.balade.message.etat !== 'lu') continue;
    const c = COUL_TETE[s.balade.valeurs.emotion];
    pos.setXYZ(n, p[0], p[1], p[2]);
    coul.setXYZ(n, c.x, c.y, c.z);
    if (n < MAX_TETES) {
      // la lueur naît et s'éteint en douceur aux deux bouts de la balade
      const f = Math.min(1, dh / 30, (s.longueur - dh) / 30);
      const force = 0.6 + 0.4 * s.balade.valeurs.intensite;
      U_TETES.uTeteP.value[n]!.set(p[0], p[1], p[2], Math.max(0, f * force));
      U_TETES.uTeteC.value[n]!.set(c.x, c.y, c.z);
    }
    n++;
    suivie = p;
  }
  const vives = n;
  n = Math.min(n, MAX_TETES);
  n += eclairerChemin(n);
  for (let i = n; i < MAX_TETES; i++) U_TETES.uTeteP.value[i]!.w = 0;
  pos.needsUpdate = true;
  coul.needsUpdate = true;
  etoiles.points.geometry.setDrawRange(0, vives);

  if (suivre && suivie) {
    tmp.copy(versMonde(...suivie));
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
}

/** Les lumières du chemin fort éclairent aussi les façades : celles qu'on regarde, autant que les
 *  places libres le permettent. Même position que dans le ruban (traces.ts). */
function eclairerChemin(prises: number): number {
  // quatre suffisent, et chacune coûte : en plein jour, elles ne se verraient pas
  const places = U_JOUR.uNuitG.value > 0.12 ? Math.min(4, MAX_TETES - prises) : 0;
  const s = sillages[(baladeDe(choisie)?.ordre ?? 0) - 1] ?? derniere();
  if (places < 2 || !s || s.balade.message.etat !== 'lu') return 0;
  const { emotion, energie, intensite } = s.balade.valeurs;
  const ecart = ecartLumieres(energie);
  const faite = Math.min(s.longueur, (t - s.tDebut) * s.vitesse);
  const [cx, cy] = versDonnees(controles.target.x, controles.target.y);
  const l: { p: [number, number, number]; d: number; bout: number }[] = [];
  for (let d = (vitesseLumieres(energie) * TEMPS.value) % ecart; d < faite; d += ecart) {
    const p = point(s, d);
    l.push({ p, d: Math.hypot(p[0] - cx, p[1] - cy), bout: Math.min(1, d / 30, (faite - d) / 30) });
  }
  l.sort((a, b) => a.d - b.d);
  // celle qui va perdre sa place s'est déjà éteinte : rien ne saute
  const limite = l[places]?.d ?? Infinity;
  const c = COUL_TETE[emotion];
  l.slice(0, places).forEach(({ p, d, bout }, i) => {
    const f = limite === Infinity ? 1 : 1 - THREE.MathUtils.smoothstep(d / limite, 0.7, 1);
    U_TETES.uTeteP.value[prises + i]!.set(...p, 0.24 * f * bout * (0.6 + 0.4 * intensite));
    U_TETES.uTeteC.value[prises + i]!.set(c.x, c.y, c.z);
  });
  return Math.min(places, l.length);
}

function image() {
  requestAnimationFrame(image);
  horloge.update();
  const ecoule = horloge.getDelta();
  const dt = fige ? 0 : Math.min(0.1, ecoule);
  t += dt;
  if (!pret) return;
  // messages automatiques : la ville vit seule
  if (inventes && auto && t > prochain) {
    inventer(1);
    prochain = t + 11 + 4 * Math.sin(t);
  }
  alleger(ecoule);
  avancerBalades(dt);
  if (textesAFaire) {
    textesAFaire = false;
    majTextes();
  }
  if (t - dernierEnvoi > 0.12) {
    lumiere.envoyer();
    dernierEnvoi = t;
  }
  // moins de mouvement demandé : la pluie, les flammes et les sauts sont une image arrêtée
  if (!reduit) TEMPS.value += dt;
  effets.animer(dt, reduit);
  vie.animer(dt, reduit);
  faisceaux.animer(t, dt, reduit);
  if (ombreAFaire && t - derniereOmbre > 0.5) {
    derniereOmbre = t;
    rendreOmbres();
  }

  const [tx, ty] = versDonnees(controles.target.x, controles.target.y);
  U_JOUR.uNuitG.value +=
    (nuitEnJs(effets.vus, tx, ty) - U_JOUR.uNuitG.value) * (1 - Math.exp(-dt * 1.5));
  const kn = THREE.MathUtils.smoothstep(U_JOUR.uNuitG.value, 0, 0.6);
  halo.strength = 0.2 + 0.4 * kn;
  halo.threshold = 1.7 - 0.75 * kn;

  volAvance(dt);
  // la cible reste au-dessus de la ville
  const lim = 2000;
  controles.target.x = THREE.MathUtils.clamp(controles.target.x, -lim, lim);
  controles.target.y = THREE.MathUtils.clamp(controles.target.y, -lim, lim);
  repos += dt;
  controles.autoRotate = tourner && !vol && repos > 6;
  controles.update(dt);
  // plan proche réglé sur la distance : la précision de profondeur suit la caméra
  // (sinon, de loin, deux faces à quelques centimètres se disputent le pixel et clignotent)
  const proche = THREE.MathUtils.clamp(camera.position.distanceTo(controles.target) * 0.1, 4, 150);
  if (Math.abs(proche - camera.near) > 0.5) {
    camera.near = proche;
    camera.updateProjectionMatrix();
  }

  const pr = renderer.getPixelRatio();
  const parPx = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / (innerHeight * pr);
  ciel.mesh.position.copy(camera.position);
  ciel.uniforms.uTemps.value = t;
  // l'ancienne dernière balade laisse sa place en douceur ; pareil quand on en choisit une
  const doux = (u: THREE.IUniform, but: number, v: number) =>
    (u.value += (but - u.value) * (reduit ? 1 : 1 - Math.exp(-dt * v)));
  const ru = rubans.uniforms;
  ru.uTemps!.value = t;
  doux(ru.uDernier!, derniere()?.ordre ?? 0, 2.5);
  doux(ru.uAChoisi!, baladeDe(choisie) ? 1 : 0, 6);
  ru.uPr!.value = pr;
  ru.uPx!.value = parPx;
  objets.uPx.value = parPx * pr;
  U_PX.value = parPx;
  etapesVues.uniforms.uTemps.value = t;
  etapesVues.uniforms.uPr.value = pr;
  etoiles.uniforms.uTemps.value = t;
  etoiles.uniforms.uTaille.value = 1 / parPx;
  etoiles.uniforms.uPr.value = pr;
  solU.uTemps!.value = t;
  bati.uniforms.uTemps!.value = t;
  tetesU.uEchelle!.value = 1 / parPx;
  etalon.uniforms.uTemps!.value = t;
  composer.render();
}
controles.addEventListener('start', () => {
  repos = 0;
  vol = null;
  suivre = false;
  majBoutons();
});
controles.addEventListener('end', () => (repos = 0));

// ---------- interface ----------

// un clic (sans glisser) sur un chemin le choisit ; ailleurs, on ne choisit plus rien
let appui: [number, number] | null = null;
canevas.addEventListener('pointerdown', (e) => (appui = [e.clientX, e.clientY]));
canevas.addEventListener('pointerup', (e) => {
  if (!pret || !appui || Math.hypot(e.clientX - appui[0], e.clientY - appui[1]) > 5) return;
  const id = baladeSous(e.clientX, e.clientY, e.pointerType === 'mouse' ? 12 : 24);
  if (id || choisie) choisir(id, false);
});
const rayon = new THREE.Raycaster();
function baladeSous(px: number, py: number, marge: number): string | null {
  const ecran = new THREE.Vector2((px / innerWidth) * 2 - 1, 1 - (py / innerHeight) * 2);
  rayon.setFromCamera(ecran, camera);
  const { origin, direction } = rayon.ray;
  if (direction.z > -1e-3) return null;
  // le point du sol visé : on corrige l'altitude en quelques pas
  let z = altitude(...centre);
  let x = 0;
  let y = 0;
  for (let i = 0; i < 6; i++) {
    const k = (z - origin.z) / direction.z;
    [x, y] = versDonnees(origin.x + direction.x * k, origin.y + direction.y * k);
    if (Math.abs(x) > B || Math.abs(y) > B) return null;
    z = altitude(x, y) + 1.3;
  }
  const d = origin.distanceTo(versMonde(x, y, z));
  const parPixel = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * d) / innerHeight;
  let best: string | null = null;
  let bd = marge * parPixel;
  const fin = derniere()?.ordre ?? 0;
  for (const s of sillages) {
    if (!s || s.ordre <= fin - TRAINEE) continue;
    // à égalité, la plus récente est devant
    const e = ecartAuTrace(s, x, y);
    if (e <= bd) {
      bd = e;
      best = s.balade.message.id;
    }
  }
  return best;
}

function majBoutons() {
  $('suivre').setAttribute('aria-pressed', String(suivre));
  $('auto').setAttribute('aria-pressed', String(auto));
  $('tourner').setAttribute('aria-pressed', String(tourner));
}
const champ = $<HTMLTextAreaElement>('texte');
champ.addEventListener('input', () => {
  const propre = sansRetourALaLigne(champ.value);
  if (propre !== champ.value) champ.value = propre;
  $('compteur').textContent = `${longueur(champ.value)} / ${LONGUEUR_MAX}`;
  champ.removeAttribute('aria-invalid');
  $('texteErreur').hidden = true;
});
// Entrée envoie : un retour à la ligne est interdit dans un message (spec, 2.1)
champ.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing) return;
  e.preventDefault();
  $<HTMLFormElement>('ecrire').requestSubmit();
});
$('ecrire').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!pret) return;
  if (erreurLocale(champ.value)) {
    champ.setAttribute('aria-invalid', 'true');
    $('texteErreur').textContent = `Écris entre 1 et ${LONGUEUR_MAX} caractères.`;
    $('texteErreur').hidden = false;
    champ.focus();
    return;
  }
  const texte = preparer(champ.value);
  champ.value = '';
  $('compteur').textContent = `0 / ${LONGUEUR_MAX}`;
  prochain = t + 25;
  void ecrire(texte);
});
$('dix').addEventListener('click', () => {
  inventer(10);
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
$('tourner').addEventListener('click', () => {
  tourner = !tourner;
  majBoutons();
});
$('carteFermer').addEventListener('click', () => {
  choisir(null, false);
  canevas.focus({ preventScroll: true });
});
const zoomer = (k: number) =>
  aller(controles.target.clone(), camera.position.distanceTo(controles.target) * k);
$('zoomPlus').addEventListener('click', () => zoomer(0.6));
$('zoomMoins').addEventListener('click', () => zoomer(1 / 0.6));
$('zoomTout').addEventListener('click', () => aller(vueEnsemble(), DISTANCE));
for (const b of document.querySelectorAll<HTMLElement>('[data-ouvre]'))
  b.addEventListener('click', () => {
    const nom = b.dataset.ouvre as Tiroir;
    ouvrirTiroir(document.body.dataset.tiroir === nom ? null : nom);
  });
for (const b of document.querySelectorAll('[data-ferme]'))
  b.addEventListener('click', () => ouvrirTiroir(null));
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (document.body.dataset.tiroir) ouvrirTiroir(null);
  else if (choisie) choisir(null, false);
});
$('plier').addEventListener('click', () => {
  const plie = $('legende').toggleAttribute('data-plie');
  const b = $('plier');
  b.textContent = plie ? '+' : '−';
  b.setAttribute('aria-expanded', String(!plie));
  b.setAttribute('aria-label', plie ? 'Déplier la légende' : 'Plier la légende');
});
new ResizeObserver(() => {
  document.body.style.setProperty('--legende', `${$('legende').offsetHeight}px`);
  taille();
}).observe($('legende'));
$('reessayer').addEventListener('click', () => location.reload());
ecrireLegende();
majBoutons();
taille();

// pour les captures et les essais
Object.assign(window, {
  pose: {
    vue,
    cible: (x: number, y: number) => controles.target.copy(versMonde(x, y, altitude(x, y))),
    avancer: (s: number) => (t += s),
    inventer,
    choisir: (n: number) => choisir(chaine.balades[n - 1]?.message.id ?? null, true),
    /** Impose une lumière à toute la ville (la page, elle, n'a pas de réglage : bible, partie 8). */
    mode: (m: Lumiere) => {
      effets.lumiere = m;
      effets.animer(0, true);
      U_JOUR.uNuitG.value = nuitEnJs(
        effets.vus,
        ...versDonnees(controles.target.x, controles.target.y),
      );
    },
    messages: (m?: MessageOeuvre[], animer = true) => (m ? appliquer(m, animer) : messages),
    balades: () => chaine.balades,
    sillages: () => sillages,
    versMonde,
    quartiers: () => quartiers.map((q, i) => ({ nom: q.nom, ...effets.etats[i]! })),
    auto: (v: boolean) => (auto = v),
    tourner: (v: boolean) => (tourner = v),
    figer: (v: boolean) => (fige = v),
    reperes: posReperes,
    jeu: () => jeu,
    temps: TEMPS,
    camera,
    controles,
    renderer,
    halo,
    composer,
    scene,
    monde,
  },
});

charger().catch((e: unknown) => {
  console.error(e);
  $('chargement').dataset.etat = 'erreur';
});
image();
