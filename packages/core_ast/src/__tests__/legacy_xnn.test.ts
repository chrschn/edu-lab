import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { forEachNode } from '../ast/children.js';
import { migrateLegacyXml, parseBlocklyWorkspaceToAst } from '../index.js';

// Programs of the legacy lab's cross-compiler tests for the xNN robot.
const FIXTURES = path.join(import.meta.dirname, 'fixtures/legacy_programs/xnn');
const PROGRAMS = ['robot', 'common'].flatMap((folder) =>
  fs.readdirSync(path.join(FIXTURES, folder)).map((file) => path.join(folder, file)),
);

/**
 * Blocks to ignore: those of the legacy lab that only its developers used, and EV3 blocks the
 * migrator doesn't convert yet, which aren't part of the neural network extension.
 */
const IGNORED_BLOCKS: readonly string[] = [
  'robActions_assert',
  'robActions_debug',
  'actions_bricklight_on_ev3',
  'actions_bricklight_off_ev3',
  'robSensors_compass_calibrate',
];

function migrated(file: string) {
  return migrateLegacyXml(fs.readFileSync(path.join(FIXTURES, file), 'utf8'), 'xNN');
}

describe('legacy xNN programs', () => {
  it.each(PROGRAMS)('have no unknown blocks: %s', (file) => {
    const { programWorkspace, neuralNetwork } = migrated(file);
    const unknown = new Set<string>();
    forEachNode(parseBlocklyWorkspaceToAst(programWorkspace, 'xNN', neuralNetwork), (node) => {
      if (node.kind === 'UnknownStmt' || node.kind === 'UnknownExpr') {
        unknown.add(node.meta.blockType);
      }
    });
    expect([...unknown].filter((type) => !IGNORED_BLOCKS.includes(type))).toEqual([]);
  });

  it('read weights as the user typed them', () => {
    const { neuralNetwork, usesNeuralNetwork } = migrated('robot/nn_step.xml');
    expect(usesNeuralNetwork).toBe(true);
    expect(neuralNetwork?.hiddenNeurons).toEqual([['h1n1', 'h1n2', 'h1n3']]);
    // Typed as "1", "-1", "0" / "1", "/1", ":1" and "-1.0", "-1,0" / "-1/15", "1.0" / "-1/15", "1,0".
    expect(neuralNetwork?.weights).toEqual([
      [
        [1, -1, 0],
        [1, 1, 1],
      ],
      [
        [-1, -1],
        [-1 / 15, 1],
        [-1 / 15, 1],
      ],
    ]);
    expect(neuralNetwork?.biases).toEqual([
      [1, 1, 0],
      [0, 0],
    ]);
  });
});
