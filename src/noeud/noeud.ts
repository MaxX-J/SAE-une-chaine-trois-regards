// Le module chaîne (dossier, partie 2) : réception, création de messages, choix de chaîne, rattrapage,
// production de blocs à notre créneau (N05) et sondage de 10 s avec écart d'horloge (N08).
import { EventEmitter } from 'node:events';
import type { KeyObject } from 'node:crypto';
import { problemeContenu } from '../commun/contenu.js';
import { idMessage } from '../commun/empreinte.js';
import { signer } from '../commun/signature.js';
import { creneau, producteurDu, type ConfigChaine } from '../commun/chaine-config.js';
import type { Bloc, CodeErreur, Horloge, Message } from '../commun/types.js';
import { isIP } from 'node:net';
import {
  construireBloc,
  debutCreneauSuivant,
  DEBUT_PRODUCTION,
  ECART_MAX,
  ecartHorloge,
  FIN_SIGNATURE,
  positionDansLeCreneau,
  prochaineTentative,
  type ResultatProduction,
} from './production.js';
import {
  DELAI_REQUETE,
  hotePair,
  normaliserAdresse,
  PAGE_BLOCS,
  resoudreDns,
  type ClientPairs,
  type Pair,
  type Resolveur,
  type StatutPair,
} from './pairs.js';
import type { Stockage } from './stockage.js';
import {
  dansLaFenetre,
  FENETRE_MESSAGE,
  MESSAGES_PAR_BLOC,
  schemaMessage,
  verifierBloc,
  verifierChaine,
  verifierMessage,
} from './validation.js';

export const FILE_MAX = 1000;
export const PENDING_MAX = 50;
const ESSAIS_DEMARRAGE = 10;
const PAUSE_DEMARRAGE = 3_000;
const LIENS_CASSES_MAX = 3;
const DUREE_TETE_IGNOREE = 5 * 60_000;
/** Confirmation d'un bloc (spec 5.3, I1) : 3 blocs au-dessus, ou 60 s sans changement. */
export const BLOCS_CONFIRMATION = 3;
export const DELAI_CONFIRMATION = 60_000;

/** Réponse d'une route : le code HTTP et le corps JSON. */
export interface Reponse {
  http: number;
  corps: Record<string, unknown>;
}

const accepte: Reponse = { http: 201, corps: { status: 'accepted' } };
const connu: Reponse = { http: 200, corps: { status: 'known' } };

const HTTP_DU_CODE: Partial<Record<CodeErreur, number>> = {
  MESSAGE_FORMAT: 400,
  BLOCK_FORMAT: 400,
  BAD_QUERY: 400,
  NOT_FOUND: 404,
  BAD_LINK: 409,
  TOO_LARGE: 413,
  RATE_LIMIT: 429,
  INTERNAL: 500,
  SYNCING: 503,
};

export const erreur = (code: CodeErreur, detail: string): Reponse => ({
  http: HTTP_DU_CODE[code] ?? 422,
  corps: { error: code, detail },
});

/** Règle 5.1 : la plus haute, puis le plus petit hash de tête. « Strictement » = pas le même hash. */
export function estStrictementMeilleure(
  autre: { hauteur: number; tete: string },
  moi: { hauteur: number; tete: string },
): boolean {
  if (autre.tete === moi.tete) return false;
  if (autre.hauteur !== moi.hauteur) return autre.hauteur > moi.hauteur;
  return autre.tete < moi.tete;
}

export interface OptionsNoeud {
  id: string;
  clePrivee: KeyObject;
  config: ConfigChaine;
  stockage: Stockage;
  horloge: Horloge;
  pairs: Pair[];
  client: ClientPairs;
  /** Pause entre deux essais au démarrage ; réduite dans les tests. */
  pauseDemarrage?: number;
  /** Résolution des noms des pairs (DNS par défaut, remplacée dans les tests). */
  resoudre?: Resolveur;
}

/** Nom sous lequel on compte une adresse qui n'est pas celle d'un pair (v1.1, 6.1). */
export const INCONNU = 'inconnu';

export interface EvenementsNoeud {
  /** Un message entre dans la file (créé ici ou reçu). */
  message: [Message];
  /** Un bloc est ajouté au bout de la chaîne. */
  bloc: [Bloc];
  /** La chaîne a été remplacée à partir de cet index (fourche ou rattrapage). */
  chaine: [number];
  /** Résultat d'une tentative de production (4.2). */
  production: [ResultatProduction];
  /** L'horloge devient fausse (false) ou redevient bonne (true) (4.2, condition 8). */
  horloge: [boolean];
}

/** Toutes les 10 s : statut des pairs, rattrapage si besoin, puis leur file (6.4.3). */
export const PERIODE_SONDAGE = 10_000;
/** Pause entre deux tentatives dans la fenêtre de notre créneau (file vide, pair muet). */
const PAUSE_TENTATIVE = 1_000;

export class Noeud extends EventEmitter<EvenementsNoeud> {
  readonly id: string;
  readonly config: ConfigChaine;
  readonly stockage: Stockage;
  readonly horloge: Horloge;
  readonly pairs: Pair[];
  private readonly clePrivee: KeyObject;
  private readonly client: ClientPairs;
  private readonly pauseDemarrage: number;
  private syncing = false;
  private synchroEnCours: Promise<void> | null = null;
  private readonly tetesIgnorees = new Map<string, number>();
  private readonly resoudre: Resolveur;
  /** Table « adresse IP → identifiant » des pairs (v1.1, I3), tenue à jour au rattrapage et au sondage. */
  private readonly adresses = new Map<string, string>();
  /** Dernier écart d'horloge mesuré avec chaque pair, en ms (6.4.3). */
  private readonly ecarts = new Map<string, number>();
  /** Condition 8 de 4.2 : faux quand on est à plus de 2 s de tous les pairs qui répondent. */
  private horlogeBonne = true;
  private productionEnCours = false;
  private sondageEnCours = false;
  private minuteurProduction: NodeJS.Timeout | null = null;
  private minuteurSondage: NodeJS.Timeout | null = null;
  /** Heure d'entrée de chaque bloc dans notre chaîne (ceux du disque : l'heure du démarrage). */
  private readonly ajouts = new Map<string, number>();
  private readonly demarrage: number;
  /** Têtes annoncées par les pairs qui ont répondu au dernier sondage (condition 2 de 5.3). */
  private tetesDesPairs = new Map<string, string>();

  constructor(o: OptionsNoeud) {
    super();
    this.id = o.id;
    this.config = o.config;
    this.stockage = o.stockage;
    this.horloge = o.horloge;
    this.pairs = o.pairs;
    this.clePrivee = o.clePrivee;
    this.client = o.client;
    this.pauseDemarrage = o.pauseDemarrage ?? PAUSE_DEMARRAGE;
    this.resoudre = o.resoudre ?? resoudreDns;
    this.demarrage = this.horloge.maintenant();
    // Une adresse IP écrite dans PEERS est connue tout de suite, sans attendre la résolution.
    for (const p of this.pairs) {
      const hote = hotePair(p);
      if (isIP(hote)) this.adresses.set(hote, p.id);
    }
  }

  /**
   * Résout le nom de chaque pair et met à jour la table « adresse → identifiant » (v1.1, 6.1).
   * Un nom qui ne se résout pas garde ses anciennes adresses : une coupure du DNS n'efface rien.
   */
  async actualiserAdresses(): Promise<void> {
    await Promise.all(
      this.pairs.map(async (p) => {
        try {
          const ips = await this.resoudre(hotePair(p));
          for (const [ip, id] of this.adresses)
            if (id === p.id && !ips.includes(ip)) this.adresses.delete(ip);
          for (const ip of ips) this.adresses.set(ip, p.id);
        } catch {
          this.journal('nom_non_resolu', hotePair(p), p.id);
        }
      }),
    );
  }

  /**
   * Qui nous parle, d'après l'adresse IP source de la requête (v1.1, I3).
   * Une adresse inconnue est comptée à part, sous le nom `inconnu`.
   */
  expediteur(ip: string): string {
    return this.adresses.get(normaliserAdresse(ip)) ?? INCONNU;
  }

  get enSynchro(): boolean {
    return this.syncing;
  }

  private maintenant(): number {
    return this.horloge.maintenant();
  }

  private journal(type: string, detail: string, source?: string): void {
    this.stockage.journaliser(type, detail, this.maintenant(), source);
  }

  // ---------- GET /status ----------

  statut(): StatutPair {
    const tete = this.stockage.tete();
    return {
      version: 1,
      node: this.id,
      height: tete.index,
      tip_hash: tete.hash,
      genesis_hash: this.config.blocZero.hash,
      queue_size: this.stockage.tailleFile(),
      time: this.maintenant(),
      syncing: this.syncing,
    };
  }

  // ---------- POST /messages (venant d'un pair) ----------

  recevoirMessage(brut: unknown, source?: string): Reponse {
    const v = verifierMessage(brut, this.config); // 3.1, règles 1 à 5
    if (!v.ok) {
      this.journal('message_refuse', `${v.code} ${v.detail}`, source);
      return erreur(v.code, v.detail);
    }
    const m = brut as Message;
    if (this.stockage.messageConnu(m.id)) return connu; // 3.1.6, avant la fenêtre
    if (!dansLaFenetre(m, this.maintenant())) {
      this.journal('message_refuse', 'BAD_TIMESTAMP', source);
      return erreur('BAD_TIMESTAMP', 'horodatage a plus de 60 s');
    }
    if (this.stockage.tailleFile() >= FILE_MAX) return erreur('RATE_LIMIT', 'file pleine');
    this.stockage.ajouterEnFile(m, this.maintenant());
    this.emit('message', m);
    // Un message reçu d'un pair n'est pas retransmis (6.4.1).
    return accepte;
  }

  // ---------- POST /blocks ----------

  recevoirBloc(brut: unknown, source?: string): Reponse {
    const formatOk = verifierBloc(brut, { index: -2 } as Bloc, this.contexteReception());
    if (!formatOk.ok && formatOk.code === 'BLOCK_FORMAT') {
      this.journal('bloc_refuse', `${formatOk.code} ${formatOk.detail}`, source);
      return erreur(formatOk.code, formatOk.detail);
    }
    const b = brut as Bloc;
    if (this.stockage.contientBloc(b.index, b.hash)) return connu;

    const tete = this.stockage.tete();
    const v = verifierBloc(b, tete, this.contexteReception());
    if (!v.ok) {
      this.journal('bloc_refuse', `${v.code} ${v.detail}`, source);
      if (v.code === 'BAD_LINK') void this.synchroniser(); // 3.4 : interroger les pairs, sans attendre
      return erreur(v.code, v.detail);
    }
    this.stockage.ajouterBloc(b, this.maintenant());
    this.ajouts.set(b.hash, this.maintenant());
    this.emit('bloc', b);
    this.diffuserBloc(b, source);
    return accepte;
  }

  private contexteReception() {
    return {
      config: this.config,
      dejaDansLaChaine: (id: string) => this.stockage.messageDansLaChaine(id),
      mode: 'reception' as const,
      maintenant: this.maintenant(),
    };
  }

  // ---------- GET /messages/pending et GET /blocks ----------

  filePourPairs(): Message[] {
    return this.stockage.file(PENDING_MAX);
  }

  blocs(depuis: number, limite: number): Bloc[] {
    return this.stockage.blocs(depuis, limite);
  }

  // ---------- Création d'un message depuis notre application ----------

  /**
   * Met le texte en NFC, vérifie les limites, horodate, signe, met en file et envoie aux pairs (spec 2.1, 6.4.1).
   * Le filtre de la charte et la limite par visiteur sont faits avant, par l'API de l'application.
   */
  creerMessage(texte: string): { ok: true; message: Message } | { ok: false; raison: string } {
    // Le NFC ne s'applique qu'à un texte bien formé : un demi-codet isolé est refusé par problemeContenu.
    const content = texte.isWellFormed() ? texte.normalize('NFC') : texte;
    const pb = problemeContenu(content);
    if (pb) return { ok: false, raison: pb };
    if (this.stockage.tailleFile() >= FILE_MAX) return { ok: false, raison: 'file pleine' };
    // Condition 8 de 4.2 : horloge à plus de 2 s de tous les pairs, on ne signe plus de message.
    if (!this.horlogeBonne) return { ok: false, raison: 'horloge' };
    // 2.1 : horloge reculée de plus d'1 s sous le dernier timestamp émis, on ne signe pas et on attend.
    if (this.maintenant() < this.stockage.dernierHorodatage() - 1_000) {
      this.journal('horloge_reculee', `dernier timestamp ${this.stockage.dernierHorodatage()}`);
      return { ok: false, raison: 'horloge' };
    }
    const timestamp = this.stockage.prochainHorodatage(this.maintenant());
    const id = idMessage({ node: this.id, timestamp, content });
    const message: Message = {
      version: 1,
      id,
      node: this.id,
      timestamp,
      content,
      signature: signer(id, this.clePrivee),
    };
    this.stockage.ajouterEnFile(message, this.maintenant());
    this.emit('message', message);
    for (const p of this.pairs) void this.client.envoyerMessage(p, message);
    return { ok: true, message };
  }

  diffuserBloc(b: Bloc, sauf?: string): void {
    for (const p of this.pairs) if (p.id !== sauf) void this.client.envoyerBloc(p, b);
  }

  // ---------- Choix de chaîne et rattrapage (spec 5 et 7) ----------

  /**
   * Interroge les pairs en parallèle (délai de 3 s chacun). Un pair d'un autre bloc zéro est ignoré
   * et journalisé (6.2). Chaque réponse mesure aussi l'écart d'horloge avec ce pair (6.4.3).
   */
  async statutsDesPairs(): Promise<{ pair: Pair; statut: StatutPair }[]> {
    const res = await Promise.all(
      this.pairs.map(async (pair) => {
        const envoi = this.maintenant();
        const statut = await this.client.statut(pair);
        return { pair, statut, envoi, reception: this.maintenant() };
      }),
    );
    const joignables: { pair: Pair; statut: StatutPair }[] = [];
    for (const { pair, statut, envoi, reception } of res) {
      if (!statut) continue;
      if (statut.genesis_hash !== this.config.blocZero.hash) {
        this.journal('pair_ignore', `genesis_hash different : ${statut.genesis_hash}`, pair.id);
        continue;
      }
      if (typeof statut.time === 'number') {
        this.ecarts.set(pair.id, ecartHorloge(statut.time, envoi, reception));
      }
      joignables.push({ pair, statut });
    }
    this.jugerHorloge(joignables.map(({ pair }) => pair.id));
    this.tetesDesPairs = new Map(joignables.map(({ pair, statut }) => [pair.id, statut.tip_hash]));
    return joignables;
  }

  /**
   * Condition 8 de 4.2 : notre horloge est fausse si elle est à plus de 2 s de TOUS les pairs qui
   * viennent de répondre. Elle redevient bonne dès qu'un pair est à 2 s au plus.
   * Si personne ne répond, on ne change rien : l'isolement est déjà traité par la condition 4.
   */
  private jugerHorloge(repondants: string[]): void {
    if (repondants.length === 0) return;
    const bonne = repondants.some((id) => Math.abs(this.ecarts.get(id) ?? Infinity) <= ECART_MAX);
    if (bonne === this.horlogeBonne) return;
    this.horlogeBonne = bonne;
    const detail = repondants.map((id) => `${id} ${Math.round(this.ecarts.get(id) ?? NaN)} ms`);
    this.journal(bonne ? 'horloge_bonne' : 'horloge_fausse', detail.join(', '));
    this.emit('horloge', bonne);
  }

  /**
   * Un bloc est confirmé (spec 5.3, I1) avec au moins 3 blocs au-dessus de lui, ou s'il est dans
   * notre chaîne depuis 60 s et que tous les pairs joignables au dernier sondage annoncent notre tête.
   * Sans la seconde condition, le dernier message écrit ne serait jamais confirmé (pas de bloc vide).
   */
  estConfirme(index: number): boolean {
    const hauteur = this.stockage.hauteur();
    const bloc = this.stockage.bloc(index);
    if (!bloc || index < 1) return false;
    if (hauteur - index >= BLOCS_CONFIRMATION) return true;
    const depuis = this.ajouts.get(bloc.hash) ?? this.demarrage;
    const tete = this.stockage.tete().hash;
    const tetes = [...this.tetesDesPairs.values()];
    return (
      this.maintenant() - depuis >= DELAI_CONFIRMATION &&
      tetes.length > 0 &&
      tetes.every((t) => t === tete)
    );
  }

  /** Pour l'application : l'état de l'horloge et le dernier écart mesuré avec chaque pair. */
  etatHorloge(): { bonne: boolean; ecarts: Record<string, number> } {
    return {
      bonne: this.horlogeBonne,
      ecarts: Object.fromEntries([...this.ecarts].map(([id, e]) => [id, Math.round(e)])),
    };
  }

  // ---------- Production d'un bloc à notre créneau (spec 4.2, N05) ----------

  /** Conditions de 4.2 vérifiables sans réseau. Renvoie la première qui manque, ou null. */
  private conditionLocaleManquante(maintenant: number): ResultatProduction | null {
    const c = creneau(maintenant);
    if (producteurDu(maintenant) !== this.id) return 'pas_mon_creneau'; // 1
    const position = positionDansLeCreneau(maintenant);
    if (position < DEBUT_PRODUCTION) return 'trop_tot';
    if (position >= FIN_SIGNATURE) return 'trop_tard';
    if (this.syncing) return 'syncing'; // 4
    if (this.stockage.tailleFile() === 0) return 'file_vide'; // 2
    if (c <= this.stockage.dernierCreneauSigne()) return 'deja_signe'; // 3
    const tete = this.stockage.tete();
    if (tete.producer === this.id) return 'dernier_bloc_a_moi'; // 5
    if (c <= creneau(tete.timestamp)) return 'tete_plus_recente'; // 7
    if (!this.horlogeBonne) return 'horloge'; // 8
    return null;
  }

  /**
   * Une tentative de production. Toutes les conditions de 4.2 sont revérifiées après l'appel
   * réseau, car un bloc a pu arriver ou le créneau finir pendant l'attente (condition 6).
   * Le créneau est enregistré sur disque AVANT la signature (condition 3) ; le bloc est validé
   * par nos propres règles 1 à 10 de 3.2 avant d'être ajouté (auto-vérification, B2).
   */
  async tenterProduction(): Promise<ResultatProduction> {
    if (this.productionEnCours) return 'en_cours';
    this.productionEnCours = true;
    try {
      const avant = this.conditionLocaleManquante(this.maintenant());
      if (avant) return avant;

      // Condition 4 : au moins un pair répond, aucun n'annonce une chaîne strictement meilleure.
      const statuts = await this.statutsDesPairs();
      if (statuts.length === 0) return 'isole';
      if (this.meilleursPairs(statuts).length > 0) {
        void this.synchroniser();
        return 'chaine_meilleure';
      }

      const maintenant = this.maintenant(); // condition 6 : timestamp = notre heure actuelle
      const apres = this.conditionLocaleManquante(maintenant);
      if (apres) return apres;
      if (!this.stockage.reserverCreneau(creneau(maintenant), maintenant)) return 'deja_signe';

      const tete = this.stockage.tete();
      const messages = this.stockage.file(MESSAGES_PAR_BLOC); // les plus anciens d'abord
      const bloc = construireBloc(tete, this.id, maintenant, messages, this.clePrivee);
      const v = verifierBloc(bloc, tete, this.contexteReception());
      if (!v.ok) {
        // On ne l'ajoute pas, on ne l'envoie pas, les messages restent en file.
        this.journal('bloc_auto_refuse', `${v.code} ${v.detail} (bloc ${bloc.index})`);
        return 'bloc_invalide';
      }
      this.stockage.ajouterBloc(bloc, maintenant);
      this.ajouts.set(bloc.hash, maintenant);
      this.journal('bloc_produit', `bloc ${bloc.index}, ${messages.length} messages, ${bloc.hash}`);
      this.emit('bloc', bloc);
      this.diffuserBloc(bloc);
      return 'produit';
    } finally {
      this.productionEnCours = false;
    }
  }

  // ---------- Sondage de 10 s (spec 6.4.3, N08) ----------

  /**
   * Un sondage : noms des pairs, statut et écart d'horloge, rattrapage si un pair est strictement
   * meilleur, puis lecture de leur file pour récupérer un message dont l'envoi a échoué (cas 25).
   */
  async sonder(): Promise<void> {
    if (this.sondageEnCours || this.syncing) return;
    this.sondageEnCours = true;
    try {
      await this.actualiserAdresses();
      const statuts = await this.statutsDesPairs();
      if (statuts.length === 0) return;
      if (this.meilleursPairs(statuts).length > 0) {
        await this.synchroniser(); // le rattrapage lit aussi les files à la fin (7.5)
        return;
      }
      await this.recupererFiles(statuts.map(({ pair }) => pair));
    } finally {
      this.sondageEnCours = false;
    }
  }

  // ---------- Les deux boucles ----------

  /** Lance le sondage toutes les 10 s et la production à chacun de nos créneaux. */
  demarrer(): void {
    this.arreter();
    this.minuteurSondage = setInterval(() => void this.sonder(), PERIODE_SONDAGE);
    this.planifierProduction();
  }

  arreter(): void {
    if (this.minuteurSondage) clearInterval(this.minuteurSondage);
    if (this.minuteurProduction) clearTimeout(this.minuteurProduction);
    this.minuteurSondage = null;
    this.minuteurProduction = null;
  }

  /**
   * Programme la prochaine tentative. Dans la fenêtre de notre créneau, une tentative sans bloc
   * (file vide, pair muet, rattrapage) est refaite 1 s plus tard, tant qu'il reste le temps d'un
   * appel de 3 s avant la 15e seconde. Sinon, on attend notre prochain créneau.
   */
  private planifierProduction(apres?: ResultatProduction): void {
    const maintenant = this.maintenant();
    let quand = prochaineTentative(maintenant, this.id);
    const reessayer =
      apres !== undefined &&
      !['produit', 'deja_signe', 'dernier_bloc_a_moi', 'tete_plus_recente'].includes(apres) &&
      producteurDu(maintenant) === this.id &&
      positionDansLeCreneau(maintenant) + PAUSE_TENTATIVE < FIN_SIGNATURE - DELAI_REQUETE;
    if (reessayer) quand = maintenant + PAUSE_TENTATIVE;
    else if (apres !== undefined && quand <= maintenant) {
      // La tentative de ce créneau est faite : on vise le suivant.
      quand = prochaineTentative(debutCreneauSuivant(maintenant), this.id);
    }
    this.minuteurProduction = setTimeout(
      () => {
        void this.tenterProduction()
          .then((r) => {
            this.emit('production', r);
            return r;
          })
          .catch((e: unknown) => {
            this.journal('panne_production', String(e));
            return 'bloc_invalide' as const;
          })
          .then((r) => this.planifierProduction(r));
      },
      Math.max(0, quand - maintenant),
    );
  }

  /** Pairs qui annoncent une chaîne strictement meilleure que la nôtre, la meilleure d'abord. */
  meilleursPairs(
    statuts: { pair: Pair; statut: StatutPair }[],
  ): { pair: Pair; statut: StatutPair }[] {
    const now = this.maintenant();
    const tete = this.stockage.tete();
    const moi = { hauteur: tete.index, tete: tete.hash };
    return statuts
      .filter(({ statut }) => (this.tetesIgnorees.get(statut.tip_hash) ?? 0) <= now)
      .filter(({ statut }) =>
        estStrictementMeilleure({ hauteur: statut.height, tete: statut.tip_hash }, moi),
      )
      .sort((a, b) =>
        estStrictementMeilleure(
          { hauteur: a.statut.height, tete: a.statut.tip_hash },
          { hauteur: b.statut.height, tete: b.statut.tip_hash },
        )
          ? -1
          : 1,
      );
  }

  /**
   * Lit la chaîne d'un pair par pages de 20, à part, sans toucher à la nôtre (7.3 et 7.4).
   * Un lien cassé entre deux pages : on recommence, 3 fois au plus. Renvoie null si le pair ne convient pas.
   */
  async lireChainePair(pair: Pair, hauteur: number): Promise<Bloc[] | null> {
    for (let essai = 0; essai < LIENS_CASSES_MAX; essai++) {
      const chaine: unknown[] = [this.config.blocZero];
      let lienCasse = false;
      while (chaine.length <= hauteur) {
        const page = await this.client.blocs(pair, chaine.length, PAGE_BLOCS);
        if (!page || page.length === 0) return null;
        const prec = chaine[chaine.length - 1] as Bloc;
        const premier = page[0] as Partial<Bloc>;
        if (premier.previous_hash !== prec.hash) {
          lienCasse = true;
          break;
        }
        chaine.push(...page);
      }
      if (lienCasse) continue;
      const v = verifierChaine(chaine, { config: this.config, maintenant: this.maintenant() });
      if (!v.ok) {
        if (v.code === 'BAD_LINK') continue;
        this.journal('chaine_refusee', `${v.code} ${v.detail}`, pair.id);
        return null;
      }
      return chaine as Bloc[];
    }
    this.journal('chaine_refusee', 'trois liens casses', pair.id);
    return null;
  }

  /**
   * Le rattrapage (section 7). Un seul à la fois : un second appel attend le premier.
   * `demarrage` : si aucun pair ne répond, 10 essais à 3 s d'intervalle avant de sortir.
   */
  synchroniser(demarrage = false): Promise<void> {
    if (!this.synchroEnCours) {
      this.synchroEnCours = this.rattraper(demarrage).finally(() => {
        this.syncing = false;
        this.synchroEnCours = null;
      });
    }
    return this.synchroEnCours;
  }

  private async rattraper(demarrage: boolean): Promise<void> {
    this.syncing = true;
    await this.actualiserAdresses();
    let statuts = await this.statutsDesPairs();
    for (let i = 1; demarrage && statuts.length === 0 && i < ESSAIS_DEMARRAGE; i++) {
      await new Promise((r) => setTimeout(r, this.pauseDemarrage));
      statuts = await this.statutsDesPairs();
    }
    if (statuts.length === 0) {
      this.journal('isole', 'aucun pair ne repond');
      return;
    }
    for (const { pair, statut } of this.meilleursPairs(statuts)) {
      const chaine = await this.lireChainePair(pair, statut.height);
      const tete = chaine?.[chaine.length - 1];
      const moi = this.stockage.tete();
      if (
        !chaine ||
        !tete ||
        !estStrictementMeilleure(
          { hauteur: tete.index, tete: tete.hash },
          { hauteur: moi.index, tete: moi.hash },
        )
      ) {
        this.tetesIgnorees.set(statut.tip_hash, this.maintenant() + DUREE_TETE_IGNOREE);
        continue;
      }
      const depuis = this.stockage.remplacerChaine(chaine, this.maintenant());
      for (const b of chaine.slice(depuis)) this.ajouts.set(b.hash, this.maintenant());
      this.journal(
        'chaine_adoptee',
        `hauteur ${tete.index}, tete ${tete.hash}, depuis ${depuis}`,
        pair.id,
      );
      this.emit('chaine', depuis);
      break;
    }
    await this.recupererFiles(statuts.map((s) => s.pair));
  }

  /**
   * Récupère la file des pairs (7.5, 6.4.3). Seule la borne future de 3.1.7 s'applique (v1.1, B1) :
   * un message daté de plus de 60 s dans le futur est sauté sans erreur, un message ancien est pris (cas 22).
   */
  async recupererFiles(pairs: Pair[] = this.pairs): Promise<void> {
    for (const pair of pairs) {
      const msgs = (await this.client.file(pair)) ?? [];
      for (const brut of msgs) {
        if (!verifierMessage(brut, this.config).ok) continue;
        const m = schemaMessage.parse(brut) as Message;
        if (m.timestamp >= this.maintenant() + FENETRE_MESSAGE) continue;
        if (this.stockage.messageConnu(m.id) || this.stockage.tailleFile() >= FILE_MAX) continue;
        this.stockage.ajouterEnFile(m, this.maintenant());
        this.emit('message', m);
      }
    }
  }
}
