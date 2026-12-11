// ESSAI REFONTE (copie de ../SuiviMessage.tsx) : l'image se dévoile par un masque à chaque étape,
// et une étape qui passe à « Fait » se coche avec une pulsation.
// Suivi d'un message envoyé : la ville se construit (identite.md, « Pendant l'attente »).
// Les deux premières images viennent de Figma (page « Écrans », écran 2). Les deux suivantes
// prennent la couleur de l'émotion : elles attendent l'écran « Attendre » et les valeurs de l'IA.
import type { ReactNode } from 'react';
import type { Etat } from '../api';
import type { EtatMessage } from '../ui';
import { Chantier } from './Chantier';

type EtatChaine = Exclude<Etat, 'inconnu'>;

const ACTUEL: Record<EtatChaine, { image: string; texte: string }> = {
  en_attente: {
    image: '/images/etape-1-terrain.svg',
    texte: 'Le terrain est tracé : ton message est signé et attend un bloc.',
  },
  dans_un_bloc: {
    image: '/images/etape-2-chantier.svg',
    texte: 'Le chantier avance : un nœud a rangé ton message dans la chaîne.',
  },
  confirme: {
    image: '/images/etape-2-chantier.svg',
    texte: 'Trois blocs ont suivi : ton message est installé dans la chaîne.',
  },
};

type Avancee = 'fait' | 'en_cours' | 'a_venir';
const MOTS: Record<Avancee, { signe: string; mot: string }> = {
  fait: { signe: '✓', mot: 'Fait' },
  en_cours: { signe: '●', mot: 'En cours' },
  a_venir: { signe: '○', mot: 'À venir' },
};

function etapes(
  etat: EtatChaine,
): { nom: string; statut: EtatMessage; avancee: Avancee; note?: string }[] {
  const dansLaChaine = etat !== 'en_attente';
  return [
    { nom: 'Signé', statut: 'en_attente', avancee: 'fait' },
    {
      nom: 'Dans un bloc',
      statut: 'dans_un_bloc',
      avancee: dansLaChaine ? 'fait' : 'en_cours',
    },
    {
      nom: 'Confirmé',
      statut: 'confirme',
      avancee: etat === 'confirme' ? 'fait' : dansLaChaine ? 'en_cours' : 'a_venir',
    },
    {
      nom: 'Lu par l’IA',
      statut: 'lu',
      avancee: 'a_venir',
      note: 'Elle lit les messages par lots : les couleurs arrivent au plus tard demain.',
    },
  ];
}

export function SuiviMessage({
  id,
  etat,
  texte,
  action,
}: {
  id: string;
  etat: Etat;
  texte: string;
  action: ReactNode;
}) {
  const e: EtatChaine = etat === 'inconnu' ? 'en_attente' : etat;
  const actuel = ACTUEL[e];
  return (
    <div className="suivi">
      <Chantier etat={etat} />
      <p className="suivi__etat" role="status">
        {actuel.texte}
      </p>
      <article className="recu">
        <blockquote className="recu__message">{texte}</blockquote>
        <ol className="frise" aria-label="Les étapes de ton message">
          {etapes(e).map((x) => (
            <li
              key={`${x.statut}-${x.avancee}`}
              className={`frise__etape frise__etape--${x.avancee}`}
            >
              <span className="frise__point" aria-hidden="true">
                {x.avancee === 'fait' ? '✓' : ''}
              </span>
              <span className="frise__nom">{x.nom}</span>
              <span className="visuellement-cache"> · {MOTS[x.avancee].mot}</span>
            </li>
          ))}
        </ol>
        <p className="recu__note">
          L’IA lit les messages par lots : les couleurs de ta balade arrivent au plus tard demain.
        </p>
        <footer className="recu__pied">
          <p className="empreinte">
            <span>Empreinte</span>
            <code>{id.slice(0, 12)}…</code>
          </p>
          {action}
        </footer>
      </article>
    </div>
  );
}
