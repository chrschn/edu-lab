import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { forEachNode } from '../ast/children.js';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { RobotId } from '@edulab/protocol';
import {
  generateTargetSourceCode,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
} from '../index.js';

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

function migrated(file: string, robot: RobotId = 'xNN') {
  return migrateLegacyXml(fs.readFileSync(path.join(FIXTURES, file), 'utf8'), robot);
}

/** The code `robot` generates for `file`. */
function generated(file: string, robot: RobotId): string {
  const { programWorkspace, neuralNetwork, configuration } = migrated(file, robot);
  const manifest = getRequiredPlatformManifest(robot);
  const ast = parseBlocklyWorkspaceToAst(programWorkspace, robot, neuralNetwork);
  // The common programs come without a configuration, so they run on the default one.
  const config = file.startsWith('common/')
    ? manifest.presetConfigurations[0].configuration
    : configuration;
  return generateTargetSourceCode(ast, config, manifest, { programName: 'NEPOprog' });
}

/**
 * The lines of `code` that declare or use weights and biases, or run a step, sorted. Where code
 * goes and how `global` lists the variables differ from the legacy lab on purpose.
 */
function networkLines(code: string): string[] {
  return code
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => /____(w_|b_|nnStep)/.test(line) && !line.startsWith('global '))
    .sort();
}

/**
 * The network's variables and step of `code`, without initial values: the legacy lab writes
 * them as the user typed them, e.g. `-1/15f`, EDU Lab as numbers.
 */
function networkStructure(code: string): string[] {
  return networkLines(code)
    .filter((line) => line.startsWith('private float') || /^____\w+ = ____b_/.test(line))
    .map((line) => line.replace(/ = [^_].*$/, ''));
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

  it.each([
    ['common/neuralNetwork.xml', 'ev3dev', 'ev3dev.py'],
    ['common/neuralNetwork.xml', 'microbitv2', 'microbitv2.py'],
    ['common/neuralNetwork.xml', 'ev3lejosv1', 'ev3lejosv1.java'],
    ['common/neuralNetwork.xml', 'calliope2017NoBlue', 'calliope2017NoBlue.cpp'],
  ] as const)('generate the network code of the legacy lab: %s on %s', (file, robot, expected) => {
    const legacy = fs.readFileSync(path.join(FIXTURES, 'expected', expected), 'utf8');
    expect(networkLines(generated(file, robot))).toEqual(networkLines(legacy));
  });

  // The legacy lab's xNN robot ran leJOS, so its Java is compared with the leJOS robot's.
  it('generate the network of the legacy xNN robot in Java', () => {
    const legacy = fs.readFileSync(path.join(FIXTURES, 'expected', 'xNN_nn_step.java'), 'utf8');
    const code = generated('robot/nn_step.xml', 'ev3lejosv1');
    expect(networkStructure(code)).toEqual(networkStructure(legacy));
    expect(networkStructure(code)).toHaveLength(22);
  });

  it.each(PROGRAMS)('generate the code of ev3dev on the xNN robot: %s', (file) => {
    expect(generated(file, 'xNN')).toEqual(generated(file, 'ev3dev'));
  });
});
