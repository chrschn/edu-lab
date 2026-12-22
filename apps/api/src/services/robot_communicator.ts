import * as crypto from 'node:crypto';
import type {
  BatteryType,
  PushCmdRequest,
  PushCmdResponse,
  RobotId,
  RobotLinkState,
  RobotStatus,
  RobotTokenError,
} from '@edulab/protocol';
import { BatteryTypeSchema, toRobotId } from '@edulab/protocol';

export interface QueuedRobotArtifact {
  robot?: RobotId;
  programName: string;
  binaryExtension: string;
  binaryBuffer: Buffer;
  queuedAt: number;
}

/** How long the communicator holds requests and waits for robots, in milliseconds. */
export interface RobotCommunicatorTimings {
  /** How long `register` waits for the user to enter the token. */
  approvalTimeoutMs: number;
  pushHoldMs: number;
  disconnectAfterMs: number;
  sessionExpiryMs: number;
  /** Maximum lifetime of a `'busy'` session that never polls again. */
  busyExpiryMs: number;
  /** How long an unconsumed binary artifact stays queued in memory. */
  artifactExpiryMs: number;
  /** Maximum concurrent robot sessions kept in memory. */
  maxSessions: number;
}

const DEFAULT_TIMINGS: RobotCommunicatorTimings = {
  approvalTimeoutMs: 300_000,
  pushHoldMs: 10_000,
  disconnectAfterMs: 11_000,
  sessionExpiryMs: 600_000,
  busyExpiryMs: 3_600_000,
  artifactExpiryMs: 30_000,
  maxSessions: 5_000,
};

const PRUNE_INTERVAL_MS = 60_000;

type DaemonCommand = PushCmdResponse['cmd'];

/** A request of the robot that is held open until the server has a command for it. */
interface PendingReply {
  resolve: (cmd: DaemonCommand) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** What the daemon reported about itself. */
export interface DaemonIdentity {
  /** The daemon's robot name; empty if it doesn't send one. */
  robot: string;
  firmwareName: string;
}

interface RobotSession extends DaemonIdentity {
  token: string;
  state: 'waiting' | 'connected' | 'busy' | 'aborted';
  approvedRobot?: RobotId;
  brickName?: string;
  battery?: string;
  batteryType?: BatteryType;
  firmwareVersion?: string;
  lastExitValue?: number;
  /** When the robot last sent a request or got a reply. */
  lastSeenAt: number;
  queuedArtifact: QueuedRobotArtifact | null;
  artifactQueuedAt: number;
  pending: PendingReply | null;
  /** Random secret bound to the browser that approved this token. */
  linkSecret?: string;
}

export interface ApproveSuccess {
  ok: true;
  status: RobotStatus;
  linkSecret: string;
}

export interface ApproveFailure {
  ok: false;
  code: RobotTokenError;
  firmwareName?: string;
}

export type ApproveResult = ApproveSuccess | ApproveFailure;

/** Whether the daemon runs the firmware of the platform the user selected. */
export function robotMatchesPlatform(robot: string, daemon: DaemonIdentity): boolean {
  return daemon.robot === robot || daemon.firmwareName === robot;
}

export interface PushCmdResult {
  response: PushCmdResponse;
  /** Set when a daemon registered or reported the exit status of a finished run. */
  event?: {
    robot: RobotId | 'unknown';
    kind: 'daemon_register' | 'run_exit_ok' | 'run_exit_stopped' | 'run_exit_failed';
  };
}

/** Sessions of robot daemons that poll `/rest/pushcmd` and `/rest/download`. */
export class RobotCommunicator {
  private readonly sessions = new Map<string, RobotSession>();
  private readonly timings: RobotCommunicatorTimings;
  private readonly pruneTimer: ReturnType<typeof setInterval>;

  constructor(timings: Partial<RobotCommunicatorTimings> = {}) {
    this.timings = { ...DEFAULT_TIMINGS, ...timings };
    this.pruneTimer = setInterval(() => this.pruneExpiredSessions(), PRUNE_INTERVAL_MS);
    this.pruneTimer.unref();
  }

  /** Stops the background prune timer. */
  dispose(): void {
    clearInterval(this.pruneTimer);
  }

  /** Answers a `register` or `push` of a daemon, possibly after holding the request. */
  async handlePushCmd(req: PushCmdRequest, signal?: AbortSignal): Promise<PushCmdResponse> {
    return (await this.handlePushCmdWithEvent(req, signal)).response;
  }

  /** Like `handlePushCmd`, also returning optional lifecycle telemetry metadata. */
  async handlePushCmdWithEvent(req: PushCmdRequest, signal?: AbortSignal): Promise<PushCmdResult> {
    this.pruneExpiredSessions();
    if (req.cmd === 'register') {
      const cmd = await this.register(req, signal);
      const robot = toRobotId(req.robot || req.firmwarename || req.pluginname || '') ?? 'unknown';
      return { response: { cmd }, event: { robot, kind: 'daemon_register' } };
    }
    const previous = this.sessions.get(req.token);
    const wasBusy = previous?.state === 'busy';
    const exitRobot = previous?.approvedRobot ?? 'unknown';
    const cmd = await this.push(req, signal);
    if (wasBusy) {
      const exitValue = req.nepoexitvalue ?? 0;
      const kind =
        exitValue === 0
          ? 'run_exit_ok'
          : exitValue === 143
            ? 'run_exit_stopped'
            : 'run_exit_failed';
      return { response: { cmd }, event: { robot: exitRobot, kind } };
    }
    return { response: { cmd } };
  }

  /** Approves the token the user entered for the selected robot platform. */
  approveToken(token: string, robot: string, existingSecret?: string): ApproveResult {
    const session = this.sessions.get(token);
    if (!session || session.state === 'aborted') {
      return { ok: false, code: 'NO_ROBOT_WAITING' };
    }
    // Once paired, another browser cannot overwrite `linkSecret` with a previously seen code.
    if (session.state !== 'waiting' && !this.verifyLinkSecret(token, existingSecret)) {
      return { ok: false, code: 'NO_ROBOT_WAITING' };
    }
    // The robot keeps waiting, so the user can switch platforms and enter the code again.
    if (!robotMatchesPlatform(robot, session)) {
      return { ok: false, code: 'WRONG_ROBOT_TYPE', firmwareName: session.firmwareName };
    }
    if (session.state === 'waiting') {
      session.state = 'connected';
      this.settle(session, 'repeat');
    }
    session.approvedRobot = toRobotId(robot) ?? undefined;
    const linkSecret = session.linkSecret ?? crypto.randomBytes(32).toString('base64url');
    session.linkSecret = linkSecret;
    return { ok: true, status: this.getStatus(token), linkSecret };
  }

  /** Verifies that `secret` matches the paired browser's secret in constant time. */
  verifyLinkSecret(token: string, secret: string | undefined): boolean {
    const session = this.sessions.get(token);
    if (!session?.linkSecret || !secret) return false;
    const expected = Buffer.from(session.linkSecret, 'utf8');
    const actual = Buffer.from(secret, 'utf8');
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  }

  /** Queues a program for a connected robot; false if the robot isn't connected. */
  queueProgramForToken(token: string, artifact: QueuedRobotArtifact): boolean {
    const session = this.sessions.get(token);
    if (session?.state !== 'connected' || this.isSilent(session)) return false;
    session.queuedArtifact = artifact;
    session.artifactQueuedAt = Date.now();
    this.settle(session, 'download');
    return true;
  }

  consumeQueuedArtifact(token: string): QueuedRobotArtifact | null {
    const session = this.sessions.get(token);
    if (!session?.queuedArtifact) {
      return null;
    }
    const artifact = session.queuedArtifact;
    session.queuedArtifact = null;
    return artifact;
  }

  /** Ends the link; the robot gets `abort` on its pending or next request. */
  disconnect(token: string): void {
    const session = this.sessions.get(token);
    if (!session) return;
    session.state = 'aborted';
    this.settle(session, 'abort');
  }

  getStatus(token: string): RobotStatus {
    const session = this.sessions.get(token);
    if (!session || session.state === 'aborted') return { state: 'disconnected' };
    let state: RobotLinkState = session.state;
    // A busy robot runs its program and doesn't poll, so only an idle one can fall silent.
    if (state === 'connected' && this.isSilent(session)) state = 'disconnected';
    return {
      state,
      brickName: session.brickName,
      battery: session.battery,
      batteryType: session.batteryType,
      firmwareName: session.firmwareName,
      lastExitValue: session.lastExitValue,
    };
  }

  /** Holds the registration until the user approves the token or the approval times out. */
  private async register(req: PushCmdRequest, signal?: AbortSignal): Promise<DaemonCommand> {
    const previous = this.sessions.get(req.token);
    if (previous) {
      // Never let an unauthenticated re-register hijack an active paired session.
      if (
        (previous.state === 'connected' || previous.state === 'busy') &&
        !this.isSilent(previous)
      ) {
        return 'abort';
      }
      this.settle(previous, 'abort');
    } else if (this.sessions.size >= this.timings.maxSessions) {
      this.pruneExpiredSessions();
      if (this.sessions.size >= this.timings.maxSessions) return 'abort';
    }
    const session: RobotSession = {
      token: req.token,
      state: 'waiting',
      robot: req.robot ?? '',
      firmwareName: req.firmwarename ?? req.pluginname ?? '',
      lastSeenAt: Date.now(),
      queuedArtifact: null,
      artifactQueuedAt: 0,
      pending: null,
    };
    this.updateMetadata(session, req);
    this.sessions.set(req.token, session);

    const cmd = await this.hold(session, this.timings.approvalTimeoutMs, 'abort', signal);
    // Timed out, replaced by a new registration, aborted by client close, or disconnected.
    if (cmd === 'abort') this.dropSession(session);
    return cmd;
  }

  /** Holds the poll until a program is queued, the link ends, or the hold times out. */
  private async push(req: PushCmdRequest, signal?: AbortSignal): Promise<DaemonCommand> {
    const session = this.sessions.get(req.token);
    // Unknown tokens, e.g. after a server restart, make the daemon disconnect.
    if (!session || session.state === 'waiting' || session.state === 'aborted') {
      if (session) this.dropSession(session);
      return 'abort';
    }
    this.updateMetadata(session, req);
    // The first poll after a download reports how the program ended.
    if (session.state === 'busy') {
      session.state = 'connected';
      session.lastExitValue = req.nepoexitvalue ?? 0;
    }
    this.settle(session, 'repeat');

    const cmd = session.queuedArtifact
      ? 'download'
      : await this.hold(session, this.timings.pushHoldMs, 'repeat', signal);
    if (cmd === 'download') session.state = 'busy';
    if (cmd === 'abort') this.dropSession(session);
    return cmd;
  }

  private updateMetadata(session: RobotSession, req: PushCmdRequest): void {
    session.lastSeenAt = Date.now();
    if (req.brickname) session.brickName = req.brickname;
    if (req.battery) session.battery = req.battery;
    const batteryType = BatteryTypeSchema.safeParse(req.batterytype);
    if (batteryType.success) session.batteryType = batteryType.data;
    if (req.firmwareversion) session.firmwareVersion = req.firmwareversion;
  }

  /** Waits for a command for the robot, answering `onTimeout` after `ms` or on `signal` abort. */
  private hold(
    session: RobotSession,
    ms: number,
    onTimeout: DaemonCommand,
    signal?: AbortSignal,
  ): Promise<DaemonCommand> {
    if (signal?.aborted) return Promise.resolve(onTimeout);
    return new Promise((resolve) => {
      const onAbort = () => this.settle(session, onTimeout);
      signal?.addEventListener('abort', onAbort, { once: true });
      const timer = setTimeout(() => this.settle(session, onTimeout), ms);
      session.pending = {
        timer,
        resolve: (cmd) => {
          signal?.removeEventListener('abort', onAbort);
          session.lastSeenAt = Date.now();
          resolve(cmd);
        },
      };
    });
  }

  /** Answers the robot's held request, if there is one. */
  private settle(session: RobotSession, cmd: DaemonCommand): void {
    const pending = session.pending;
    if (!pending) return;
    session.pending = null;
    clearTimeout(pending.timer);
    pending.resolve(cmd);
  }

  /** Whether the robot hasn't polled for longer than a poll can take. */
  private isSilent(session: RobotSession): boolean {
    return !session.pending && Date.now() - session.lastSeenAt > this.timings.disconnectAfterMs;
  }

  private dropSession(session: RobotSession): void {
    // A newer registration may have replaced the session under the same token.
    if (this.sessions.get(session.token) === session) this.sessions.delete(session.token);
  }

  private pruneExpiredSessions(): void {
    const now = Date.now();
    for (const session of this.sessions.values()) {
      if (
        session.queuedArtifact &&
        now - session.artifactQueuedAt > this.timings.artifactExpiryMs
      ) {
        session.queuedArtifact = null;
      }
      if (session.pending) continue;
      const ttl =
        session.state === 'busy' ? this.timings.busyExpiryMs : this.timings.sessionExpiryMs;
      if (now - session.lastSeenAt > ttl) this.dropSession(session);
    }
  }
}
