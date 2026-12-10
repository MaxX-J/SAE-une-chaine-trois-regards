// Précalcule les toits à pans : squelette droit (straight skeleton) de chaque emprise, par CGAL
// (bibliothèque straight-skeleton, en WebAssembly). Calculé une fois ici, pour que la page
// n'ait rien à calculer au chargement.
//
// Usage : npx tsx web/essai-ville/outils/toits.ts web/public/essai-ville/donnees/secteur.bin
// Sortie : secteur-toits.bin à côté. Format décrit dans lire-ville.ts (lireToits).
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { lireVille } from '../lire-ville';

// La bibliothèque est compilée pour le navigateur : on lui fait croire qu'elle y est.
(globalThis as Record<string, unknown>).self = globalThis;
(globalThis as Record<string, unknown>).window = globalThis;
const require = createRequire(import.meta.url);
const { SkeletonBuilder } = require('straight-skeleton') as {
  SkeletonBuilder: {
    init(): Promise<void>;
    buildFromPolygon(p: number[][][]): { vertices: number[][]; polygons: number[][] } | null;
  };
};

const entree = process.argv[2];
if (!entree) throw new Error('usage : toits.ts <ville.bin>');
const sortie = entree.replace(/\.bin$/, '-toits.bin');
const buf = readFileSync(entree);
const ville = lireVille(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const c = ville.bat;

await SkeletonBuilder.init();
const debutNoeuds = new Uint32Array(c.n + 1);
const debutFaces = new Uint32Array(c.n + 1);
const noeuds: number[] = [];
const faces: number[] = [];
let rates = 0;
const t0 = performance.now();
for (let b = 0; b < c.n; b++) {
  debutNoeuds[b] = noeuds.length / 3;
  debutFaces[b] = faces.length;
  const d0 = c.debut[b]!;
  const k = c.debut[b + 1]! - d0;
  const ox = c.pts[2 * d0]!;
  const oy = c.pts[2 * d0 + 1]!;
  const anneau: number[][] = [];
  for (let i = 0; i < k; i++)
    anneau.push([c.pts[2 * (d0 + i)]! - ox, c.pts[2 * (d0 + i) + 1]! - oy]);
  anneau.push([0, 0]);
  let r: ReturnType<typeof SkeletonBuilder.buildFromPolygon>;
  try {
    r = k <= 400 ? SkeletonBuilder.buildFromPolygon([anneau]) : null;
  } catch {
    r = null;
  }
  // Les k premiers sommets doivent être ceux du contour, dans l'ordre ; sinon on renonce (toit plat).
  let ok = !!r && r.vertices.length >= k;
  for (let i = 0; ok && i < k; i++) {
    const v = r!.vertices[i]!;
    if (Math.abs(v[0]! - anneau[i]![0]!) > 1e-3 || Math.abs(v[1]! - anneau[i]![1]!) > 1e-3)
      ok = false;
  }
  if (!ok || r!.vertices.length - k > 65535 - k) {
    faces.push(0);
    rates++;
    continue;
  }
  for (let j = k; j < r!.vertices.length; j++) {
    const v = r!.vertices[j]!;
    noeuds.push(v[0]! + ox, v[1]! + oy, v[2]!);
  }
  faces.push(r!.polygons.length);
  for (const f of r!.polygons) faces.push(f.length, ...f);
}
debutNoeuds[c.n] = noeuds.length / 3;
debutFaces[c.n] = faces.length;

const N = noeuds.length / 3;
const F = faces.length;
const out = Buffer.alloc(16 + 8 * (c.n + 1) + 12 * N + 2 * F + 2);
out.write('TOI1', 0, 'ascii');
out.writeUInt32LE(c.n, 4);
out.writeUInt32LE(N, 8);
out.writeUInt32LE(F, 12);
let o = 16;
for (const v of debutNoeuds) o = out.writeUInt32LE(v, o);
for (const v of debutFaces) o = out.writeUInt32LE(v, o);
for (const v of noeuds) o = out.writeFloatLE(v, o);
for (const v of faces) o = out.writeUInt16LE(v, o);
writeFileSync(sortie, out.subarray(0, o + (o % 4 ? 4 - (o % 4) : 0)));
console.log(
  `${sortie} : ${c.n} emprises, ${rates} toits plats faute de squelette, ${N} nœuds, ${(o / 1e6).toFixed(2)} Mo, ${((performance.now() - t0) / 1000).toFixed(0)} s`,
);
