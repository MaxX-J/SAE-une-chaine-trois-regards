// Page d'essai de la refonte (refonte.html) : même API, mêmes composants, page actuelle intacte.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource/atkinson-hyperlegible-next/400.css';
import '@fontsource/atkinson-hyperlegible-next/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '../ui';
import '../ecran.css';
import './refonte.css';
import { EcranRefonte } from './EcranRefonte';
import { EcritureRefonte } from './EcritureRefonte';

createRoot(document.getElementById('racine')!).render(
  <StrictMode>
    <EcranRefonte>
      <EcritureRefonte />
    </EcranRefonte>
  </StrictMode>,
);
