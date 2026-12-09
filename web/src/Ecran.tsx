// Cadre commun des écrans : en-tête, carte en fond, contenu posé dessus (bible DA, grille d'écran).
// En attendant la carte (essai Three.js, PR 99), le fond est l'esquisse « Béziers sans balade » du
// rendu C, de jour ; la nuit, le voile de la palette (66 % de #1C2140) passe dessus.
import type { ReactNode } from 'react';
import { Signature } from './ui';

export function Ecran({ children }: { children: ReactNode }) {
  return (
    <div className="ecran">
      <header className="ecran__entete">
        <a className="ecran__accueil" href="/">
          <Signature />
        </a>
      </header>
      <div className="ecran__carte" aria-hidden="true" />
      <main className="ecran__contenu">{children}</main>
      <p className="ecran__credit">
        Fond de carte : ©{' '}
        <a href="https://www.openstreetmap.org/copyright">les contributeurs OpenStreetMap</a>
      </p>
    </div>
  );
}
