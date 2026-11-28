/**
 * Runs the chat buddy's evaluation cases against the models of `config/chat.json`:
 * `pnpm --filter @edulab/api run chat:eval [--provider <name>[,<name>…]] [--answers]`.
 * Without `--provider`, it runs the configuration's default; several names compare their models.
 * Each provider's API key comes from its `apiKeyEnv`. Run it for each new prompt version or model
 * before switching; it costs real tokens.
 */
import { chatProvider, loadChatConfig, providerArgument } from '../chat/chat_config.js';
import { EVAL_CASES } from '../chat/eval_cases.js';
import type { EvalResult } from '../chat/eval_runner.js';
import { evalReport, runEvals } from '../chat/eval_runner.js';
import { OpenAiCompatibleModel } from '../chat/llm_client.js';
import { CHAT_PROMPT_VERSION } from '../chat/prompt_version.js';
import { loadChatLocale } from '../chat/chat_locale.js';

const config = loadChatConfig();
if (!config) {
  console.error('No chat configuration found.');
  process.exit(1);
}
const names = (providerArgument() ?? config.provider).split(',').filter(Boolean);
let models: Array<{ name: string; model: OpenAiCompatibleModel }>;
try {
  models = names.map((name) => {
    const provider = chatProvider(config, name);
    const apiKey = process.env[provider.apiKeyEnv];
    if (!apiKey) throw new Error(`Set ${provider.apiKeyEnv} to the API key of provider ${name}.`);
    return { name, model: new OpenAiCompatibleModel(provider, apiKey) };
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

await loadChatLocale('de');
const runs: Array<{ name: string; model: string; results: EvalResult[] }> = [];
for (const { name, model } of models) {
  const results = await runEvals(model, EVAL_CASES);
  runs.push({ name, model: model.name, results });
  console.log(`===== Provider ${name}: model ${model.name}, prompt ${CHAT_PROMPT_VERSION}\n`);
  console.log(evalReport(results));
  if (process.argv.includes('--answers')) {
    for (const r of results) console.log(`\n===== ${name} / ${r.id} =====\n${r.raw}`);
  }
  console.log('');
}
if (runs.length > 1) {
  console.log('===== Comparison\n');
  for (const { name, model, results } of runs) {
    const passed = results.filter((r) => r.problems.length === 0).length;
    const unreadable = results.reduce((n, r) => n + r.unreadableSnippets, 0);
    const output = results.reduce((n, r) => n + r.outputTokens, 0);
    console.log(
      `${`${name} (${model})`.padEnd(40)} passed ${passed}/${results.length}, ` +
        `unreadable snippets ${unreadable}, ${output} tokens out`,
    );
  }
}
process.exitCode = runs.every((run) => run.results.every((r) => r.problems.length === 0)) ? 0 : 1;
