// Lecture d'un message écrit dans l'essai, SANS IA : on cherche des mots connus dans le texte.
// Elle sert seulement à essayer la ville avec ses propres phrases. Sur la chaîne, c'est l'IA qui lit
// (src/ia/prompt.ts). Mêmes valeurs et mêmes repères que la charte : sans indice, l'émotion est
// « neutre » et le lieu « repere ». L'ironie et les tournures rares lui échappent.
// L'extension .js est voulue : les tests (nodenext) importent aussi ce fichier.
import type { Emotion, Famille, Valeurs } from './balades.js';

/** Sans accent. « mot* » : tous les mots qui commencent ainsi ; « mot » : ce mot seulement. */
const MOTS_EMOTION: [Exclude<Emotion, 'neutre'>, string][] = [
  [
    'joie',
    'marier marie maries mariage* noces fiancailles heureu* content contente* joie joyeu* bonheur ' +
      'ador* aime* amour* amoureu* genial* super reussi* gagne* victoire* fete* danse* rire* rigol* ' +
      'souri* merci bravo beau belle* magnifique* vacances anniversaire* naissance bebe* champion* ' +
      'fier fiere* hate youpi parfait* excellent* sympa kiff* drole* marrant* mdr lol bien',
  ],
  [
    'tristesse',
    'triste* pleure* manque* seul seule perdu* mort morte* deces decede* deuil tombe adieu quitte* ' +
      'rupture rompu disparu* chagrin malheur* deprim* larme* regrett* nostalg* enterre*',
  ],
  [
    'colere',
    'colere* enerv* rage furieu* haine deteste* hais marre honte* scandal* injust* insult* menti ' +
      'mensonge* trahi* insupportable* putain merde revolt* crie* hurle*',
  ],
  [
    'peur',
    'peur* angoiss* stress* inquiet* panique* terrifi* effray* cauchemar* crains craint danger* ' +
      'menace* tremble* flipp*',
  ],
  [
    'surprise',
    'surpris* incroyable* wow waouh ouah etonn* inattendu* soudain* hallucin* bizarre* etrange*',
  ],
  [
    'degout',
    'degout* beurk sale sales pue puent poubelle* ordure* vomi* ecoeur* lasse* fatigue* ennui* nul ' +
      'nulle* moche* bof flemme',
  ],
];
const MOTS_LIEU: [Famille, string][] = [
  ['culte', 'eglise* cathedrale* priere* prier dieu foi messe* cloche* mosquee* temple* mariage*'],
  ['cimetiere', 'mort morte* deces decede* tombe tombes deuil enterre* cimetiere*'],
  [
    'nature',
    'arbre* fleur* chien* chat chats chaton* oiseau* pigeon* foret* parc parcs jardin* printemps ' +
      'automne hiver soleil animal animaux montagne* taureau*',
  ],
  ['art', 'film* musee* theatre* peint* dessin* reve* cinema* photo* spectacle* poeme* tableau*'],
  [
    'commerce',
    'halles achet* achat* courses magasin* argent euro* prix travail* boulot bureau* patron* ' +
      'reunion* restaurant* resto* mange* repas cafe* pizza* boulanger* client* payer paye* ' +
      'caissier* caissiere*',
  ],
  [
    'savoir',
    'ecole* cours prof profs professeur* examen* bac devoirs etudi* universite* lycee* college* iut ' +
      'code* ordinateur* ia blockchain livre* appren* compris maths projet* soutenance* mediatheque*',
  ],
  [
    'fete',
    'marier marie maries mariage* noces fete* danse* soiree* concert* musique* chante* chanson* ' +
      'match* foot* rugby sport* anniversaire* bar bars biere* vacances joue* jeu jeux feria*',
  ],
  ['repere', 'ville* rue rues train* bus route* voiture* permis gare* mairie maire voyage* velo*'],
  [
    'habitat',
    'maison* appart* famille* mere pere frere* soeur* maman papa voisin* loyer* cuisine* lit ' +
      'chambre* enfant* bebe* escalier*',
  ],
  [
    'eau',
    'eau eaux pluie* pleut pleuv* riviere* mer plage* canal orb bateau* piscine* nage* inond*',
  ],
];
const EMOJIS: [Exclude<Emotion, 'neutre'>, RegExp][] = [
  ['joie', /[😀😁😂🤣😊😍🥰😄😆🥳🎉💍👰🤵❤💕💖👏]/u],
  ['tristesse', /[😢😭😞😔💔🥲]/u],
  ['colere', /[😡😠🤬]/u],
  ['peur', /[😱😨😰]/u],
  ['surprise', /[😮😲🤯]/u],
  ['degout', /[🤢🤮🙄😒]/u],
];
const FORCE = 'tres trop tellement vraiment super hyper jamais toujours grave enorme* fou folle*';
const ACTION = 'crie* hurle* cours court* saute* danse* explos* vite fonce*';
const IMPOSSIBLE = 'licorne* extraterrestre* dragon* fantome* dinosaure* zombie* martien* sirene*';
const NEGATION = new Set(['pas', 'aucun', 'aucune', 'sans']);

const dans = (liste: string, mot: string) =>
  liste.split(' ').some((m) => (m.endsWith('*') ? mot.startsWith(m.slice(0, -1)) : m === mot));

const borne = (v: number) => Math.min(1, Math.max(0, v));

export function lireSansIA(texte: string): Valeurs {
  const propre = texte
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/œ/g, 'oe')
    .replace(/\bmorte?s? de rire\b/g, 'rire');
  const mots = propre.match(/[a-z]+/g) ?? [];

  // l'émotion qui a le plus d'indices ; à égalité, la première rencontrée
  const indices = new Map<Emotion, number>();
  const compter = (e: Emotion) => indices.set(e, (indices.get(e) ?? 0) + 1);
  mots.forEach((mot, i) => {
    const nie =
      mots.slice(Math.max(0, i - 2), i).some((m) => NEGATION.has(m)) ||
      (/^(aime|ador)/.test(mot) && mots[i + 1] === 'pas');
    for (const [e, liste] of MOTS_EMOTION) {
      if (!dans(liste, mot)) continue;
      // « pas content » est triste ; « pas peur » ne dit rien
      if (!nie) compter(e);
      else if (e === 'joie') compter('tristesse');
    }
  });
  for (const [e, signes] of EMOJIS) if (signes.test(texte)) compter(e);
  let emotion: Emotion = 'neutre';
  for (const [e, n] of indices) if (n > (indices.get(emotion) ?? 0)) emotion = e;

  // les lieux, du plus d'indices au moins ; à égalité, l'ordre de la charte
  const lieux = MOTS_LIEU.map(
    ([lieu, liste]) => [lieu, mots.filter((m) => dans(liste, m)).length] as const,
  )
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);

  const exclame = (texte.match(/!/g) ?? []).length;
  const majuscules = /\p{Lu}{4,}/u.test(texte);
  const fort = mots.some((m) => dans(FORCE, m));
  const cri = exclame > 0 || majuscules;
  const intensite = emotion === 'neutre' ? 0 : borne(0.5 + (fort ? 0.25 : 0) + (cri ? 0.25 : 0));
  const signe = {
    joie: 1,
    surprise: 0,
    neutre: 0,
    tristesse: -1,
    colere: -1,
    peur: -1,
    degout: -1,
  };
  return {
    lieu: lieux[0]?.[0] ?? 'repere',
    lieu_secondaire: lieux[1]?.[0] ?? 'aucun',
    emotion,
    valence: signe[emotion] * (intensite > 0.5 ? 1 : 0.5) || 0,
    intensite,
    energie: borne(
      (emotion === 'neutre' ? 0 : 0.25) +
        (cri ? 0.25 : 0) +
        (exclame > 2 || majuscules ? 0.25 : 0) +
        (mots.some((m) => dans(ACTION, m)) ? 0.25 : 0),
    ),
    tension: emotion === 'colere' ? 0.75 : emotion === 'peur' ? 0.5 : 0,
    absurdite: mots.some((m) => dans(IMPOSSIBLE, m)) ? 1 : /\bet si\b/.test(propre) ? 0.75 : 0,
  };
}
