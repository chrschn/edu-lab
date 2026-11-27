/** Prints the chat prompt for a program, with its estimated size: `chat:prompt <file> [locale]`. */
import * as fs from 'node:fs';
import { migrateLegacyXml } from '@edulab/core-ast';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { ChatRequest } from '@edulab/protocol';
import { ChatRequestSchema, isRobotId, LocaleCodeSchema } from '@edulab/protocol';
import { buildChatPrompt, estimateTokens } from '../chat/prompt_builder.js';
import { loadChatLocale } from '../chat/chat_locale.js';

const [file, localeArg = 'en', robotArg] = process.argv.slice(2);
const locale = LocaleCodeSchema.safeParse(localeArg).data;
if (!file || !locale) {
  const locales = LocaleCodeSchema.options.join('|');
  console.error(`Usage: chat:prompt <program.xml|request.json> [${locales}] [robot]`);
  process.exit(1);
}

/** A chat request for a legacy program export, or a request saved as JSON. */
function requestOf(path: string): ChatRequest {
  const source = fs.readFileSync(path, 'utf-8');
  if (path.endsWith('.json')) return ChatRequestSchema.parse(JSON.parse(source));
  const migrated = migrateLegacyXml(source, isRobotId(robotArg) ? robotArg : undefined);
  const robot = robotArg ?? migrated.programWorkspace.edulabMeta?.robot ?? '';
  const manifest = getRequiredPlatformManifest(robot);
  return ChatRequestSchema.parse({
    sessionId: 'cli-session',
    configuration: migrated.configuration ?? manifest.presetConfigurations[0]?.configuration,
    program: migrated.programWorkspace,
    tier: 'expert',
    locale,
    message: 'Why does my robot not drive?',
  });
}

await loadChatLocale(locale);
const prompt = buildChatPrompt(requestOf(file));
for (const message of prompt.messages) {
  console.log(`===== ${message.role} =====\n${message.content}\n`);
}
const system = prompt.messages[0]?.content ?? '';
const parts =
  /<block_list>\n([\s\S]*)\n<\/block_list>[\s\S]*<program>\n([\s\S]*)\n<\/program>/.exec(system);
console.error(
  `Estimated tokens: total ${estimateTokens(prompt.messages.map((m) => m.content).join(''))}, ` +
    `block list ${estimateTokens(parts?.[1] ?? '')}, program ${estimateTokens(parts?.[2] ?? '')}`,
);
