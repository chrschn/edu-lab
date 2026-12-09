/** Runs the evaluation cases against a model and sums up the results. */
import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { ConfigurationModel } from '@edulab/protocol';
import { ChatRequestSchema } from '@edulab/protocol';
import { parseAnswer, reaskMessage } from './answer_parser.js';
import type { EvalCase } from './eval_cases.js';
import { chain, refsResolve } from './eval_cases.js';
import { judgeAnswer } from './eval_judge.js';
import type { ChatCompletion, ChatModel } from './llm_client.js';
import { ChatModelError } from './llm_client.js';
import { buildChatPrompt } from './prompt_builder.js';

export interface EvalResult {
  id: string;
  category: EvalCase['category'];
  problems: string[];
  inputTokens: number;
  outputTokens: number;
  /** Whether the answer had block snippets, and whether one was unreadable. */
  snippets: number;
  unreadableSnippets: number;
  raw: string;
  /** The judge's reasoning, if it judged the answer. */
  judgement?: string;
  /** Why the judge gave no verdict, e.g. an outage; the case then fails. */
  judgeError?: string;
  judgeInputTokens: number;
  judgeOutputTokens: number;
}

export interface EvalOptions {
  /** The model that judges the cases with a criterion; without it, their fallback checks run. */
  judge?: ChatModel;
  /** How many cases run at once; 1 by default. */
  concurrency?: number;
}

/**
 * Answers each case once, without a re-ask, so unreadable snippets show in the results. The
 * results keep the order of the cases.
 */
export async function runEvals(
  model: ChatModel,
  cases: readonly EvalCase[],
  options: EvalOptions = {},
): Promise<EvalResult[]> {
  const results: EvalResult[] = new Array<EvalResult>(cases.length);
  let next = 0;
  // Each worker takes the next case that no other worker has taken yet.
  const worker = async () => {
    while (next < cases.length) {
      const index = next++;
      const evalCase = cases[index];
      if (evalCase) results[index] = await runCase(model, evalCase, options);
    }
  };
  const workers = Math.max(1, Math.min(options.concurrency ?? 1, cases.length));
  await Promise.all(Array.from({ length: workers }, worker));
  return results;
}

/** The configuration with the case's components put on their ports. */
function withComponents(
  configuration: ConfigurationModel,
  components: EvalCase['components'],
): ConfigurationModel {
  return components === undefined
    ? configuration
    : { ...configuration, components: { ...configuration.components, ...components } };
}

/** Answers one case and checks the answer. */
async function runCase(
  model: ChatModel,
  evalCase: EvalCase,
  options: EvalOptions,
): Promise<EvalResult> {
  const manifest = getRequiredPlatformManifest(evalCase.robot);
  const first = chain(evalCase.program ?? []);
  const declarations = chain(evalCase.globals ?? []);
  const request = ChatRequestSchema.parse({
    sessionId: `eval-${evalCase.id}`,
    configuration: withComponents(
      manifest.presetConfigurations[0]?.configuration ?? { robot: manifest.id, components: {} },
      evalCase.components,
    ),
    program: {
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'robControls_start',
            id: 'start',
            ...(declarations !== undefined && {
              inputs: { ST: { block: declarations } },
              extraState: { declare: true },
            }),
            ...(first !== undefined && { next: { block: first } }),
          },
        ],
      },
    },
    activeExtensions: [...(manifest.builtinExtensions ?? []), ...(evalCase.extensions ?? [])],
    ...(evalCase.neuralNetwork && { neuralNetwork: evalCase.neuralNetwork }),
    tier: evalCase.tier ?? 'beginner',
    locale: evalCase.locale,
    message: evalCase.message,
    history: evalCase.history ?? [],
  });
  const prompt = buildChatPrompt(request);
  const answerContext = {
    context: prompt.context,
    refs: prompt.refs,
    categories: prompt.categories,
    symbols: prompt.symbols,
    locale: evalCase.locale,
  };
  let messages = prompt.messages;
  if (evalCase.firstAnswer !== undefined) {
    // The re-ask the chat service would send after this first answer.
    const { invalid } = parseAnswer(evalCase.firstAnswer, answerContext);
    if (invalid.length === 0) throw new Error(`${evalCase.id}: the first answer is readable`);
    messages = [
      ...messages,
      { role: 'assistant', content: evalCase.firstAnswer },
      { role: 'user', content: reaskMessage(invalid) },
    ];
  }
  let completion: ChatCompletion;
  try {
    completion = await model.complete(messages);
  } catch (error) {
    // A failed request, e.g. a timeout, fails its case; the other cases still run.
    if (!(error instanceof ChatModelError)) throw error;
    return {
      id: evalCase.id,
      category: evalCase.category,
      problems: [`no answer: ${error.message}`],
      inputTokens: 0,
      outputTokens: 0,
      snippets: 0,
      unreadableSnippets: 0,
      raw: '',
      judgeInputTokens: 0,
      judgeOutputTokens: 0,
    };
  }
  const parsed = parseAnswer(completion.text, answerContext);
  const answer = { raw: completion.text, parsed };
  const { judge } = options;
  // A reference the lab can't show is a fault in any answer.
  const checks = [
    ...evalCase.checks,
    ...(judge ? [] : (evalCase.judge?.fallback ?? [])),
    refsResolve,
  ];
  const problems = checks.flatMap((check) => check(answer) ?? []);
  const result: EvalResult = {
    id: evalCase.id,
    category: evalCase.category,
    problems,
    inputTokens: completion.inputTokens,
    outputTokens: completion.outputTokens,
    snippets: parsed.segments.filter((s) => s.kind === 'blocks').length + parsed.invalid.length,
    unreadableSnippets: parsed.invalid.length,
    raw: completion.text,
    judgeInputTokens: 0,
    judgeOutputTokens: 0,
  };
  if (judge && evalCase.judge) {
    try {
      const verdict = await judgeAnswer(judge, {
        robot: manifest.displayName,
        locale: evalCase.locale,
        tier: request.tier,
        program: prompt.program,
        history: request.history,
        message: evalCase.message,
        answer: completion.text,
        criterion: evalCase.judge.criterion,
      });
      result.judgement = verdict.reasoning;
      result.judgeInputTokens = verdict.inputTokens;
      result.judgeOutputTokens = verdict.outputTokens;
      if (!verdict.pass) problems.push(`judge: ${verdict.reasoning}`);
    } catch (error) {
      if (!(error instanceof ChatModelError)) throw error;
      result.judgeError = error.message;
      problems.push(`judge failed: ${error.message}`);
    }
  }
  return result;
}

/** A plain-text report: one line per case, then the totals. */
export function evalReport(results: readonly EvalResult[]): string {
  const lines = results.map(
    (r) =>
      `${r.problems.length === 0 ? 'PASS' : 'FAIL'}  ${r.id.padEnd(28)} ${r.category.padEnd(14)} ${r.problems.join('; ')}`,
  );
  const passed = results.filter((r) => r.problems.length === 0).length;
  const snippets = results.reduce((n, r) => n + r.snippets, 0);
  const unreadable = results.reduce((n, r) => n + r.unreadableSnippets, 0);
  const input = results.reduce((n, r) => n + r.inputTokens, 0);
  const output = results.reduce((n, r) => n + r.outputTokens, 0);
  const judged = results.filter((r) => r.judgement !== undefined).length;
  const judgeInput = results.reduce((n, r) => n + r.judgeInputTokens, 0);
  const judgeOutput = results.reduce((n, r) => n + r.judgeOutputTokens, 0);
  const judgeErrors = results.flatMap((r) => (r.judgeError === undefined ? [] : [r.judgeError]));
  return [
    ...lines,
    '',
    `Passed ${passed} of ${results.length}.`,
    `Unreadable snippets: ${unreadable} of ${snippets}.`,
    `Tokens: ${input} in, ${output} out (${Math.round(input / Math.max(1, results.length))} in per case).`,
    ...(judged > 0
      ? [`Judge: ${judged} answers, ${judgeInput} tokens in, ${judgeOutput} out.`]
      : []),
    ...(judgeErrors.length > 0
      ? [`Judge failed on ${judgeErrors.length} answers: ${[...new Set(judgeErrors)].join('; ')}`]
      : []),
  ].join('\n');
}
