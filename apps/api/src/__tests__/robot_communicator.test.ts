import type { PushCmdRequest, RobotApproveErrorResponse, RobotStatus } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import { RobotCommunicator, buildFastifyApp, createDatabaseClient } from '../index.js';
import type { QueuedRobotArtifact } from '../index.js';
import { robotMatchesPlatform } from '../services/robot_communicator.js';

const TOKEN = 'ABCD2345';

const SHORT_TIMINGS = {
  approvalTimeoutMs: 200,
  pushHoldMs: 50,
  disconnectAfterMs: 80,
  sessionExpiryMs: 10_000,
};

const ARTIFACT: QueuedRobotArtifact = {
  programName: 'NEPOprog',
  binaryExtension: 'py',
  binaryBuffer: Buffer.from('print(1)\n'),
  queuedAt: 0,
};

function request(cmd: PushCmdRequest['cmd'], extra: Partial<PushCmdRequest> = {}): PushCmdRequest {
  return { cmd, token: TOKEN, firmwarename: 'ev3dev', brickname: 'ev3dev', ...extra };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** A communicator with an approved ev3dev robot. */
async function connectedCommunicator(): Promise<RobotCommunicator> {
  const communicator = new RobotCommunicator(SHORT_TIMINGS);
  const registered = communicator.handlePushCmd(request('register'));
  expect(communicator.approveToken(TOKEN, 'ev3dev').ok).toBe(true);
  expect(await registered).toEqual({ cmd: 'repeat' });
  return communicator;
}

describe('RobotCommunicator', () => {
  it('holds the registration until the user approves the token', async () => {
    const communicator = new RobotCommunicator(SHORT_TIMINGS);
    let answered = false;
    const registered = communicator.handlePushCmd(request('register')).then((reply) => {
      answered = true;
      return reply;
    });
    await sleep(20);
    expect(answered).toBe(false);
    expect(communicator.getStatus(TOKEN).state).toBe('waiting');

    const approved = communicator.approveToken(TOKEN, 'ev3dev');
    expect(approved).toMatchObject({
      ok: true,
      status: { state: 'connected', brickName: 'ev3dev' },
    });
    expect(await registered).toEqual({ cmd: 'repeat' });
  });

  it('aborts a registration nobody approves and forgets its token', async () => {
    const communicator = new RobotCommunicator(SHORT_TIMINGS);
    expect(await communicator.handlePushCmd(request('register'))).toEqual({ cmd: 'abort' });
    expect(communicator.approveToken(TOKEN, 'ev3dev')).toEqual({
      ok: false,
      code: 'NO_ROBOT_WAITING',
    });
  });

  it('rejects a token of another robot type and keeps the robot waiting', async () => {
    const communicator = new RobotCommunicator(SHORT_TIMINGS);
    const registered = communicator.handlePushCmd(request('register'));
    expect(communicator.approveToken(TOKEN, 'ev3pybricks')).toEqual({
      ok: false,
      code: 'WRONG_ROBOT_TYPE',
      firmwareName: 'ev3dev',
    });
    expect(communicator.approveToken(TOKEN, 'ev3dev').ok).toBe(true);
    expect(await registered).toEqual({ cmd: 'repeat' });
  });

  it('holds a poll and answers repeat when no program arrives', async () => {
    const communicator = await connectedCommunicator();
    const started = Date.now();
    expect(await communicator.handlePushCmd(request('push'))).toEqual({ cmd: 'repeat' });
    expect(Date.now() - started).toBeGreaterThanOrEqual(40);
  });

  it('answers a held poll with download as soon as a program is queued', async () => {
    const communicator = await connectedCommunicator();
    const polled = communicator.handlePushCmd(request('push'));
    await sleep(10);
    expect(communicator.queueProgramForToken(TOKEN, ARTIFACT)).toBe(true);
    expect(await polled).toEqual({ cmd: 'download' });
    expect(communicator.getStatus(TOKEN).state).toBe('busy');
    expect(communicator.consumeQueuedArtifact(TOKEN)).toBe(ARTIFACT);
  });

  it('reports the exit value of the program with the next poll', async () => {
    const communicator = await connectedCommunicator();
    communicator.queueProgramForToken(TOKEN, ARTIFACT);
    expect(await communicator.handlePushCmd(request('push'))).toEqual({ cmd: 'download' });
    communicator.consumeQueuedArtifact(TOKEN);
    // The robot doesn't poll while the program runs.
    await sleep(100);
    expect(communicator.getStatus(TOKEN).state).toBe('busy');

    const polled = communicator.handlePushCmd(request('push', { nepoexitvalue: 1 }));
    const status: RobotStatus = communicator.getStatus(TOKEN);
    expect(status).toMatchObject({ state: 'connected', lastExitValue: 1 });
    expect(await polled).toEqual({ cmd: 'repeat' });
  });

  it('refuses programs for robots that are not connected', () => {
    const communicator = new RobotCommunicator(SHORT_TIMINGS);
    expect(communicator.queueProgramForToken(TOKEN, ARTIFACT)).toBe(false);
  });

  it('reports the battery and its type, ignoring unknown types', async () => {
    const communicator = new RobotCommunicator(SHORT_TIMINGS);
    const registered = communicator.handlePushCmd(
      request('register', { battery: '7.912', batterytype: 'li-ion' }),
    );
    expect(communicator.getStatus(TOKEN)).toMatchObject({
      battery: '7.912',
      batteryType: 'li-ion',
    });
    communicator.approveToken(TOKEN, 'ev3dev');
    await registered;
    void communicator.handlePushCmd(request('push', { battery: '7.8', batterytype: 'nimh' }));
    expect(communicator.getStatus(TOKEN)).toMatchObject({ battery: '7.8', batteryType: 'li-ion' });
  });

  it('aborts polls with unknown tokens', async () => {
    const communicator = new RobotCommunicator(SHORT_TIMINGS);
    expect(await communicator.handlePushCmd(request('push'))).toEqual({ cmd: 'abort' });
    expect(communicator.getStatus(TOKEN).state).toBe('disconnected');
  });

  it('aborts the held poll when the user disconnects', async () => {
    const communicator = await connectedCommunicator();
    const polled = communicator.handlePushCmd(request('push'));
    communicator.disconnect(TOKEN);
    expect(await polled).toEqual({ cmd: 'abort' });
    expect(communicator.getStatus(TOKEN).state).toBe('disconnected');
  });

  it('reports a silent robot as disconnected', async () => {
    const communicator = await connectedCommunicator();
    expect(communicator.getStatus(TOKEN).state).toBe('connected');
    await sleep(100);
    expect(communicator.getStatus(TOKEN).state).toBe('disconnected');
  });

  it('matches robot types against daemon robot or firmwareName', () => {
    const ev3dev = { robot: '', firmwareName: 'ev3dev' };
    expect(robotMatchesPlatform('ev3dev', ev3dev)).toBe(true);
    expect(robotMatchesPlatform('ev3pybricks', ev3dev)).toBe(false);
    expect(robotMatchesPlatform('ardu', { robot: 'ardu', firmwareName: 'arduino' })).toBe(true);
    expect(robotMatchesPlatform('botnroll', { robot: 'ardu', firmwareName: 'arduino' })).toBe(
      false,
    );
  });
});

describe('robot routes', () => {
  it('approves tokens, queues programs and serves them to the daemon', async () => {
    const conn = await createDatabaseClient('memory://');
    const communicator = new RobotCommunicator({ ...SHORT_TIMINGS, disconnectAfterMs: 1_000 });
    const app = await buildFastifyApp({ db: conn.db, robotCommunicator: communicator });
    const ORIGIN = 'http://localhost:80';
    try {
      const unknown = await app.inject({
        method: 'POST',
        url: '/api/robot/token',
        headers: { origin: ORIGIN },
        payload: { token: TOKEN, robot: 'ev3dev' },
      });
      expect(unknown.statusCode).toBe(404);
      expect(unknown.json<RobotApproveErrorResponse>().code).toBe('NO_ROBOT_WAITING');

      const registered = app.inject({
        method: 'POST',
        url: '/rest/pushcmd',
        payload: request('register'),
      });
      await sleep(20);
      const wrongType = await app.inject({
        method: 'POST',
        url: '/api/robot/token',
        headers: { origin: ORIGIN },
        payload: { token: TOKEN, robot: 'ev3pybricks' },
      });
      expect(wrongType.statusCode).toBe(409);
      expect(wrongType.json<RobotApproveErrorResponse>()).toMatchObject({
        code: 'WRONG_ROBOT_TYPE',
        firmwareName: 'ev3dev',
      });

      const notConnected = await app.inject({
        method: 'POST',
        url: '/api/projectWorkflow',
        headers: { origin: ORIGIN },
        payload: {
          workflow: 'runnative',
          robot: 'ev3dev',
          configuration: { robot: 'ev3dev', components: {} },
          sourceCode: 'print(1)\n',
          token: TOKEN,
        },
      });
      expect(notConnected.json<{ rc: string; message: string }>()).toMatchObject({
        rc: 'error',
        message: 'ROBOT_NOT_CONNECTED',
      });

      const approved = await app.inject({
        method: 'POST',
        url: '/api/robot/token',
        headers: { origin: ORIGIN },
        payload: { token: TOKEN, robot: 'ev3dev' },
      });
      expect(approved.json<RobotStatus>().state).toBe('connected');
      const linkCookieEntry = approved.cookies.find((c) => c.name === 'edu_robot_link');
      expect(linkCookieEntry).toBeDefined();
      const linkCookie = `edu_robot_link=${linkCookieEntry?.value ?? ''}`;
      expect((await registered).json()).toEqual({ cmd: 'repeat' });

      // Another browser without the link cookie cannot hijack, control, or inspect the paired robot.
      const hijackAttempt = await app.inject({
        method: 'POST',
        url: '/api/robot/token',
        headers: { origin: ORIGIN },
        payload: { token: TOKEN, robot: 'ev3dev' },
      });
      expect(hijackAttempt.statusCode).toBe(404);
      expect(hijackAttempt.json<RobotApproveErrorResponse>().code).toBe('NO_ROBOT_WAITING');

      const foreignStatus = await app.inject({
        method: 'GET',
        url: '/api/robot/status',
        headers: { 'x-robot-token': TOKEN },
      });
      expect(foreignStatus.statusCode).toBe(403);
      expect(foreignStatus.json<RobotStatus>().state).toBe('disconnected');
      const foreignRun = await app.inject({
        method: 'POST',
        url: '/api/projectWorkflow',
        headers: { origin: ORIGIN },
        payload: {
          workflow: 'runnative',
          robot: 'ev3dev',
          configuration: { robot: 'ev3dev', components: {} },
          sourceCode: 'print(1)\n',
          programName: 'Hello',
          token: TOKEN,
        },
      });
      expect(foreignRun.statusCode).toBe(403);

      const badName = await app.inject({
        method: 'POST',
        url: '/api/projectWorkflow',
        headers: { origin: ORIGIN, cookie: linkCookie },
        payload: {
          workflow: 'runnative',
          robot: 'ev3dev',
          configuration: { robot: 'ev3dev', components: {} },
          sourceCode: 'print(1)\n',
          programName: '../../evil',
          token: TOKEN,
        },
      });
      expect(badName.statusCode).toBe(400);

      const run = await app.inject({
        method: 'POST',
        url: '/api/projectWorkflow',
        headers: { origin: ORIGIN, cookie: linkCookie },
        payload: {
          workflow: 'runnative',
          robot: 'ev3dev',
          configuration: { robot: 'ev3dev', components: {} },
          sourceCode: 'print(1)\n',
          programName: 'Hello',
          token: TOKEN,
        },
      });
      expect(run.json<{ rc: string }>().rc).toBe('ok');

      const polled = await app.inject({
        method: 'POST',
        url: '/rest/pushcmd',
        payload: request('push'),
      });
      expect(polled.json()).toEqual({ cmd: 'download' });

      const download = await app.inject({
        method: 'POST',
        url: '/rest/download',
        payload: { token: TOKEN },
      });
      expect(download.headers['content-disposition']).toBe('attachment; filename=Hello.py');
      expect(download.body).toBe('print(1)\n');

      const status = await app.inject({
        method: 'GET',
        url: '/api/robot/status',
        headers: { cookie: linkCookie, 'x-robot-token': TOKEN },
      });
      expect(status.json<RobotStatus>().state).toBe('busy');

      const disconnected = await app.inject({
        method: 'POST',
        url: '/api/robot/disconnect',
        headers: { origin: ORIGIN, cookie: linkCookie },
        payload: { token: TOKEN },
      });
      expect(disconnected.statusCode).toBe(204);
      const after = await app.inject({
        method: 'GET',
        url: '/api/robot/status',
        headers: { cookie: linkCookie, 'x-robot-token': TOKEN },
      });
      expect(after.json<RobotStatus>().state).toBe('disconnected');
    } finally {
      await app.close();
      await conn.close();
    }
  });

  it('prunes expired busy sessions and artifacts, blocks active hijack, caps sessions and aborts on disconnect', async () => {
    const comm = new RobotCommunicator({
      approvalTimeoutMs: 500,
      pushHoldMs: 50,
      disconnectAfterMs: 200,
      sessionExpiryMs: 100,
      busyExpiryMs: 40,
      artifactExpiryMs: 20,
      maxSessions: 1,
    });
    try {
      // Aborted register cleans up immediately.
      const abortCtrl = new AbortController();
      const aborted = comm.handlePushCmd(
        request('register', { token: 'ABORT001' }),
        abortCtrl.signal,
      );
      abortCtrl.abort();
      expect(await aborted).toEqual({ cmd: 'abort' });
      expect(comm.getStatus('ABORT001').state).toBe('disconnected');

      // Pair a robot, enforce maxSessions = 1, and block re-register hijack.
      const reg = comm.handlePushCmd(request('register', { token: 'PAIR0001' }));
      expect(comm.approveToken('PAIR0001', 'ev3dev').ok).toBe(true);
      expect(await reg).toEqual({ cmd: 'repeat' });
      expect(await comm.handlePushCmd(request('register', { token: 'PAIR0001' }))).toEqual({
        cmd: 'abort',
      });
      expect(await comm.handlePushCmd(request('register', { token: 'OVERFLOW' }))).toEqual({
        cmd: 'abort',
      });

      // Queue an artifact, transition to busy, and verify expiry prunes both artifact and session.
      expect(
        comm.queueProgramForToken('PAIR0001', {
          programName: 'Test',
          binaryExtension: 'py',
          binaryBuffer: Buffer.from('print(1)'),
          queuedAt: Date.now(),
        }),
      ).toBe(true);
      expect(await comm.handlePushCmd(request('push', { token: 'PAIR0001' }))).toEqual({
        cmd: 'download',
      });
      expect(comm.getStatus('PAIR0001').state).toBe('busy');

      await new Promise((r) => setTimeout(r, 60));
      // Trigger lazy prune via another request.
      await comm.handlePushCmd(request('push', { token: 'UNKNOWN1' }));
      expect(comm.consumeQueuedArtifact('PAIR0001')).toBeNull();
      expect(comm.getStatus('PAIR0001').state).toBe('disconnected');
    } finally {
      comm.dispose();
    }
  });
});
