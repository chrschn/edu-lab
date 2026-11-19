import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  generateStackMachineBytecode,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
  validateProgramAgainstConfiguration,
} from '@edulab/core-ast';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import { SimulationScene } from '@edulab/simulator';
import { describe, expect, it } from 'vitest';
import { robotViewState } from '../simulation/robot_view_state.js';

const LEGACY_PROGRAMS = path.resolve(
  import.meta.dirname,
  '../../../../packages/core_ast/src/__tests__/fixtures/legacy_programs/spike_pybricks',
);

const manifest = getRequiredPlatformManifest('spikePybricks');

/** A legacy SPIKE program in the simulation, with its own configuration. */
function simulate(file: string) {
  const xml = fs.readFileSync(path.join(LEGACY_PROGRAMS, file), 'utf8');
  const migrated = migrateLegacyXml(xml, 'spikePybricks');
  const configuration = { ...migrated.configuration, robot: manifest.id };
  const program = parseBlocklyWorkspaceToAst(migrated.programWorkspace);
  const { diagnostics } = validateProgramAgainstConfiguration(program, configuration, manifest);
  const scene = new SimulationScene();
  const robot = scene.addRobot({
    manifest,
    configuration,
    bytecode: generateStackMachineBytecode(program, configuration),
  });
  return { scene, robot, diagnostics };
}

describe('the simulation of legacy SPIKE programs', () => {
  it.each(fs.readdirSync(LEGACY_PROGRAMS))('runs %s with every block', (file) => {
    const { scene, diagnostics } = simulate(file);
    expect(diagnostics).toEqual([]);
    let now = 0;
    for (let i = 0; i < 120; i++) scene.step(1 / 60, (now += 1000 / 60));
  });

  it('drives the robot with the motors of its drive and shows the hub light', () => {
    const drive = simulate('action_drive.xml');
    const start = drive.robot.pose.x;
    let now = 0;
    for (let i = 0; i < 60; i++) drive.scene.step(1 / 60, (now += 1000 / 60));
    expect(drive.robot.pose.x).not.toBe(start);

    const light = simulate('action_light.xml');
    const view = manifest.robotView;
    if (!view) throw new Error('SPIKE has a robot view');
    light.scene.step(1 / 60, 10);
    expect(robotViewState(light.robot, view, 10).leds[0]).toMatch(/^#[0-9a-f]{6}$/i);
  });
});
