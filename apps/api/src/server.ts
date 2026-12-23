import * as os from 'node:os';
import { CloudHttpCompilerRunner, LocalProcessCompilerRunner } from '@edulab/compiler-workers';
import { buildFastifyApp, parseCorsOrigin, validateServerStartupConfig } from './app.js';
import {
  DEFAULT_PRODUCTION_URL,
  commandLineArgument,
  loadChatConfig,
  modelConfig,
} from './chat/chat_config.js';
import { ChatService } from './chat/chat_service.js';
import { OpenAiCompatibleModel } from './chat/llm_client.js';
import { createDatabaseClient } from './db/client.js';
import { createMailer, loadMailConfig } from './mail/mailer.js';
import { loadPlatformAvailabilityConfig } from './platform_config.js';
import { scheduleDailySweep } from './daily_sweep.js';
import { scheduleGeoipRefresh } from './telemetry/geoip.js';
import { loadPictureKey } from './auth/picture_password.js';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
const fqdn = os.hostname();

const mailConfig = loadMailConfig();
const { dev, trustProxy, pictureKeyFile } = validateServerStartupConfig(
  process.env,
  process.argv,
  mailConfig,
);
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
  const debug = dev || chatConfig.debug || process.env.EDU_LAB_CHAT_DEBUG === 'true';
  const productionUrl = process.env.EDU_LAB_PRODUCTION_URL?.trim() || chatConfig.productionUrl;
  if (!productionUrl.startsWith('https://') && !productionUrl.startsWith('http://')) {
    throw new Error('EDU_LAB_PRODUCTION_URL must use http or https.');
  }
  if (debug) {
    console.log('🐞 Chat debug tools are on: answers carry the prompt and token counts.');
    if (productionUrl.replace(/\/$/, '') === DEFAULT_PRODUCTION_URL) {
      console.warn(
        `⚠️ Chat debug mode uses the default production URL (${DEFAULT_PRODUCTION_URL}); set EDU_LAB_PRODUCTION_URL or chat.json productionUrl.`,
      );
    }
  }
  return new ChatService({
    config: { ...chatConfig, debug, productionUrl },
    model: new OpenAiCompatibleModel(mdlConfig, apiKey),
    db: conn.db,
    debug,
  });
}

const mailer = createMailer(mailConfig, {
  dev,
  outbox: dev ? './.local-data/dev_mail.log' : undefined,
  publicBaseUrl: process.env.EDU_LAB_PUBLIC_BASE_URL,
});

const app = await buildFastifyApp({
  db: conn.db,
  compilerRunner,
  platformAvailability: loadPlatformAvailabilityConfig(),
  chat: chatService(),
  trustProxy,
  corsOrigin: parseCorsOrigin(process.env.CORS_ORIGIN),
  // In development, the mails are also kept in a file next to the database.
  mailer,
  // Only for a test deployment over plain HTTP that isn't localhost.
  secureCookies: process.env.COOKIE_SECURE !== 'false',
  pictureKey: loadPictureKey(pictureKeyFile, dev),
});
scheduleDailySweep(conn.db, mailer);
scheduleGeoipRefresh();

await app.listen({ port, host });
console.log(`EDU Lab API listening on http://${fqdn}:${port}`);
