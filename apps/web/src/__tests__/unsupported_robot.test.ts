// @vitest-environment jsdom
import { t } from '@edulab/i18n';
import type { ProgramResponse } from '@edulab/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  openCloudProgram,
  programErrorMessage,
  UnsupportedRobotError,
} from '../api/cloud_programs.js';
import { useLabStore } from '../store/use_lab_store.js';

const ID = '00000000-0000-4000-8000-000000000001';

/** Answers every request with the program of `robot`, whose draft names a robot of the lab. */
function serveProgram(robot: string): void {
  const reply: ProgramResponse = {
    rc: 'ok',
    program: { id: ID, name: 'Legacy', robot, revision: 1, updatedAt: '', versionCount: 1 },
    draft: { v: 1, robot: 'calliope2017NoBlue', program: {} },
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(JSON.stringify(reply), { status: 200 }))),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('programs of robots the lab does not offer', () => {
  it('are not opened, with a message naming the robot', async () => {
    useLabStore.getState().setRobotPlatform('ev3dev');
    serveProgram('ev3lejosv1');
    const error: unknown = await openCloudProgram(ID).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(UnsupportedRobotError);
    expect(programErrorMessage(error, 'en')).toBe(
      t('PROGRAM_UNSUPPORTED_ROBOT', { robot: 'ev3lejosv1' }, 'en'),
    );
    expect(useLabStore.getState().robotId).toBe('ev3dev');
    expect(useLabStore.getState().cloudProgram).toBeNull();
  });

  it('leave programs of the lab robots to open', async () => {
    useLabStore.getState().setRobotPlatform('ev3dev');
    serveProgram('calliope2017NoBlue');
    await openCloudProgram(ID);
    expect(useLabStore.getState().robotId).toBe('calliope2017NoBlue');
    expect(useLabStore.getState().cloudProgram?.id).toBe(ID);
  });
});
