import type { PushCmdRequest, PushCmdResponse } from '@edulab/protocol';

export interface QueuedRobotArtifact {
  programName: string;
  binaryExtension: string;
  binaryBuffer: Buffer;
  queuedAt: number;
}

export interface ConnectedRobotSession {
  token: string;
  brickName: string;
  firmwareName: string;
  firmwareVersion: string;
  battery: string;
  lastSeenAt: number;
  queuedArtifact: QueuedRobotArtifact | null;
}

/** Sessions of robot daemons and the connector app that poll `/rest/pushcmd` and `/rest/download`. */
export class RobotCommunicator {
  private readonly sessions = new Map<string, ConnectedRobotSession>();

  private getOrCreateSession(token: string): ConnectedRobotSession {
    let session = this.sessions.get(token);
    if (!session) {
      session = {
        token,
        brickName: 'EduLabBrick',
        firmwareName: 'ev3',
        firmwareVersion: '1.0',
        battery: '8.0',
        lastSeenAt: Date.now(),
        queuedArtifact: null,
      };
      this.sessions.set(token, session);
    }
    return session;
  }

  handlePushCmd(req: PushCmdRequest): PushCmdResponse {
    const session = this.getOrCreateSession(req.token);
    session.lastSeenAt = Date.now();
    if (req.brickname) session.brickName = req.brickname;
    if (req.firmwarename) session.firmwareName = req.firmwarename;
    if (req.firmwareversion) session.firmwareVersion = req.firmwareversion;
    if (req.battery) session.battery = req.battery;

    if (req.cmd === 'register') {
      return { cmd: 'repeat' };
    }

    if (session.queuedArtifact) {
      return { cmd: 'download' };
    }

    return { cmd: 'repeat' };
  }

  queueProgramForToken(token: string, artifact: QueuedRobotArtifact): void {
    const session = this.getOrCreateSession(token);
    session.queuedArtifact = artifact;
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

  getSession(token: string): ConnectedRobotSession | undefined {
    return this.sessions.get(token);
  }
}
