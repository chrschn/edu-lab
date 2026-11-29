/**
 * Runs the chat buddy's evaluation cases against the model configurations of `config/chat.json`:
 * `pnpm --filter @edulab/api run chat:eval [--chat-model <provider>/<config>[,…]]
 * [--judge-model <provider>/<config>|none] [--answers]`.
 * Without them, it runs the configuration's `chatModel`; several chat models are compared. The
 * judge grades the cases with a criterion, by default the configuration's `judgeModel`; with
 * `none`, only the static checks run.
 * Each provider's API key comes from its `apiKeyEnv`. Run it for each new prompt version or model
 * before switching; it costs real tokens.
 */
import type { ChatConfig } from '../chat/chat_config.js';
import { NO_JUDGE, commandLineArgument, loadChatConfig, modelConfig } from '../chat/chat_config.js';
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
const chatModels = commandLineArgument('chat-model')?.split(',').filter(Boolean) ?? [
  config.chatModel,
];
const judgeModel = commandLineArgument('judge-model') ?? config.judgeModel;

/** The model of that configuration, with its API key from the environment. */
function model(
  chatConfig: ChatConfig,
  ref: string,
): { name: string; model: OpenAiCompatibleModel } {
  const mdlConfig = modelConfig(chatConfig, ref);
  const name = `${mdlConfig.provider}/${mdlConfig.name}`;
  const apiKey = process.env[mdlConfig.apiKeyEnv];
  if (!apiKey) throw new Error(`Set ${mdlConfig.apiKeyEnv} to the API key of ${name}.`);
  return { name, model: new OpenAiCompatibleModel(mdlConfig, apiKey) };
}

let models: Array<{ name: string; model: OpenAiCompatibleModel }>;
let judge: { name: string; model: OpenAiCompatibleModel } | undefined;
try {
  models = chatModels.map((ref) => model(config, ref));
  if (judgeModel !== NO_JUDGE) judge = model(config, judgeModel);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}

await loadChatLocale('de');
const runs: Array<{ name: string; results: EvalResult[] }> = [];
for (const { name, model: chatModel } of models) {
  const results = await runEvals(chatModel, EVAL_CASES, { judge: judge?.model });
  runs.push({ name, results });
  const judging = judge ? `judged by ${judge.name}` : 'static checks only';
  console.log(`===== ${name}, prompt ${CHAT_PROMPT_VERSION}, ${judging}\n`);
  console.log(evalReport(results));
  if (process.argv.includes('--answers')) {
    for (const r of results) {
      const judgement = r.judgement === undefined ? '' : `\n----- judge: ${r.judgement}`;
      console.log(`\n===== ${name} / ${r.id} =====\n${r.raw}${judgement}`);
    }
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
