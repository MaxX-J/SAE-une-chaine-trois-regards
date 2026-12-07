// Base SQLite du nœud (dossier, partie 4). Une base par chaîne : le fichier vient de DB_PATH.
// Chaque écriture liée est une transaction : une coupure ne laisse jamais une chaîne à moitié écrite.
import Database from 'better-sqlite3';
import { compareMessages } from '../commun/empreinte.js';
import type { Bloc, Message } from '../commun/types.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS blocks (
  block_index   INTEGER PRIMARY KEY,
  hash          TEXT NOT NULL UNIQUE,
  previous_hash TEXT NOT NULL,
  timestamp     INTEGER NOT NULL,
  producer      TEXT NOT NULL,
  messages_hash TEXT NOT NULL,
  signature     TEXT NOT NULL
);
-- Un message est en file quand block_index est NULL.
CREATE TABLE IF NOT EXISTS messages (
  id          TEXT PRIMARY KEY,
  node        TEXT NOT NULL,
  timestamp   INTEGER NOT NULL,
  content     TEXT NOT NULL,
  signature   TEXT NOT NULL,
  block_index INTEGER,
  position    INTEGER,
  received_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS messages_bloc ON messages (block_index, position);
CREATE INDEX IF NOT EXISTS messages_file ON messages (block_index, timestamp, id);
-- Créneaux signés, écrits AVANT la signature (spec 4.2.3).
CREATE TABLE IF NOT EXISTS slot_log (
  slot      INTEGER PRIMARY KEY,
  signed_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS node_state (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
-- Résultats de l'IA, hors chaîne (spec 9). Clé : l'id du message.
CREATE TABLE IF NOT EXISTS ai_results (
  message_id      TEXT PRIMARY KEY,
  block_index     INTEGER,
  model_requested TEXT NOT NULL,
  model_used      TEXT,
  prompt_version  TEXT NOT NULL,
  ai_values       TEXT,
  raw_response    TEXT,
  status          TEXT NOT NULL CHECK (status IN ('ok', 'timeout', 'invalid_format', 'refused')),
  processed_at    INTEGER NOT NULL
);
-- Masqués dans l'œuvre seulement : ils restent dans la chaîne (spec 8.1).
CREATE TABLE IF NOT EXISTS hidden_messages (
  message_id TEXT PRIMARY KEY,
  reason     TEXT NOT NULL,
  hidden_at  INTEGER NOT NULL
);
-- Erreurs, doubles signatures, écarts d'horloge (spec 3.4, 8.3).
CREATE TABLE IF NOT EXISTS events_log (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  at     INTEGER NOT NULL,
  kind   TEXT NOT NULL,
  source TEXT,
  detail TEXT NOT NULL
);
`;

interface LigneBloc {
  block_index: number;
  hash: string;
  previous_hash: string;
  timestamp: number;
  producer: string;
  messages_hash: string;
  signature: string;
}

interface LigneMessage {
  id: string;
  node: string;
  timestamp: number;
  content: string;
  signature: string;
}

const versMessage = (l: LigneMessage): Message => ({
  version: 1,
  id: l.id,
  node: l.node,
  timestamp: l.timestamp,
  content: l.content,
  signature: l.signature,
});

export class Stockage {
  readonly db: Database.Database;

  constructor(chemin: string, blocZero: Bloc) {
    this.db = new Database(chemin);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = FULL');
    this.db.exec(SCHEMA);
    const zero = this.bloc(0);
    if (!zero) {
      this.insererBloc(blocZero, 0);
    } else if (zero.hash !== blocZero.hash) {
      throw new Error(`La base ${chemin} contient une autre chaîne (bloc zéro ${zero.hash})`);
    }
  }

  fermer(): void {
    this.db.close();
  }

  // ---- Chaîne ----

  hauteur(): number {
    return (this.db.prepare('SELECT MAX(block_index) AS h FROM blocks').get() as { h: number }).h;
  }

  tete(): Bloc {
    return this.bloc(this.hauteur())!;
  }

  bloc(index: number): Bloc | undefined {
    const l = this.db.prepare('SELECT * FROM blocks WHERE block_index = ?').get(index) as
      LigneBloc | undefined;
    if (!l) return undefined;
    const msgs = this.db
      .prepare('SELECT * FROM messages WHERE block_index = ? ORDER BY position')
      .all(index) as LigneMessage[];
    return {
      version: 1,
      index: l.block_index,
      timestamp: l.timestamp,
      previous_hash: l.previous_hash,
      producer: l.producer,
      messages: msgs.map(versMessage),
      messages_hash: l.messages_hash,
      hash: l.hash,
      signature: l.signature,
    };
  }

  blocs(depuis: number, limite: number): Bloc[] {
    const res: Bloc[] = [];
    const fin = Math.min(this.hauteur(), depuis + limite - 1);
    for (let i = depuis; i <= fin; i++) res.push(this.bloc(i)!);
    return res;
  }

  /** Toute la chaîne, du bloc zéro à la tête. */
  chaine(): Bloc[] {
    return this.blocs(0, this.hauteur() + 1);
  }

  /** Ajoute un bloc déjà validé au bout de la chaîne ; ses messages sortent de la file. */
  ajouterBloc(b: Bloc, maintenant: number): void {
    this.db.transaction(() => this.insererBloc(b, maintenant))();
  }

  private insererBloc(b: Bloc, maintenant: number): void {
    this.db
      .prepare(
        `INSERT INTO blocks (block_index, hash, previous_hash, timestamp, producer, messages_hash, signature)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(b.index, b.hash, b.previous_hash, b.timestamp, b.producer, b.messages_hash, b.signature);
    const upsert = this.db.prepare(
      `INSERT INTO messages (id, node, timestamp, content, signature, block_index, position, received_at)
       VALUES (@id, @node, @timestamp, @content, @signature, @block_index, @position, @received_at)
       ON CONFLICT (id) DO UPDATE SET block_index = excluded.block_index, position = excluded.position`,
    );
    b.messages.forEach((m, position) =>
      upsert.run({ ...m, block_index: b.index, position, received_at: maintenant }),
    );
  }

  /**
   * Remplace la chaîne en une fois par une chaîne déjà validée et strictement meilleure (spec 5.2, 7.5).
   * Les messages des blocs abandonnés qui ne sont pas dans la nouvelle retournent dans la file.
   * Renvoie l'index du premier bloc qui diffère.
   */
  remplacerChaine(nouvelle: readonly Bloc[], maintenant: number): number {
    return this.db.transaction(() => {
      let commun = 0;
      const h = this.hauteur();
      while (
        commun + 1 <= h &&
        commun + 1 < nouvelle.length &&
        this.hashA(commun + 1) === nouvelle[commun + 1]!.hash
      ) {
        commun++;
      }
      const debut = commun + 1;
      this.db
        .prepare('UPDATE messages SET block_index = NULL, position = NULL WHERE block_index >= ?')
        .run(debut);
      this.db.prepare('DELETE FROM blocks WHERE block_index >= ?').run(debut);
      for (let i = debut; i < nouvelle.length; i++) this.insererBloc(nouvelle[i]!, maintenant);
      return debut;
    })();
  }

  private hashA(index: number): string | undefined {
    return (
      this.db.prepare('SELECT hash FROM blocks WHERE block_index = ?').get(index) as
        { hash: string } | undefined
    )?.hash;
  }

  contientBloc(index: number, hash: string): boolean {
    return this.hashA(index) === hash;
  }

  // ---- Messages et file ----

  /** Dans la file ou dans la chaîne (spec 3.1.6). */
  messageConnu(id: string): boolean {
    return this.db.prepare('SELECT 1 FROM messages WHERE id = ?').get(id) !== undefined;
  }

  messageDansLaChaine(id: string): boolean {
    return (
      this.db.prepare('SELECT 1 FROM messages WHERE id = ? AND block_index IS NOT NULL').get(id) !==
      undefined
    );
  }

  /** Où est un message : `null` s'il est inconnu, sinon son bloc (ou null s'il attend dans la file). */
  positionMessage(id: string): { block_index: number | null; position: number | null } | null {
    return (
      (this.db.prepare('SELECT block_index, position FROM messages WHERE id = ?').get(id) as
        { block_index: number | null; position: number | null } | undefined) ?? null
    );
  }

  ajouterEnFile(m: Message, maintenant: number): void {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO messages (id, node, timestamp, content, signature, block_index, position, received_at)
         VALUES (@id, @node, @timestamp, @content, @signature, NULL, NULL, @received_at)`,
      )
      .run({ ...m, received_at: maintenant });
  }

  /** La file, la plus ancienne d'abord, triée comme dans un bloc (spec 2.2). */
  file(limite: number): Message[] {
    const lignes = this.db
      .prepare('SELECT * FROM messages WHERE block_index IS NULL ORDER BY timestamp, id LIMIT ?')
      .all(limite) as LigneMessage[];
    // SQLite trie le texte en binaire, comme la spec ; on retrie par sécurité.
    return lignes.map(versMessage).sort(compareMessages);
  }

  tailleFile(): number {
    return (
      this.db.prepare('SELECT COUNT(*) AS n FROM messages WHERE block_index IS NULL').get() as {
        n: number;
      }
    ).n;
  }

  // ---- État du nœud ----

  lireEtat(cle: string): string | undefined {
    return (
      this.db.prepare('SELECT value FROM node_state WHERE key = ?').get(cle) as
        { value: string } | undefined
    )?.value;
  }

  ecrireEtat(cle: string, valeur: string): void {
    this.db
      .prepare(
        'INSERT INTO node_state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
      )
      .run(cle, valeur);
  }

  /** Dernier timestamp donné à un de nos messages, ou -1 (spec 2.1). */
  dernierHorodatage(): number {
    return Number(this.lireEtat('dernier_horodatage') ?? -1);
  }

  /**
   * Horodatage d'un nouveau message : strictement croissant, y compris après un redémarrage
   * (spec 2.1). Écrit sur disque avant d'être utilisé.
   */
  prochainHorodatage(maintenant: number): number {
    return this.db.transaction(() => {
      const dernier = Number(this.lireEtat('dernier_horodatage') ?? -1);
      const t = Math.max(maintenant, dernier + 1);
      this.ecrireEtat('dernier_horodatage', String(t));
      return t;
    })();
  }

  /** Dernier créneau pour lequel on a signé un bloc, ou -1. */
  dernierCreneauSigne(): number {
    return (
      (this.db.prepare('SELECT MAX(slot) AS s FROM slot_log').get() as { s: number | null }).s ?? -1
    );
  }

  /** À appeler AVANT de signer (spec 4.2.3). Refuse un créneau déjà signé ou plus ancien. */
  reserverCreneau(slot: number, maintenant: number): boolean {
    return this.db.transaction(() => {
      if (slot <= this.dernierCreneauSigne()) return false;
      this.db.prepare('INSERT INTO slot_log (slot, signed_at) VALUES (?, ?)').run(slot, maintenant);
      return true;
    })();
  }

  journaliser(type: string, detail: string, maintenant: number, source?: string): void {
    this.db
      .prepare('INSERT INTO events_log (at, kind, source, detail) VALUES (?, ?, ?, ?)')
      .run(maintenant, type, source ?? null, detail);
  }
}
