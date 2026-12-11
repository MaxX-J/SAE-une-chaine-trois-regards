// Même conversion que outils/extraire_overture.py (origine au centre du secteur, nord en haut).
const LAT0 = 43.341;
const LON0 = 3.214;
const KX = 111320 * Math.cos((LAT0 * Math.PI) / 180);
const KY = 110574;

/** Longitude, latitude -> repère des SVG, en mètres. */
export function iso(lon: number, lat: number): [number, number] {
  const e = (lon - LON0) * KX;
  const n = (lat - LAT0) * KY;
  return [(e - n) / Math.SQRT2, -(e + n) / Math.SQRT2];
}
