import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  blocksSimulationRun,
  generateStackMachineBytecode,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
  validateProgramAgainstConfiguration,
} from '@edulab/core-ast';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import { SimulationScene } from '@edulab/simulator';
import { describe, expect, it } from 'vitest';

const LEGACY_PROGRAMS = path.resolve(
  import.meta.dirname,
  '../../../../packages/core_ast/src/__tests__/fixtures/legacy_programs/mbot',
);

const manifest = getRequiredPlatformManifest('mbot');

/** A legacy mBot program in the simulation, with its own configuration. */
function simulate(file: string) {
  const xml = fs.readFileSync(path.join(LEGACY_PROGRAMS, file), 'utf8');
  const migrated = migrateLegacyXml(xml, 'mbot');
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

describe('the simulation of legacy mBot programs', () => {
  const files = fs.readdirSync(LEGACY_PROGRAMS).filter((file) => file.endsWith('.xml'));
  it.each(files)('runs %s with every block', (file) => {
    const { scene, diagnostics } = simulate(file);
    // Blocks that the mBot's C++ doesn't support yet don't keep the simulation from running.
    expect(diagnostics.filter(blocksSimulationRun)).toEqual([]);
    expect(diagnostics.filter((d) => d.code === 'UNKNOWN_BLOCK')).toEqual([]);
    let now = 0;
    for (let i = 0; i < 120; i++) scene.step(1 / 60, (now += 1000 / 60));
  });
});
