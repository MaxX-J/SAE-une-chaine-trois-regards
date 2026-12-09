// Faux serveur OpenRouter (chat completions) pour les tests du worker IA : chaque requête reçoit la
// réponse suivante du scénario. Aucun appel ne part sur Internet, aucun quota n'est touché.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface RequeteRecue {
  modele: string;
  systeme: string;
  /** Les textes du lot, dans l'ordre des numéros. */
  textes: string[];
  /** Le message utilisateur tel quel, pour vérifier ce qui part. */
  utilisateur: string;
  autorisation: string | undefined;
  /** Le champ `reasoning` du corps, tel quel. */
  reflexion: unknown;
}

export interface ReponseFausse {
  statut?: number;
  corps?: unknown;
  entetes?: Record<string, string>;
  /** Attente avant de répondre, en ms (pour un timeout). */
  retard?: number;
}

export type Scenario = (r: RequeteRecue) => ReponseFausse;

/** Une réponse 200 avec ce texte, comme si `modele` avait répondu. */
export const texte = (contenu: string, modele = 'nvidia/nemotron-3.5-super-vl:free') => ({
  corps: { model: modele, choices: [{ finish_reason: 'stop', message: { content: contenu } }] },
});

export const VALEURS = {
  lieu: 'repere',
  lieu_secondaire: 'aucun',
  emotion: 'joie',
  valence: 1,
  intensite: 1,
  energie: 0.75,
  tension: 0,
  absurdite: 0,
};

/** Une réponse correcte au lot reçu ; `changer` remplace des valeurs pour certains numéros. */
export const bonneReponse =
  (changer: Record<number, object> = {}, modele?: string): Scenario =>
  (r) =>
    texte(
      JSON.stringify({
        resultats: r.textes.map((_, i) => ({ n: i + 1, ...VALEURS, ...(changer[i + 1] ?? {}) })),
      }),
      modele,
    );

export async function fauxOpenRouter(scenarios: Scenario[]) {
  const requetes: RequeteRecue[] = [];
  const serveur = createServer((req, res) => {
    let brut = '';
    req.on('data', (d: Buffer) => (brut += d.toString('utf8')));
    req.on('end', () => {
      const corps = JSON.parse(brut) as {
        model: string;
        messages: { content: string }[];
        reasoning?: unknown;
      };
      const utilisateur = corps.messages[1]!.content;
      const r: RequeteRecue = {
        modele: corps.model,
        systeme: corps.messages[0]!.content,
        utilisateur,
        textes: (JSON.parse(utilisateur) as { messages: { message: string }[] }).messages.map(
          (m) => m.message,
        ),
        autorisation: req.headers.authorization,
        reflexion: corps.reasoning,
      };
      requetes.push(r);
      const scenario = scenarios[requetes.length - 1] ?? scenarios[scenarios.length - 1]!;
      const rep = scenario(r);
      setTimeout(() => {
        if (res.destroyed) return;
        res.writeHead(rep.statut ?? 200, { 'Content-Type': 'application/json', ...rep.entetes });
        res.end(JSON.stringify(rep.corps ?? {}));
      }, rep.retard ?? 0);
    });
  });
  await new Promise<void>((r) => serveur.listen(0, '127.0.0.1', r));
  const { port } = serveur.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/api/v1/chat/completions`,
    requetes,
    fermer: () =>
      new Promise<void>((r) => {
        serveur.closeAllConnections();
        serveur.close(() => r());
      }),
  };
}
