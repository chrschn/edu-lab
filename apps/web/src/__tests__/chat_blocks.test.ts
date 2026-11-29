// @vitest-environment jsdom
import * as Blockly from 'blockly';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { getFieldString } from '../blockly/blockly_typing.js';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { addDeclaration } from '../blockly/variable_blocks.js';
import type { BlocksSegment } from '../chat/chat_blocks.js';
import { addSnippetToWorkspace } from '../chat/chat_blocks.js';

let ws: Blockly.WorkspaceSvg | undefined;

/** Fires queued Blockly events, including those queued by `onchange` handlers. */
const flushEvents = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
};

/** Fires queued Blockly events, which wait for the next animation frame. */
const flushFrame = () =>
  new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

const namesOf = (type: string) =>
  (ws?.getAllBlocks(true) ?? [])
    .filter((b) => b.type === type)
    .map((b) => getFieldString(b, 'VAR'));

describe('chat snippets on the workspace', () => {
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
  afterEach(() => ws?.dispose());

  it('renames a declared variable that collides, and uses an existing global of the same name', async () => {
    const div = document.createElement('div');
    document.body.append(div);
    ws = Blockly.inject(div, {});
    const start = Blockly.serialization.blocks.append({ type: 'robControls_start' }, ws);
    addDeclaration(start).setFieldValue('Count', 'VAR');
    Blockly.serialization.blocks.append({ type: 'robControls_for', fields: { VAR: 'i' } }, ws, {
      recordUndo: false,
    });
    await flushEvents();

    const segment: BlocksSegment = {
      kind: 'blocks',
      declarations: [
        { name: 'i', type: 'NUMBER' },
        { name: 'count', type: 'NUMBER' },
      ],
      blocks: [
        {
          type: 'variables_set',
          fields: { VAR: 'i' },
          inputs: { VALUE: { block: { type: 'variables_get', fields: { VAR: 'count' } } } },
        },
      ],
    };
    addSnippetToWorkspace(segment, ws);
    await flushEvents();

    expect(namesOf('robGlobalVariables_declare')).toEqual(['Count', 'i2']);
    expect(namesOf('robControls_for')).toEqual(['i']);
    expect(namesOf('variables_set')).toEqual(['i2']);
    expect(namesOf('variables_get')).toEqual(['Count']);
  });

  it('removes a snippet with its declarations in one undo step', async () => {
    const div = document.createElement('div');
    document.body.append(div);
    ws = Blockly.inject(div, {});
    Blockly.serialization.blocks.append({ type: 'robControls_start' }, ws);
    await flushFrame();
    const segment: BlocksSegment = {
      kind: 'blocks',
      declarations: [{ name: 'speed', type: 'NUMBER' }],
      blocks: [{ type: 'variables_get', fields: { VAR: 'speed' } }],
    };
    addSnippetToWorkspace(segment, ws);
    await flushFrame();
    expect(namesOf('robGlobalVariables_declare')).toEqual(['speed']);

    ws.undo(false);
    await flushFrame();
    expect(ws.getAllBlocks(false).map((b) => b.type)).toEqual(['robControls_start']);
  });
});
