import * as os from 'node:os';
import { buildFastifyApp } from './app.js';
import { createDatabaseClient } from './db/client.js';
import { loadPlatformAvailabilityConfig } from './platform_config.js';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';
const fqdn = os.hostname();

const conn = await createDatabaseClient(process.env.DATABASE_URL || './.local-data/pgdata');
const app = await buildFastifyApp({
  db: conn.db,
  platformAvailability: loadPlatformAvailabilityConfig(),
});

await app.listen({ port, host });
console.log(`EDU Lab API listening on http://${fqdn}:${port}`);
