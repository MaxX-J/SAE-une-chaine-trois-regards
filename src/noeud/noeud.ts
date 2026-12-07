// Le module chaîne (dossier, partie 2) : réception, création de messages, choix de chaîne, rattrapage.
// La production de blocs (N05) et le sondage de 10 s (N08) s'appuient sur cette classe.
import { EventEmitter } from 'node:events';
import type { KeyObject } from 'node:crypto';
import { problemeContenu } from '../commun/contenu.js';
import { idMessage } from '../commun/empreinte.js';
import { signer } from '../commun/signature.js';
import type { ConfigChaine } from '../commun/chaine-config.js';
import type { Bloc, CodeErreur, Horloge, Message } from '../commun/types.js';
import { isIP } from 'node:net';
import {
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
}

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

  /** Interroge les pairs en parallèle. Un pair d'un autre bloc zéro est ignoré et journalisé (6.2). */
  async statutsDesPairs(): Promise<{ pair: Pair; statut: StatutPair }[]> {
    const res = await Promise.all(
      this.pairs.map(async (pair) => ({ pair, statut: await this.client.statut(pair) })),
    );
    const joignables: { pair: Pair; statut: StatutPair }[] = [];
    for (const { pair, statut } of res) {
      if (!statut) continue;
      if (statut.genesis_hash !== this.config.blocZero.hash) {
        this.journal('pair_ignore', `genesis_hash different : ${statut.genesis_hash}`, pair.id);
        continue;
      }
      joignables.push({ pair, statut });
    }
    return joignables;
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
