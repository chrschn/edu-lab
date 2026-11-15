import type { BlocklyWorkspaceState } from '@edulab/core-ast';
import { getRequiredPlatformManifest, simBackgroundsFor } from '@edulab/platforms';
import type { SharedProgram } from '@edulab/protocol';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  currentSharedProgram,
  decodeSharedProgram,
  encodeSharedProgram,
} from '../share/share_link.js';
import { restoreBlockIds, stripBlockIds } from '../share/shared_blocks.js';
import { getSimulationScene, resetSimulationScene } from '../simulation/simulation_engine.js';
import { useLabStore } from '../store/use_lab_store.js';

const PROGRAM: BlocklyWorkspaceState = {
  blocks: {
    languageVersion: 0,
    blocks: [
      {
        type: 'robControls_start',
        id: 'start_root',
        x: 360,
        y: 60,
        next: {
          block: {
            type: 'robControls_wait_time',
            id: 'aVeryLongRandomBlockId',
            inputs: {
              WAIT: { shadow: { type: 'math_number', id: 'shadowId', fields: { NUM: 500 } } },
            },
          },
        },
      },
    ],
  },
  variables: [{ name: 'x', id: 'varId', type: 'Number' }],
};

describe('share links', () => {
  // Scenes with a background load its image asynchronously, which never finishes here.
  beforeAll(() => {
    vi.stubGlobal(
      'Image',
      class {
        src = '';
        complete = false;
        addEventListener(): void {}
      },
    );
  });

  it('strips block IDs but keeps variable IDs, and restores short block IDs', () => {
    const stripped = JSON.stringify(stripBlockIds(PROGRAM));
    expect(stripped).not.toContain('start_root');
    expect(stripped).not.toContain('aVeryLongRandomBlockId');
    expect(stripped).not.toContain('shadowId');
    expect(stripped).toContain('varId');

    const restored = restoreBlockIds(stripBlockIds(PROGRAM));
    const start = restored.blocks.blocks[0];
    expect(start?.id).toBe('b1');
    expect(JSON.stringify(restored)).toContain('"id":"b3"');
  });

  it('round-trips a shared program through the encoded link text', async () => {
    const shared: SharedProgram = {
      v: 1,
      robot: 'ev3lejosv1',
      preset: 'standard',
      sim: { robotPose: { x: 40, y: 50, thetaRad: 1.571 } },
      program: stripBlockIds(PROGRAM),
    };
    const encoded = await encodeSharedProgram(shared);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(await decodeSharedProgram(encoded)).toEqual(shared);
  });

  it('rejects corrupted link text', async () => {
    expect(await decodeSharedProgram('not-a-program')).toBeNull();
    const encoded = await encodeSharedProgram({ v: 1, robot: 'ev3lejosv1', program: {} });
    expect(await decodeSharedProgram(encoded.slice(0, -4))).toBeNull();
  });

  it('shares only what differs from the defaults, and loads it back', () => {
    const store = useLabStore.getState();
    store.setRobotPlatform('ev3lejosv1');
    resetSimulationScene();
    const plain = currentSharedProgram();
    expect(plain.robot).toBe('ev3lejosv1');
    expect(plain.configuration).toBeUndefined();
    // The background is always shared by its ID, the unchanged poses are not.
    const defaultBackground = simBackgroundsFor(getRequiredPlatformManifest('ev3lejosv1'))[0];
    expect(plain.sim).toEqual({ background: defaultBackground?.id });

    const robot = getSimulationScene().robots[0];
    expect(robot).toBeDefined();
    if (!robot) return;
    robot.pose = { x: 30, y: 40, thetaRad: 0.5 };
    const moved = currentSharedProgram();
    expect(moved.sim?.robotPose).toEqual({ x: 30, y: 40, thetaRad: 0.5 });
    expect(moved.sim?.obstacles).toBeUndefined();

    useLabStore.getState().loadSharedProgram({ ...moved, program: stripBlockIds(PROGRAM) });
    const loaded = useLabStore.getState();
    expect(loaded.robotId).toBe('ev3lejosv1');
    expect(loaded.simStartLayout?.robotPose).toEqual({ x: 30, y: 40, thetaRad: 0.5 });
    expect(loaded.workspaceState.blocks.blocks[0]?.type).toBe('robControls_start');
    resetSimulationScene();
    expect(getSimulationScene().robots[0]?.pose).toEqual({ x: 30, y: 40, thetaRad: 0.5 });
  });

  it('falls back to the default background and poses when the shared one is gone', () => {
    useLabStore.getState().loadSharedProgram({
      v: 1,
      robot: 'ev3lejosv1',
      sim: { background: 'no_such_background', robotPose: { x: 30, y: 40, thetaRad: 0.5 } },
      program: stripBlockIds(PROGRAM),
    });
    const loaded = useLabStore.getState();
    expect(loaded.simBackgroundIndex).toBe(0);
    expect(loaded.simStartLayout).toBeNull();
    expect(loaded.statusToast).toMatchObject({ kind: 'warning' });
    expect(loaded.statusToast?.message).toContain('no_such_background');
  });
});
