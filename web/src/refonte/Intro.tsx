// ESSAI REFONTE · Intro à l'ouverture : l'anneau de l'emblème se trace, la ville (le château) monte
// derrière un masque, le nom s'écrit lettre par lettre, puis l'emblème s'envole à sa place dans
// l'en-tête. Une fois par session ; on la passe d'un clic ou d'une touche ; jamais avec
// prefers-reduced-motion. Les deux tracés sont ceux de images/embleme.svg (Figma).
import { useCallback, useEffect, useRef, useState } from 'react';

const ANNEAU =
  'M7.18345 31.4276C4.48966 39.509 15.2648 44.4476 27.8359 42.2028C39.509 39.9579 48.4883 33.2234 48.9372 26.489C51.631 34.1214 42.2028 43.1007 28.7338 46.2434C14.3669 49.3862 0.897932 43.1007 7.18345 31.4276Z';
const CHATEAU =
  'M12.1221 33.2234C13.469 26.9379 17.0607 23.7952 21.1014 22.4483V7.63241H19.3055V4.48966H21.5503V6.28552H23.3462V4.48966H25.591V6.28552H27.3869V4.48966H29.6317V7.63241H27.8359V14.3669L33.2234 11.2241L39.509 15.2648V22.8972C42.2028 24.6931 43.9986 27.3869 44.4476 30.0807C39.509 34.1214 32.3255 37.2641 25.1421 38.1621C19.3055 38.611 14.8159 37.2641 12.1221 33.2234ZM22.8972 17.9586V13.469C22.8972 13.0522 23.0628 12.6525 23.3575 12.3578C23.6522 12.0631 24.0519 11.8976 24.4686 11.8976C24.8854 11.8976 25.2851 12.0631 25.5798 12.3578C25.8744 12.6525 26.04 13.0522 26.04 13.469V17.9586H22.8972ZM30.0807 22.4483V18.4076C30.0807 18.1099 30.1989 17.8244 30.4094 17.6139C30.6199 17.4034 30.9054 17.2852 31.2031 17.2852C31.5008 17.2852 31.7863 17.4034 31.9968 17.6139C32.2073 17.8244 32.3255 18.1099 32.3255 18.4076V22.4483H30.0807ZM34.5703 22.4483V18.4076C34.5703 18.1099 34.6886 17.8244 34.8991 17.6139C35.1096 17.4034 35.3951 17.2852 35.6928 17.2852C35.9904 17.2852 36.2759 17.4034 36.4864 17.6139C36.6969 17.8244 36.8152 18.1099 36.8152 18.4076V22.4483H34.5703Z';

const NOM = 'balade béziers';
const DUREE_TRACE = 2200; // ms avant l'envol
const DUREE_ENVOL = 800;

export function introAJouer() {
  if (new URLSearchParams(location.search).has('intro')) return true; // ?intro : la rejouer
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  return sessionStorage.getItem('balade-intro-vue') !== 'oui';
}

export function Intro({ envole, fin }: { envole: () => void; fin: () => void }) {
  const marque = useRef<HTMLDivElement>(null);
  const embleme = useRef<SVGSVGElement>(null);
  const [envol, setEnvol] = useState(false);
  const parti = useRef(false);

  const partir = useCallback(() => {
    if (parti.current) return;
    parti.current = true;
    sessionStorage.setItem('balade-intro-vue', 'oui');
    const cible = document.querySelector('.ecran__entete .signature__embleme');
    const source = embleme.current;
    if (cible && source && marque.current) {
      const a = source.getBoundingClientRect();
      const b = cible.getBoundingClientRect();
      const dx = b.left + b.width / 2 - (a.left + a.width / 2);
      const dy = b.top + b.height / 2 - (a.top + a.height / 2);
      const k = b.width / a.width;
      source.style.transform = `translate(${dx}px, ${dy}px) scale(${k})`;
    }
    setEnvol(true);
    envole();
    window.setTimeout(fin, DUREE_ENVOL);
  }, [envole, fin]);

  // Le minuteur ne repart pas quand le parent se redessine : on passe par une référence.
  const partirRef = useRef(partir);
  partirRef.current = partir;
  useEffect(() => {
    const go = () => partirRef.current();
    // ?intro=pause : l'intro reste affichée (pour la régler) jusqu'à un clic ou une touche.
    const pause = new URLSearchParams(location.search).get('intro') === 'pause';
    const minuteur = pause ? 0 : window.setTimeout(go, DUREE_TRACE);
    window.addEventListener('keydown', go);
    return () => {
      window.clearTimeout(minuteur);
      window.removeEventListener('keydown', go);
    };
  }, []);

  return (
    <div className="intro" data-envol={envol || undefined} onClick={partir} aria-hidden="true">
      <div className="intro__marque" ref={marque}>
        <svg ref={embleme} className="intro__embleme" viewBox="0 0 52.08 52.08">
          <defs>
            <radialGradient id="intro-lueur">
              <stop offset="0" stopColor="#ffcf86" stopOpacity="0.45" />
              <stop offset="1" stopColor="#ffcf86" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle className="intro__lueur" cx="26" cy="30" r="26" fill="url(#intro-lueur)" />
          <path className="intro__chateau" d={CHATEAU} fillRule="evenodd" clipRule="evenodd" />
          <path className="intro__anneau-plein" d={ANNEAU} />
          <path className="intro__anneau-trait" d={ANNEAU} pathLength={1} />
        </svg>
        <p className="intro__nom">
          {[...NOM].map((c, i) => (
            <span key={i} style={{ animationDelay: `${1150 + i * 38}ms` }}>
              {c === ' ' ? ' ' : c}
            </span>
          ))}
        </p>
      </div>
    </div>
  );
}
