// L'API entre nœuds (spec 6) : cinq routes sous /api/v1, port 8080, sur Tailscale seulement.
// Ordre des refus d'un POST : taille (413), rattrapage (503), débit (429), JSON (400), puis la section 3.
import express, { type NextFunction, type Request, type Response } from 'express';
import { Limiteur } from './limites.js';
import { erreur, type Noeud, type Reponse } from './noeud.js';
import { hotePair } from './pairs.js';

export const TAILLE_MESSAGE = 8 * 1024;
export const TAILLE_BLOC = 512 * 1024;

function envoyer(res: Response, r: Reponse): void {
  res.status(r.http).type('application/json; charset=utf-8').send(JSON.stringify(r.corps));
}

export interface OptionsRoutes {
  /** Remis à zéro dans les tests (« limites de débit remises à zéro », spec 10.2). */
  limiteMessages?: Limiteur;
  limiteBlocs?: Limiteur;
}

export function creerApiNoeud(noeud: Noeud, o: OptionsRoutes = {}): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);
  const limiteMessages = o.limiteMessages ?? new Limiteur(40, 60_000);
  const limiteBlocs = o.limiteBlocs ?? new Limiteur(10, 60_000);

  // Un pair est reconnu par son adresse (v1.1). Sinon, l'adresse elle-même sert de clé.
  const parHote = new Map(noeud.pairs.map((p) => [hotePair(p), p.id]));
  const source = (req: Request): string => {
    const ip = (req.ip ?? '').replace(/^::ffff:/, '');
    return parHote.get(ip) ?? ip;
  };

  const corpsBrut = (limite: number, codeFormat: 'MESSAGE_FORMAT' | 'BLOCK_FORMAT') => [
    express.raw({ type: () => true, limit: limite }),
    (req: Request, res: Response, next: NextFunction) => {
      if (noeud.enSynchro) return envoyer(res, erreur('SYNCING', 'rattrapage en cours'));
      const limiteur = codeFormat === 'MESSAGE_FORMAT' ? limiteMessages : limiteBlocs;
      const attente = limiteur.essayer(source(req), noeud.horloge.maintenant());
      if (attente !== null) {
        res.set('Retry-After', String(attente));
        return envoyer(res, erreur('RATE_LIMIT', 'trop de requetes'));
      }
      try {
        const texte = Buffer.isBuffer(req.body)
          ? new TextDecoder('utf-8', { fatal: true }).decode(req.body)
          : '';
        if (texte.charCodeAt(0) === 0xfeff) throw new Error('BOM');
        res.locals.json = JSON.parse(texte) as unknown;
      } catch {
        return envoyer(res, erreur(codeFormat, 'JSON illisible'));
      }
      next();
    },
  ];

  const api = express.Router();

  api.get('/status', (_req, res) => envoyer(res, { http: 200, corps: { ...noeud.statut() } }));

  api.get('/blocks', (req, res) => {
    const entier = (v: unknown, defaut: number): number | null => {
      if (v === undefined) return defaut;
      return typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : null;
    };
    const depuis = entier(req.query.from, -1);
    const limite = entier(req.query.limit, 20);
    if (depuis === null || depuis < 0)
      return envoyer(res, erreur('BAD_QUERY', 'from absent ou invalide'));
    if (limite === null || limite < 1 || limite > 20)
      return envoyer(res, erreur('BAD_QUERY', 'limit hors bornes'));
    envoyer(res, { http: 200, corps: { blocks: noeud.blocs(depuis, limite) } });
  });

  api.get('/messages/pending', (_req, res) =>
    envoyer(res, { http: 200, corps: { messages: noeud.filePourPairs() } }),
  );

  api.post('/messages', ...corpsBrut(TAILLE_MESSAGE, 'MESSAGE_FORMAT'), (req, res) =>
    envoyer(res, noeud.recevoirMessage(res.locals.json, source(req))),
  );

  api.post('/blocks', ...corpsBrut(TAILLE_BLOC, 'BLOCK_FORMAT'), (req, res) =>
    envoyer(res, noeud.recevoirBloc(res.locals.json, source(req))),
  );

  app.use('/api/v1', api);
  app.use((_req, res) => envoyer(res, erreur('NOT_FOUND', 'adresse inconnue')));
  // Express 5 transmet ici les erreurs du lecteur de corps (taille) et les pannes.
  app.use((err: { type?: string }, req: Request, res: Response, _next: NextFunction) => {
    if (err.type === 'entity.too.large')
      return envoyer(res, erreur('TOO_LARGE', 'corps trop gros'));
    noeud.stockage.journaliser('panne', String(err), noeud.horloge.maintenant(), req.path);
    envoyer(res, erreur('INTERNAL', 'panne interne'));
  });
  return app;
}
