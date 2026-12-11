// Le metteur en scène : il prend les scènes (scenes.ts), choisit les maisons, leur donne leur rôle et
// le fait jouer en douceur. Trois choses sortent d'ici :
// - les valeurs de chaque maison, lues par la carte graphique (joue.ts) ;
// - les maisons qui se déforment, redessinées plus finement, une forme par scène (bati.detailler) ;
// - la carte des ambiances : pluie, brouillard, lueur du feu, coulée (jour.ts).
// Le reste (flammes, pluie, lampions…) est dans le dossier effets/ : chaque couche reçoit les scènes
// en cours et s'y pose.
import * as THREE from 'three';
import type { Ville } from '../essai-ville/lire-ville';
import type { Balade, Objet, Rues } from './balades';
import type { Bati, Detail } from './bati';
import { B } from './donnees';
import { JEU_A, JEU_B, JEU_C } from './joue';
import { AMBIANCE, ambiance, envoyerAmbiance } from './jour';
import { altitude } from './relief';
import {
  distribuer,
  ecartScene,
  MAISONS_MAX,
  scenesDe,
  vie,
  vieDuFeu,
  type Jeu as Role,
  type Scene,
} from './scenes';
import { Voirie } from './voirie';

/** Une scène en cours, avec ses maisons, de la plus proche à la plus lointaine. */
export interface SceneEnCours {
  scene: Scene;
  maisons: readonly number[];
}
/** Un objet géant : il a pris la place de quelques maisons, ou il vole au-dessus. */
export interface Geant {
  objet: Objet;
  x: number;
  y: number;
  z: number;
  /** direction (x, y) vers la rue */
  vers: [number, number];
  cle: string;
}
/** Ce qu'une couche d'effets peut demander à la ville. */
export interface Monde {
  bati: Bati;
  voirie: Voirie;
  /** Les objets géants du moment. */
  readonly geants: readonly Geant[];
  /** Les triangles du toit d'une maison (calculés une fois). */
  toit(b: number): number[];
  /** Force d'une scène à cet instant (0 à 1). */
  force(cle: string): number;
}
export interface Couche {
  readonly objet: THREE.Object3D;
  /** ce qui fait de l'ombre, s'il y en a */
  readonly ombre?: THREE.Object3D;
  poser(enCours: readonly SceneEnCours[], monde: Monde): void;
  /** Vrai : quelque chose a changé de forme, l'ombre est à refaire. */
  animer?(dt: number): boolean;
}

const CHAMPS = ['peur', 'fonte', 'saut', 'onde', 'feu', 'suie', 'fleurs', 'envol'] as const;
type Champ = (typeof CHAMPS)[number];
/** Secondes pour faire les deux tiers du chemin vers la nouvelle valeur. */
const LENTEUR: Record<Champ, number> = {
  peur: 1.6,
  fonte: 2.2,
  saut: 0.4,
  onde: 1.4,
  feu: 1.2,
  suie: 2.5,
  fleurs: 2,
  envol: 1.8,
};
/** Ces rôles-là changent la forme de la maison. */
const DEFORME: readonly Champ[] = ['peur', 'fonte', 'saut', 'onde', 'envol'];

interface Acteur {
  vu: Record<Champ, number>;
  but: Record<Champ, number>;
  rang: number;
  scene: string;
  /** scène qui le dessine (0 : la ville) */
  dessin: number;
  /** redessinée seulement parce que sa voisine se déforme */
  voisine: boolean;
}
const zero = (): Record<Champ, number> => ({
  peur: 0,
  fonte: 0,
  saut: 0,
  onde: 0,
  feu: 0,
  suie: 0,
  fleurs: 0,
  envol: 0,
});

const repos = (): Acteur => ({
  vu: zero(),
  but: zero(),
  rang: 0,
  scene: '',
  dessin: 0,
  voisine: false,
});

/** Trop grands pour s'étirer ou sauter sans devenir ridicules : ils brûlent ou fleurissent seulement. */
const AIRE_MAX = 1800;
/** En dessous, c'est un abri de jardin, pas une maison (m²). */
export const MAISON_MIN = 40;
/** Place qu'il faut à un objet géant, autour de son centre (m). */
const PLACE = 9;

export class Jeu implements Monde {
  readonly groupe = new THREE.Group();
  /** Les mêmes maisons, pour la carte d'ombre. */
  readonly ombres = new THREE.Group();
  readonly voirie: Voirie;
  readonly geants: Geant[] = [];

  private acteurs = new Map<number, Acteur>();
  private scenes = new Map<string, Scene[]>();
  private choix = new Map<string, readonly number[]>();
  private dessins = new Map<
    string,
    { n: number; signe: string; vue: THREE.Mesh; ombre: THREE.Mesh }
  >();
  private forces = new Map<string, { s: Scene; vu: number; but: number }>();
  private enCours: SceneEnCours[] = [];
  private toits = new Map<number, number[]>();
  private vers = new Map<number, [number, number]>();
  /** Autour d'un géant, les maisons s'écartent en s'envolant (m). */
  private ecarts = new Map<number, [number, number]>();
  private aRegrouper = false;
  private aPeindre = false;
  private dernierePeinture = 0;
  private derniereOmbre = 0;
  private temps = 0;

  constructor(
    readonly bati: Bati,
    ville: Ville,
    private readonly rues: Rues,
    /** Lieux de culte, cimetières, lieux de mémoire : jamais de rôle. */
    private readonly recueillis: ReadonlySet<number>,
    private readonly couches: readonly Couche[],
    private readonly ombreChangee: () => void,
  ) {
    this.voirie = new Voirie(ville, bati);
    for (const c of couches) {
      this.groupe.add(c.objet);
      if (c.ombre) this.ombres.add(c.ombre);
    }
  }

  toit(b: number): number[] {
    let t = this.toits.get(b);
    if (!t) this.toits.set(b, (t = this.bati.toit(b)));
    return t;
  }

  /** Vers la rue la plus proche. */
  direction(b: number): [number, number] {
    let d = this.vers.get(b);
    if (d) return d;
    const [x, y] = [this.bati.cx[b]!, this.bati.cy[b]!];
    const r = this.voirie.proche(x, y);
    const l = r ? Math.hypot(r.x - x, r.y - y) : 0;
    d = r && l > 0.5 ? [(r.x - x) / l, (r.y - y) / l] : [1, 0];
    this.vers.set(b, d);
    return d;
  }

  /** Les maisons d'une scène. */
  private maisonsDe(s: Scene): readonly number[] {
    const cle = `${s.cle}:${s.r}:${Math.round(s.x)},${Math.round(s.y)}`;
    let l = this.choix.get(cle);
    if (l) return l;
    const { cx, cy, aire } = this.bati;
    const permise = (b: number) => b >= 0 && !this.bati.exclu[b] && !this.recueillis.has(b);
    const juste = (b: number) => permise(b) && aire[b]! >= MAISON_MIN && aire[b]! < AIRE_MAX;
    if (s.portee === 'maison' && juste(s.batiment)) l = [s.batiment];
    else {
      const [mx, my] = [(s.ax + s.bx) / 2, (s.ay + s.by) / 2];
      const demi = Math.hypot(s.bx - s.ax, s.by - s.ay) / 2;
      const loin = s.portee === 'maison' ? 70 : demi + s.r + 12;
      const pres = this.voirie
        .maisonsAutour(mx, my, loin)
        // une grande maison est prise si son bord est dans la zone, pas seulement son centre
        .filter((b) => {
          if (!permise(b) || aire[b]! < 14) return false;
          if (s.portee === 'maison') return juste(b) && aire[b]! < 700;
          return ecartScene(s, cx[b]!, cy[b]!) <= s.r + 0.5 * Math.sqrt(aire[b]! / Math.PI);
        })
        .map((b) => [b, Math.hypot(cx[b]! - s.x, cy[b]! - s.y)] as const)
        .sort((a, b) => a[1] - b[1])
        .map(([b]) => b);
      l = pres.slice(0, s.portee === 'maison' ? 1 : MAISONS_MAX);
    }
    this.choix.set(cle, l);
    return l;
  }

  /**
   * La chaîne a changé, ou une balade a atteint une étape. « vues » : les balades, avec les étapes
   * déjà atteintes ; « derniere » : l'ordre de la dernière ; « choisie » : celle qu'on regarde.
   */
  changer(vues: readonly Balade[], derniere: number, choisie: string | null) {
    const toutes: Scene[] = [];
    for (const b of vues) {
      const cle = [b.message.id, b.message.etat, b.ordre, b.etapes.length]
        .concat(Object.values(b.valeurs))
        .join();
      let l = this.scenes.get(cle);
      if (!l) this.scenes.set(cle, (l = scenesDe(b, this.rues)));
      toutes.push(...l);
    }
    const roles = distribuer(toutes, (s) => this.maisonsDe(s), derniere, choisie);

    const vivantes = toutes.filter((s) => s.id === choisie || derniere - s.ordre < 20);
    this.placerGeants(vues, vivantes, roles, derniere, choisie);

    for (const [b, a] of this.acteurs) if (!roles.has(b)) Object.assign(a.but, zero());
    for (const [b, r] of roles) {
      let a = this.acteurs.get(b);
      if (!a) this.acteurs.set(b, (a = { ...repos(), scene: r.scene }));
      const grand = this.bati.aire[b]! > AIRE_MAX;
      for (const c of CHAMPS) a.but[c] = grand && DEFORME.includes(c) ? 0 : r[c];
      a.rang = r.rang;
      a.scene = r.scene;
    }

    // l'ambiance de chaque scène : le feu s'éteint avant le reste
    const force = (s: Scene) => {
      if (s.id === choisie) return 1;
      const age = Math.max(0, derniere - s.ordre);
      return s.emotion === 'colere' ? vieDuFeu(age) : vie(age);
    };
    const vuesCles = new Set(vivantes.map((s) => s.cle));
    for (const [cle, f] of this.forces) if (!vuesCles.has(cle)) f.but = 0;
    for (const s of vivantes) {
      const f = this.forces.get(s.cle);
      if (f) Object.assign(f, { s, but: force(s) });
      else this.forces.set(s.cle, { s, vu: 0, but: force(s) });
    }

    this.aPeindre = true;

    this.enCours = vivantes.map((scene) => ({
      scene,
      maisons: this.maisonsDe(scene).filter((b) => roles.get(b)?.scene === scene.cle),
    }));
    for (const c of this.couches) c.poser(this.enCours, this);
    this.aRegrouper = true;
  }

  /** Un objet géant prend la place d'une maison, qui s'envole au-dessus de lui. */
  private placerGeants(
    vues: readonly Balade[],
    vivantes: readonly Scene[],
    roles: Map<number, Role>,
    derniere: number,
    choisie: string | null,
  ) {
    this.geants.length = 0;
    const prises = new Set<number>();
    for (const s of vivantes) {
      if (!s.envols) continue;
      const b = vues.find((x) => x.message.id === s.id)!;
      const objet = b.objets.find((o) => o.etape === s.etape)?.objet;
      if (!objet) continue;
      const v = s.id === choisie ? 1 : vie(Math.max(0, derniere - s.ordre));
      if (objet === 'poisson-volant') {
        const z = altitude(s.x, s.y);
        this.geants.push({ objet, x: s.x, y: s.y, z, vers: [1, 0], cle: s.cle });
        continue;
      }
      const place = this.placeLibre(s, prises);
      if (!place) continue;
      const { cx, cy } = this.bati;
      const [x, y] = [cx[place.centre]!, cy[place.centre]!];
      for (const m of place.maisons) {
        prises.add(m);
        const l = Math.hypot(cx[m]! - x, cy[m]! - y);
        const a = l > 2 ? Math.atan2(cy[m]! - y, cx[m]! - x) : m;
        this.ecarts.set(m, [Math.cos(a) * 11, Math.sin(a) * 11]);
        // une maison qui s'envole ne brûle ni ne saute plus, mais elle garde ses fleurs et sa suie
        const avant = roles.get(m);
        roles.set(m, {
          peur: 0,
          fonte: 0,
          saut: 0,
          onde: 0,
          feu: 0,
          suie: avant?.suie ?? 0,
          fleurs: avant?.fleurs ?? 0,
          envol: 2 * v,
          rang: 0,
          scene: avant?.scene ?? s.cle,
        });
      }
      this.geants.push({
        objet,
        x,
        y,
        z: this.bati.sol[place.centre]!,
        vers: this.direction(place.centre),
        cle: s.cle,
      });
    }
  }

  /** Là où un géant tient près de l'étape en délogeant le moins de maisons possible. */
  private placeLibre(s: Scene, prises: ReadonlySet<number>) {
    const { cx, cy, aire, exclu } = this.bati;
    let mieux: { centre: number; maisons: number[] } | null = null;
    let note = Infinity;
    for (const c of this.voirie.maisonsAutour(s.x, s.y, 75)) {
      const maisons = this.voirie
        .maisonsAutour(cx[c]!, cy[c]!, 60)
        .filter(
          (m) => Math.hypot(cx[m]! - cx[c]!, cy[m]! - cy[c]!) < PLACE + 0.42 * Math.sqrt(aire[m]!),
        );
      if (maisons.some((m) => exclu[m] || this.recueillis.has(m) || prises.has(m))) continue;
      const total = maisons.reduce((t, m) => t + aire[m]!, 0);
      if (total > 1300) continue;
      const n = total / 7 + Math.hypot(cx[c]! - s.x, cy[c]! - s.y);
      if (n < note) [note, mieux] = [n, { centre: c, maisons }];
    }
    return mieux;
  }

  /** Force d'une scène à cet instant (0 à 1) : pour les couches qui ne sont pas sur une maison. */
  force(cle: string): number {
    return this.forces.get(cle)?.vu ?? 0;
  }

  animer(dt: number, vite: boolean) {
    this.temps += dt;
    let [change, fini, deforme] = [false, false, false];
    for (const c of this.couches) if (c.animer?.(dt)) deforme = true;
    for (const [b, a] of this.acteurs) {
      let [bouge, calme] = [false, true];
      for (const c of CHAMPS) {
        const ecart = a.but[c] - a.vu[c];
        if (ecart) {
          bouge = true;
          a.vu[c] =
            vite || Math.abs(ecart) < 0.004
              ? a.but[c]
              : a.vu[c] + ecart * (1 - Math.exp(-dt / LENTEUR[c]));
          if (DEFORME.includes(c)) {
            if (a.vu[c] === a.but[c]) fini = true;
            else deforme = true;
          }
        }
        if (a.vu[c] || a.but[c]) calme = false;
      }
      if (bouge || this.aRegrouper) {
        change = true;
        this.ecrire(b, a);
      }
      // revenue au repos : la ville la reprend
      if (calme) {
        if (!a.dessin) this.acteurs.delete(b);
        else if (!a.voisine) this.aRegrouper = true;
      }
    }
    if (this.aRegrouper) {
      this.aRegrouper = false;
      this.regrouper();
      change = fini = true;
    }
    if (change) JEU_A.t.needsUpdate = JEU_B.t.needsUpdate = JEU_C.t.needsUpdate = true;
    // pendant que les maisons changent de forme, leur ombre suit une fois par seconde
    if (fini || (deforme && this.temps - this.derniereOmbre > 1)) {
      this.derniereOmbre = this.temps;
      this.ombreChangee();
    }

    for (const [cle, f] of this.forces) {
      const ecart = f.but - f.vu;
      if (ecart) {
        this.aPeindre = true;
        f.vu = vite || Math.abs(ecart) < 0.004 ? f.but : f.vu + ecart * (1 - Math.exp(-dt / 1.8));
      } else if (!f.vu) this.forces.delete(cle);
    }
    // dix fois par seconde suffisent : ces nappes sont lentes et floues
    if (this.aPeindre && (vite || this.temps - this.dernierePeinture > 0.1)) {
      this.aPeindre = false;
      this.dernierePeinture = this.temps;
      this.peindre();
    }
  }

  private ecrire(b: number, a: Acteur) {
    const i = 4 * (b + 1);
    const { vu } = a;
    const [dx, dy] = vu.onde ? this.direction(b) : (this.ecarts.get(b) ?? [0, 0]);
    // chacune à sa hauteur ; au-delà de 1, la maison passe au-dessus d'un objet géant
    const haut = 19 + 14 * ((b * 0.618034) % 1);
    const envol = Math.min(1, vu.envol) * haut + Math.max(0, vu.envol - 1) * (24 + haut);
    JEU_A.valeurs.set([a.dessin, vu.suie, vu.feu, vu.fleurs], i);
    JEU_B.valeurs.set([vu.peur, vu.fonte, vu.saut, vu.onde], i);
    JEU_C.valeurs.set([a.rang, envol, dx, dy], i);
  }

  /** Qui dessine quoi : une forme par scène, pour les maisons qui se déforment et leurs voisines. */
  private regrouper() {
    const groupes = new Map<string, Map<number, Detail>>();
    const deforme = (a: Acteur) => DEFORME.some((c) => a.vu[c] || a.but[c]);
    for (const [b, a] of this.acteurs) {
      if (!deforme(a)) continue;
      const fort = (c: Champ) => a.vu[c] || a.but[c];
      const rangs = fort('onde') ? 10 : fort('fonte') ? 7 : fort('peur') ? 5 : 2;
      const g = groupes.get(a.scene) ?? new Map<number, Detail>();
      g.set(b, { b, rangs, motte: !!fort('envol') });
      groupes.set(a.scene, g);
    }
    // les voisines gardent leur forme, mais leur mur mitoyen doit exister : on les redessine aussi
    const dites = new Set([...groupes.values()].flatMap((g) => [...g.keys()]));
    for (const g of groupes.values())
      for (const b of [...g.keys()])
        for (const v of this.bati.voisins(b))
          if (!dites.has(v) && !this.bati.exclu[v] && !this.recueillis.has(v)) {
            dites.add(v);
            g.set(v, { b: v, rangs: 1, motte: false });
          }

    for (const [cle, d] of this.dessins)
      if (!groupes.has(cle)) {
        this.oublier(d);
        this.dessins.delete(cle);
      }
    const pris = new Set([...this.dessins.values()].map((d) => d.n));
    const tient = new Map<number, number>();
    for (const [cle, g] of groupes) {
      const liste = [...g.values()].sort((a, b) => a.b - b.b);
      const signe = liste.map((d) => `${d.b}.${d.rangs}${d.motte ? 'm' : ''}`).join();
      let d = this.dessins.get(cle);
      if (!d || d.signe !== signe) {
        const geo = this.bati.detailler(liste);
        if (d) {
          d.vue.geometry.dispose();
          d.vue.geometry = d.ombre.geometry = geo;
          d.signe = signe;
        } else {
          let n = 1;
          while (pris.has(n)) n++;
          pris.add(n);
          d = { n, signe, ...this.formes(n, geo) };
          this.dessins.set(cle, d);
        }
        // la maison peut s'étirer, sauter ou flotter : la sphère qui l'entoure doit en tenir compte
        geo.boundingSphere!.radius += 45;
      }
      for (const b of g.keys()) tient.set(b, d.n);
    }
    // une voisine au repos n'a pas de rôle : elle en reçoit un, vide, le temps de la scène
    for (const b of tient.keys()) if (!this.acteurs.has(b)) this.acteurs.set(b, repos());
    for (const [b, a] of this.acteurs) {
      a.dessin = tient.get(b) ?? 0;
      a.voisine = a.dessin > 0 && !deforme(a);
      this.ecrire(b, a);
    }
  }

  private formes(n: number, geo: THREE.BufferGeometry) {
    const forme = (mat: THREE.ShaderMaterial) => {
      const m = new THREE.Mesh(geo, mat);
      // un seul matériau pour toutes les scènes : seul le numéro change
      m.onBeforeRender = () => {
        mat.uniforms.uScene!.value = n;
        mat.uniformsNeedUpdate = true;
      };
      return m;
    };
    const vue = forme(this.bati.matJeu);
    const ombre = forme(this.bati.ombreJeu);
    ombre.frustumCulled = false;
    this.groupe.add(vue);
    this.ombres.add(ombre);
    return { vue, ombre };
  }

  private oublier(d: { vue: THREE.Mesh; ombre: THREE.Mesh }) {
    d.vue.geometry.dispose();
    this.groupe.remove(d.vue);
    this.ombres.remove(d.ombre);
  }

  /** La carte des ambiances : chaque scène y laisse une tache douce. */
  private peindre() {
    ambiance.fill(0);
    const k = AMBIANCE / (2 * B);
    for (const { s, vu } of this.forces.values()) {
      const canal = { tristesse: 0, peur: 1, colere: 2, degout: 3 }[s.emotion as string];
      if (canal === undefined || vu < 0.004) continue;
      // la pluie et le brouillard débordent de la scène ; même pour une maison, on doit les voir
      const r = [
        Math.max(1.35 * s.r + 12, 44),
        Math.max(1.25 * s.r + 10, 40),
        Math.max(1.1 * s.r + 14, 34),
        Math.max(1.05 * s.r + 6, 24),
      ][canal]!;
      const [x0, x1] = [Math.min(s.ax, s.bx) - r, Math.max(s.ax, s.bx) + r];
      const [y0, y1] = [Math.min(s.ay, s.by) - r, Math.max(s.ay, s.by) + r];
      const borne = (v: number) => Math.min(AMBIANCE - 1, Math.max(0, Math.floor((v + B) * k)));
      for (let j = borne(y0); j <= borne(y1); j++)
        for (let i = borne(x0); i <= borne(x1); i++) {
          const d = ecartScene(s, (i + 0.5) / k - B, (j + 0.5) / k - B) / r;
          const f = 1 - THREE.MathUtils.smoothstep(d, 0.45, 1);
          const c = 4 * (j * AMBIANCE + i) + canal;
          ambiance[c] = Math.max(ambiance[c]!, 255 * vu * f);
        }
    }
    envoyerAmbiance();
  }
}
