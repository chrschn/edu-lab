// @vitest-environment jsdom
import * as Blockly from 'blockly';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { watchWarningReveals } from '../blockly/warning_reveal.js';
import type { WarningReveals } from '../blockly/warning_reveal.js';

let ws: Blockly.WorkspaceSvg | undefined;
let reveals: WarningReveals | undefined;

/** A rendered block with a warning, in a workspace whose warnings are revealed. */
function blockWithWarning(): Blockly.BlockSvg {
  const div = document.createElement('div');
  document.body.append(div);
  ws = Blockly.inject(div, {});
  reveals = watchWarningReveals(ws);
  const block = Blockly.serialization.blocks.append({ type: 'robControls_start' }, ws);
  if (!(block instanceof Blockly.BlockSvg)) throw new Error('Block not rendered');
  block.setWarningText('Problem');
  return block;
}

const warningOf = (block: Blockly.BlockSvg) => block.getIcon(Blockly.icons.IconType.WARNING);

/** Lets Blockly open or close bubbles and fire their events. */
async function settle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(50);
}

describe('warning reveals', () => {
  beforeAll(() => {
    registerNepoBlocks();
    // jsdom has no canvas, which Blockly measures texts with, and no SVG layout.
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      value: () => ({ font: '', measureText: () => ({ width: 10 }) }),
    });
    Object.defineProperty(SVGElement.prototype, 'getBBox', {
      value: () => ({ x: 0, y: 0, width: 10, height: 10 }),
    });
  });
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    reveals?.stop();
    ws?.dispose();
    vi.useRealTimers();
  });

  it('opens a warning for five seconds', async () => {
    const block = blockWithWarning();
    expect(warningOf(block)?.bubbleIsVisible()).toBe(false);
    reveals?.reveal([block.id]);
    await settle();
    expect(warningOf(block)?.bubbleIsVisible()).toBe(true);
    await vi.advanceTimersByTimeAsync(4800);
    expect(warningOf(block)?.bubbleIsVisible()).toBe(true);
    await vi.advanceTimersByTimeAsync(200);
    await settle();
    expect(warningOf(block)?.bubbleIsVisible()).toBe(false);
  });

  it('keeps a warning the user opened open', async () => {
    const block = blockWithWarning();
    reveals?.reveal([block.id]);
    await settle();
    // Clicking the icon closes the revealed warning and opens it again.
    warningOf(block)?.onClick();
    await settle();
    warningOf(block)?.onClick();
    await settle();
    await vi.advanceTimersByTimeAsync(6000);
    expect(warningOf(block)?.bubbleIsVisible()).toBe(true);
  });
});
