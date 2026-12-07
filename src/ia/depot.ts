// Ce que le worker IA lit et écrit dans la base du nœud (tables ai_results, hidden_messages, node_state).
// Les valeurs de l'IA restent hors chaîne (spec 9) ; la clé de rattachement est l'id du message.
import type Database from 'better-sqlite3';

export type StatutIA = 'ok' | 'timeout' | 'invalid_format' | 'refused';

export interface MessageALire {
  id: string;
  content: string;
  block_index: number;
}

export interface ResultatIA {
  message_id: string;
  block_index: number;
  model_requested: string;
  model_used: string | null;
  prompt_version: string;
  /** Les huit valeurs en JSON si `status` vaut `ok`, sinon null. */
  ai_values: string | null;
  raw_response: string | null;
  status: StatutIA;
  processed_at: number;
}

/** Jour du compteur, en UTC : la limite quotidienne d'OpenRouter repart à minuit UTC. */
export const jourUTC = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export class DepotIA {
  constructor(private readonly db: Database.Database) {}

  /**
   * Les messages de la chaîne sans résultat ni masquage, dans l'ordre de la chaîne : une fois les
   * chaînes d'accord, les trois binômes lisent les mêmes messages dans le même ordre (spec 9).
   */
  enAttente(limite: number): MessageALire[] {
    return this.db
      .prepare(
        `SELECT m.id, m.content, m.block_index FROM messages m
         WHERE m.block_index >= 1
           AND NOT EXISTS (SELECT 1 FROM ai_results r WHERE r.message_id = m.id)
           AND NOT EXISTS (SELECT 1 FROM hidden_messages h WHERE h.message_id = m.id)
         ORDER BY m.block_index, m.position LIMIT ?`,
      )
      .all(limite) as MessageALire[];
  }

  nombreEnAttente(): number {
    return (
      this.db
        .prepare(
          `SELECT COUNT(*) AS n FROM messages m
           WHERE m.block_index >= 1
             AND NOT EXISTS (SELECT 1 FROM ai_results r WHERE r.message_id = m.id)
             AND NOT EXISTS (SELECT 1 FROM hidden_messages h WHERE h.message_id = m.id)`,
        )
        .get() as { n: number }
    ).n;
  }

  /** Un résultat par message, une seule fois : un second passage ne remplace rien (spec 9). */
  enregistrer(resultats: readonly ResultatIA[]): void {
    const inserer = this.db.prepare(
      `INSERT OR IGNORE INTO ai_results (message_id, block_index, model_requested, model_used,
         prompt_version, ai_values, raw_response, status, processed_at)
       VALUES (@message_id, @block_index, @model_requested, @model_used, @prompt_version,
         @ai_values, @raw_response, @status, @processed_at)`,
    );
    this.db.transaction(() => resultats.forEach((r) => inserer.run(r)))();
  }

  resultat(id: string): ResultatIA | undefined {
    return this.db.prepare('SELECT * FROM ai_results WHERE message_id = ?').get(id) as
      ResultatIA | undefined;
  }

  /** Masqué chez nous, jamais envoyé à l'IA ; il reste dans la chaîne (charte, partie 4). */
  masquer(id: string, raison: string, maintenant: number): void {
    this.db
      .prepare(
        'INSERT OR IGNORE INTO hidden_messages (message_id, reason, hidden_at) VALUES (?, ?, ?)',
      )
      .run(id, raison, maintenant);
  }

  requetesDuJour(maintenant: number): number {
    const v = this.db
      .prepare('SELECT value FROM node_state WHERE key = ?')
      .get(`ia_requetes_${jourUTC(maintenant)}`) as { value: string } | undefined;
    return Number(v?.value ?? 0);
  }

  /** Compté avant l'appel : une requête partie compte, même sans réponse. */
  compterRequete(maintenant: number): number {
    const cle = `ia_requetes_${jourUTC(maintenant)}`;
    return this.db.transaction(() => {
      const n = this.requetesDuJour(maintenant) + 1;
      this.db
        .prepare(
          'INSERT INTO node_state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
        )
        .run(cle, String(n));
      return n;
    })();
  }
}
