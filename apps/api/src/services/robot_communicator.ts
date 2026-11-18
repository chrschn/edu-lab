import { BatteryTypeSchema } from '@edulab/protocol';
import type {
  BatteryType,
  PushCmdRequest,
  PushCmdResponse,
  RobotLinkState,
  RobotStatus,
  RobotTokenError,
} from '@edulab/protocol';

export interface QueuedRobotArtifact {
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
}

const DEFAULT_TIMINGS: RobotCommunicatorTimings = {
  approvalTimeoutMs: 300_000,
  pushHoldMs: 10_000,
  disconnectAfterMs: 11_000,
  sessionExpiryMs: 600_000,
};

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
  brickName?: string;
  battery?: string;
  batteryType?: BatteryType;
  firmwareVersion?: string;
  lastExitValue?: number;
  /** When the robot last sent a request or got a reply. */
  lastSeenAt: number;
  queuedArtifact: QueuedRobotArtifact | null;
  pending: PendingReply | null;
}

export interface ApproveSuccess {
  ok: true;
  status: RobotStatus;
}

export interface ApproveFailure {
  ok: false;
  code: RobotTokenError;
  firmwareName?: string;
}

export type ApproveResult = ApproveSuccess | ApproveFailure;

/** Whether the daemon runs the firmware of the platform the user selected. */
export function robotMatchesPlatform(robot: string, daemon: DaemonIdentity): boolean {
  // The legacy lab's aliases: Arduino-based plugins share one daemon, xNN runs on the EV3.
  let client = robot;
  if (client === 'botnroll' || client === 'arduino') client = 'ardu';
  if (client.toLowerCase() === 'xnn') client = 'ev3';
  return (
    daemon.robot === client ||
    daemon.firmwareName === client ||
    daemon.robot + daemon.firmwareName === client
  );
}

/** Sessions of robot daemons that poll `/rest/pushcmd` and `/rest/download`. */
export class RobotCommunicator {
  private readonly sessions = new Map<string, RobotSession>();
  private readonly timings: RobotCommunicatorTimings;

  constructor(timings: Partial<RobotCommunicatorTimings> = {}) {
    this.timings = { ...DEFAULT_TIMINGS, ...timings };
  }

  /** Answers a `register` or `push` of a daemon, possibly after holding the request. */
  async handlePushCmd(req: PushCmdRequest): Promise<PushCmdResponse> {
    this.pruneExpiredSessions();
    const cmd = req.cmd === 'register' ? await this.register(req) : await this.push(req);
    return { cmd };
  }

  /** Approves the token the user entered for the selected robot platform. */
  approveToken(token: string, robot: string): ApproveResult {
    const session = this.sessions.get(token);
    if (!session || session.state === 'aborted') {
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
    return { ok: true, status: this.getStatus(token) };
  }

  /** Queues a program for a connected robot; false if the robot isn't connected. */
  queueProgramForToken(token: string, artifact: QueuedRobotArtifact): boolean {
    const session = this.sessions.get(token);
    if (session?.state !== 'connected' || this.isSilent(session)) return false;
    session.queuedArtifact = artifact;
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
  private async register(req: PushCmdRequest): Promise<DaemonCommand> {
    const previous = this.sessions.get(req.token);
    if (previous) this.settle(previous, 'abort');
    const session: RobotSession = {
      token: req.token,
      state: 'waiting',
      robot: req.robot ?? '',
      firmwareName: req.firmwarename ?? req.pluginname ?? '',
      lastSeenAt: Date.now(),
      queuedArtifact: null,
      pending: null,
    };
    this.updateMetadata(session, req);
    this.sessions.set(req.token, session);

    const cmd = await this.hold(session, this.timings.approvalTimeoutMs, 'abort');
    // Timed out, replaced by a new registration, or disconnected.
    if (cmd === 'abort') this.dropSession(session);
    return cmd;
  }

  /** Holds the poll until a program is queued, the link ends, or the hold times out. */
  private async push(req: PushCmdRequest): Promise<DaemonCommand> {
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
      : await this.hold(session, this.timings.pushHoldMs, 'repeat');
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

  /** Waits for a command for the robot, answering `onTimeout` after `ms`. */
  private hold(
    session: RobotSession,
    ms: number,
    onTimeout: DaemonCommand,
  ): Promise<DaemonCommand> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.settle(session, onTimeout), ms);
      session.pending = {
        timer,
        resolve: (cmd) => {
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
      if (session.pending || session.state === 'busy') continue;
      if (now - session.lastSeenAt > this.timings.sessionExpiryMs) this.dropSession(session);
    }
  }
}
