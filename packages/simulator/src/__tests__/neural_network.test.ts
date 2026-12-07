import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  forward,
  generateStackMachineBytecode,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
} from '@edulab/core-ast';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import { describe, expect, it } from 'vitest';
import { collectSimValues, SimulationScene } from '../index.js';

const FIXTURE = path.join(
  import.meta.dirname,
  '../../../core_ast/src/__tests__/fixtures/legacy_programs/xnn/common/neuralNetwork.xml',
);

/** Runs the legacy test program that uses every neural network block on the xNN robot. */
function runLegacyProgram() {
  const migrated = migrateLegacyXml(fs.readFileSync(FIXTURE, 'utf8'), 'xNN');
  const ast = parseBlocklyWorkspaceToAst(migrated.programWorkspace, 'xNN', migrated.neuralNetwork);
  const manifest = getRequiredPlatformManifest('xNN');
  const configuration = manifest.presetConfigurations[0].configuration;
  const scene = new SimulationScene();
  const robot = scene.addRobot({
    manifest,
    configuration,
    bytecode: generateStackMachineBytecode(ast, configuration),
  });
  for (let frame = 0; frame < 600 && !scene.isProgramFinished(); frame++) {
    scene.step(1 / 60, frame * 17);
  }
  expect(scene.isProgramFinished()).toBe(true);
  return { scene, robot };
}

describe('neural networks in the simulation', () => {
  it('runs the network with the weights and biases the program set', () => {
    const { robot } = runLegacyProgram();
    // n1 = 2, n3 = 4; n1→h1n1 := 6, n3→h1n1 := 5, b(n2) := 1, b(n4) := 2.
    // h1n1 = 1 + 2·6 + 4·5 = 33, h1n2 = 2 + 2·3 + 4·4 = 24, n2 = 1 + 33·7 + 24·6 = 376.
    expect(robot.interpreter.getVariable('n')).toBe(376);
    const { network, values } = robot.interpreter.hardwareState.neuralNetwork;
    expect(network && Object.fromEntries(forward(network, values))).toEqual(
      Object.fromEntries(values),
    );
  });

  it('shows all neurons in the simulation values', () => {
    const { scene, robot } = runLegacyProgram();
    expect(collectSimValues(scene, robot).neurons.map((n) => [n.name, n.value])).toEqual([
      ['n1', 2],
      ['n3', 4],
      ['h1n1', 33],
      ['h1n2', 24],
      ['n2', 376],
      ['n4', 386],
    ]);
  });
});
