// Cadre de l'essai : l'en-tête se replie quand on fait défiler (surtout sur téléphone).
import { useEffect, useState, type ReactNode } from 'react';
import { Signature } from '../ui';
import { Intro, introAJouer } from './Intro';
import { Bibliotheque } from './Bibliotheque';

export function EcranRefonte({ children }: { children: ReactNode }) {
  const [replie, setReplie] = useState(false);
  const [intro, setIntro] = useState<'trace' | 'envol' | null>(() =>
    introAJouer() ? 'trace' : null,
  );
  useEffect(() => {
    const suivre = () => setReplie(window.scrollY > 12);
    suivre();
    window.addEventListener('scroll', suivre, { passive: true });
    return () => window.removeEventListener('scroll', suivre);
  }, []);
  return (
    <div className="ecran refonte" data-intro={intro ?? undefined}>
      {intro && <Intro envole={() => setIntro('envol')} fin={() => setIntro(null)} />}
      <header className="ecran__entete" data-replie={replie || undefined}>
        <a className="ecran__accueil" href="/">
          <Signature />
        </a>
      </header>
      <div className="ecran__carte" aria-hidden="true" />
      <main className="ecran__contenu">{children}</main>
      <Bibliotheque />
      <p className="ecran__credit">
        Fond de carte : ©{' '}
        <a href="https://www.openstreetmap.org/copyright">les contributeurs OpenStreetMap</a>
      </p>
    </div>
  );
}
