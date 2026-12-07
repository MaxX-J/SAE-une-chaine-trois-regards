// API de l'application (tâche A02) : écrire un message et suivre son état.
// Port séparé du 8080, joignable par Tailscale seulement (dossier, partie 2).
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express, { type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import { z } from 'zod';
import { Limiteur } from '../noeud/limites.js';
import type { Noeud } from '../noeud/noeud.js';
import { creerFiltre, TEXTES_REFUS, type Filtre } from './filtre.js';

export const COOKIE_VISITEUR = 'visiteur';
/** Repère d'affichage « confirmé » : 3 blocs au-dessus (choix du binôme ; v1.1 ajoute 60 s sans changement). */
export const BLOCS_CONFIRMATION = 3;

const schemaEcriture = z.strictObject({
  texte: z.string().max(4000),
  /** Seconde confirmation après le message d'aide (charte, partie 4). */
  confirmer: z.boolean().optional(),
});

export interface OptionsApplication {
  filtre?: Filtre;
  /** 5 messages par 10 s et par visiteur (spec 8.2, choix du binôme). */
  limiteVisiteur?: Limiteur;
}

export function creerApiApplication(noeud: Noeud, o: OptionsApplication = {}): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(cookieParser());
  app.use(express.json({ limit: '16kb' }));
  const filtre = o.filtre ?? creerFiltre();
  const limite = o.limiteVisiteur ?? new Limiteur(5, 10_000);

  // Cookie de session anonyme : il ne sert qu'à la limite. L'effacer la contourne : c'est accepté.
  const visiteur = (req: Request, res: Response): string => {
    const actuel = req.cookies?.[COOKIE_VISITEUR] as string | undefined;
    if (actuel && /^[0-9a-f-]{36}$/.test(actuel)) return actuel;
    const nouveau = randomUUID();
    res.cookie(COOKIE_VISITEUR, nouveau, { httpOnly: true, sameSite: 'strict' });
    return nouveau;
  };

  const refus = (
    res: Response,
    http: number,
    raison: keyof typeof TEXTES_REFUS,
    extra: object = {},
  ) => res.status(http).json({ raison, texte: TEXTES_REFUS[raison], ...extra });

  app.post('/api/messages', (req, res) => {
    const v = visiteur(req, res);
    const corps = schemaEcriture.safeParse(req.body);
    if (!corps.success) return refus(res, 400, 'longueur');
    const { texte, confirmer } = corps.data;

    const raison = filtre.verifier(texte);
    if (raison === 'aide' && !confirmer) return refus(res, 409, 'aide', { confirmation: true });
    if (raison && raison !== 'aide') return refus(res, 422, raison);

    const attente = limite.essayer(v, noeud.horloge.maintenant());
    if (attente !== null) {
      res.set('Retry-After', String(attente));
      return refus(res, 429, 'limite');
    }
    const r = noeud.creerMessage(texte);
    if (!r.ok) {
      return r.raison === 'file pleine'
        ? refus(res, 503, 'indisponible')
        : refus(res, 400, 'longueur', { detail: r.raison });
    }
    res.status(201).json({ id: r.message.id, timestamp: r.message.timestamp, etat: 'en_attente' });
  });

  app.get('/api/messages/:id', (req, res) => {
    const id = req.params.id;
    if (!/^[0-9a-f]{64}$/.test(id)) return res.status(400).json({ raison: 'id' });
    const pos = noeud.stockage.positionMessage(id);
    if (!pos) return res.status(404).json({ etat: 'inconnu' });
    if (pos.block_index === null) return res.json({ id, etat: 'en_attente' });
    const au_dessus = noeud.stockage.hauteur() - pos.block_index;
    res.json({
      id,
      etat: au_dessus >= BLOCS_CONFIRMATION ? 'confirme' : 'dans_un_bloc',
      block_index: pos.block_index,
      position: pos.position,
      blocs_au_dessus: au_dessus,
    });
  });

  app.get('/api/etat', (_req, res) => res.json(noeud.statut()));

  // Les pages construites par Vite (npm run build:web), servies par le même processus.
  const pages = fileURLToPath(new URL('../../dist/web/', import.meta.url));
  if (existsSync(pages)) app.use(express.static(pages));
  return app;
}
