// @vitest-environment jsdom
import * as Blockly from 'blockly';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { RobotOnlyIcon, setRobotOnlyText } from '../blockly/robot_only_icon.js';

let ws: Blockly.WorkspaceSvg | undefined;

/** A rendered receive block in a new workspace. */
function receiveBlock(): Blockly.BlockSvg {
  const div = document.createElement('div');
  document.body.append(div);
  ws = Blockly.inject(div, {});
  const block = Blockly.serialization.blocks.append({ type: 'mbedCommunication_receiveBlock' }, ws);
  if (!(block instanceof Blockly.BlockSvg)) throw new Error('Block not rendered');
  return block;
}

describe('robot-only icon', () => {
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

  it('shows the text as tooltip of an "i" next to the warning icon', () => {
    const block = receiveBlock();
    setRobotOnlyText(block, 'Works on the robot');
    const icon = block.getIcon(RobotOnlyIcon.TYPE);
    expect(icon?.getText()).toBe('Works on the robot');
    expect(icon?.getWeight()).toBeLessThan(2);
    expect(block.getSvgRoot().querySelector('.edu-robot-only-icon path')).not.toBeNull();
    // A block can also have a warning; both icons stay.
    block.setWarningText('Problem');
    expect(block.getIcon(Blockly.icons.IconType.WARNING)).toBeDefined();
    expect(block.getIcon(RobotOnlyIcon.TYPE)).toBe(icon);
  });

  it('replaces the text and removes the icon for null', () => {
    const block = receiveBlock();
    setRobotOnlyText(block, 'First');
    setRobotOnlyText(block, 'Second');
    expect(block.getIcon(RobotOnlyIcon.TYPE)?.getText()).toBe('Second');
    setRobotOnlyText(block, null);
    expect(block.getIcon(RobotOnlyIcon.TYPE)).toBeUndefined();
  });

  it('is not saved with the program', () => {
    const block = receiveBlock();
    setRobotOnlyText(block, 'Works on the robot');
    expect(Blockly.serialization.blocks.save(block)).not.toHaveProperty('icons');
  });
});
