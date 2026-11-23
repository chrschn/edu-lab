import * as os from 'node:os';
import { CloudHttpCompilerRunner, LocalProcessCompilerRunner } from '@edulab/compiler-workers';
import { buildFastifyApp } from './app.js';
import { createDatabaseClient } from './db/client.js';
import { loadPlatformAvailabilityConfig } from './platform_config.js';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';
const fqdn = os.hostname();

/** C++ programs of a public server are only compiled in a worker's container. */
const compilerRunner = process.env.COMPILER_WORKER_URL
  ? new CloudHttpCompilerRunner(process.env.COMPILER_WORKER_URL)
  : new LocalProcessCompilerRunner({ compileCpp: process.env.NODE_ENV !== 'production' });

const conn = await createDatabaseClient(process.env.DATABASE_URL || './.local-data/pgdata');
const app = await buildFastifyApp({
  db: conn.db,
  compilerRunner,
  platformAvailability: loadPlatformAvailabilityConfig(),
});

await app.listen({ port, host });
console.log(`EDU Lab API listening on http://${fqdn}:${port}`);
