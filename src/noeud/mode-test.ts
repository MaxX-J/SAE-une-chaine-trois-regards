// Mode test (spec v1.1, 10.2) : le nœud démarre avec une horloge injectée et une chaîne chargée
// depuis chaines.json, pour rejouer les cas partagés sur le vrai processus. Réglage essai seulement.
//
//   TEST_CAS=<dossier>/cas-23.json          lit chaîne, file d'attente et heure dans le cas
//   TEST_HEURE=1796889672000                heure de départ du nœud (remplace celle du cas)
//   TEST_HORLOGE=fixe | defile              l'heure reste fixe (par défaut) ou avance depuis TEST_HEURE
//   TEST_CHAINE=chaine-12                   nom d'une chaîne de chaines.json (remplace celle du cas)
//   TEST_CHAINES_FICHIER=<chemin>           chaines.json (par défaut, à côté du cas)
//   TEST_DECALAGE=10000                     heure du poste décalée de 10 s (scénario 34), sans TEST_HEURE
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import type { ConfigChaine } from '../commun/chaine-config.js';
import { horlogeSysteme, type Bloc, type Horloge, type Message } from '../commun/types.js';
import { verifierChaine, verifierMessage } from './validation.js';

export interface ReglagesTest {
  TEST_CAS?: string | undefined;
  TEST_HEURE?: number | undefined;
  TEST_HORLOGE?: 'fixe' | 'defile' | undefined;
  TEST_CHAINE?: string | undefined;
  TEST_CHAINES_FICHIER?: string | undefined;
  TEST_DECALAGE?: number | undefined;
}

export interface EtatDeTest {
  /** Heure de départ, ou null si l'heure du poste est gardée. */
  heure: number | null;
  horloge: Horloge;
  nomChaine: string;
  /** Les blocs après le bloc zéro, déjà vérifiés (3.3). */
  blocs: Bloc[];
  file: Message[];
  /** Ce que le nœud annonce au démarrage. */
  resume: string;
}

interface CasLu {
  numero?: number;
  etat_initial?: {
    chaine?: string;
    chaine_du_noeud_teste?: string;
    file_d_attente?: unknown[];
    heure_du_noeud?: number;
  };
}

export const estModeTest = (r: ReglagesTest): boolean =>
  Boolean(r.TEST_CAS || r.TEST_HEURE !== undefined || r.TEST_CHAINE || r.TEST_DECALAGE);

/** Horloge qui part de `depart` : fixe, ou qui avance au rythme du poste (horloge monotone). */
export function horlogeDeTest(depart: number, mode: 'fixe' | 'defile'): Horloge {
  if (mode === 'fixe') return { maintenant: () => depart };
  const origine = performance.now();
  return { maintenant: () => depart + Math.floor(performance.now() - origine) };
}

/**
 * Lit les réglages TEST_*, la chaîne et la file du cas, et les vérifie comme une chaîne reçue :
 * un fichier faux arrête le démarrage plutôt que de fausser un essai.
 */
export function lireEtatDeTest(r: ReglagesTest, config: ConfigChaine): EtatDeTest {
  if (config.nom !== 'essai')
    throw new Error('Le mode test (TEST_*) ne marche qu’avec CHAINE=essai');
  const cas = r.TEST_CAS ? (JSON.parse(readFileSync(r.TEST_CAS, 'utf8')) as CasLu) : {};
  const initial = cas.etat_initial ?? {};
  const heure = r.TEST_HEURE ?? initial.heure_du_noeud ?? null;
  const nomChaine = r.TEST_CHAINE ?? initial.chaine ?? initial.chaine_du_noeud_teste ?? 'genese';
  const maintenant = heure ?? Date.now();

  let blocs: Bloc[] = [];
  if (nomChaine !== 'genese') {
    const fichier =
      r.TEST_CHAINES_FICHIER ?? (r.TEST_CAS ? join(dirname(r.TEST_CAS), 'chaines.json') : null);
    if (!fichier) throw new Error(`TEST_CHAINE=${nomChaine} : TEST_CHAINES_FICHIER manque`);
    const lu = JSON.parse(readFileSync(fichier, 'utf8')) as { chaines?: Record<string, unknown[]> };
    const chaine = lu.chaines?.[nomChaine];
    if (!chaine) throw new Error(`Chaîne « ${nomChaine} » absente de ${fichier}`);
    const v = verifierChaine(chaine, { config, maintenant });
    if (!v.ok) throw new Error(`Chaîne « ${nomChaine} » refusée : ${v.code} (${v.detail})`);
    blocs = (chaine as Bloc[]).slice(1);
  }

  const file = (initial.file_d_attente ?? []).map((m, i) => {
    const v = verifierMessage(m, config);
    if (!v.ok) throw new Error(`Message ${i} de la file du cas refusé : ${v.code} (${v.detail})`);
    return m as Message;
  });

  const mode = r.TEST_HORLOGE ?? 'fixe';
  return {
    heure,
    horloge:
      heure !== null
        ? horlogeDeTest(heure, mode)
        : r.TEST_DECALAGE
          ? { maintenant: () => Date.now() + (r.TEST_DECALAGE ?? 0) }
          : horlogeSysteme,
    nomChaine,
    blocs,
    file,
    resume: [
      cas.numero !== undefined ? `cas ${cas.numero}` : null,
      `chaîne « ${nomChaine} » (hauteur ${blocs.length})`,
      `${file.length} message(s) en file`,
      heure !== null
        ? `heure ${heure} (${mode})`
        : `heure du poste${r.TEST_DECALAGE ? ` décalée de ${r.TEST_DECALAGE} ms` : ''}`,
    ]
      .filter(Boolean)
      .join(', '),
  };
}
