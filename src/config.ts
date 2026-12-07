// Lecture du .env (dossier, partie 11). Les secrets ne quittent jamais ce fichier.
import { z } from 'zod';

/** Une variable vide du .env compte comme absente. */
const facultatif = <T extends z.ZodType>(t: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), t.optional());

const schemaEnv = z.object({
  NODE_ID: z.enum(['noeud-a', 'noeud-b', 'noeud-c']).default('noeud-b'),
  NODE_SEED: z.string().regex(/^[0-9a-f]{64}$/, 'NODE_SEED : 64 caractères hexadécimaux'),
  CHAINE: z.enum(['essai', 'reelle']).default('essai'),
  /** Graine de la vraie clé (O3), prise à la place de NODE_SEED quand CHAINE=reelle. Secrète. */
  NODE_SEED_REELLE: facultatif(
    z.string().regex(/^[0-9a-f]{64}$/, 'NODE_SEED_REELLE : 64 caractères hexadécimaux'),
  ),
  PEERS: z.string().default(''),
  HOST_NODE: z.string().default('0.0.0.0'),
  PORT_NODE: z.coerce.number().int().default(8080),
  HOST_APP: z.string().default('127.0.0.1'),
  PORT_APP: z.coerce.number().int().default(3000),
  DB_PATH: z.string().optional(),
  OPENROUTER_API_KEY: facultatif(z.string()),
  /** Requêtes par jour gardées pour l'oral, et quota du compte gratuit (dossier, partie 5). */
  IA_RESERVE: z.coerce.number().int().default(15),
  IA_QUOTA_JOUR: z.coerce.number().int().default(50),
  /** Autre adresse que celle d'OpenRouter : un faux serveur local (127.x) pour essayer le worker. */
  IA_URL: facultatif(z.url()),
  // Mode test (spec 10.2, src/noeud/mode-test.ts) : vides en usage normal.
  TEST_CAS: facultatif(z.string()),
  TEST_HEURE: facultatif(z.coerce.number().int().positive()),
  TEST_HORLOGE: facultatif(z.enum(['fixe', 'defile'])),
  TEST_CHAINE: facultatif(z.string()),
  TEST_CHAINES_FICHIER: facultatif(z.string()),
  TEST_DECALAGE: facultatif(z.coerce.number().int()),
});

export type Config = z.infer<typeof schemaEnv> & { DB_PATH: string };

export function lireConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const r = schemaEnv.safeParse(env);
  if (!r.success) {
    throw new Error(
      `.env incomplet : ${r.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join(' ; ')}`,
    );
  }
  return { ...r.data, DB_PATH: r.data.DB_PATH || `data/${r.data.NODE_ID}-${r.data.CHAINE}.sqlite` };
}
