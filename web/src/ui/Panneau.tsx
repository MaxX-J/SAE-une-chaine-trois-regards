// Panneau posé sur la carte (ordinateur) ou en bas de l'écran (téléphone).
import type { FormEventHandler, HTMLAttributes, ReactNode, Ref } from 'react';

export interface PanneauProps extends Omit<HTMLAttributes<HTMLElement>, 'onSubmit'> {
  as?: 'section' | 'aside' | 'div' | 'form';
  children: ReactNode;
  onSubmit?: FormEventHandler<HTMLFormElement>;
  noValidate?: boolean;
}

export function Panneau({ as = 'section', className, ...reste }: PanneauProps) {
  // Une seule balise à la fois ; les attributs d'un formulaire ne vont qu'à <form>.
  const Balise = as as 'section';
  return (
    <Balise
      className={['panneau', className].filter(Boolean).join(' ')}
      {...(reste as unknown as HTMLAttributes<HTMLElement>)}
    />
  );
}

/** Titre du panneau. tabIndex -1 : on peut y poser le focus quand l'écran change. */
export function TitrePanneau({
  children,
  id,
  ref,
}: {
  children: ReactNode;
  id?: string;
  ref?: Ref<HTMLHeadingElement>;
}) {
  return (
    <h1 id={id} ref={ref} className="panneau__titre" tabIndex={-1}>
      {children}
    </h1>
  );
}
