// L'interface posée sur la ville (bible DA, partie 8) : champ message, statut, carte de la balade,
// liste accessible et légende. Aucun dessin 3D ici : main.ts donne les balades, ce fichier les écrit.
// Jamais la couleur seule : chaque émotion a son motif et son nom, chaque quartier son humeur écrite.
import type { Balade, EtatMessage, EtatQuartier } from './balades';
import {
  deJour,
  EMOTIONS,
  GRIS_ATTENTE,
  LISERE,
  motifEncre,
  PAPIER,
  TRACE_NUIT,
  type Emotion,
} from './palette';
import { enMots, joue } from './scenes';

export const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;

export const NOM: Record<Emotion, string> = {
  joie: 'Joie',
  tristesse: 'Tristesse',
  colere: 'Colère',
  peur: 'Peur',
  surprise: 'Surprise',
  degout: 'Dégoût',
  neutre: 'Neutre',
};
const MOTIF: Record<Emotion, string> = {
  joie: 'trait épais',
  tristesse: 'longs tirets',
  colere: 'tirets courts',
  peur: 'points',
  surprise: 'tiret et point',
  degout: 'double trait',
  neutre: 'trait fin',
};
const LUMIERE = { 0: 'jour', 0.5: 'crépuscule', 1: 'nuit' } as const;

/** Un signe et un mot (design system v1.1, les mêmes que la page d'écriture). */
const STATUT = {
  en_attente: ['◌', 'En attente'],
  bloc: ['▣', 'Dans un bloc'],
  lu: ['✓', 'Lu par l’IA'],
  essai: ['✓', 'Lu sans IA, pour l’essai'],
  confirme: ['✓✓', 'Confirmé'],
  masque: ['–', 'Masqué'],
} as const;
export type Statut = keyof typeof STATUT;

function el<K extends keyof HTMLElementTagNameMap>(
  nom: K,
  classe = '',
  texte?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(nom);
  if (classe) e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
}

/** Le motif d'une émotion, le même que sur la carte : à gauche de jour, à droite de nuit. */
function motifSvg(e: Emotion, attente = false): string {
  const jour = attente ? GRIS_ATTENTE : deJour(e, 0.75);
  const nuit = TRACE_NUIT[e];
  const marques: Partial<Record<Emotion, string>> = {
    tristesse: '10 9',
    colere: '3 7',
    peur: '0.1 7',
    surprise: '9 7 0.1 7',
  };
  const ep = attente ? 1.5 : e === 'neutre' ? 3 : 7;
  const trait = (c: string, x0: number, x1: number) => {
    const base = `fill="none" stroke-linecap="round"`;
    const ligne = `M${x0} 12H${x1}`;
    const bord = `<path d="${ligne}" ${base} stroke="${LISERE}" stroke-width="${ep + 2.4}"/>`;
    if (e === 'degout' && !attente)
      return `${bord}<path d="M${x0} 9.6H${x1}M${x0} 14.4H${x1}" ${base} stroke="${c}" stroke-width="2.4"/>`;
    const m = attente ? undefined : marques[e];
    const ton = motifEncre(c) ? LISERE : PAPIER;
    const motif = m
      ? `<path d="M${x0 + 2} 12H${x1 - 1}" ${base} stroke="${ton}" stroke-width="3" stroke-dasharray="${m}"/>`
      : '';
    return `${bord}<path d="${ligne}" ${base} stroke="${c}" stroke-width="${ep}"/>${motif}`;
  };
  return `<svg class="motif" viewBox="0 0 96 24" width="96" height="24" aria-hidden="true"><rect width="96" height="24" rx="6" fill="#E8DFCB"/><path d="M48 0h42a6 6 0 0 1 6 6v12a6 6 0 0 1-6 6H48z" fill="${LISERE}"/>${trait(jour, 8, 40)}${trait(nuit, 56, 88)}</svg>`;
}

const km = (m: number) =>
  `${(m / 1000).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;
const etapes = (n: number) => `${n} étape${n > 1 ? 's' : ''}`;

/** « nuit, tristesse » : l'humeur d'un quartier, toujours écrite. */
export function humeur(q: EtatQuartier): string {
  if (!q.messages) return 'jour, aucun message';
  return `${LUMIERE[q.nuit]}, ${NOM[q.emotion ?? 'neutre'].toLowerCase()}`;
}

export function statutDe(m: { etat: EtatMessage; confirme?: boolean; bloc?: number }): Statut {
  if (m.etat === 'masque') return 'masque';
  if (m.confirme) return 'confirme';
  if (m.etat === 'lu') return 'lu';
  return m.bloc === undefined ? 'en_attente' : 'bloc';
}
function statut(s: Statut): HTMLElement {
  const [signe, mot] = STATUT[s];
  const e = el('span', `statut statut-${s}`);
  const i = el('span', 'statut-signe', signe);
  i.setAttribute('aria-hidden', 'true');
  e.append(i, mot);
  return e;
}

// ---------- la carte de la balade ----------

export function montrerCarte(
  b: Balade | null,
  o: { inventes: boolean; quartier?: { nom: string; etat: EtatQuartier }; vide: boolean },
) {
  const boite = $('carteCorps');
  boite.replaceChildren();
  $('carteFermer').hidden = !b;
  if (!b) {
    boite.append(
      el('p', 'vide', o.vide ? 'Aucune balade pour l’instant' : 'Choisis une balade sur la carte'),
    );
    return;
  }
  const m = b.message;
  if (m.etat === 'masque') {
    boite.append(
      el('h2', '', 'Message masqué'),
      el('p', '', 'Sa balade et ses effets ont disparu. Un volet fermé reste dans le quartier.'),
      statut('masque'),
    );
    return;
  }
  boite.append(el('h2', '', b.titre));
  const e = b.valeurs.emotion;
  const ligne = el('p', 'emotion');
  if (m.etat === 'attente') {
    ligne.innerHTML = motifSvg('neutre', true);
    ligne.append(el('span', '', 'Pas encore lu : couleurs demain au plus tard'));
  } else {
    ligne.innerHTML = motifSvg(e);
    const mots = el('span', '', NOM[e]);
    mots.append(el('small', '', m.etat === 'echec' ? 'l’IA n’a pas su le lire' : MOTIF[e]));
    ligne.append(mots);
  }
  boite.append(ligne);
  if (m.etat === 'lu') boite.append(el('p', 'joue', enMots(b)));
  if (m.texte) boite.append(el('blockquote', '', m.texte));
  const liste = el('ol', 'etapes');
  liste.setAttribute('aria-label', 'Étapes');
  for (const x of b.etapes) liste.append(el('li', '', x.nom));
  boite.append(liste);
  const details = el('dl');
  const ajouter = (nom: string, valeur: string | Node) => {
    const d = el('dd');
    d.append(valeur);
    details.append(el('dt', '', nom), d);
  };
  ajouter('Distance', km(b.distance));
  if (o.quartier) ajouter('Quartier', `${o.quartier.nom} : ${humeur(o.quartier.etat)}`);
  ajouter('Empreinte', el('code', '', `${m.id.slice(0, 12)}…`));
  // dans l'essai, aucune IA n'a lu le message : on ne le laisse pas croire
  const s = statutDe(m);
  boite.append(details, statut(o.inventes && s === 'lu' ? 'essai' : s));
}

// ---------- la liste accessible ----------

let listeEcrite: string | null = null;

export function majListe(
  balades: readonly Balade[],
  choisie: string | null,
  choisir: (id: string) => void,
) {
  $('listeNombre').textContent = String(balades.length);
  const boite = $('listeCorps');
  // rien de neuf : on change seulement la ligne choisie, pour garder le focus et le défilement
  const signature = balades.map((b) => b.message.id + b.message.etat).join();
  if (signature === listeEcrite) {
    for (const l of boite.querySelectorAll<HTMLElement>('.ligne'))
      l.setAttribute('aria-pressed', String(l.dataset.id === choisie));
    return;
  }
  listeEcrite = signature;
  const focus = (document.activeElement as HTMLElement | null)?.dataset.id;
  const haut = boite.scrollTop;
  if (!balades.length) {
    boite.replaceChildren(el('p', 'vide', 'Aucune balade pour l’instant'));
    return;
  }
  const liste = el('ol');
  for (const b of [...balades].reverse()) {
    const li = el('li');
    const bouton = el('button', 'ligne');
    bouton.type = 'button';
    bouton.dataset.id = b.message.id;
    bouton.setAttribute('aria-pressed', String(b.message.id === choisie));
    const masque = b.message.etat === 'masque';
    bouton.append(el('strong', '', masque ? 'Message masqué' : b.titre));
    if (!masque) {
      const mot = b.message.etat === 'attente' ? 'Pas encore lu' : NOM[b.valeurs.emotion];
      bouton.append(el('span', '', `${mot}, ${etapes(b.etapes.length)}, ${km(b.distance)}`));
    }
    bouton.addEventListener('click', () => choisir(b.message.id));
    li.append(bouton);
    liste.append(li);
  }
  boite.replaceChildren(liste);
  boite.scrollTop = haut;
  if (focus)
    boite.querySelector<HTMLElement>(`[data-id="${focus}"]`)?.focus({ preventScroll: true });
}

// ---------- la légende ----------

export function ecrireLegende() {
  $('emotions').innerHTML = EMOTIONS.map(
    (e) =>
      `<li>${motifSvg(e)}<span>${NOM[e]}, <small>${MOTIF[e]}</small><small class="joue">${joue(e)}</small></span></li>`,
  ).join('');
}

export function majQuartiers(quartiers: { nom: string; etat: EtatQuartier }[]) {
  $('quartiers').replaceChildren(
    ...quartiers.map(({ nom, etat }) => {
      const li = el('li');
      const signe = el('span', `lumiere lumiere-${LUMIERE[etat.nuit].replace('é', 'e')}`);
      signe.setAttribute('aria-hidden', 'true');
      const mots = el('span', '', nom);
      mots.append(el('small', '', humeur(etat)));
      li.append(signe, mots);
      return li;
    }),
  );
}

// ---------- le statut du message envoyé ----------

export function montrerStatut(s: Statut | null, texte = '') {
  const boite = $('statut');
  boite.replaceChildren();
  if (s) boite.append(statut(s), el('span', '', texte));
}

// ---------- le chargement, en quatre étapes ----------

const ETAPES = ['terrain', 'chantier', 'facades', 'habitants'] as const;
export async function etapeChargement(nom: (typeof ETAPES)[number]) {
  const ici = ETAPES.indexOf(nom);
  ETAPES.forEach((e, i) => {
    const li = $(`charge-${e}`);
    li.dataset.etat = i < ici ? 'fait' : i === ici ? 'cours' : 'venir';
    if (i === ici) li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
  });
  // laisser le navigateur peindre avant le calcul suivant
  await new Promise((r) => setTimeout(r, 30));
}

// ---------- les tiroirs (téléphone et tablette) ----------

export type Tiroir = 'carte' | 'liste' | 'legende';
export function ouvrirTiroir(nom: Tiroir | null) {
  if (nom) document.body.dataset.tiroir = nom;
  else delete document.body.dataset.tiroir;
  for (const b of document.querySelectorAll<HTMLElement>('[data-ouvre]'))
    b.setAttribute('aria-expanded', String(b.dataset.ouvre === nom));
}
