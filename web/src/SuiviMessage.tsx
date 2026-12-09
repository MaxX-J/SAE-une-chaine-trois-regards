// Suivi d'un message envoyé : la ville se construit (identite.md, « Pendant l'attente »).
// Les deux premières images viennent de Figma (page « Écrans », écran 2). Les deux suivantes
// prennent la couleur de l'émotion : elles attendent l'écran « Attendre » et les valeurs de l'IA.
import type { Etat } from './api';
import { Statut, type EtatMessage } from './ui';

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
    { nom: 'Signé par notre nœud', statut: 'en_attente', avancee: 'fait' },
    {
      nom: 'Rangé dans un bloc',
      statut: 'dans_un_bloc',
      avancee: dansLaChaine ? 'fait' : 'en_cours',
    },
    {
      nom: 'Lu par l’IA',
      statut: 'lu',
      avancee: 'a_venir',
      note: 'Elle lit les messages par lots : les couleurs arrivent au plus tard demain.',
    },
    {
      nom: 'Confirmé, trois blocs plus loin',
      statut: 'confirme',
      avancee: etat === 'confirme' ? 'fait' : dansLaChaine ? 'en_cours' : 'a_venir',
    },
  ];
}

export function SuiviMessage({ id, etat }: { id: string; etat: Etat }) {
  const e: EtatChaine = etat === 'inconnu' ? 'en_attente' : etat;
  const actuel = ACTUEL[e];
  return (
    <div className="suivi">
      <img className="suivi__image" src={actuel.image} alt="" width="300" height="300" />
      <div className="suivi__etat" role="status">
        <Statut etat={e} />
        <p>{actuel.texte}</p>
      </div>
      <ol className="suivi__etapes" aria-label="Les étapes de ton message">
        {etapes(e).map((x) => (
          <li key={x.statut} className={`suivi__etape suivi__etape--${x.avancee}`}>
            <span className="suivi__signe" aria-hidden="true">
              {MOTS[x.avancee].signe}
            </span>
            <span>
              <strong>{x.nom}</strong>
              <span className="suivi__avancee"> · {MOTS[x.avancee].mot}</span>
              {x.note && <span className="suivi__note">{x.note}</span>}
            </span>
          </li>
        ))}
      </ol>
      <p className="suivi__empreinte">
        Empreinte de ton message : <code>{id.slice(0, 12)}…</code>
      </p>
    </div>
  );
}
