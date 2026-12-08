// Statut d'un message : un signe et un mot (design system v1.1). Les signes sont ceux de Figma.
// « Lu par l'IA » et « Masqué » servent plus tard : l'API de l'application ne les donne pas encore.

export type EtatMessage = 'en_attente' | 'dans_un_bloc' | 'lu' | 'confirme' | 'masque';

export const STATUTS: Record<EtatMessage, { signe: string; mot: string }> = {
  en_attente: { signe: '◌', mot: 'En attente' },
  dans_un_bloc: { signe: '▣', mot: 'Dans un bloc' },
  lu: { signe: '✓', mot: 'Lu par l’IA' },
  confirme: { signe: '✓✓', mot: 'Confirmé' },
  masque: { signe: '–', mot: 'Masqué' },
};

export function Statut({ etat }: { etat: EtatMessage }) {
  const { signe, mot } = STATUTS[etat];
  const classe = etat === 'en_attente' || etat === 'dans_un_bloc' ? '' : ` statut--${etat}`;
  return (
    <span className={`statut${classe}`}>
      <span className="statut__signe" aria-hidden="true">
        {signe}
      </span>
      {mot}
    </span>
  );
}
