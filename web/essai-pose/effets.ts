// De la balade à la ville (bible DA, partie 6) : ce que les messages changent dans Béziers.
// - rue empruntée : elle prend la couleur du dernier passage et brille de plus en plus ;
// - quartier : jour, crépuscule ou nuit, émotion au sol et sur les toits ;
// - bâtiment où l'on s'arrête : des étages, une teinte chaude, des fenêtres allumées ;
// - arbres, passants et mobilier : saison, habits, nombre et allure (vie.ts) ;
// - message absurde : un objet incongru ; message masqué : un volet fermé ;
// - les maisons autour des étapes jouent l'émotion du message (scenes.ts, jeu.ts).
// Les règles sont dans balades.ts ; ici, on les applique, en douceur.
import type { Quartier } from '../essai-ville/quartiers';
import { quartierDe } from '../essai-ville/quartiers';
import {
  compte,
  etagesGagnes,
  etatDesQuartiers,
  type Balade,
  type EtatQuartier,
  type Rues,
} from './balades';
import type { LumiereRues } from './cartes';
import type { Jeu } from './jeu';
import { lin } from './donnees';
import { peindreQuartiers, type QuartierVu } from './jour';
import type { Objets } from './objets';
import { EMOTION } from './palette';
import type { Vie } from './vie';

export type Lumiere = 'messages' | 'jour' | 'crepuscule' | 'nuit';
const IMPOSEE = { jour: 0, crepuscule: 0.5, nuit: 1 };

/** Une balade qui se dessine en ce moment : où en est sa tête. */
interface EnRoute {
  /** Tronçons déjà éclairés. */
  troncons: number;
  /** Étapes déjà atteintes. */
  etapes: number;
}

export class Effets {
  etats: EtatQuartier[];
  /** Pour les essais seulement : impose la lumière de tous les quartiers. */
  lumiere: Lumiere = 'messages';
  /** Les quartiers tels qu'on les voit : ils rejoignent leur état en douceur. */
  readonly vus: QuartierVu[];
  private etages = new Map<number, { but: number; vu: number }>();
  private route = new Map<string, EnRoute>();
  private balades: readonly Balade[] = [];
  private peint = false;
  private choisie: string | null = null;

  constructor(
    private readonly quartiers: Quartier[],
    private readonly rues: Rues,
    private readonly lumiereRues: LumiereRues,
    private readonly objets: Objets,
    private readonly vie: Vie,
    private readonly jeu: Jeu,
    private readonly poserEtages: (b: number, etages: number, visite: number) => void,
    /** Appelé quand des bâtiments ont fini de grandir : l'ombre du soleil est à refaire. */
    private readonly ombreChangee: () => void,
  ) {
    this.etats = etatDesQuartiers([], quartiers.length, () => 0);
    this.vus = quartiers.map(({ x, y }) => ({
      x,
      y,
      nuit: 0,
      fenetres: 0,
      force: 0,
      toit: 0,
      couleur: lin(EMOTION.neutre),
      tension: 0,
    }));
  }

  quartier(b: Balade): number {
    const e = b.etapes[b.etapes.length - 1];
    return e ? quartierDe(this.quartiers, e.px, e.py) : 0;
  }

  /**
   * La liste des balades a changé. « depuis » : première balade recalculée ; « enRoute » : ids des
   * balades qui se dessinent, et qui n'ont encore rien changé.
   */
  changer(
    balades: readonly Balade[],
    depuis: number,
    enRoute: ReadonlySet<string>,
    repeindre: boolean,
  ) {
    this.balades = balades;
    for (const id of enRoute) this.route.set(id, { troncons: 0, etapes: 0 });
    if (repeindre) this.lumiereRues.vider();
    balades.forEach((b, i) => {
      const r = this.route.get(b.message.id);
      if (r) {
        if (repeindre) this.eclairer(b, 0, r.troncons);
      } else if (repeindre || i >= depuis) this.eclairer(b, 0, b.noeuds.length - 1);
    });
    this.recompter();
  }

  /** La tête d'une balade avance : part du chemin faite (0 à 1), étapes atteintes. */
  avancer(b: Balade, part: number, etapes: number) {
    const r = this.route.get(b.message.id);
    if (!r) return;
    const fin = part >= 1;
    const n = fin ? b.noeuds.length - 1 : Math.floor(part * (b.noeuds.length - 1));
    if (n > r.troncons) {
      this.eclairer(b, r.troncons, n);
      r.troncons = n;
    }
    const nouvelle = etapes > r.etapes;
    r.etapes = etapes;
    if (fin) this.route.delete(b.message.id);
    if (nouvelle || fin) this.recompter();
  }

  private eclairer(b: Balade, de: number, a: number) {
    if (!compte(b)) return;
    const { emotion, intensite } = b.valeurs;
    for (let i = de; i < a; i++)
      this.lumiereRues.passer(b.noeuds[i]!, b.noeuds[i + 1]!, EMOTION[emotion], intensite);
  }

  private recompter() {
    // une balade en route n'a d'effet que sur les étapes déjà atteintes
    const vues = this.balades.map((b) => {
      const r = this.route.get(b.message.id);
      if (!r) return b;
      return {
        ...b,
        etapes: b.etapes.slice(0, r.etapes),
        objets: b.objets.filter((o) => o.etape < r.etapes),
      };
    });
    this.etats = etatDesQuartiers(vues, this.quartiers.length, (x, y) =>
      quartierDe(this.quartiers, x, y),
    );
    const fin = vues.filter((b) => compte(b) && b.etapes.length).at(-1)?.ordre ?? 0;
    this.jeu.changer(vues, fin, this.choisie);
    // un objet en volume est dans la ville : son petit dessin n'a plus lieu d'être
    const geants = new Set(this.jeu.geants.map((g) => g.cle));
    this.objets.montrer(
      vues.map((b) => ({
        ...b,
        objets: b.objets.filter((o) => !geants.has(`${b.message.id}:${o.etape}`)),
      })),
    );
    this.vie.montrer(this.etats);
    const gagnes = etagesGagnes(vues);
    for (const [b, e] of this.etages) e.but = gagnes.get(b) ?? 0;
    for (const [b, but] of gagnes) if (!this.etages.has(b)) this.etages.set(b, { but, vu: 0 });
  }

  /** La balade que le visiteur regarde : la ville rejoue son émotion en entier. */
  regarder(id: string | null) {
    if (id === this.choisie) return;
    this.choisie = id;
    this.recompter();
  }

  nuitVoulue(i: number): number {
    return this.lumiere === 'messages' ? this.etats[i]!.nuit : IMPOSEE[this.lumiere];
  }

  /** Tout rejoint son état en quelques secondes ; « vite » : tout de suite. */
  animer(dt: number, vite: boolean) {
    const k = vite ? 1 : 1 - Math.exp(-dt * 0.9);
    let bouge = 0;
    const doux = (v: number, but: number) => {
      bouge = Math.max(bouge, Math.abs(but - v));
      return v + (but - v) * k;
    };
    this.vus.forEach((vu, i) => {
      const etat = this.etats[i]!;
      // force : moyenne des intensités ; un plancher pour que même un quartier calme se lise
      const force = etat.emotion ? 0.65 + 0.35 * etat.force : 0;
      const c = lin(EMOTION[etat.emotion ?? 'neutre']);
      vu.nuit = doux(vu.nuit, this.nuitVoulue(i));
      vu.fenetres = doux(vu.fenetres, Math.min(1, etat.messages / 20));
      vu.force = doux(vu.force, force);
      vu.tension = doux(vu.tension, etat.tension);
      // colère : le sol seulement, la tuile est déjà rouge
      vu.toit = doux(vu.toit, etat.emotion === 'colere' ? 0 : force);
      vu.couleur.set(doux(vu.couleur.x, c.x), doux(vu.couleur.y, c.y), doux(vu.couleur.z, c.z));
    });
    if (bouge > 0.004 || !this.peint) {
      peindreQuartiers(this.vus);
      this.peint = true;
    }

    this.jeu.animer(dt, vite);

    // un étage pousse en une seconde et demie environ
    let pousse = false;
    let fini = false;
    for (const [b, e] of this.etages) {
      if (e.vu === e.but) continue;
      const pas = vite ? Infinity : dt * 0.7;
      e.vu = e.vu < e.but ? Math.min(e.but, e.vu + pas) : Math.max(e.but, e.vu - pas);
      this.poserEtages(b, e.vu, Math.min(1, e.vu));
      if (e.vu === e.but) fini = true;
      else pousse = true;
      if (e.vu === 0 && e.but === 0) this.etages.delete(b);
    }
    if (fini && !pousse) this.ombreChangee();
  }
}
