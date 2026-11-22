import { getRequiredPlatformManifest } from '@edulab/platforms';
import { DataTypeSchema } from '@edulab/protocol';
import * as Blockly from 'blockly';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadLabLocale, setBlocklyLocale } from '../blockly/blockly_locale.js';
import { getFieldString } from '../blockly/blockly_typing.js';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { setBlocklyDataTypeSource } from '../blockly/variable_blocks.js';

const optionValues = (block: Blockly.Block, name: string) => {
  const field = block.getField(name);
  if (!(field instanceof Blockly.FieldDropdown)) throw new Error(`No dropdown ${name}`);
  return field.getOptions(false).map(([, value]) => value);
};

const useRobot = (robotId: string) =>
  setBlocklyDataTypeSource(() => getRequiredPlatformManifest(robotId).dataTypes);

describe('list types', () => {
  beforeAll(async () => {
    await loadLabLocale('en');
    setBlocklyLocale('en');
    registerNepoBlocks();
  });
  afterEach(() => setBlocklyDataTypeSource(() => DataTypeSchema.options));

  it("offers the element types of the robot's lists", () => {
    const ws = new Blockly.Workspace();
    useRobot('ev3dev');
    const list = Blockly.serialization.blocks.append({ type: 'robLists_create_with' }, ws);
    expect(optionValues(list, 'LIST_TYPE')).toEqual([
      'NUMBER',
      'BOOLEAN',
      'STRING',
      'COLOUR',
      'CONNECTION',
    ]);
    useRobot('ev3lejosv1');
    expect(optionValues(list, 'LIST_TYPE')).not.toContain('CONNECTION');
    expect(optionValues(list, 'LIST_TYPE')).toContain('COLOUR');
  });

  it('keeps the types of legacy lists and loops, named in mixed case', () => {
    const ws = new Blockly.Workspace();
    useRobot('ev3dev');
    const load = (state: Blockly.serialization.blocks.State) =>
      Blockly.serialization.blocks.append(state, ws);
    const colours = load({ type: 'robLists_create_with', fields: { LIST_TYPE: 'Colour' } });
    const connections = load({ type: 'robLists_repeat', fields: { LIST_TYPE: 'Connection' } });
    const texts = load({ type: 'robControls_forEach', fields: { TYPE: 'String' } });
    expect(getFieldString(colours, 'LIST_TYPE')).toBe('COLOUR');
    expect(getFieldString(connections, 'LIST_TYPE')).toBe('CONNECTION');
    expect(getFieldString(texts, 'TYPE')).toBe('STRING');
    // A type the robot has no lists of is kept and offered.
    useRobot('ev3lejosv1');
    const images = load({ type: 'robLists_create_with', fields: { LIST_TYPE: 'Image' } });
    expect(getFieldString(images, 'LIST_TYPE')).toBe('IMAGE');
    expect(optionValues(images, 'LIST_TYPE')).toContain('IMAGE');
  });

  describe('item shadows', () => {
    /** Lets Blockly fire its queued events, which run the blocks' change handlers. */
    const flushEvents = async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise((resolve) => setTimeout(resolve, 0));
    };
    const numberShadow = { shadow: { type: 'math_number', fields: { NUM: 0 } } };
    const shadowType = (block: Blockly.Block, input: string) =>
      block.getInput(input)?.connection?.getShadowState()?.type;

    it('follow the type of a list, with blocks plugged into the items kept', async () => {
      const ws = new Blockly.Workspace();
      const list = Blockly.serialization.blocks.append(
        {
          type: 'robLists_create_with',
          inputs: {
            ADD0: numberShadow,
            ADD1: { ...numberShadow, block: { type: 'math_number', fields: { NUM: 5 } } },
          },
        },
        ws,
      );
      const plugged = list.getInputTargetBlock('ADD1');
      await flushEvents();

      list.setFieldValue('IMAGE', 'LIST_TYPE');
      await flushEvents();
      expect(shadowType(list, 'ADD0')).toBe('mbedImage_image');
      expect(list.getInputTargetBlock('ADD0')?.isShadow()).toBe(true);
      expect(list.getInputTargetBlock('ADD1')).toBe(plugged);
      expect(shadowType(list, 'ADD1')).toBe('mbedImage_image');

      list.setFieldValue('STRING', 'LIST_TYPE');
      await flushEvents();
      expect(list.getInputTargetBlock('ADD0')?.getFieldValue('TEXT')).toBe('');

      list.setFieldValue('CONNECTION', 'LIST_TYPE');
      await flushEvents();
      expect(list.getInputTargetBlock('ADD0')).toBeNull();
      expect(list.getInputTargetBlock('ADD1')).toBe(plugged);
    });

    it('follow the type of a repeated item, and its undo', async () => {
      const ws = new Blockly.Workspace();
      const repeat = Blockly.serialization.blocks.append(
        {
          type: 'robLists_repeat',
          fields: { LIST_TYPE: 'NUMBER' },
          inputs: { ITEM: numberShadow },
        },
        ws,
      );
      await flushEvents();
      ws.clearUndo();
      repeat.setFieldValue('BOOLEAN', 'LIST_TYPE');
      await flushEvents();
      expect(shadowType(repeat, 'ITEM')).toBe('logic_boolean');
      ws.undo(false);
      await flushEvents();
      expect(getFieldString(repeat, 'LIST_TYPE')).toBe('NUMBER');
      expect(shadowType(repeat, 'ITEM')).toBe('math_number');
    });

    it('are removed with their items, while plugged-in blocks are kept', () => {
      const ws = new Blockly.Workspace();
      const list = Blockly.serialization.blocks.append(
        {
          type: 'robLists_create_with',
          inputs: {
            ADD0: numberShadow,
            ADD1: { ...numberShadow, block: { type: 'math_number', fields: { NUM: 5 } } },
          },
        },
        ws,
      );
      const plugged = list.getInputTargetBlock('ADD1');
      list.loadExtraState?.({ itemCount: 0 });
      expect(ws.getAllBlocks(false)).toEqual([list, plugged]);
      expect(plugged?.getParent()).toBeNull();
    });

    it('are not added to the empty items of a loaded list', async () => {
      const ws = new Blockly.Workspace();
      const list = Blockly.serialization.blocks.append(
        { type: 'robLists_create_with', fields: { LIST_TYPE: 'Image' } },
        ws,
      );
      await flushEvents();
      expect(list.getInputTargetBlock('ADD0')).toBeNull();
    });
  });
});
