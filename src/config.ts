// Lecture du .env (dossier, partie 11). Les secrets ne quittent jamais ce fichier.
import { z } from 'zod';

const schemaEnv = z.object({
  NODE_ID: z.enum(['noeud-a', 'noeud-b', 'noeud-c']).default('noeud-b'),
  NODE_SEED: z.string().regex(/^[0-9a-f]{64}$/, 'NODE_SEED : 64 caractères hexadécimaux'),
  CHAINE: z.enum(['essai', 'reelle']).default('essai'),
  PEERS: z.string().default(''),
  HOST_NODE: z.string().default('0.0.0.0'),
  PORT_NODE: z.coerce.number().int().default(8080),
  HOST_APP: z.string().default('127.0.0.1'),
  PORT_APP: z.coerce.number().int().default(3000),
  DB_PATH: z.string().optional(),
  OPENROUTER_API_KEY: z.string().optional(),
  IA_RESERVE: z.coerce.number().int().default(15),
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
