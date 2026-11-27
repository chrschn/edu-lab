/**
 * Runs the chat buddy's evaluation cases against the model of `config/chat.json`:
 * `EDU_LAB_CHAT_API_KEY=… pnpm --filter @edulab/api run chat:eval [--answers]`.
 * Run it for each new prompt version or model before switching; it costs real tokens.
 */
import { loadChatConfig } from '../chat/chat_config.js';
import { EVAL_CASES } from '../chat/eval_cases.js';
import { evalReport, runEvals } from '../chat/eval_runner.js';
import { OpenAiCompatibleModel } from '../chat/llm_client.js';
import { CHAT_PROMPT_VERSION } from '../chat/prompt_version.js';
import { loadChatLocale } from '../chat/chat_locale.js';

const config = loadChatConfig();
if (!config) {
  console.error('No chat configuration found.');
  process.exit(1);
}
const apiKey = process.env[config.provider.apiKeyEnv];
if (!apiKey) {
  console.error(`Set ${config.provider.apiKeyEnv} to the model's API key.`);
  process.exit(1);
}

await loadChatLocale('de');
const model = new OpenAiCompatibleModel(config.provider, apiKey);
const results = await runEvals(model, EVAL_CASES);
console.log(`Model ${model.name}, prompt ${CHAT_PROMPT_VERSION}\n`);
console.log(evalReport(results));
if (process.argv.includes('--answers')) {
  for (const r of results) console.log(`\n===== ${r.id} =====\n${r.raw}`);
}
process.exitCode = results.every((r) => r.problems.length === 0) ? 0 : 1;
