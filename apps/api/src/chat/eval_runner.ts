/** Runs the evaluation cases against a model and sums up the results. */
import { getRequiredPlatformManifest } from '@edulab/platforms';
import { ChatRequestSchema } from '@edulab/protocol';
import { parseAnswer } from './answer_parser.js';
import type { EvalCase } from './eval_cases.js';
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
}

/** The statements linked one below the other, as the first one's Blockly JSON. */
function chain(
  statements: ReadonlyArray<Record<string, unknown>>,
): Record<string, unknown> | undefined {
  return statements.reduceRight<Record<string, unknown> | undefined>(
    (below, statement) => (below ? { ...statement, next: { block: below } } : statement),
    undefined,
  );
}

/** Answers each case once, without a re-ask, so unreadable snippets show in the results. */
export async function runEvals(
  model: ChatModel,
  cases: readonly EvalCase[],
): Promise<EvalResult[]> {
  const results: EvalResult[] = [];
  for (const evalCase of cases) {
    const manifest = getRequiredPlatformManifest(evalCase.robot);
    const first = chain(evalCase.program ?? []);
    const request = ChatRequestSchema.parse({
      sessionId: `eval-${evalCase.id}`,
      configuration: manifest.presetConfigurations[0]?.configuration ?? {
        robot: manifest.id,
        components: {},
      },
      program: {
        blocks: {
          languageVersion: 0,
          blocks: [
            {
              type: 'robControls_start',
              id: 'start',
              ...(first !== undefined && { next: { block: first } }),
            },
          ],
        },
      },
      tier: evalCase.tier ?? 'beginner',
      locale: evalCase.locale,
      message: evalCase.message,
    });
    const prompt = buildChatPrompt(request);
    let completion: ChatCompletion;
    try {
      completion = await model.complete(prompt.messages);
    } catch (error) {
      // A failed request, e.g. a timeout, fails its case; the other cases still run.
      if (!(error instanceof ChatModelError)) throw error;
      results.push({
        id: evalCase.id,
        category: evalCase.category,
        problems: [`no answer: ${error.message}`],
        inputTokens: 0,
        outputTokens: 0,
        snippets: 0,
        unreadableSnippets: 0,
        raw: '',
      });
      continue;
    }
    const parsed = parseAnswer(completion.text, {
      context: prompt.context,
      refs: prompt.refs,
      symbols: prompt.symbols,
      locale: evalCase.locale,
    });
    const answer = { raw: completion.text, parsed };
    results.push({
      id: evalCase.id,
      category: evalCase.category,
      problems: evalCase.checks.flatMap((check) => check(answer) ?? []),
      inputTokens: completion.inputTokens,
      outputTokens: completion.outputTokens,
      snippets: parsed.segments.filter((s) => s.kind === 'blocks').length + parsed.invalid.length,
      unreadableSnippets: parsed.invalid.length,
      raw: completion.text,
    });
  }
  return results;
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
  return [
    ...lines,
    '',
    `Passed ${passed} of ${results.length}.`,
    `Unreadable snippets: ${unreadable} of ${snippets}.`,
    `Tokens: ${input} in, ${output} out (${Math.round(input / Math.max(1, results.length))} in per case).`,
  ].join('\n');
}
