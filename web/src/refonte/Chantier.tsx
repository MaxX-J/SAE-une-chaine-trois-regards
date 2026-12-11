// ESSAI REFONTE · Le chantier animé du suivi : une grue à tour pivote, va chercher un bloc sur la
// palette et le pose, bloc après bloc, jusqu'à former des bâtiments. L'avancée suit l'état du
// message : en attente, le premier bâtiment ; dans un bloc, presque tout ; confirmé, la ville est
// finie et ses fenêtres s'allument. Mouvement réduit : on montre directement l'état atteint.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Etat } from '../api';

/* ---------- Projection isométrique ---------- */
const S = 26;
const CX = Math.cos(Math.PI / 6) * S;
const CY = 0.5 * S;
const px = (x: number, y: number, z: number): [number, number] => [
  (x - y) * CX,
  (x + y) * CY - z * S,
];
const pts = (...p: [number, number, number][]) =>
  p
    .map(([x, y, z]) =>
      px(x, y, z)
        .map((v) => v.toFixed(1))
        .join(','),
    )
    .join(' ');

/* ---------- Le plan du chantier : des bâtiments, construits du fond vers l'avant ---------- */
type Bloc = { x: number; y: number; z: number; toit: boolean; bat: number };

const BATIMENTS: { x: number; y: number; l: number; p: number; h: number }[] = [
  { x: 1, y: 0, l: 2, p: 2, h: 3 }, // le grand immeuble, au fond
  { x: 4, y: 0, l: 1, p: 2, h: 2 },
  { x: 0, y: 3, l: 1, p: 1, h: 4 }, // le clocher
  { x: 3, y: 3, l: 2, p: 2, h: 2 },
  { x: 1, y: 5, l: 2, p: 1, h: 1 },
];

function plan(): Bloc[] {
  const blocs: Bloc[] = [];
  BATIMENTS.forEach((b, bat) => {
    for (let z = 0; z < b.h; z++)
      for (let x = b.x; x < b.x + b.l; x++)
        for (let y = b.y; y < b.y + b.p; y++) blocs.push({ x, y, z, toit: z === b.h - 1, bat });
  });
  return blocs;
}

/* ---------- La grue ---------- */
const TOUR = { x: 0.5, y: 1.5 }; // posée sur le socle, case (0, 1), libre
const HAUT = 7.2; // hauteur de la flèche
const PORTEE = 7.9;
const PALETTE = { x: 0.5, y: 6.5 }; // centrée sur la case (0, 6), libre
const HAUT_LIBRE = 5.6; // le crochet passe au-dessus de tout

type Pose = { a: number; r: number; h: number };
type Phase = { de: Pose; vers: Pose; duree: number; porte: boolean; pose?: boolean; debut: number };

const versPolaire = (x: number, y: number): { a: number; r: number } => ({
  a: Math.atan2(y - TOUR.y, x - TOUR.x),
  r: Math.hypot(x - TOUR.x, y - TOUR.y),
});
const lisse = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
function angleVers(de: number, vers: number) {
  let d = vers - de;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return de + d;
}

const PLAFOND: Record<Exclude<Etat, 'inconnu'>, number> = {
  en_attente: 0.32,
  dans_un_bloc: 0.8,
  confirme: 1,
};

const hasard = (i: number) => {
  const s = Math.sin(i * 12.9898) * 43758.5453;
  return s - Math.floor(s);
};

export function Chantier({ etat }: { etat: Etat }) {
  const blocs = useMemo(plan, []);
  const total = blocs.length;
  const plafond = Math.round(total * PLAFOND[etat === 'inconnu' ? 'en_attente' : etat]);
  const calme = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches, []);

  // Ordre de dessin (peintre) : du fond vers l'avant, puis de bas en haut.
  const ordre = useMemo(
    () =>
      blocs
        .map((b, i) => i)
        .sort((i, j) => {
          const a = blocs[i]!;
          const b = blocs[j]!;
          return a.x + a.y - (b.x + b.y) || a.z - b.z;
        }),
    [blocs],
  );

  const sim = useRef({
    poses: 0,
    pose: { ...versPolaire(PALETTE.x, PALETTE.y), h: HAUT_LIBRE } as Pose,
    file: [] as Phase[],
    porte: false,
    dernierePose: -1e9,
    allumage: 0,
  });
  const plafondRef = useRef(plafond);
  plafondRef.current = plafond;
  const [maintenant, setMaintenant] = useState(() => performance.now());

  useEffect(() => {
    const s = sim.current;
    if (calme) {
      s.poses = plafond;
      if (plafond >= total) s.allumage = -1e9;
      setMaintenant(performance.now());
      return;
    }
    let image = 0;
    const boucle = (t: number) => {
      const cap = plafondRef.current;
      // Une nouvelle tournée de grue pour le bloc suivant.
      if (s.file.length === 0 && s.poses < cap) {
        const b = blocs[s.poses]!;
        const pal = versPolaire(PALETTE.x, PALETTE.y);
        const cible = versPolaire(b.x + 0.5, b.y + 0.5);
        const p0 = s.pose;
        const p1 = { a: angleVers(p0.a, pal.a), r: pal.r, h: 2.6 };
        const p2 = { ...p1, h: 2 }; // le bloc pris repose exactement sur la pile
        const p3 = { ...p1, h: HAUT_LIBRE };
        const p4 = { a: angleVers(p1.a, cible.a), r: cible.r, h: HAUT_LIBRE };
        const p5 = { ...p4, h: b.z + 1 };
        const p6 = { ...p4, h: HAUT_LIBRE - 1 };
        const vite = cap - s.poses > 4 ? 0.45 : 0.75;
        const etapes: [Pose, Pose, number, boolean, boolean?][] = [
          [p0, p1, 650, false],
          [p1, p2, 260, false],
          [p2, p3, 320, true],
          [p3, p4, 760, true],
          [p4, p5, 380, true, true],
          [p5, p6, 260, false],
        ];
        let debut = t;
        for (const [de, vers, d, porte, pose] of etapes) {
          s.file.push({ de, vers, duree: d * vite, porte, pose, debut });
          debut += d * vite;
        }
      }
      // Fin du chantier : la grue se range, les fenêtres s'allument.
      if (s.file.length === 0 && s.poses >= total && s.allumage === 0) {
        s.allumage = t + 500;
        const repos = { a: angleVers(s.pose.a, -0.9), r: 2.2, h: HAUT - 0.8 };
        s.file.push({ de: s.pose, vers: repos, duree: 1400, porte: false, debut: t });
      }
      const ph = s.file[0];
      if (ph) {
        const k = Math.min(1, (t - ph.debut) / ph.duree);
        const e = lisse(k);
        s.pose = {
          a: ph.de.a + (ph.vers.a - ph.de.a) * e,
          r: ph.de.r + (ph.vers.r - ph.de.r) * e,
          h: ph.de.h + (ph.vers.h - ph.de.h) * e,
        };
        s.porte = ph.porte;
        if (k >= 1) {
          s.file.shift();
          if (ph.pose) {
            s.poses += 1;
            s.dernierePose = t;
            s.porte = false;
          }
          if (s.file[0]) s.file[0].debut = t;
        }
      }
      setMaintenant(t);
      // Chantier fini et fenêtres allumées : plus rien ne bouge, on arrête de redessiner.
      if (s.file.length === 0 && s.poses >= total && s.allumage !== 0 && t > s.allumage + 2800)
        return;
      image = requestAnimationFrame(boucle);
    };
    image = requestAnimationFrame(boucle);
    return () => cancelAnimationFrame(image);
  }, [blocs, calme, total, plafond]);

  const s = sim.current;
  const t = maintenant;

  // Un léger balancement quand la grue attend le prochain état.
  const attend = !calme && s.file.length === 0 && s.poses < total;
  const pose: Pose = attend
    ? { ...s.pose, a: s.pose.a + Math.sin(t / 900) * 0.04, h: s.pose.h + Math.sin(t / 600) * 0.08 }
    : s.pose;

  const chariot = { x: TOUR.x + Math.cos(pose.a) * pose.r, y: TOUR.y + Math.sin(pose.a) * pose.r };
  const bout = { x: TOUR.x + Math.cos(pose.a) * PORTEE, y: TOUR.y + Math.sin(pose.a) * PORTEE };
  const contre = { x: TOUR.x - Math.cos(pose.a) * 2.6, y: TOUR.y - Math.sin(pose.a) * 2.6 };
  const [tx0, ty0] = px(TOUR.x, TOUR.y, 0);
  const [tx1, ty1] = px(TOUR.x, TOUR.y, HAUT + 1.4);
  const [cx, cy] = px(chariot.x, chariot.y, HAUT);
  const [hx, hy] = px(chariot.x, chariot.y, pose.h);

  const allume = (i: number) => s.allumage !== 0 && t > s.allumage + hasard(i) * 2200;
  const chute = Math.max(0, 1 - (t - s.dernierePose) / 220);

  const cube = (b: Bloc, i: number, dz = 0, porte = false) => {
    const { x, y } = b;
    const z = b.z + dz;
    const lumiere = !porte && allume(i);
    const fen = (fx: number, fy: number, axe: 'x' | 'y') => {
      const a = 0.32;
      const c = 0.68;
      const q =
        axe === 'y'
          ? pts(
              [x + a, fy, z + 0.3],
              [x + c, fy, z + 0.3],
              [x + c, fy, z + 0.72],
              [x + a, fy, z + 0.72],
            )
          : pts(
              [fx, y + a, z + 0.3],
              [fx, y + c, z + 0.3],
              [fx, y + c, z + 0.72],
              [fx, y + a, z + 0.72],
            );
      return (
        <polygon
          points={q}
          className={lumiere ? 'chantier__fenetre chantier__fenetre--allumee' : 'chantier__fenetre'}
        />
      );
    };
    return (
      <g key={porte ? `porte${i}` : i} className={`chantier__bloc chantier__bloc--b${b.bat}`}>
        <polygon
          className="chantier__face-g"
          points={pts([x, y + 1, z], [x + 1, y + 1, z], [x + 1, y + 1, z + 1], [x, y + 1, z + 1])}
        />
        <polygon
          className="chantier__face-d"
          points={pts([x + 1, y, z], [x + 1, y + 1, z], [x + 1, y + 1, z + 1], [x + 1, y, z + 1])}
        />
        <polygon
          className={b.toit || porte ? 'chantier__toit' : 'chantier__dessus'}
          points={pts([x, y, z + 1], [x + 1, y, z + 1], [x + 1, y + 1, z + 1], [x, y + 1, z + 1])}
        />
        {fen(0, y + 1, 'y')}
        {fen(x + 1, 0, 'x')}
      </g>
    );
  };

  const derniers = s.poses - 1;
  const porte: Bloc | null =
    s.porte && s.poses < total
      ? { x: chariot.x - 0.5, y: chariot.y - 0.5, z: pose.h - 1, toit: true, bat: -1 }
      : null;

  const treillis: string[] = [];
  for (let k = 0; k < 9; k++) {
    const z0 = (k * (HAUT + 1.4)) / 9;
    const z1 = ((k + 1) * (HAUT + 1.4)) / 9;
    const [a0, b0] = px(TOUR.x, TOUR.y, z0);
    const [, b1] = px(TOUR.x, TOUR.y, z1);
    treillis.push(`M${a0 - 4},${b0} L${a0 + 4},${b1}`);
  }

  return (
    <figure className="chantier" aria-hidden="true">
      <svg viewBox="-235 -285 450 500" className="chantier__svg">
        <defs>
          <radialGradient id="chantier-halo">
            <stop offset="0" stopColor="#ffcf86" stopOpacity="0.35" />
            <stop offset="1" stopColor="#ffcf86" stopOpacity="0" />
          </radialGradient>
          <filter id="chantier-flou" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="9" />
          </filter>
          <filter id="chantier-lueur" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="2.2" />
          </filter>
        </defs>
        <ellipse cx="0" cy={px(3.5, 3.5, 0)[1]} rx="230" ry="120" fill="url(#chantier-halo)" />

        {/* L'ombre du socle, qui le pose sur la ville */}
        <polygon
          className="chantier__ombre"
          filter="url(#chantier-flou)"
          points={pts([0.4, 0.6, -1.1], [7.6, 0.6, -1.1], [7.6, 7.8, -1.1], [0.4, 7.8, -1.1])}
        />
        {/* Le terrain */}
        <polygon
          className="chantier__socle-g"
          points={pts([0, 7, 0], [7, 7, 0], [7, 7, -0.35], [0, 7, -0.35])}
        />
        <polygon
          className="chantier__socle-d"
          points={pts([7, 0, 0], [7, 7, 0], [7, 7, -0.35], [7, 0, -0.35])}
        />
        <polygon
          className="chantier__sol"
          points={pts([0, 0, 0], [7, 0, 0], [7, 7, 0], [0, 7, 0])}
        />
        {Array.from({ length: 6 }, (_, k) => (
          <g key={k} className="chantier__trame">
            <polyline points={pts([k + 1, 0, 0], [k + 1, 7, 0])} />
            <polyline points={pts([0, k + 1, 0], [7, k + 1, 0])} />
          </g>
        ))}
        {/* Les traces au sol des bâtiments à venir */}
        {BATIMENTS.map((b, k) => (
          <polygon
            key={k}
            className="chantier__trace"
            points={pts(
              [b.x, b.y, 0.01],
              [b.x + b.l, b.y, 0.01],
              [b.x + b.l, b.y + b.p, 0.01],
              [b.x, b.y + b.p, 0.01],
            )}
          />
        ))}

        {/* La palette de blocs */}
        <polygon
          className="chantier__palette"
          points={pts(
            [PALETTE.x - 0.6, PALETTE.y - 0.6, 0.02],
            [PALETTE.x + 0.6, PALETTE.y - 0.6, 0.02],
            [PALETTE.x + 0.6, PALETTE.y + 0.6, 0.02],
            [PALETTE.x - 0.6, PALETTE.y + 0.6, 0.02],
          )}
        />
        {cube({ x: PALETTE.x - 0.5, y: PALETTE.y - 0.5, z: 0, toit: true, bat: -1 }, -1, 0, true)}

        {/* Les blocs posés */}
        {ordre
          .filter((i) => i < s.poses && blocs[i]!.x + blocs[i]!.y + 1 <= TOUR.x + TOUR.y)
          .map((i) => cube(blocs[i]!, i, i === derniers ? chute * chute * 0.35 : 0))}
        {/* La tour de la grue, sur son massif de béton, à sa place dans l'ordre de profondeur */}
        <polygon
          className="chantier__massif"
          points={pts(
            [TOUR.x - 0.45, TOUR.y - 0.45, 0.12],
            [TOUR.x + 0.45, TOUR.y - 0.45, 0.12],
            [TOUR.x + 0.45, TOUR.y + 0.45, 0.12],
            [TOUR.x - 0.45, TOUR.y + 0.45, 0.12],
          )}
        />
        <g className="chantier__grue">
          <line x1={tx0 - 4} y1={ty0} x2={tx1 - 4} y2={ty1} />
          <line x1={tx0 + 4} y1={ty0} x2={tx1 + 4} y2={ty1} />
          <path d={treillis.join(' ')} className="chantier__treillis" />
        </g>
        {ordre
          .filter((i) => i < s.poses && blocs[i]!.x + blocs[i]!.y + 1 > TOUR.x + TOUR.y)
          .map((i) => cube(blocs[i]!, i, i === derniers ? chute * chute * 0.35 : 0))}

        {/* Le bloc porté, le câble et la flèche, devant tout */}
        {porte && cube(porte, -2, 0, true)}
        <g className="chantier__grue">
          <line className="chantier__cable" x1={cx} y1={cy} x2={hx} y2={hy} />
          <path className="chantier__crochet" d={`M${hx},${hy} l0,4 a3,3 0 1 1 -4,2`} />
          <line
            x1={px(contre.x, contre.y, HAUT)[0]}
            y1={px(contre.x, contre.y, HAUT)[1]}
            x2={px(bout.x, bout.y, HAUT)[0]}
            y2={px(bout.x, bout.y, HAUT)[1]}
            className="chantier__fleche"
          />
          <polyline
            className="chantier__tirant"
            points={[
              px(contre.x, contre.y, HAUT),
              [tx1, ty1],
              px(TOUR.x + Math.cos(pose.a) * 5.5, TOUR.y + Math.sin(pose.a) * 5.5, HAUT),
            ]
              .map((p) => p.join(','))
              .join(' ')}
          />
          {(() => {
            const [qx, qy] = px(contre.x, contre.y, HAUT);
            return (
              <rect
                className="chantier__contrepoids"
                x={qx - 7}
                y={qy - 2}
                width="14"
                height="12"
                rx="1.5"
              />
            );
          })()}
          <rect
            className="chantier__cabine"
            x={tx1 - 7}
            y={ty1 + 4}
            width="14"
            height="11"
            rx="2"
          />
          <rect className="chantier__chariot" x={cx - 5} y={cy - 2} width="10" height="5" rx="1" />
          <circle className="chantier__balise" cx={tx1} cy={ty1 - 3} r="2.4" />
        </g>
      </svg>
      <figcaption className="chantier__compte">
        {s.poses} / {total} blocs
      </figcaption>
    </figure>
  );
}
