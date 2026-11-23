// @vitest-environment jsdom
import * as Blockly from 'blockly';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadLabLocale, setBlocklyLocale } from '../blockly/blockly_locale.js';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';

const numberShadow = { shadow: { type: 'math_number', fields: { NUM: 0 } } };
const visible = (block: Blockly.Block, input: string) => block.getInput(input)?.isVisible();

let ws: Blockly.WorkspaceSvg | undefined;

/** A block loaded from `state` into a new rendered workspace. */
function rendered(state: Blockly.serialization.blocks.State): Blockly.BlockSvg {
  const div = document.createElement('div');
  document.body.append(div);
  ws = Blockly.inject(div, {});
  const block = Blockly.serialization.blocks.append(state, ws);
  if (!(block instanceof Blockly.BlockSvg)) throw new Error('Block not rendered');
  return block;
}

/** Lets Blockly fire its queued events, which run the blocks' change handlers. */
const flushEvents = () => new Promise((resolve) => setTimeout(resolve, 100));

describe('list index inputs', () => {
  beforeAll(async () => {
    // jsdom has no canvas, which Blockly measures texts with.
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      value: () => ({ font: '', measureText: () => ({ width: 10 }) }),
    });
    await loadLabLocale('en');
    setBlocklyLocale('en');
    registerNepoBlocks();
  });
  afterEach(() => ws?.dispose());

  it.each(['robLists_getIndex', 'robLists_setIndex'])(
    'show only for positions with an index in %s',
    (type) => {
      const block = rendered({ type, inputs: { AT: numberShadow } });
      expect(visible(block, 'AT')).toBe(true);
      block.setFieldValue('LAST', 'WHERE');
      expect(visible(block, 'AT')).toBe(false);
      expect(block.getField('WHERE')?.isVisible()).toBe(true);
      expect(block.getInputTargetBlock('AT')?.isShadow()).toBe(true);
      block.setFieldValue('FROM_END', 'WHERE');
      expect(visible(block, 'AT')).toBe(true);
    },
  );

  it('follow each end of a sub-list on its own, also when loaded', () => {
    const sublist = rendered({
      type: 'robLists_getSublist',
      fields: { WHERE1: 'FIRST', WHERE2: 'FROM_END' },
      inputs: { AT1: numberShadow, AT2: numberShadow },
    });
    expect(visible(sublist, 'AT1')).toBe(false);
    expect(visible(sublist, 'AT2')).toBe(true);
    sublist.setFieldValue('LAST', 'WHERE2');
    expect(visible(sublist, 'AT2')).toBe(false);
  });

  it('move a block out of an input they hide, and keep it', () => {
    const get = rendered({
      type: 'robLists_getIndex',
      inputs: { AT: { ...numberShadow, block: { type: 'math_number', fields: { NUM: 2 } } } },
    });
    const index = get.getInputTargetBlock('AT');
    get.setFieldValue('FIRST', 'WHERE');
    expect(index?.getParent()).toBeNull();
    expect(index?.isDisposed()).toBe(false);
    expect(get.getInputTargetBlock('AT')?.isShadow()).toBe(true);
  });

  it('stay hidden when the block is collapsed and expanded', async () => {
    const get = rendered({ type: 'robLists_getIndex', fields: { WHERE: 'LAST' } });
    get.setCollapsed(true);
    // Blockly merges the events of one tick, which would cancel each other out.
    await flushEvents();
    get.setCollapsed(false);
    await flushEvents();
    expect(visible(get, 'AT')).toBe(false);
  });
});
