import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource/atkinson-hyperlegible-next/400.css';
import '@fontsource/atkinson-hyperlegible-next/700.css';
import '@fontsource/jetbrains-mono/400.css';
import './styles.css';
import { Ecriture } from './Ecriture';

createRoot(document.getElementById('racine')!).render(
  <StrictMode>
    <main>
      <Ecriture />
    </main>
  </StrictMode>,
);
