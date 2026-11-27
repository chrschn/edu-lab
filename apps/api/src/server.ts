import * as os from 'node:os';
import { CloudHttpCompilerRunner, LocalProcessCompilerRunner } from '@edulab/compiler-workers';
import { buildFastifyApp, parseTrustProxy } from './app.js';
import { loadChatConfig } from './chat/chat_config.js';
import { ChatService } from './chat/chat_service.js';
import { OpenAiCompatibleModel } from './chat/llm_client.js';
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

/** The chat buddy, if the deployment enables it and provides the model's API key. */
function chatService(): ChatService | undefined {
  const config = loadChatConfig();
  if (!config?.enabled) return undefined;
  const apiKey = process.env[config.provider.apiKeyEnv];
  if (!apiKey) {
    console.warn(`The chat is disabled: ${config.provider.apiKeyEnv} is not set.`);
    return undefined;
  }
  const debug = process.argv.includes('--dev');
  if (debug) console.log('🐞 Chat debug tools are on: answers carry the prompt and token counts.');
  return new ChatService({
    config,
    model: new OpenAiCompatibleModel(config.provider, apiKey),
    db: conn.db,
    debug,
  });
}

const app = await buildFastifyApp({
  db: conn.db,
  compilerRunner,
  platformAvailability: loadPlatformAvailabilityConfig(),
  chat: chatService(),
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
});

await app.listen({ port, host });
console.log(`EDU Lab API listening on http://${fqdn}:${port}`);
