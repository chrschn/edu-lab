/**
 * Runs the chat buddy's evaluation cases against the model configurations of `config/chat.json`:
 * `pnpm --filter @edulab/api run chat:eval [--chat-model <provider>/<config>[,…]]
 * [--judge-model <provider>/<config>|none] [--parallel <n>] [--cases <prefix>[,…]] [--answers]`.
 * Without them, it runs the configuration's `chatModel`; several chat models are compared. The
 * judge grades the cases with a criterion, by default the configuration's `judgeModel`; with
 * `none`, only the static checks run. The judge is checked once before the cases run, so an outage
 * stops the eval before it spends the chat model's tokens; it never falls back to another judge.
 * `--parallel` sets how many cases run at once, 8 by default; `--cases` runs only the cases whose
 * IDs start with one of the prefixes. Each provider's API key comes from
 * its `apiKeyEnv`. Run it for each new prompt version or model before switching; it costs real
 * tokens.
 */
import type { ChatConfig } from '../chat/chat_config.js';
import { NO_JUDGE, commandLineArgument, loadChatConfig, modelConfig } from '../chat/chat_config.js';
import { EVAL_CASES } from '../chat/eval_cases.js';
import type { EvalResult } from '../chat/eval_runner.js';
import { evalReport, runEvals } from '../chat/eval_runner.js';
import { ChatModelError, OpenAiCompatibleModel } from '../chat/llm_client.js';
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
const concurrency = Number(commandLineArgument('parallel') ?? 8);
const prefixes = commandLineArgument('cases')?.split(',').filter(Boolean);
const cases = prefixes
  ? EVAL_CASES.filter((c) => prefixes.some((prefix) => c.id.startsWith(prefix)))
  : EVAL_CASES;
if (cases.length === 0) {
  console.error(`No case ID starts with ${prefixes?.join(' or ') ?? ''}.`);
  process.exit(1);
}
if (!Number.isInteger(concurrency) || concurrency < 1) {
  console.error('--parallel takes the number of cases to run at once, at least 1.');
  process.exit(1);
}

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

/** What to do when the judge fails, naming the other configs that judge at temperature 0. */
function judgeHint(chatConfig: ChatConfig): string {
  const others = Object.entries(chatConfig.providers).flatMap(([provider, settings]) =>
    Object.entries(settings.configs)
      .filter(([, c]) => c.temperature === 0)
      .map(([name]) => `${provider}/${name}`),
  );
  const alternatives = others.filter((ref) => ref !== judge?.name);
  const pick = alternatives.length > 0 ? ` (configured: ${alternatives.join(', ')})` : '';
  return `Retry later, pick another judge with --judge-model <provider>/<config>${pick}, or run only the static checks with --judge-model none.`;
}

if (judge) {
  try {
    await judge.model.complete([{ role: 'user', content: 'Reply with OK.' }]);
  } catch (error) {
    if (!(error instanceof ChatModelError)) throw error;
    console.error(`The judge ${judge.name} failed: ${error.message}\n${judgeHint(config)}`);
    process.exit(1);
  }
}

await loadChatLocale('de');
const runs: Array<{ name: string; results: EvalResult[] }> = [];
for (const { name, model: chatModel } of models) {
  const results = await runEvals(chatModel, cases, { judge: judge?.model, concurrency });
  runs.push({ name, results });
  const judging = judge ? `judged by ${judge.name}` : 'static checks only';
  console.log(`===== ${name}, prompt ${CHAT_PROMPT_VERSION}, ${judging}\n`);
  console.log(evalReport(results));
  const judgeErrors = results.filter((r) => r.judgeError !== undefined).length;
  if (judge && judgeErrors > 0) {
    console.error(
      `\n⚠️ The judge ${judge.name} failed on ${judgeErrors} answers, which count as failed. ${judgeHint(config)}`,
    );
  }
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
