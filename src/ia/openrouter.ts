// Un appel à OpenRouter (chat completions), réduit à ce que le worker doit savoir (dossier, partie 5).
// La clé reste dans .env : elle n'apparaît dans aucun journal.

export const URL_OPENROUTER = 'https://openrouter.ai/api/v1/chat/completions';
/**
 * Pas de réponse en 45 s : l'appel compte comme un timeout (dossier, partie 5). Sans réflexion, un lot
 * de 10 revient en 6 s environ (essai du 09/12) ; la marge couvre une offre gratuite plus lente.
 */
export const DELAI_IA = 45_000;

export interface AppelIA {
  modele: string;
  systeme: string;
  utilisateur: string;
}

export type ReponseIA =
  /** Une réponse, à contrôler ; `modele` est celui qui a vraiment répondu (spec 9). */
  | { type: 'texte'; contenu: string; modele: string | null }
  /** Pas de réponse à temps, erreur réseau ou erreur du serveur (5xx). */
  | { type: 'timeout'; detail: string }
  /** 429. `reprise` : heure (ms) à laquelle la limite se lève, si OpenRouter la donne. */
  | { type: 'limite'; reprise: number | null }
  /** Refus du fournisseur ou de la modération. */
  | { type: 'refus'; detail: string }
  /** Erreur de réglage (clé refusée, requête invalide…) : rien ne sert de réessayer. */
  | { type: 'erreur'; detail: string };

export type ClientIA = (appel: AppelIA) => Promise<ReponseIA>;

interface CorpsOpenRouter {
  model?: string;
  error?: { code?: number; message?: string };
  choices?: {
    finish_reason?: string | null;
    message?: { content?: string | null; refusal?: string | null };
  }[];
}

/** Heure de reprise d'un 429 : X-RateLimit-Reset (ms) d'OpenRouter, sinon Retry-After (s). */
function reprise(h: Headers, maintenant: number): number | null {
  const reset = Number(h.get('x-ratelimit-reset'));
  if (Number.isFinite(reset) && reset > 0) return reset;
  const apres = Number(h.get('retry-after'));
  if (Number.isFinite(apres) && apres > 0) return maintenant + apres * 1000;
  return null;
}

function selonCode(code: number, detail: string, h: Headers, maintenant: number): ReponseIA {
  if (code === 429) return { type: 'limite', reprise: reprise(h, maintenant) };
  if (code === 403) return { type: 'refus', detail };
  if (code === 408 || code >= 500) return { type: 'timeout', detail: `HTTP ${code}` };
  return { type: 'erreur', detail: `HTTP ${code} ${detail}`.trim() };
}

export function creerClientOpenRouter(o: {
  cle: string;
  url?: string;
  delai?: number;
  maintenant?: () => number;
}): ClientIA {
  const url = o.url ?? URL_OPENROUTER;
  const delai = o.delai ?? DELAI_IA;
  const maintenant = o.maintenant ?? Date.now;
  return async ({ modele, systeme, utilisateur }) => {
    let res: Response;
    let corps: CorpsOpenRouter;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${o.cle}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: modele,
          messages: [
            { role: 'system', content: systeme },
            { role: 'user', content: utilisateur },
          ],
          temperature: 0,
          // Nemotron réfléchit avant de répondre : un lot de 10 prenait 60 s (essai du 09/12).
          // Sans réflexion, 6 s, et des valeurs très proches. Un modèle qui ne réfléchit pas l'ignore.
          reasoning: { enabled: false },
        }),
        signal: AbortSignal.timeout(delai),
      });
      corps = (await res.json().catch(() => ({}))) as CorpsOpenRouter;
    } catch (e) {
      return { type: 'timeout', detail: (e as Error).name };
    }
    const message = corps.error?.message ?? '';
    if (!res.ok) return selonCode(res.status, message, res.headers, maintenant());
    // OpenRouter peut répondre 200 avec une erreur du fournisseur dans le corps.
    if (corps.error) return selonCode(corps.error.code ?? 502, message, res.headers, maintenant());
    const choix = corps.choices?.[0];
    if (choix?.finish_reason === 'content_filter' || choix?.message?.refusal) {
      return { type: 'refus', detail: choix.message?.refusal ?? 'content_filter' };
    }
    return { type: 'texte', contenu: choix?.message?.content ?? '', modele: corps.model ?? null };
  };
}
