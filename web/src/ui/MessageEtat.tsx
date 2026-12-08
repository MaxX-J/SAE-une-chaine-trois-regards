// Message d'état : ce qui vient de se passer, avec un signe et des mots, jamais la couleur seule.
// Une erreur est annoncée tout de suite (role="alert"), le reste poliment (role="status").
import type { ReactNode } from 'react';
import { Icone, type NomIcone } from './Icone';

export type TonMessage = 'erreur' | 'attente' | 'succes' | 'info';

const SIGNES: Record<TonMessage, NomIcone> = {
  erreur: 'attention',
  attente: 'horloge',
  succes: 'coche',
  info: 'info',
};

export interface MessageEtatProps {
  ton: TonMessage;
  titre?: ReactNode;
  children: ReactNode;
  id?: string;
}

export function MessageEtat({ ton, titre, children, id }: MessageEtatProps) {
  return (
    <div
      id={id}
      className={`message-etat message-etat--${ton}`}
      role={ton === 'erreur' ? 'alert' : 'status'}
    >
      <Icone nom={SIGNES[ton]} className="message-etat__signe" />
      <p>
        {titre && <strong className="message-etat__titre">{titre}</strong>}
        {children}
      </p>
    </div>
  );
}
