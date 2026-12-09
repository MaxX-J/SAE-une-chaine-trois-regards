// Données de la ville pour l'essai « pose longue » : les mêmes fichiers que l'essai de rendu
// (emprises Overture/OSM, toits précalculés), lus par le même code.
//
// Tout est construit dans le repère des données (x, y en mètres, celui des SVG de la bible).
// Le groupe « monde » le ramène au vrai repère est-nord-haut : la caméra tourne librement.
import * as THREE from 'three';
import { lireToits, lireVille, type Toits, type Ville } from '../essai-ville/lire-ville';

/** Demi-côté (m) du carré des cartes au sol (plan, lampadaires, lumière des balades). */
export const B = 2200;

/** Repère des données -> est, nord (m). geo.ts : x = (e − n)/√2, y = −(e + n)/√2. */
export function versEstNord(x: number, y: number): [number, number] {
  return [(x - y) / Math.SQRT2, -(x + y) / Math.SQRT2];
}
export function versDonnees(e: number, n: number): [number, number] {
  return [(e - n) / Math.SQRT2, -(e + n) / Math.SQRT2];
}

/** Matrice du groupe monde : données -> (est, nord, haut). C'est un miroir (déterminant −1). */
export function placerMonde(g: THREE.Object3D) {
  const k = Math.SQRT1_2;
  g.matrixAutoUpdate = false;
  g.matrix.set(k, -k, 0, 0, -k, -k, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
  g.matrixWorldNeedsUpdate = true;
}

async function chargerBinaire(nom: string): Promise<ArrayBuffer> {
  const base = `${import.meta.env.BASE_URL}essai-ville/donnees/${nom}`;
  const brut = async () => {
    const rep = await fetch(`${base}.bin`);
    if (!rep.ok || (rep.headers.get('content-type') ?? '').includes('html'))
      throw new Error(`${nom}.bin introuvable`);
    return rep.arrayBuffer();
  };
  if (import.meta.env.DEV) return brut();
  const rep = await fetch(`${base}.gz.b64.txt`);
  if (!rep.ok) return brut();
  const octets = Uint8Array.from(atob((await rep.text()).trim()), (c) => c.charCodeAt(0));
  const flux = new Blob([octets]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(flux).arrayBuffer();
}

export async function chargerVille(): Promise<{ ville: Ville; toits: Toits | null }> {
  const [b, t] = await Promise.all([
    chargerBinaire('secteur'),
    chargerBinaire('secteur-toits').catch(() => null),
  ]);
  return { ville: lireVille(b), toits: t ? lireToits(t) : null };
}

/** Hasard reproductible (mulberry32). */
export function hasard(graine: number) {
  let a = graine >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function aleatoire(i: number) {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Couleur sRGB -> linéaire (les shaders travaillent en linéaire, OutputPass convertit). */
export function lin(c: string, k = 1): THREE.Vector3 {
  const col = new THREE.Color(c);
  return new THREE.Vector3(col.r * k, col.g * k, col.b * k);
}
export const glsl = (c: string, k = 1) => {
  const v = lin(c, k);
  return `vec3(${v.x.toFixed(4)}, ${v.y.toFixed(4)}, ${v.z.toFixed(4)})`;
};
