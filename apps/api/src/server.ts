import * as os from 'node:os';
import { CloudHttpCompilerRunner, LocalProcessCompilerRunner } from '@edulab/compiler-workers';
import { buildFastifyApp, parseCorsOrigin, parseTrustProxy } from './app.js';
import { modelConfig, commandLineArgument, loadChatConfig } from './chat/chat_config.js';
import { ChatService } from './chat/chat_service.js';
import { OpenAiCompatibleModel } from './chat/llm_client.js';
import { createDatabaseClient } from './db/client.js';
import { createMailer, loadMailConfig } from './mail/mailer.js';
import { loadPlatformAvailabilityConfig } from './platform_config.js';
import { scheduleDailySweep } from './daily_sweep.js';
import { loadPictureKey } from './auth/picture_password.js';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
const fqdn = os.hostname();

const dev = process.argv.includes('--dev');
const isProd = process.env.NODE_ENV === 'production' && !dev;
const trustProxy = parseTrustProxy(process.env.TRUST_PROXY);
if (isProd && (trustProxy === false || trustProxy === true)) {
  console.warn(
    '⚠️ TRUST_PROXY should be set to the reverse proxy IP/CIDR (e.g. TRUST_PROXY=127.0.0.1) in production.',
  );
}
const allowLocalCpp = dev || process.env.EDU_LAB_ALLOW_LOCAL_CPP === 'true';

/** C++ programs of a public server are only compiled in a worker's container. */
const compilerRunner = process.env.COMPILER_WORKER_URL
  ? new CloudHttpCompilerRunner(
      process.env.COMPILER_WORKER_URL,
      process.env.COMPILER_WORKER_SECRET || undefined,
    )
  : new LocalProcessCompilerRunner({ compileCpp: allowLocalCpp });
if (!process.env.COMPILER_WORKER_URL && allowLocalCpp) {
  console.warn(
    '⚠️ In-process C++ compilation is enabled; do not expose this server to untrusted users.',
  );
}

const conn = await createDatabaseClient(process.env.DATABASE_URL || './.local-data/pgdata');

/**
 * The chat buddy, if the deployment enables it and provides the model's API key; `--chat-model` or
 * `EDU_LAB_CHAT_MODEL` picks another than the configuration's `chatModel`.
 */
function chatService(): ChatService | undefined {
  const chatConfig = loadChatConfig();
  if (!chatConfig?.enabled) return undefined;
  const mdlConfig = modelConfig(
    chatConfig,
    commandLineArgument('chat-model') ?? (process.env.EDU_LAB_CHAT_MODEL || undefined),
  );
  const apiKey = process.env[mdlConfig.apiKeyEnv];
  if (!apiKey) {
    console.warn(`⚠️ The chat is disabled: ${mdlConfig.apiKeyEnv} is not set.`);
    return undefined;
  }
  console.log(`The chat uses the LLM ${mdlConfig.provider}/${mdlConfig.name}.`);
  const debug = dev;
  if (debug) console.log('🐞 Chat debug tools are on: answers carry the prompt and token counts.');
  return new ChatService({
    config: chatConfig,
    model: new OpenAiCompatibleModel(mdlConfig, apiKey),
    db: conn.db,
    debug,
  });
}

const app = await buildFastifyApp({
  db: conn.db,
  compilerRunner,
  platformAvailability: loadPlatformAvailabilityConfig(),
  chat: chatService(),
  trustProxy,
  corsOrigin: parseCorsOrigin(process.env.CORS_ORIGIN),
  // In development, the mails are also kept in a file next to the database.
  mailer: createMailer(loadMailConfig(), dev ? './.local-data/dev_mail.log' : undefined),
  // Only for a test deployment over plain HTTP that isn't localhost.
  secureCookies: process.env.COOKIE_SECURE !== 'false',
  pictureKey: loadPictureKey('./.local-data/picture.key'),
});
scheduleDailySweep(conn.db);

await app.listen({ port, host });
console.log(`EDU Lab API listening on http://${fqdn}:${port}`);
