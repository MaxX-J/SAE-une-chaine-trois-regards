// Appels à l'API de l'application (src/application/api.ts).

export type Raison =
  'lien' | 'coordonnee' | 'mot' | 'aide' | 'longueur' | 'limite' | 'indisponible';

export type ResultatEnvoi =
  { ok: true; id: string; timestamp: number } | { ok: false; raison: Raison; texte?: string };

export async function envoyer(texte: string, confirmer = false): Promise<ResultatEnvoi> {
  try {
    const r = await fetch('/api/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(confirmer ? { texte, confirmer } : { texte }),
    });
    const corps = (await r.json()) as {
      id?: string;
      timestamp?: number;
      raison?: Raison;
      texte?: string;
    };
    if (r.status === 201 && corps.id && corps.timestamp)
      return { ok: true, id: corps.id, timestamp: corps.timestamp };
    return { ok: false, raison: corps.raison ?? 'indisponible', texte: corps.texte };
  } catch {
    return { ok: false, raison: 'indisponible' };
  }
}

export type Etat = 'en_attente' | 'dans_un_bloc' | 'confirme' | 'inconnu';

export async function lireEtat(id: string): Promise<Etat | null> {
  try {
    const r = await fetch(`/api/messages/${id}`);
    const corps = (await r.json()) as { etat?: Etat };
    return corps.etat ?? null;
  } catch {
    return null;
  }
}
