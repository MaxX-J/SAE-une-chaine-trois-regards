// Champ message : libellé, zone d'écriture, aide, compteur en points de code et erreur écrite sous
// le champ, avec un signe. Le texte n'est jamais effacé par une erreur.
import { useId, type Ref, type TextareaHTMLAttributes } from 'react';
import { Icone } from './Icone';

export interface ChampMessageProps extends Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  'aria-describedby' | 'aria-invalid'
> {
  libelle: string;
  aide?: string;
  /** Nombre de caractères utilisés (points de code) et maximum. */
  utilises: number;
  maximum: number;
  erreur?: string | null;
  ref?: Ref<HTMLTextAreaElement>;
}

export function ChampMessage({
  libelle,
  aide,
  utilises,
  maximum,
  erreur,
  id,
  ref,
  ...zone
}: ChampMessageProps) {
  const auto = useId();
  const idZone = id ?? `${auto}-zone`;
  const ids = { aide: `${auto}-aide`, compteur: `${auto}-compteur`, erreur: `${auto}-erreur` };
  const reste = maximum - utilises;
  const trop = reste < 0;
  // Annoncé au lecteur d'écran seulement près de la limite, pour ne pas parler à chaque lettre.
  const annonce = trop ? `${-reste} de trop.` : reste <= 20 ? `Il t’en reste ${reste}.` : '';

  // Comme dans Figma : l'erreur prend la place de l'aide sous le champ.
  const avecAide = aide && !erreur;
  const decrit = [erreur && ids.erreur, avecAide && ids.aide, ids.compteur]
    .filter(Boolean)
    .join(' ');
  return (
    <div className="champ">
      <label className="champ__libelle" htmlFor={idZone}>
        {libelle}
      </label>
      <textarea
        id={idZone}
        ref={ref}
        className="champ__zone"
        aria-describedby={decrit}
        aria-invalid={erreur ? true : undefined}
        {...zone}
      />
      {erreur && (
        <p id={ids.erreur} className="champ__erreur" role="alert">
          <Icone nom="attention" className="bouton__icone" />
          <span>{erreur}</span>
        </p>
      )}
      {avecAide && (
        <p id={ids.aide} className="champ__aide">
          {aide}
        </p>
      )}
      <p
        id={ids.compteur}
        className={trop ? 'champ__compteur champ__compteur--trop' : 'champ__compteur'}
      >
        <span aria-hidden="true">
          {utilises} / {maximum}
          {trop && ` · ${-reste} de trop`}
        </span>
        <span className="visuellement-cache">
          {utilises} caractères sur {maximum}.
        </span>
      </p>
      <p className="visuellement-cache" aria-live="polite">
        {annonce}
      </p>
    </div>
  );
}
