// Lecture des fichiers .bin produits par outils/extraire_overture.py.
//
// Format (petit-boutiste) : « VIL1 », nombre de couches, puis pour chaque couche :
// nom sur 16 octets, n éléments, p points, décalages Uint32[n + 1], attributs Uint16[n]
// (complétés à 4 octets), points Float32[2p] (x, y en mètres, repère des SVG).

export interface Couche {
  n: number;
  debut: Uint32Array;
  attr: Uint16Array;
  pts: Float32Array;
}

/** pont : surfaces des ponts (absente des anciens fichiers). */
export type Ville = Record<'bat' | 'route' | 'eau' | 'parc', Couche> & { pont?: Couche };

export function lireVille(buf: ArrayBuffer): Ville {
  const dv = new DataView(buf);
  const magie = new TextDecoder().decode(new Uint8Array(buf, 0, 4));
  if (magie !== 'VIL1') throw new Error('fichier de ville inconnu');
  const nb = dv.getUint32(4, true);
  let o = 8;
  const out: Partial<Ville> = {};
  for (let c = 0; c < nb; c++) {
    const nom = new TextDecoder().decode(new Uint8Array(buf, o, 16)).trim() as keyof Ville;
    o += 16;
    const n = dv.getUint32(o, true);
    const p = dv.getUint32(o + 4, true);
    o += 8;
    const debut = new Uint32Array(buf, o, n + 1);
    o += 4 * (n + 1);
    const attr = new Uint16Array(buf, o, n);
    o += 2 * n + (n % 2 ? 2 : 0);
    const pts = new Float32Array(buf, o, 2 * p);
    o += 8 * p;
    out[nom] = { n, debut, attr, pts };
  }
  return out as Ville;
}

/**
 * Toits précalculés par outils/toits.ts (squelette droit de chaque emprise).
 * « TOI1 », n, N nœuds, F, puis debutNoeuds Uint32[n + 1], debutFaces Uint32[n + 1],
 * nœuds Float32[3N] (x, y, distance au bord), faces Uint16[F] : pour chaque bâtiment,
 * le nombre de faces (0 = toit plat), puis chaque face : son nombre de sommets et leurs indices
 * (sous k : sommet k du contour ; à partir de k : nœud intérieur k − i).
 */
export interface Toits {
  debutNoeuds: Uint32Array;
  debutFaces: Uint32Array;
  noeuds: Float32Array;
  faces: Uint16Array;
}

export function lireToits(buf: ArrayBuffer): Toits {
  const dv = new DataView(buf);
  if (new TextDecoder().decode(new Uint8Array(buf, 0, 4)) !== 'TOI1')
    throw new Error('fichier de toits inconnu');
  const n = dv.getUint32(4, true);
  const N = dv.getUint32(8, true);
  const F = dv.getUint32(12, true);
  let o = 16;
  const debutNoeuds = new Uint32Array(buf, o, n + 1);
  o += 4 * (n + 1);
  const debutFaces = new Uint32Array(buf, o, n + 1);
  o += 4 * (n + 1);
  const noeuds = new Float32Array(buf, o, 3 * N);
  o += 12 * N;
  const faces = new Uint16Array(buf, o, F);
  return { debutNoeuds, debutFaces, noeuds, faces };
}
