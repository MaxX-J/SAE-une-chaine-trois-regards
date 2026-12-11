// ESSAI REFONTE · La bibliothèque : toutes les balades de la chaîne, des trois nœuds.
// S'ouvre par la pilule flottante en bas de l'écran (ou la touche « / »). Recherche dans le texte
// et par numéro de balade ; filtres par nœud, par état et par émotion ; tri récent ou ancien.
//
// DONNÉES D'ESSAI : l'API de l'application ne sait pas encore lister la chaîne. Le nœud, lui, le
// sait (Noeud.blocs) : il faudra une route GET /api/balades. En attendant, on essaie
// /api/balades et, si elle n'existe pas, on montre des balades inventées, signalées comme telles.
//
// Pas de nom d'auteur : la spec commune l'a écarté (« un pseudo libre, qui peut être une donnée
// personnelle », partie 2.1). Chaque balade a un numéro, celui de son ordre dans la chaîne.
import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';

export type Emotion = 'joie' | 'tristesse' | 'colere' | 'peur' | 'surprise' | 'degout' | 'neutre';
type EtatBalade = 'en_attente' | 'dans_un_bloc' | 'confirme' | 'lu';
type Noeud = 'noeud-a' | 'noeud-b' | 'noeud-c';

export interface Balade {
  numero: number;
  id: string;
  node: Noeud;
  timestamp: number;
  content: string;
  etat: EtatBalade;
  emotion?: Emotion;
  masque?: boolean;
}

const NOTRE_NOEUD: Noeud = 'noeud-b';

/** Palette v3.2, émotions au cran 0,75. */
export const COULEUR_EMOTION: Record<Emotion, string> = {
  joie: '#F2B134',
  tristesse: '#4F6FA8',
  colere: '#C8413A',
  peur: '#5E3C8A',
  surprise: '#2FA3A0',
  degout: '#9AA53A',
  neutre: '#9A948A',
};

const NOM_EMOTION: Record<Emotion, string> = {
  joie: 'Joie',
  tristesse: 'Tristesse',
  colere: 'Colère',
  peur: 'Peur',
  surprise: 'Surprise',
  degout: 'Dégoût',
  neutre: 'Neutre',
};

const NOM_ETAT: Record<EtatBalade, string> = {
  en_attente: 'En attente',
  dans_un_bloc: 'Dans un bloc',
  confirme: 'Confirmé',
  lu: 'Lu par l’IA',
};

const NOM_NOEUD: Record<Noeud, string> = {
  'noeud-a': 'Nœud A',
  'noeud-b': 'Nœud B',
  'noeud-c': 'Nœud C',
};

/* ---------- Données d'essai ---------- */
const PHRASES: [string, Emotion][] = [
  ['Il pleut sur Béziers ce matin, et les pavés de la rue Française brillent.', 'tristesse'],
  ['Un pigeon a volé mon croissant devant la cathédrale.', 'surprise'],
  ['Les platanes du plateau des Poètes sentent la pluie.', 'neutre'],
  ['J’ai enfin réussi mon permis, je fais le tour des allées en klaxonnant.', 'joie'],
  ['Le bus 12 est encore en retard, troisième fois cette semaine.', 'colere'],
  ['La nuit, le pont Vieux fait un peu peur quand il n’y a personne.', 'peur'],
  ['Les arènes vides en hiver, c’est presque plus beau que pendant la feria.', 'joie'],
  ['Une odeur de friture partout aux halles, j’ai fui.', 'degout'],
  ['Ce matin, sur les allées Paul-Riquet, un musicien jouait pour les pigeons.', 'joie'],
  ['Le canal du Midi brille sous la lune, on dirait un miroir.', 'surprise'],
  [
    'Mon grand-père me racontait les vendanges, je pense à lui en passant aux Neuf Écluses.',
    'tristesse',
  ],
  ['Idée folle : repeindre tous les volets de la ville en jaune.', 'surprise'],
  ['Il fait 30 degrés en octobre, rien ne va.', 'colere'],
  ['Le marché du vendredi, les fraises, le soleil. Parfait.', 'joie'],
  ['J’ai croisé un chat roux qui m’a suivi jusqu’à la gare.', 'neutre'],
  ['Les cloches de Saint-Nazaire m’ont réveillé, je n’ai rien dit.', 'neutre'],
];

function demo(): Balade[] {
  const maintenant = Date.now();
  const noeuds: Noeud[] = ['noeud-a', 'noeud-b', 'noeud-c'];
  return Array.from({ length: 42 }, (_, i) => {
    const [content, emotion] = PHRASES[(i * 7) % PHRASES.length]!;
    const age = 1000 * 60 * (i * 23 + ((i * 13) % 17)); // croissant : numéro et date vont ensemble
    const etat: EtatBalade =
      i < 2 ? 'en_attente' : i < 4 ? 'dans_un_bloc' : i < 9 ? 'confirme' : 'lu';
    const numero = 128 - i;
    return {
      numero,
      id: (numero * 2654435761).toString(16).padStart(12, '0').slice(0, 12),
      node: noeuds[(i * 5) % 3]!,
      timestamp: maintenant - age,
      content,
      etat,
      emotion: etat === 'lu' ? emotion : undefined,
      masque: i === 17,
    };
  });
}

/* ---------- Petites aides ---------- */
const sansAccents = (t: string) =>
  t
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

function ilYa(t: number) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'à l’instant';
  const m = Math.round(s / 60);
  if (m < 60) return `il y a ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `il y a ${h} h`;
  const j = Math.round(h / 24);
  return `il y a ${j} j`;
}

/** Miniature : un petit bâtiment isométrique, coloré par l'émotion une fois lu. */
function Miniature({ b }: { b: Balade }) {
  const c = b.emotion ? COULEUR_EMOTION[b.emotion] : '#5c5a66';
  const h = 2 + (b.numero % 3);
  const etage = (k: number) => {
    const y = 34 - k * 8;
    return (
      <g key={k}>
        <polygon points={`12,${y} 24,${y + 6} 24,${y - 2} 12,${y - 8}`} fill="#E2D2B2" />
        <polygon points={`24,${y + 6} 36,${y} 36,${y - 8} 24,${y - 2}`} fill="#b9ab90" />
        <rect
          x="16"
          y={y - 4}
          width="3"
          height="3"
          fill={b.etat === 'lu' ? '#FFCF86' : '#1C2140'}
        />
        <rect
          x="29"
          y={y - 4}
          width="3"
          height="3"
          fill={b.etat === 'lu' ? '#FFCF86' : '#1C2140'}
        />
      </g>
    );
  };
  const yt = 34 - (h - 1) * 8 - 8;
  return (
    <svg className="biblio__miniature" viewBox="0 0 48 48" aria-hidden="true">
      <ellipse cx="24" cy="40" rx="16" ry="5" fill={c} opacity="0.35" />
      {Array.from({ length: h }, (_, k) => etage(k))}
      <polygon
        points={`12,${yt} 24,${yt - 6} 36,${yt} 24,${yt + 6}`}
        fill={b.emotion ? c : '#C46A43'}
      />
    </svg>
  );
}

type FiltreNoeud = 'tous' | Noeud;
type FiltreEtat = 'tous' | 'en_cours' | 'confirme' | 'lu';

export function Bibliotheque() {
  const [ouverte, setOuverte] = useState(false);
  const [balades, setBalades] = useState<Balade[] | null>(null);
  const [essai, setEssai] = useState(false);
  const [recherche, setRecherche] = useState('');
  const [noeud, setNoeud] = useState<FiltreNoeud>('tous');
  const [etat, setEtat] = useState<FiltreEtat>('tous');
  const [emotions, setEmotions] = useState<Set<Emotion>>(new Set());
  const [tri, setTri] = useState<'recent' | 'ancien'>('recent');
  const dialogue = useRef<HTMLDialogElement>(null);
  const champ = useRef<HTMLInputElement>(null);

  // Chargement : la vraie route si elle existe, sinon les données d'essai.
  useEffect(() => {
    let vivant = true;
    fetch('/api/balades')
      .then((r) => (r.ok ? (r.json() as Promise<Balade[]>) : Promise.reject(new Error())))
      .then((b) => vivant && setBalades(b))
      .catch(() => {
        if (!vivant) return;
        setEssai(true);
        setBalades(demo());
      });
    return () => {
      vivant = false;
    };
  }, []);

  // « / » ouvre la bibliothèque, comme une recherche.
  useEffect(() => {
    const touche = (e: KeyboardEvent) => {
      const cible = e.target as HTMLElement;
      if (e.key === '/' && !ouverte && !/INPUT|TEXTAREA/.test(cible.tagName)) {
        e.preventDefault();
        ouvrir();
      }
    };
    window.addEventListener('keydown', touche);
    return () => window.removeEventListener('keydown', touche);
  });

  function ouvrir() {
    dialogue.current?.showModal();
    setOuverte(true);
    requestAnimationFrame(() => champ.current?.focus());
  }

  // Fermeture animée, pilotée ici : la sortie joue, puis le dialogue se ferme. On ne compte pas sur
  // les transitions de « display » (allow-discrete), absentes de certains navigateurs.
  function fermer() {
    const d = dialogue.current;
    if (!d?.open || d.dataset.fermeture) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return d.close();
    d.dataset.fermeture = 'oui';
    window.setTimeout(() => {
      delete d.dataset.fermeture;
      d.close();
    }, 420);
  }

  const resultat = useMemo(() => {
    if (!balades) return [];
    const q = sansAccents(recherche.trim().replace(/^n[°o]\s*/i, ''));
    return balades
      .filter((b) => noeud === 'tous' || b.node === noeud)
      .filter((b) =>
        etat === 'tous'
          ? true
          : etat === 'en_cours'
            ? b.etat === 'en_attente' || b.etat === 'dans_un_bloc'
            : etat === 'confirme'
              ? b.etat === 'confirme'
              : b.etat === 'lu',
      )
      .filter((b) => emotions.size === 0 || (b.emotion && emotions.has(b.emotion)))
      .filter((b) => {
        if (!q) return true;
        if (/^\d+$/.test(q)) return String(b.numero).startsWith(q);
        return !b.masque && sansAccents(b.content).includes(q);
      })
      .sort((a, b) => (tri === 'recent' ? b.timestamp - a.timestamp : a.timestamp - b.timestamp));
  }, [balades, recherche, noeud, etat, emotions, tri]);

  const basculerEmotion = (e: Emotion) =>
    setEmotions((s) => {
      const n = new Set(s);
      if (n.has(e)) n.delete(e);
      else n.add(e);
      return n;
    });

  const filtresActifs =
    (noeud !== 'tous' ? 1 : 0) + (etat !== 'tous' ? 1 : 0) + emotions.size + (recherche ? 1 : 0);

  const toutEffacer = () => {
    setRecherche('');
    setNoeud('tous');
    setEtat('tous');
    setEmotions(new Set());
  };

  return (
    <>
      <button type="button" className="pilule" onClick={ouvrir} aria-haspopup="dialog">
        <span className="pilule__pile" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        Bibliothèque
        {balades && <span className="pilule__compte">{balades.length}</span>}
        <kbd className="pilule__touche" aria-hidden="true">
          /
        </kbd>
      </button>

      <dialog
        ref={dialogue}
        className="biblio"
        aria-labelledby="biblio-titre"
        onClose={() => setOuverte(false)}
        onCancel={(e) => {
          // Échap : on garde la main pour jouer la sortie.
          e.preventDefault();
          fermer();
        }}
        onClick={(e) => e.target === e.currentTarget && fermer()}
      >
        <div className="biblio__feuille">
          <header className="biblio__tete">
            <div className="biblio__titre-ligne">
              <h2 id="biblio-titre" className="biblio__titre">
                Bibliothèque
              </h2>
              <button
                type="button"
                className="biblio__fermer"
                onClick={fermer}
                aria-label="Fermer la bibliothèque"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
            <p className="biblio__intro">
              Toutes les balades de la chaîne, écrites sur les trois nœuds.
              {essai && (
                <span className="biblio__essai">
                  {' '}
                  Données d’essai : la route de l’API n’existe pas encore.
                </span>
              )}
            </p>

            <label className="biblio__recherche">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="11" cy="11" r="6.5" />
                <path d="M16 16l4.5 4.5" />
              </svg>
              <span className="visuellement-cache">Rechercher une balade</span>
              <input
                ref={champ}
                type="search"
                placeholder="Un mot, un lieu, ou un numéro de balade"
                value={recherche}
                onChange={(e) => setRecherche(e.target.value)}
              />
            </label>

            <div className="biblio__filtres">
              <div className="segment" role="radiogroup" aria-label="Nœud">
                {(['tous', 'noeud-a', 'noeud-b', 'noeud-c'] as FiltreNoeud[]).map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={noeud === n}
                    className="segment__choix"
                    onClick={() => setNoeud(n)}
                  >
                    {n === 'tous' ? 'Tous' : NOM_NOEUD[n].replace('Nœud ', '')}
                    {n === NOTRE_NOEUD && <span className="segment__nous"> · nous</span>}
                  </button>
                ))}
              </div>

              <div className="segment" role="radiogroup" aria-label="État">
                {(
                  [
                    ['tous', 'Tout'],
                    ['en_cours', 'En cours'],
                    ['confirme', 'Confirmé'],
                    ['lu', 'Lu'],
                  ] as [FiltreEtat, string][]
                ).map(([v, nom]) => (
                  <button
                    key={v}
                    type="button"
                    role="radio"
                    aria-checked={etat === v}
                    className="segment__choix"
                    onClick={() => setEtat(v)}
                  >
                    {nom}
                  </button>
                ))}
              </div>
            </div>

            <div className="biblio__emotions" role="group" aria-label="Émotion">
              {(Object.keys(COULEUR_EMOTION) as Emotion[]).map((e) => (
                <button
                  key={e}
                  type="button"
                  className="puce"
                  aria-pressed={emotions.has(e)}
                  style={{ '--teinte': COULEUR_EMOTION[e] } as React.CSSProperties}
                  onClick={() => basculerEmotion(e)}
                >
                  <span className="puce__point" aria-hidden="true" />
                  {NOM_EMOTION[e]}
                </button>
              ))}
            </div>

            <div className="biblio__barre">
              <p className="biblio__compte" aria-live="polite">
                {resultat.length} balade{resultat.length > 1 ? 's' : ''}
              </p>
              {filtresActifs > 0 && (
                <button type="button" className="biblio__effacer" onClick={toutEffacer}>
                  Effacer les filtres
                </button>
              )}
              <button
                type="button"
                className="biblio__tri"
                onClick={() => setTri((t) => (t === 'recent' ? 'ancien' : 'recent'))}
              >
                {tri === 'recent' ? 'Plus récentes' : 'Plus anciennes'}
                <span aria-hidden="true">{tri === 'recent' ? '↓' : '↑'}</span>
              </button>
            </div>
          </header>

          {resultat.length === 0 ? (
            <div className="biblio__vide">
              <p className="biblio__vide-titre">Aucune balade ne correspond.</p>
              <p>Essaie un autre mot, ou retire un filtre.</p>
              <button type="button" className="biblio__effacer" onClick={toutEffacer}>
                Effacer les filtres
              </button>
            </div>
          ) : (
            <ol className="biblio__liste">
              {resultat.map((b, i) => (
                <li
                  key={b.id}
                  className="balade"
                  style={{ '--i': Math.min(i, 12) } as React.CSSProperties}
                >
                  <Miniature b={b} />
                  <div className="balade__corps">
                    <p className="balade__meta">
                      <span className="balade__numero">N° {b.numero}</span>
                      <span
                        className={`balade__noeud${b.node === NOTRE_NOEUD ? ' balade__noeud--nous' : ''}`}
                      >
                        {NOM_NOEUD[b.node]}
                      </span>
                      <span>{ilYa(b.timestamp)}</span>
                    </p>
                    {b.masque ? (
                      <p className="balade__texte balade__texte--masque">
                        Masqué par notre filtre (charte éditoriale).
                      </p>
                    ) : (
                      <p className="balade__texte">{b.content}</p>
                    )}
                    <p className="balade__etat">
                      <span
                        className={`balade__point balade__point--${b.etat}`}
                        style={
                          b.emotion
                            ? ({ '--teinte': COULEUR_EMOTION[b.emotion] } as React.CSSProperties)
                            : undefined
                        }
                        aria-hidden="true"
                      />
                      {NOM_ETAT[b.etat]}
                      {b.emotion && ` · ${NOM_EMOTION[b.emotion]}`}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      </dialog>
    </>
  );
}
