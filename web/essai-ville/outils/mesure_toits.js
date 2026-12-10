/* global document, Image, console */
// Mesure de la couleur des toits des lieux importants sur la vue aérienne de l'IGN (BD ORTHO).
// À lancer dans un navigateur, sur une page de data.geopf.fr (même origine que les images, sinon le
// canevas est « teinté » et illisible). Lancé le 08/12/2026 ; résultat recopié dans lieux_releves.json.
//
// 1. python3 lieux_importants.py --ortho  -> /tmp/requetes_ortho.json, à coller dans LIEUX ci-dessous ;
// 2. ouvrir https://data.geopf.fr/wms-r/wms?SERVICE=WMS&REQUEST=GetCapabilities, puis coller ce script
//    dans la console : il ouvre chaque image dans un cadre caché et mesure le toit ;
// 3. copier le JSON affiché : { clé: { rgb: [r, v, b], tuile: part de pixels rouges } }.
//
// Mesure : médiane par canal des pixels du bâtiment principal, bord de 3 px retiré (gouttières, ombre
// du mur), pixels très sombres écartés (ombres portées). « tuile » : part des pixels nettement rouges.

const LIEUX = []; // [[clé, bbox EPSG:3857, largeur, hauteur, [[principal, x0, y0, x1, y1, …], …]], …]
const BASE =
  'https://data.geopf.fr/wms-r/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=ORTHOIMAGERY.ORTHOPHOTOS' +
  '&STYLES=&CRS=EPSG:3857&FORMAT=image/jpeg';

function chargerImage(url) {
  return new Promise((ok, ko) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = ko;
    img.src = url;
  });
}

function trace(ctx, p) {
  ctx.beginPath();
  ctx.moveTo(p[1], p[2]);
  for (let k = 3; k < p.length; k += 2) ctx.lineTo(p[k], p[k + 1]);
  ctx.closePath();
}

async function mesurer([cle, bbox, w, h, polys]) {
  const img = await chargerImage(`${BASE}&BBOX=${bbox}&WIDTH=${w}&HEIGHT=${h}`);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  // masque du bâtiment principal, érodé de 3 px
  const m = document.createElement('canvas');
  m.width = w;
  m.height = h;
  const mc = m.getContext('2d');
  mc.fillStyle = '#fff';
  for (const p of polys) {
    if (!p[0]) continue;
    trace(mc, p);
    mc.fill();
  }
  mc.globalCompositeOperation = 'destination-out';
  mc.lineWidth = 6;
  for (const p of polys) {
    trace(mc, p);
    mc.stroke();
  }
  const mk = mc.getImageData(0, 0, w, h).data;
  const R = [];
  const G = [];
  const B = [];
  let rouge = 0;
  for (let k = 0; k < mk.length; k += 4) {
    if (mk[k + 3] < 200) continue;
    const [r, g, b] = [px[k], px[k + 1], px[k + 2]];
    if ((r + g + b) / 3 < 55) continue; // ombre portée
    R.push(r);
    G.push(g);
    B.push(b);
    if (r > g + 18 && r > b + 30) rouge++;
  }
  const med = (a) => {
    a.sort((x, y) => x - y);
    return a.length ? a[a.length >> 1] : null;
  };
  return [
    cle,
    { rgb: [med(R), med(G), med(B)], tuile: R.length ? +(rouge / R.length).toFixed(2) : 0 },
  ];
}

const resultats = {};
for (const l of LIEUX) {
  const [cle, r] = await mesurer(l);
  resultats[cle] = r;
}
console.log(JSON.stringify(resultats));
