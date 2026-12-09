// Carte d'information : l'avertissement (fond lumière, toujours visible avant l'envoi) et l'aide
// (encadrée, 3114, 15, 112). Le contenu vient de la charte éditoriale, partie 4.
import type { ReactNode } from 'react';

export interface CarteInfoProps {
  variante: 'avertissement' | 'aide';
  titre: ReactNode;
  children: ReactNode;
  id?: string;
  /** Niveau du titre dans la page : h2 par défaut, sous le titre du panneau. */
  niveau?: 2 | 3;
}

export function CarteInfo({ variante, titre, children, id, niveau = 2 }: CarteInfoProps) {
  const Titre = niveau === 2 ? 'h2' : 'h3';
  return (
    <div className={`carte-info carte-info--${variante}`} id={id}>
      <Titre className="carte-info__titre">{titre}</Titre>
      {children}
    </div>
  );
}
