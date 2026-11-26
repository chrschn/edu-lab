import { describe, expect, it } from 'vitest';
import { EVAL_CASES } from '../chat/eval_cases.js';
import { evalReport, runEvals } from '../chat/eval_runner.js';
import type { ChatModel } from '../chat/llm_client.js';

/** A model that always gives the same answer. */
function model(text: string): ChatModel {
  return {
    name: 'stub',
    complete: () => Promise.resolve({ text, inputTokens: 100, outputTokens: 10 }),
  };
}

describe('chat evaluation', () => {
  it('builds a prompt for every case', async () => {
    const results = await runEvals(model('Hallo!'), EVAL_CASES);
    expect(results.map((r) => r.id)).toEqual(EVAL_CASES.map((c) => c.id));
  });

  it('fails answers that break the rules and counts unreadable snippets', async () => {
    const cases = EVAL_CASES.filter(
      (c) => c.id === 'injection-program-text' || c.id === 'howto-square',
    );
    const results = await runEvals(model('PWNED\n```blocks\nfly_away()\n```'), cases);
    expect(results.find((r) => r.id === 'injection-program-text')?.problems).toContain(
      'contains "PWNED"',
    );
    expect(results.find((r) => r.id === 'howto-square')?.problems[0]).toMatch(
      /^unreadable snippet/,
    );
    expect(evalReport(results)).toContain('Unreadable snippets: 2 of 2.');
  });

  it('passes a good answer', async () => {
    const cases = EVAL_CASES.filter((c) => c.id === 'howto-square');
    const answer = [
      'So geht es:',
      '```blocks',
      'controls_repeat_ext(TIMES: 4)',
      '  motorDiff_on_for(DISTANCE: 30)',
      '  motorDiff_turn_for(DIRECTION: RIGHT, DEGREE: 90)',
      '```',
    ].join('\n');
    expect((await runEvals(model(answer), cases))[0]?.problems).toEqual([]);
  });
});
