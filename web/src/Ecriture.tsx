// A01 · Page d'écriture : consigne, avertissement, compteur, erreurs de la charte (partie 4) et aide 3114.
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { envoyer, lireEtat, type Etat, type Raison } from './api';
import { LONGUEUR_MAX, erreurLocale, longueur, preparer, sansRetourALaLigne } from './texte';

const TEXTES: Record<Raison, string> = {
  lien: 'Les liens ne passent pas. Raconte-le avec tes mots.',
  coordonnee: 'On dirait une coordonnée. Retire-la : ton message sera public et permanent.',
  mot: 'Ce message ne peut pas devenir une balade. Reformule-le sans viser personne.',
  aide: '',
  longueur: 'Entre 1 et 280 caractères.',
  limite: 'Doucement : attends quelques secondes avant le prochain message.',
  indisponible: "Ton message n'est pas parti. Il est gardé ici, réessaie dans un instant.",
};

const ETATS: Record<Exclude<Etat, 'inconnu'>, { signe: string; mot: string; detail: string }> = {
  en_attente: {
    signe: '○',
    mot: 'En attente',
    detail: 'Ton message attend le prochain bloc de la chaîne.',
  },
  dans_un_bloc: {
    signe: '◐',
    mot: 'Dans un bloc',
    detail: 'Il est dans la chaîne. Il sera confirmé quelques blocs plus tard.',
  },
  confirme: { signe: '●', mot: 'Confirmé', detail: 'Il est dans la chaîne des trois nœuds.' },
};

const CLE_BROUILLON = 'balade-brouillon';
const CLE_ACCORD = 'balade-avertissement-lu';

type Etape = 'ecriture' | 'envoi' | 'aide' | 'confirmation' | 'envoye';

export function Ecriture() {
  const [texte, setTexte] = useState(() => sessionStorage.getItem(CLE_BROUILLON) ?? '');
  const [accord, setAccord] = useState(() => localStorage.getItem(CLE_ACCORD) === 'oui');
  const [etape, setEtape] = useState<Etape>('ecriture');
  const [erreur, setErreur] = useState<string | null>(null);
  const [envoi, setEnvoi] = useState<{ id: string; etat: Etat } | null>(null);
  const champ = useRef<HTMLTextAreaElement>(null);
  const ids = {
    champ: useId(),
    aide: useId(),
    erreur: useId(),
    compteur: useId(),
    accord: useId(),
  };

  const reste = LONGUEUR_MAX - longueur(texte);

  useEffect(() => sessionStorage.setItem(CLE_BROUILLON, texte), [texte]);
  useEffect(() => localStorage.setItem(CLE_ACCORD, accord ? 'oui' : 'non'), [accord]);

  // Suivi simple de l'état (le suivi en direct par SSE est la tâche A03).
  useEffect(() => {
    if (!envoi || envoi.etat === 'confirme') return;
    const minuteur = setInterval(async () => {
      const etat = await lireEtat(envoi.id);
      if (etat && etat !== envoi.etat) setEnvoi({ ...envoi, etat });
    }, 4000);
    return () => clearInterval(minuteur);
  }, [envoi]);

  async function partir(confirmer = false) {
    setEtape('envoi');
    setErreur(null);
    const r = await envoyer(preparer(texte), confirmer);
    if (r.ok) {
      setEnvoi({ id: r.id, etat: 'en_attente' });
      setTexte('');
      setEtape('envoye');
      return;
    }
    if (r.raison === 'aide') return setEtape('aide');
    setErreur(TEXTES[r.raison] || TEXTES.indisponible);
    setEtape('ecriture');
    champ.current?.focus();
  }

  function soumettre(e: FormEvent) {
    e.preventDefault();
    if (!accord) {
      setErreur("Coche d'abord la case : ton message ne pourra pas être effacé.");
      return;
    }
    if (erreurLocale(texte)) {
      setErreur(
        `${TEXTES.longueur} ${reste >= 0 ? `Il t'en reste ${reste}.` : `${-reste} de trop.`}`,
      );
      champ.current?.focus();
      return;
    }
    void partir();
  }

  // Entrée envoie le message : un retour à la ligne est interdit par la spec.
  function touche(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      e.currentTarget.form?.requestSubmit();
    }
  }

  function revenir() {
    setEtape('ecriture');
    requestAnimationFrame(() => champ.current?.focus());
  }

  if (etape === 'envoye' && envoi) {
    const e = ETATS[envoi.etat === 'inconnu' ? 'en_attente' : envoi.etat];
    return (
      <section className="panneau" aria-labelledby="titre-envoye">
        <h1 id="titre-envoye">Ton message est parti</h1>
        <p className="statut" role="status">
          <span aria-hidden="true" className="signe">
            {e.signe}
          </span>{' '}
          <strong>{e.mot}</strong>. {e.detail}
        </p>
        <p className="detail">
          Empreinte : <code>{envoi.id.slice(0, 12)}…</code>
        </p>
        <button
          type="button"
          className="bouton secondaire"
          onClick={() => {
            setEnvoi(null);
            revenir();
          }}
        >
          Écrire un autre message
        </button>
      </section>
    );
  }

  if (etape === 'aide' || etape === 'confirmation') {
    return (
      <section
        className="panneau"
        role="alertdialog"
        aria-labelledby="titre-aide"
        aria-describedby="texte-aide"
      >
        {etape === 'aide' ? (
          <>
            <h1 id="titre-aide">Avant d'envoyer</h1>
            <p id="texte-aide" className="aide">
              Si ça ne va pas, tu peux appeler le <strong>3114</strong>, gratuit, jour et nuit. En
              urgence : <strong>15</strong> ou <strong>112</strong>.
            </p>
            <div className="actions">
              <button type="button" className="bouton" onClick={revenir} autoFocus>
                Revenir au message
              </button>
              <button
                type="button"
                className="bouton secondaire"
                onClick={() => setEtape('confirmation')}
              >
                Envoyer quand même
              </button>
            </div>
          </>
        ) : (
          <>
            <h1 id="titre-aide">Tu es sûr ?</h1>
            <p id="texte-aide">
              Ton message sera <strong>permanent</strong>, partagé avec les trois binômes et envoyé
              à un service d'IA externe.
            </p>
            <div className="actions">
              <button type="button" className="bouton" onClick={revenir} autoFocus>
                Revenir au message
              </button>
              <button type="button" className="bouton secondaire" onClick={() => void partir(true)}>
                Oui, l'envoyer
              </button>
            </div>
          </>
        )}
      </section>
    );
  }

  const decrit = [ids.aide, ids.compteur, erreur ? ids.erreur : ''].filter(Boolean).join(' ');
  return (
    <form className="panneau" onSubmit={soumettre} noValidate>
      <h1>balade béziers</h1>
      <label htmlFor={ids.champ} className="consigne">
        Raconte un moment, une pensée ou une idée folle.
      </label>
      <p id={ids.aide} className="detail">
        En une à trois phrases, 280 caractères au plus. Une IA lira ton message et il deviendra une
        balade dans Béziers.
      </p>

      <textarea
        id={ids.champ}
        ref={champ}
        className={erreur ? 'champ en-erreur' : 'champ'}
        rows={4}
        value={texte}
        onChange={(e) => setTexte(sansRetourALaLigne(e.target.value))}
        onKeyDown={touche}
        aria-describedby={decrit}
        aria-invalid={erreur ? true : undefined}
        disabled={etape === 'envoi'}
        autoComplete="off"
        spellCheck
      />
      <p
        id={ids.compteur}
        className={reste < 0 ? 'compteur trop' : 'compteur'}
        aria-live={reste <= 20 ? 'polite' : 'off'}
      >
        {reste >= 0 ? `Il t'en reste ${reste}.` : `${-reste} de trop.`}
      </p>
      {erreur && (
        <p id={ids.erreur} className="erreur" role="alert">
          <span aria-hidden="true">⚠ </span>
          {erreur}
        </p>
      )}

      <div className="avertissement">
        <input
          id={ids.accord}
          type="checkbox"
          checked={accord}
          onChange={(e) => setAccord(e.target.checked)}
        />
        <label htmlFor={ids.accord}>
          J'ai compris : mon message <strong>ne pourra pas être effacé</strong>. Il est partagé avec
          les trois binômes et envoyé à un service d'IA externe, qui peut le conserver. Je n'écris
          aucune donnée personnelle, ni sur moi ni sur quelqu'un d'autre.
        </label>
      </div>

      <button type="submit" className="bouton" disabled={etape === 'envoi'}>
        {etape === 'envoi' ? 'Envoi…' : 'Envoyer'}
      </button>
    </form>
  );
}
