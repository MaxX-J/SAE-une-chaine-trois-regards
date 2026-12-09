/* global fetch, console */
// Relevé du relief (relief.json) : à coller dans la console d'un navigateur ouvert sur une page de
// data.geopf.fr (le service d'altimétrie de l'IGN n'est pas joignable depuis le cloud de Claude).
// Grille 65 × 65 sur le carré des données (±2 200 m, repère des SVG), altitudes RGE ALTI en mètres,
// arrondies et écrites en lignes de 65 nombres à deux chiffres (relief.json garde la même grille).
(async () => {
  const N = 65, B = 2200, LAT0 = 43.341, LON0 = 3.214; // geo.ts
  const KX = 111320 * Math.cos((LAT0 * Math.PI) / 180), KY = 110574;
  const lons = [], lats = [];
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const x = -B + (i * 2 * B) / (N - 1), y = -B + (j * 2 * B) / (N - 1);
      const e = (x - y) / Math.SQRT2, n = -(x + y) / Math.SQRT2;
      lons.push((LON0 + e / KX).toFixed(6));
      lats.push((LAT0 + n / KY).toFixed(6));
    }
  const z = [];
  for (let a = 0; a < lons.length; a += 400) {
    const r = await fetch('https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lon: lons.slice(a, a + 400).join('|'),
        lat: lats.slice(a, a + 400).join('|'),
        resource: 'ign_rge_alti_wld',
        zonly: 'true',
      }),
    });
    z.push(...(await r.json()).elevations);
  }
  console.log(JSON.stringify({ n: N, b: B, z: z.map((v) => Math.max(0, Math.min(99, Math.round(v)))) }));
})();
