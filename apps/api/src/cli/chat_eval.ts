/**
 * Runs the chat buddy's evaluation cases against the model configurations of `config/chat.json`:
 * `pnpm --filter @edulab/api run chat:eval [--provider <name>] [--model-config <name>[,<name>…]] [--answers]`.
 * Without them, it runs the configuration's default; several configurations, each of `--provider` or
 * named `<provider>/<model>`, are compared.
 * Each provider's API key comes from its `apiKeyEnv`. Run it for each new prompt version or model
 * before switching; it costs real tokens.
 */
import { modelConfig, commandLineArgument, loadChatConfig } from '../chat/chat_config.js';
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
const provider = commandLineArgument('provider');
const configNames = commandLineArgument('model-config')?.split(',').filter(Boolean) ?? [undefined];
let models: Array<{ name: string; model: OpenAiCompatibleModel }>;
try {
  models = configNames.map((configName) => {
    const mdlConfig = modelConfig(config, provider, configName);
    const name = `${mdlConfig.provider}/${mdlConfig.name}`;
    const apiKey = process.env[mdlConfig.apiKeyEnv];
    if (!apiKey) throw new Error(`Set ${mdlConfig.apiKeyEnv} to the API key of ${name}.`);
    return { name, model: new OpenAiCompatibleModel(mdlConfig, apiKey) };
  });
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

await loadChatLocale('de');
const runs: Array<{ name: string; results: EvalResult[] }> = [];
for (const { name, model } of models) {
  const results = await runEvals(model, EVAL_CASES);
  runs.push({ name, results });
  console.log(`===== ${name}, prompt ${CHAT_PROMPT_VERSION}\n`);
  console.log(evalReport(results));
  if (process.argv.includes('--answers')) {
    for (const r of results) console.log(`\n===== ${name} / ${r.id} =====\n${r.raw}`);
  }
  console.log('');
}
if (runs.length > 1) {
  console.log('===== Comparison\n');
  for (const { name, results } of runs) {
    const passed = results.filter((r) => r.problems.length === 0).length;
    const unreadable = results.reduce((n, r) => n + r.unreadableSnippets, 0);
    const output = results.reduce((n, r) => n + r.outputTokens, 0);
    console.log(
      `${name.padEnd(40)} passed ${passed}/${results.length}, ` +
        `unreadable snippets ${unreadable}, ${output} tokens out`,
    );
  }
}
process.exitCode = runs.every((run) => run.results.every((r) => r.problems.length === 0)) ? 0 : 1;
