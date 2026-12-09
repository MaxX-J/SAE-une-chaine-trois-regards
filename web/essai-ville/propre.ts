// Essai « plus propre » (09/12) : huit retouches de lisibilité, couleurs inchangées.
// ?propre=0 rend l'essai tel qu'il était avant, pour comparer. Lu une fois au chargement :
// les shaders en dépendent à la compilation.
export const PROPRE = new URLSearchParams(location.search).get('propre') !== '0';

/** Paliers de zoom de la bible (px d'écran par px de SVG) : ville, quartier, lieu. */
export const ZOOM_QUARTIER = 0.25;
export const ZOOM_LIEU = 0.7;
