// Worker IA (backlog I01, dossier partie 5, charte partie 3). Il tourne dans le processus du nœud,
// sans jamais le bloquer : il lit les messages de la chaîne qui n'ont pas de résultat, par lots de 10,
// et enregistre les valeurs hors chaîne (spec 9). Une panne d'IA ne touche ni l'écriture ni les blocs.
import type Database from 'better-sqlite3';
import { creerFiltre, type Filtre } from '../application/filtre.js';
import type { Horloge } from '../commun/types.js';
import { DepotIA, jourUTC, type MessageALire, type ResultatIA, type StatutIA } from './depot.js';
import type { ClientIA } from './openrouter.js';
import {
  lireReponse,
  messageUtilisateur,
  RAPPEL_FORMAT,
  SYSTEME_P5,
  VERSION_PROMPT,
} from './prompt.js';

/** Fixe, pour une lecture régulière ; le 3e appel d'un lot va au secours (charte, partie 3). */
export const MODELE = 'nvidia/nemotron-3.5-super-vl:free';
export const MODELE_SECOURS = 'openrouter/free';
export const TAILLE_LOT = 10;
/** Un lot part dès que 10 messages attendent, ou 2 min après l'arrivée du plus ancien. */
export const ATTENTE_LOT = 120_000;
/** Un nouveau lot au plus par minute, pour que le quota ne parte pas en lots d'un message. */
export const ECART_LOTS = 60_000;
export const APPELS_PAR_LOT = 3;
/** Avant le 2e appel d'un lot, puis avant le 3e. */
export const PAUSES = [5_000, 15_000] as const;
/** Compte gratuit d'OpenRouter : 50 requêtes par jour. */
export const QUOTA_JOUR = 50;
/** Clé refusée, requête invalide : on n'insiste pas, on réessaie dans 10 min. */
export const PAUSE_ERREUR = 10 * 60_000;
export const PERIODE_WORKER = 5_000;
const TAILLE_BRUT = 4_000;

export type Tour = 'pause' | 'vide' | 'attente' | 'quota' | 'lot';
type Journal = (niveau: 'info' | 'warn' | 'error', texte: string, detail?: object) => void;

export interface OptionsWorker {
  db: Database.Database;
  client: ClientIA;
  horloge: Horloge;
  filtre?: Filtre;
  quotaJour?: number;
  /** Requêtes gardées chaque jour pour l'oral (dossier, partie 5). */
  reserve?: number;
  attendre?: (ms: number) => Promise<void>;
  journal?: Journal;
}

interface Groupe {
  messages: MessageALire[];
  /** La réponse précédente était hors format : le message système rappelle le format. */
  rappel: boolean;
  /** Moitié d'un lot refusé : elle n'a droit qu'à un essai après un nouveau refus. */
  moitie: boolean;
}

interface Echec {
  statut: Exclude<StatutIA, 'ok'>;
  modele: string;
  modeleUtilise: string | null;
  brut: string | null;
}

export class WorkerIA {
  readonly depot: DepotIA;
  private readonly client: ClientIA;
  private readonly horloge: Horloge;
  private readonly filtre: Filtre;
  private readonly quotaJour: number;
  private readonly reserve: number;
  private readonly attendre: (ms: number) => Promise<void>;
  private readonly journal: Journal;
  /** Quand chaque message du prochain lot a été vu en attente pour la première fois. */
  private vus = new Map<string, number>();
  private dernierLot = -Infinity;
  private pauseJusqua = 0;
  private quotaSignale = '';
  private minuteur: NodeJS.Timeout | undefined;
  private arrete = false;

  constructor(o: OptionsWorker) {
    this.depot = new DepotIA(o.db);
    this.client = o.client;
    this.horloge = o.horloge;
    this.filtre = o.filtre ?? creerFiltre();
    this.quotaJour = o.quotaJour ?? QUOTA_JOUR;
    this.reserve = o.reserve ?? 15;
    this.attendre = o.attendre ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.journal = o.journal ?? (() => {});
  }

  /** Toutes les 5 s. Une erreur est rattrapée et notée : le nœud continue (dossier, partie 2). */
  demarrer(periode = PERIODE_WORKER): void {
    this.arrete = false;
    const boucle = async () => {
      try {
        await this.tour();
      } catch (e) {
        this.journal('error', 'worker IA : erreur rattrapée', { erreur: String(e) });
      }
      if (!this.arrete) this.minuteur = setTimeout(boucle, periode);
    };
    this.minuteur = setTimeout(boucle, 0);
  }

  arreter(): void {
    this.arrete = true;
    clearTimeout(this.minuteur);
  }

  etat() {
    const maintenant = this.horloge.maintenant();
    return {
      requetes_du_jour: this.depot.requetesDuJour(maintenant),
      quota_jour: this.quotaJour,
      reserve: this.reserve,
      en_attente: this.depot.nombreEnAttente(),
      pause_jusqua: this.pauseJusqua > maintenant ? this.pauseJusqua : null,
    };
  }

  private quotaRestant(maintenant: number): boolean {
    return this.depot.requetesDuJour(maintenant) < this.quotaJour - this.reserve;
  }

  /** Un tour : décide si un lot part, et le traite. */
  async tour(): Promise<Tour> {
    const maintenant = this.horloge.maintenant();
    if (this.pauseJusqua > maintenant) return 'pause';
    const lot = this.prochainLot(maintenant);
    if (lot.length === 0) return 'vide';
    const plusAncien = Math.min(...lot.map((m) => this.vus.get(m.id)!));
    if (lot.length < TAILLE_LOT && maintenant - plusAncien < ATTENTE_LOT) return 'attente';
    if (maintenant - this.dernierLot < ECART_LOTS) return 'attente';
    if (!this.quotaRestant(maintenant)) {
      // Les messages attendent le lendemain : leur balade reste « en attente » (charte, partie 3).
      if (this.quotaSignale !== jourUTC(maintenant)) {
        this.quotaSignale = jourUTC(maintenant);
        this.journal('warn', 'worker IA : réserve atteinte, les messages attendent demain', {
          requetes: this.depot.requetesDuJour(maintenant),
        });
      }
      return 'quota';
    }
    this.dernierLot = maintenant;
    await this.traiterLot(lot);
    return 'lot';
  }

  /**
   * Les 10 prochains messages à lire. Un message que notre filtre refuse (lien, coordonnée, mot de
   * la liste) est masqué chez nous et n'est jamais envoyé à l'IA (charte, partie 4).
   */
  private prochainLot(maintenant: number): MessageALire[] {
    for (;;) {
      const lot = this.depot.enAttente(TAILLE_LOT);
      let masques = 0;
      for (const m of lot) {
        const raison = this.filtre.verifier(m.content);
        if (raison === 'lien' || raison === 'coordonnee' || raison === 'mot') {
          this.depot.masquer(m.id, `filtre:${raison}`, maintenant);
          this.journal('info', 'message masqué par le filtre, non envoyé à l’IA', {
            id: m.id,
            raison,
          });
          masques++;
        }
      }
      if (masques > 0) continue;
      this.vus = new Map(lot.map((m) => [m.id, this.vus.get(m.id) ?? maintenant]));
      return lot;
    }
  }

  /**
   * Un lot a droit à 3 appels au plus, quelle que soit la cause des échecs (dossier, partie 5).
   * Le statut d'un message est celui de son dernier échec, ou `ok`.
   */
  private async traiterLot(lot: MessageALire[]): Promise<void> {
    const resultats: ResultatIA[] = [];
    const echecs = new Map<string, Echec>();
    const finis = new Set<string>();
    const file: Groupe[] = [{ messages: lot, rappel: false, moitie: false }];
    let appels = 0;
    let pause = 0;
    let abandon = false;

    const resultat = (
      m: MessageALire,
      statut: StatutIA,
      modele: string,
      modeleUtilise: string | null,
      brut: string | null,
      valeurs: object | null,
    ) => {
      finis.add(m.id);
      resultats.push({
        message_id: m.id,
        block_index: m.block_index,
        model_requested: modele,
        model_used: modeleUtilise,
        prompt_version: VERSION_PROMPT,
        ai_values: valeurs ? JSON.stringify(valeurs) : null,
        raw_response: brut,
        status: statut,
        processed_at: this.horloge.maintenant(),
      });
    };
    const echec = (g: Groupe, e: Echec) => g.messages.forEach((m) => echecs.set(m.id, e));

    while (file.length > 0 && appels < APPELS_PAR_LOT) {
      const g = file.shift()!;
      if (appels > 0) await this.attendre(Math.max(PAUSES[appels - 1]!, pause));
      pause = 0;
      const maintenant = this.horloge.maintenant();
      if (!this.quotaRestant(maintenant)) {
        abandon = true;
        break;
      }
      // Si les deux premiers appels échouent, le troisième va au modèle de secours.
      const modele = appels < 2 ? MODELE : MODELE_SECOURS;
      appels++;
      this.depot.compterRequete(maintenant);
      const rep = await this.client({
        modele,
        systeme: g.rappel ? `${SYSTEME_P5}\n\n${RAPPEL_FORMAT}` : SYSTEME_P5,
        utilisateur: messageUtilisateur(g.messages.map((m) => m.content)),
      });

      if (rep.type === 'texte') {
        const brut = rep.contenu.slice(0, TAILLE_BRUT);
        const lu = lireReponse(rep.contenu, g.messages.length);
        const aRedemander = lu ? lu.aRedemander.map((n) => g.messages[n - 1]!) : g.messages;
        g.messages.forEach((m, i) => {
          const v = lu?.valeurs.get(i + 1);
          if (v) resultat(m, 'ok', modele, rep.modele, brut, v);
        });
        if (aRedemander.length > 0) {
          const reste = { messages: aRedemander, rappel: true, moitie: g.moitie };
          echec(reste, { statut: 'invalid_format', modele, modeleUtilise: rep.modele, brut });
          file.push(reste);
        }
      } else if (rep.type === 'timeout') {
        echec(g, { statut: 'timeout', modele, modeleUtilise: null, brut: null });
        file.push(g);
      } else if (rep.type === 'limite') {
        const reprise = rep.reprise ?? maintenant + ECART_LOTS;
        if (reprise - maintenant > ECART_LOTS) {
          // Quota du jour épuisé chez OpenRouter : rien n'est noté, le lot repartira après la reprise.
          this.pauseJusqua = reprise;
          this.journal('warn', 'worker IA : limite d’OpenRouter, pause', { reprise });
          abandon = true;
          break;
        }
        echec(g, { statut: 'timeout', modele, modeleUtilise: null, brut: null });
        pause = reprise - maintenant;
        file.unshift(g);
      } else if (rep.type === 'refus') {
        if (g.messages.length > 1 && !g.moitie) {
          // Refus sur un lot : on le coupe en deux, chaque moitié est réessayée une fois.
          echec(g, { statut: 'refused', modele, modeleUtilise: null, brut: null });
          const k = Math.ceil(g.messages.length / 2);
          file.unshift(
            { messages: g.messages.slice(0, k), rappel: false, moitie: true },
            { messages: g.messages.slice(k), rappel: false, moitie: true },
          );
        } else {
          // Refus sur un message seul, ou sur une moitié déjà réessayée : plus d'appel.
          g.messages.forEach((m) => resultat(m, 'refused', modele, null, null, null));
        }
      } else {
        this.journal('error', 'worker IA : erreur de réglage, pause de 10 min', {
          detail: rep.detail,
        });
        this.pauseJusqua = maintenant + PAUSE_ERREUR;
        abandon = true;
        break;
      }
    }

    // Après un abandon (quota, réglage), les messages sans réponse attendent le prochain lot.
    if (!abandon) {
      for (const m of lot) {
        const e = echecs.get(m.id);
        if (!finis.has(m.id) && e) resultat(m, e.statut, e.modele, e.modeleUtilise, e.brut, null);
      }
    }
    this.depot.enregistrer(resultats);
    const compte = (s: StatutIA) => resultats.filter((r) => r.status === s).length;
    this.journal('info', 'worker IA : lot traité', {
      messages: lot.length,
      appels,
      ok: compte('ok'),
      echecs: resultats.length - compte('ok'),
      en_attente: lot.length - resultats.length,
    });
  }
}
