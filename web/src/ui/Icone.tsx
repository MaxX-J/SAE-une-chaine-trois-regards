// Petits signes dessinés en SVG, d'une seule couleur (currentColor). Toujours accompagnés d'un mot :
// ils sont cachés aux lecteurs d'écran.
import type { ReactNode, SVGProps } from 'react';

export type NomIcone = 'attention' | 'horloge' | 'coche' | 'info' | 'telephone';

const TRACES: Record<NomIcone, ReactNode> = {
  attention: (
    <>
      <path
        d="M12 3.5 22 20.5H2L12 3.5Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M12 10v4.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="12" cy="17.4" r="1.3" fill="currentColor" />
    </>
  ),
  horloge: (
    <>
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
      <path
        d="M12 7v5l3.5 2"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
  coche: (
    <>
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
      <path
        d="m7.5 12.3 3 3 6-6.3"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M12 11v5.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="12" cy="7.7" r="1.3" fill="currentColor" />
    </>
  ),
  telephone: (
    <path
      d="M6.6 3.5h3l1.5 4-2 1.3a11 11 0 0 0 6.1 6.1l1.3-2 4 1.5v3a2 2 0 0 1-2 2A16.6 16.6 0 0 1 4.6 5.5a2 2 0 0 1 2-2Z"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
    />
  ),
};

export function Icone({ nom, ...svg }: { nom: NomIcone } & SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false" {...svg}>
      {TRACES[nom]}
    </svg>
  );
}
