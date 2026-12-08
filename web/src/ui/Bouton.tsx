// Bouton du design system : principal ou secondaire, 48 px de haut, focus bleu épais.
// « occupe » dit aux lecteurs d'écran qu'un envoi est en cours (aria-busy). Pendant l'envoi, la page
// préfère aria-disabled à disabled : le bouton garde le focus et reste lisible.
import type { ButtonHTMLAttributes, Ref } from 'react';

export type VarianteBouton = 'principal' | 'secondaire' | 'icone';

export interface BoutonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variante?: VarianteBouton;
  occupe?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function Bouton({
  variante = 'principal',
  occupe = false,
  className,
  type = 'button',
  ...reste
}: BoutonProps) {
  const classes = ['bouton', variante !== 'principal' && `bouton--${variante}`, className];
  return (
    <button
      type={type}
      className={classes.filter(Boolean).join(' ')}
      aria-busy={occupe || undefined}
      {...reste}
    />
  );
}
