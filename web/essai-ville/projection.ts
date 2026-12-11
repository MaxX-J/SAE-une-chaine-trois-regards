// Projection des dessins de withRen et caméra Three.js qui la reproduit.
//
// Les SVG (manifest.json) sont en isométrique 2:1 : 10 px par mètre au sol, échelle verticale 1,12,
// x vers la droite et le bas de l'écran, y vers la gauche et le bas, z vers le haut.
//   X = (x − y) · 10        Y = (x + y) · 5 − z · 11,2      (Y vers le bas, en px)
//
// Une caméra orthographique tournée à 45° et inclinée de 30° donne exactement le 2:1 au sol,
// mais les hauteurs y sortent à 1,2247 au lieu de 1,12. On écrase donc la ville en hauteur
// (ECHELLE_Z) : le monde reste en mètres, seul le groupe « monde » est aplati.
// Le repère des SVG est « gaucher » (x et y vus d'en haut sont dans le sens inverse d'un repère 3D
// habituel) : le groupe échange aussi x et y, c'est un miroir. Dans le groupe, on reste dans le
// repère des SVG : x, y, z en mètres.
import * as THREE from 'three';

export const U = 10; // px par mètre au sol
export const ZK = 1.12; // échelle verticale des SVG
export const ELEVATION = Math.PI / 6; // 30°
export const ECHELLE_Z = ZK / (Math.SQRT2 * Math.cos(ELEVATION)); // 0,9145
/** À zoom 1, une unité de la caméra (1 m le long de l'horizontale de l'écran) vaut √2 · 10 px. */
export const PX_PAR_UNITE = Math.SQRT2 * U;

/** La formule des SVG (iso.py, Scene.P). */
export function projeterSvg(x: number, y: number, z: number): [number, number] {
  return [(x - y) * U, ((x + y) * U) / 2 - z * U * ZK];
}

/** Direction du monde vers la caméra : 45° entre +x et +y, 30° au-dessus de l'horizon. */
export const VERS_CAMERA = new THREE.Vector3(
  Math.cos(ELEVATION) / Math.SQRT2,
  Math.cos(ELEVATION) / Math.SQRT2,
  Math.sin(ELEVATION),
);

/** Matrice du groupe « monde » : repère des SVG -> repère Three.js (miroir x <-> y, hauteurs écrasées). */
export function placerMonde(g: THREE.Object3D) {
  g.matrixAutoUpdate = false;
  g.matrix.set(0, 1, 0, 0, 1, 0, 0, 0, 0, 0, ECHELLE_Z, 0, 0, 0, 0, 1);
  g.matrixWorldNeedsUpdate = true;
}

export interface Vue {
  /** Point visé au sol, en mètres. */
  cx: number;
  cy: number;
  /** px d'écran par px de SVG : 1 = les dessins à leur taille. */
  zoom: number;
}

export function creerCamera(): THREE.OrthographicCamera {
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 40000);
  cam.up.set(0, 0, 1);
  return cam;
}

export function cadrer(cam: THREE.OrthographicCamera, vue: Vue, largeur: number, hauteur: number) {
  const k = vue.zoom * PX_PAR_UNITE;
  cam.left = -largeur / 2 / k;
  cam.right = largeur / 2 / k;
  cam.top = hauteur / 2 / k;
  cam.bottom = -hauteur / 2 / k;
  const cible = new THREE.Vector3(vue.cy, vue.cx, 0); // miroir, voir placerMonde
  cam.position.copy(cible).addScaledVector(VERS_CAMERA, 20000);
  cam.lookAt(cible);
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
}

/** Point du monde (mètres) -> pixel CSS dans le canevas, par la formule des SVG. */
export function versEcran(vue: Vue, largeur: number, hauteur: number, x: number, y: number, z = 0) {
  const [X, Y] = projeterSvg(x, y, z);
  const [X0, Y0] = projeterSvg(vue.cx, vue.cy, 0);
  return [(X - X0) * vue.zoom + largeur / 2, (Y - Y0) * vue.zoom + hauteur / 2] as const;
}

/** Pixel d'écran -> point au sol (z = 0). */
export function versSol(vue: Vue, largeur: number, hauteur: number, px: number, py: number) {
  const [X0, Y0] = projeterSvg(vue.cx, vue.cy, 0);
  const X = (px - largeur / 2) / vue.zoom + X0;
  const Y = (py - hauteur / 2) / vue.zoom + Y0;
  // X = (x − y)·U, Y = (x + y)·U/2
  const s = (2 * Y) / U;
  const d = X / U;
  return [(s + d) / 2, (s - d) / 2] as const;
}

/**
 * Premier critère de l'essai : la caméra Three.js tombe-t-elle sur la formule des SVG ?
 * Renvoie l'écart le plus grand, en px d'écran, sur des points au sol et en hauteur.
 */
export function ecartCalage(
  cam: THREE.OrthographicCamera,
  vue: Vue,
  largeur: number,
  hauteur: number,
): number {
  let pire = 0;
  const v = new THREE.Vector3();
  for (const [dx, dy, z] of [
    [0, 0, 0],
    [4, -4.5, 0],
    [-4, 4.5, 9.4],
    [25, 13, 30],
    [-60, 80, 2],
    [120, -35, 55],
  ] as const) {
    const x = vue.cx + dx;
    const y = vue.cy + dy;
    v.set(y, x, z * ECHELLE_Z).project(cam);
    const px = ((v.x + 1) / 2) * largeur;
    const py = ((1 - v.y) / 2) * hauteur;
    const [ex, ey] = versEcran(vue, largeur, hauteur, x, y, z);
    pire = Math.max(pire, Math.hypot(px - ex, py - ey));
  }
  return pire;
}
