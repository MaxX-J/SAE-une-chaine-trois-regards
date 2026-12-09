// A01 · Page d'écriture, avec le design system v1.1 (Figma, écran « 1 Écrire » et « 5 Mobile, refus »).
// Consigne, avertissement, compteur, refus de la charte (partie 4), aide 3114 puis seconde
// confirmation, limite, serveur indisponible, puis suivi du message envoyé.
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { envoyer, lireEtat, type Etat } from './api';
import { REFUS_DU_TEXTE, TEXTES_REFUS } from './refus';
import { SuiviMessage } from './SuiviMessage';
import { LONGUEUR_MAX, erreurLocale, longueur, preparer, sansRetourALaLigne } from './texte';
import { Bouton, CarteInfo, ChampMessage, Icone, MessageEtat, Panneau, TitrePanneau } from './ui';

const CONSIGNE = 'Raconte un moment, une pensée ou une idée folle';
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

export function Ecriture() {
  const [texte, setTexte] = useState(() => sessionStorage.getItem(CLE_BROUILLON) ?? '');
  const [accord, setAccord] = useState(() => localStorage.getItem(CLE_ACCORD) === 'oui');
  const [etape, setEtape] = useState<Etape>('ecriture');
  const [probleme, setProbleme] = useState<Probleme | null>(null);
  const [envoi, setEnvoi] = useState<{ id: string; etat: Etat } | null>(null);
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
    setProbleme(p);
    setEtape('ecriture');
    requestAnimationFrame(() => {
      if (p.ou === 'champ') champ.current?.focus();
      else if (p.ou === 'accord') caseAccord.current?.focus();
      else boutonEnvoi.current?.focus();
    });
  }

  async function partir(confirmer = false) {
    setEtape('envoi');
    setProbleme(null);
    const r = await envoyer(preparer(texte), confirmer);
    if (r.ok) {
      setEnvoi({ id: r.id, etat: 'en_attente' });
      setTexte('');
      setEtape('envoye');
      return;
    }
    if (r.raison === 'aide') return setEtape('aide');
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
    setEtape('ecriture');
    requestAnimationFrame(() => champ.current?.focus());
  }

  if (etape === 'envoye' && envoi) {
    return (
      <Panneau aria-labelledby={ids.titre}>
        <TitrePanneau id={ids.titre} ref={titre}>
          Ton message est parti
        </TitrePanneau>
        <SuiviMessage id={envoi.id} etat={envoi.etat} />
        <div className="panneau__actions">
          <Bouton
            variante="secondaire"
            onClick={() => {
              setEnvoi(null);
              revenir();
            }}
          >
            Écrire un autre message
          </Bouton>
        </div>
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
            onClick={() => (aide ? setEtape('confirmation') : void partir(true))}
          >
            {aide ? 'Envoyer quand même' : 'Oui, l’envoyer'}
          </Bouton>
        </div>
      </Panneau>
    );
  }

  return (
    <Panneau as="form" onSubmit={soumettre} noValidate aria-labelledby={ids.titre}>
      <TitrePanneau id={ids.titre}>{probleme?.ou === 'champ' ? 'Presque' : CONSIGNE}</TitrePanneau>
      <p className="panneau__intro">
        Une IA lira ton message et il deviendra une balade dans Béziers.
      </p>

      <ChampMessage
        ref={champ}
        libelle="Ton message"
        aide="Une à trois phrases."
        placeholder={`${CONSIGNE}.`}
        utilises={utilises}
        maximum={LONGUEUR_MAX}
        erreur={probleme?.ou === 'champ' ? probleme.texte : null}
        rows={4}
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

      <CarteInfo variante="avertissement" titre="Avant d’envoyer">
        <p className="carte-info__texte">
          Ton message ne pourra pas être effacé. Il est partagé avec les trois binômes et envoyé à
          un service d’IA externe, qui peut le conserver. N’écris aucune donnée personnelle, ni sur
          toi ni sur quelqu’un d’autre.
        </p>
        <label className="case" htmlFor={ids.accord}>
          <input
            id={ids.accord}
            ref={caseAccord}
            className="case__boite"
            type="checkbox"
            checked={accord}
            onChange={(e) => {
              setAccord(e.target.checked);
              if (probleme?.ou === 'accord') setProbleme(null);
            }}
            aria-invalid={probleme?.ou === 'accord' ? true : undefined}
            aria-describedby={probleme?.ou === 'accord' ? `${ids.accord}-erreur` : undefined}
          />
          <span>
            <strong>J’ai compris.</strong> Mon message sera public et permanent.
          </span>
        </label>
        {probleme?.ou === 'accord' && (
          <p id={`${ids.accord}-erreur`} className="champ__erreur" role="alert">
            <Icone nom="attention" className="bouton__icone" />
            <span>{probleme.texte}</span>
          </p>
        )}
      </CarteInfo>

      {probleme?.ou === 'limite' && <MessageEtat ton="attente">{probleme.texte}</MessageEtat>}
      {probleme?.ou === 'indisponible' && <MessageEtat ton="erreur">{probleme.texte}</MessageEtat>}

      <div className="panneau__actions">
        <Bouton
          ref={boutonEnvoi}
          type="submit"
          occupe={enCours}
          aria-disabled={enCours || undefined}
        >
          {enCours ? 'Envoi…' : probleme?.ou === 'indisponible' ? 'Réessayer' : 'Partir en balade'}
        </Bouton>
      </div>
    </Panneau>
  );
}
