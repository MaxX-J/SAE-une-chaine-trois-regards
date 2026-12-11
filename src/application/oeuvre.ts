// Ce que l'œuvre lit : les messages de la chaîne, dans l'ordre, avec les valeurs de l'IA.
// Un message masqué (à la main, ou par le filtre de la charte) garde sa place dans la liste, sans
// son texte : la balade suivante part toujours du même point (bible DA, partie 6).
import type Database from 'better-sqlite3';
import type { Valeurs } from '../ia/prompt.js';
import type { Filtre } from './filtre.js';

export type EtatMessage = 'lu' | 'attente' | 'echec' | 'masque';

export interface MessageOeuvre {
  id: string;
  bloc: number;
  noeud: string;
  confirme: boolean;
  etat: EtatMessage;
  valeurs: Valeurs | null;
  texte?: string;
}

interface Ligne {
  id: string;
  node: string;
  content: string;
  block_index: number;
  status: string | null;
  ai_values: string | null;
  masque: number;
}

export function lireOeuvre(
  db: Database.Database,
  filtre: Filtre,
  estConfirme: (bloc: number) => boolean,
): MessageOeuvre[] {
  const lignes = db
    .prepare(
      `SELECT m.id, m.node, m.content, m.block_index, r.status, r.ai_values,
              h.message_id IS NOT NULL AS masque
       FROM messages m
       LEFT JOIN ai_results r ON r.message_id = m.id
       LEFT JOIN hidden_messages h ON h.message_id = m.id
       WHERE m.block_index >= 1
       ORDER BY m.block_index, m.position`,
    )
    .all() as Ligne[];
  const confirmes = new Map<number, boolean>();
  return lignes.map((l) => {
    if (!confirmes.has(l.block_index)) confirmes.set(l.block_index, estConfirme(l.block_index));
    // le filtre passe aussi avant l'affichage : un message d'un autre nœud n'a pas été filtré chez nous
    const raison = filtre.verifier(l.content);
    const masque = l.masque === 1 || (raison !== null && raison !== 'aide');
    const lu = l.status === 'ok' && l.ai_values !== null;
    return {
      id: l.id,
      bloc: l.block_index,
      noeud: l.node,
      confirme: confirmes.get(l.block_index)!,
      etat: masque ? 'masque' : lu ? 'lu' : l.status === null ? 'attente' : 'echec',
      valeurs: lu ? (JSON.parse(l.ai_values!) as Valeurs) : null,
      ...(masque ? {} : { texte: l.content }),
    };
  });
}
