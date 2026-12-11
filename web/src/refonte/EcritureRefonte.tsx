// ESSAI REFONTE de la page d'écriture (copie de ../Ecriture.tsx). Ce qui change : le panneau se
// transforme en suivi (View Transitions), la ville devient le point focal au départ, le bouton passe
// texte → chargement → coche en fondu flou, réaction immédiate au clic.
// A01 · Page d'écriture, avec le design system v1.1 (Figma, écran « 1 Écrire » et « 5 Mobile, refus »).
// Consigne, avertissement, compteur, refus de la charte (partie 4), aide 3114 puis seconde
// confirmation, limite, serveur indisponible, puis suivi du message envoyé.
import type React from 'react';
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { envoyer, lireEtat, type Etat } from '../api';
import { REFUS_DU_TEXTE, TEXTES_REFUS } from '../refus';
import { SuiviMessage } from './SuiviRefonte';
import { LONGUEUR_MAX, erreurLocale, longueur, preparer, sansRetourALaLigne } from '../texte';
import { Bouton, CarteInfo, ChampMessage, Icone, MessageEtat, Panneau, TitrePanneau } from '../ui';

/** Change d'écran en transformant le panneau (si le navigateur sait faire et que le mouvement est permis). */
function transformer(changer: () => void) {
  const doc = document as Document & { startViewTransition?: (f: () => void) => unknown };
  const calme = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!doc.startViewTransition || calme) return changer();
  doc.startViewTransition(() => flushSync(changer));
}

const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

const CLE_BROUILLON = 'balade-brouillon';
const CLE_ACCORD = 'balade-avertissement-lu';
const TITRE_AIDE = 'Tu n’es pas obligé de rester seul';

type Etape = 'ecriture' | 'envoi' | 'aide' | 'confirmation' | 'envoye';

/** Ce qui a empêché le départ, et où le dire. */
type Probleme = { ou: 'champ' | 'accord' | 'limite' | 'indisponible'; texte: string };

/** Les numéros d'aide deviennent des liens d'appel ; le texte de la charte reste identique. */
function avecNumeros(texte: string) {
  return texte.split(/\b(3114|112|15)\b/).map((morceau, i) =>
    i % 2 === 1 ? (
      <a key={i} className="numero" href={`tel:${morceau}`}>
        <strong>{morceau}</strong>
      </a>
    ) : (
      morceau
    ),
  );
}

export function EcritureRefonte() {
  const [texte, setTexte] = useState(() => sessionStorage.getItem(CLE_BROUILLON) ?? '');
  const [accord, setAccord] = useState(() => localStorage.getItem(CLE_ACCORD) === 'oui');
  const [etape, setEtape] = useState<Etape>('ecriture');
  const [probleme, setProbleme] = useState<Probleme | null>(null);
  const [envoi, setEnvoi] = useState<{ id: string; etat: Etat; texte: string } | null>(null);
  const [phase, setPhase] = useState<'texte' | 'charge' | 'coche'>('texte');
  const champ = useRef<HTMLTextAreaElement>(null);
  const caseAccord = useRef<HTMLInputElement>(null);
  const boutonEnvoi = useRef<HTMLButtonElement>(null);
  const titre = useRef<HTMLHeadingElement>(null);
  const ids = { titre: useId(), aide: useId(), accord: useId() };

  const utilises = longueur(texte);
  const enCours = etape === 'envoi';

  useEffect(() => sessionStorage.setItem(CLE_BROUILLON, texte), [texte]);
  useEffect(() => localStorage.setItem(CLE_ACCORD, accord ? 'oui' : 'non'), [accord]);

  // Un nouvel écran (message parti) : le focus va sur son titre, lu en premier.
  useEffect(() => {
    if (etape === 'envoye') titre.current?.focus();
  }, [etape]);

  // Point focal : le texte pendant l'écriture, la ville une fois le message parti.
  useEffect(() => {
    document.documentElement.dataset.focal = etape === 'envoye' ? 'ville' : 'texte';
  }, [etape]);

  // Suivi simple de l'état (le suivi en direct par SSE est la tâche A03).
  useEffect(() => {
    if (!envoi || envoi.etat === 'confirme') return;
    const minuteur = setInterval(async () => {
      const etat = await lireEtat(envoi.id);
      if (etat && etat !== envoi.etat) setEnvoi({ ...envoi, etat });
    }, 4000);
    return () => clearInterval(minuteur);
  }, [envoi]);

  function signaler(p: Probleme) {
    setPhase('texte');
    setProbleme(p);
    setEtape('ecriture');
    requestAnimationFrame(() => {
      if (p.ou === 'champ') champ.current?.focus();
      else if (p.ou === 'accord') caseAccord.current?.focus();
      else boutonEnvoi.current?.focus();
    });
  }

  async function partir(confirmer = false) {
    // Doherty : le bouton réagit tout de suite, sans attendre le serveur.
    const lancer = () => {
      setEtape('envoi');
      setPhase('charge');
      setProbleme(null);
    };
    if (confirmer) transformer(lancer);
    else lancer();
    const r = await envoyer(preparer(texte), confirmer);
    if (r.ok) {
      setPhase('coche');
      await attendre(450);
      transformer(() => {
        setEnvoi({ id: r.id, etat: 'en_attente', texte: preparer(texte) });
        setTexte('');
        setPhase('texte');
        setEtape('envoye');
      });
      return;
    }
    if (r.raison === 'aide') {
      setPhase('texte');
      return transformer(() => setEtape('aide'));
    }
    const message = r.texte || TEXTES_REFUS[r.raison] || TEXTES_REFUS.indisponible;
    if (REFUS_DU_TEXTE.includes(r.raison)) signaler({ ou: 'champ', texte: message });
    else if (r.raison === 'limite') signaler({ ou: 'limite', texte: message });
    else signaler({ ou: 'indisponible', texte: message });
  }

  function soumettre(e: FormEvent) {
    e.preventDefault();
    if (enCours) return;
    if (erreurLocale(texte)) return signaler({ ou: 'champ', texte: TEXTES_REFUS.longueur });
    if (!accord)
      return signaler({
        ou: 'accord',
        texte: 'Coche d’abord la case : ton message ne pourra pas être effacé.',
      });
    void partir();
  }

  // Entrée envoie le message : un retour à la ligne est interdit par la spec (2.1).
  function touche(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      e.currentTarget.form?.requestSubmit();
    }
  }

  function revenir() {
    transformer(() => setEtape('ecriture'));
    requestAnimationFrame(() => champ.current?.focus());
  }

  if (etape === 'envoye' && envoi) {
    return (
      <Panneau aria-labelledby={ids.titre} className="panneau--suivi">
        <TitrePanneau id={ids.titre} ref={titre}>
          Ton message est parti
        </TitrePanneau>
        <SuiviMessage
          id={envoi.id}
          etat={envoi.etat}
          texte={envoi.texte}
          action={
            <button
              type="button"
              className="lien-action"
              onClick={() =>
                transformer(() => {
                  setEnvoi(null);
                  setEtape('ecriture');
                })
              }
            >
              Écrire un autre message <span aria-hidden="true">→</span>
            </button>
          }
        />
      </Panneau>
    );
  }

  if (etape === 'aide' || etape === 'confirmation') {
    const aide = etape === 'aide';
    return (
      <Panneau role="alertdialog" aria-labelledby={ids.titre} aria-describedby={ids.aide}>
        <TitrePanneau id={ids.titre}>
          {aide ? 'Avant d’envoyer' : 'Dernière vérification'}
        </TitrePanneau>
        {aide ? (
          <CarteInfo variante="aide" titre={TITRE_AIDE} id={ids.aide}>
            <p className="carte-info__texte">{avecNumeros(TEXTES_REFUS.aide)}</p>
          </CarteInfo>
        ) : (
          <p id={ids.aide} className="panneau__intro">
            Ton message sera <strong>permanent</strong>, partagé avec les trois binômes et envoyé à
            un service d’IA externe.
          </p>
        )}
        <div className="panneau__actions">
          <Bouton onClick={revenir} autoFocus>
            Revenir au message
          </Bouton>
          <Bouton
            variante="secondaire"
            onClick={() => (aide ? transformer(() => setEtape('confirmation')) : void partir(true))}
          >
            {aide ? 'Envoyer quand même' : 'Oui, l’envoyer'}
          </Bouton>
        </div>
      </Panneau>
    );
  }

  return (
    <Panneau as="form" onSubmit={soumettre} noValidate aria-labelledby={ids.titre}>
      <TitrePanneau id={ids.titre}>
        {probleme?.ou === 'champ' ? (
          'Presque'
        ) : (
          <>
            Raconte un moment, une pensée ou une <em>idée folle</em>
          </>
        )}
      </TitrePanneau>
      <p className="panneau__intro">
        Une IA lira ton message et il deviendra une balade dans Béziers.
      </p>

      <div
        className="composeur"
        data-plein={utilises > 0 || undefined}
        style={{ '--rempli': Math.min(utilises / LONGUEUR_MAX, 1) } as React.CSSProperties}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`);
          e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`);
        }}
      >
        <ChampMessage
          ref={champ}
          libelle="Ton message"
          aide="Une à trois phrases."
          placeholder="Ce matin, sur les allées…"
          utilises={utilises}
          maximum={LONGUEUR_MAX}
          erreur={probleme?.ou === 'champ' ? probleme.texte : null}
          rows={3}
          value={texte}
          onChange={(e) => {
            setTexte(sansRetourALaLigne(e.target.value));
            if (probleme?.ou === 'champ') setProbleme(null);
          }}
          onKeyDown={touche}
          readOnly={enCours}
          autoComplete="off"
          spellCheck
        />

        <div className="composeur__pied">
          <label className="interrupteur" htmlFor={ids.accord}>
            <input
              id={ids.accord}
              ref={caseAccord}
              className="interrupteur__case"
              type="checkbox"
              role="switch"
              checked={accord}
              onChange={(e) => {
                setAccord(e.target.checked);
                if (probleme?.ou === 'accord') setProbleme(null);
              }}
              aria-invalid={probleme?.ou === 'accord' ? true : undefined}
              aria-describedby={`${ids.accord}-note${probleme?.ou === 'accord' ? ` ${ids.accord}-erreur` : ''}`}
            />
            <span>
              <strong>J’ai compris :</strong> public et permanent
            </span>
          </label>

          <Bouton
            ref={boutonEnvoi}
            type="submit"
            occupe={enCours}
            aria-disabled={enCours || undefined}
          >
            <span className="bascule" data-phase={phase}>
              <span className="bascule__texte">
                {probleme?.ou === 'indisponible' ? 'Réessayer' : 'Partir en balade'}
                <kbd className="bascule__touche" aria-hidden="true">
                  ↵
                </kbd>
              </span>
              <span className="bascule__charge" aria-hidden="true" />
              <Icone nom="coche" className="bascule__coche" aria-hidden="true" />
              <span className="visuellement-cache" aria-live="polite">
                {phase === 'charge' ? 'Envoi…' : phase === 'coche' ? 'Parti.' : ''}
              </span>
            </span>
          </Bouton>
        </div>
      </div>

      {probleme?.ou === 'accord' && (
        <p id={`${ids.accord}-erreur`} className="champ__erreur" role="alert">
          <Icone nom="attention" className="bouton__icone" />
          <span>{probleme.texte}</span>
        </p>
      )}
      {probleme?.ou === 'limite' && <MessageEtat ton="attente">{probleme.texte}</MessageEtat>}
      {probleme?.ou === 'indisponible' && <MessageEtat ton="erreur">{probleme.texte}</MessageEtat>}

      <p id={`${ids.accord}-note`} className="avertissement">
        <Icone nom="info" className="avertissement__icone" />
        <span>
          Ton message ne pourra pas être effacé. Il est partagé avec les trois binômes et envoyé à
          un service d’IA externe, qui peut le conserver. N’écris aucune donnée personnelle, ni sur
          toi ni sur quelqu’un d’autre.
        </span>
      </p>
    </Panneau>
  );
}
