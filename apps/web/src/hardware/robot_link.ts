/** The link to robots that connect through the lab server: approval, status polling and runs. */
import { t } from '@edulab/i18n';
import {
  ProjectWorkflowResponseSchema,
  RobotApproveErrorResponseSchema,
  RobotStatusSchema,
  programFileName,
} from '@edulab/protocol';
import type { RobotStatus, RobotTokenError, TransportDescriptor } from '@edulab/protocol';
import type { RobotLink } from '../store/use_lab_store.js';
import { useLabStore } from '../store/use_lab_store.js';
import { disconnectDirectRobot, hardwareManager } from './direct_link.js';
import { postJson } from './lab_server.js';

const POLL_INTERVAL_MS = 2000;
const STORAGE_KEY = 'edu-robot-link';
/** The exit value of an ev3dev program the user stopped on the robot. */
const EXIT_VALUE_STOPPED = 143;

let pollTimer: ReturnType<typeof setTimeout> | null = null;
/** Whether a program was sent and its end hasn't been reported yet. */
let programRunning = false;

/** Why a token wasn't approved; `UNREACHABLE` if the server didn't answer as expected. */
export type ApproveError = RobotTokenError | 'UNREACHABLE';

export interface ApproveOutcome {
  /** Unset if the token was approved. */
  error?: ApproveError;
  /** The robot's firmware, for `WRONG_ROBOT_TYPE`. */
  firmwareName?: string;
}

interface StoredLink {
  token: string;
  robot: string;
}

/** Whether the play button's transport has a link the lab shows: the daemon or a browser driver. */
export function hasRobotLink(transport: TransportDescriptor | undefined): boolean {
  return transport !== undefined;
}

/** The robot's name for messages: its brick name, else the platform's name. */
export function robotLinkName(): string {
  const { robotLink, manifest } = useLabStore.getState();
  return robotLink.brickName || manifest.displayName;
}

/** Approves the token for the selected robot, then keeps the link's state up to date. */
export async function approveRobotToken(token: string): Promise<ApproveOutcome> {
  const { manifest } = useLabStore.getState();
  let response: Response;
  let body: unknown;
  try {
    response = await postJson('/api/robot/token', { token, robot: manifest.id });
    body = await response.json();
  } catch {
    return { error: 'UNREACHABLE' };
  }
  if (!response.ok) {
    const failure = RobotApproveErrorResponseSchema.safeParse(body);
    return failure.success
      ? { error: failure.data.code, firmwareName: failure.data.firmwareName }
      : { error: 'UNREACHABLE' };
  }
  const status = RobotStatusSchema.safeParse(body);
  if (!status.success) return { error: 'UNREACHABLE' };
  programRunning = false;
  applyStatus(token, status.data);
  storeLink({ token, robot: manifest.id });
  schedulePoll();
  return {};
}

/** Ends the link to the robot, which then disconnects. */
export async function disconnectRobot(): Promise<void> {
  const { robotLink, clearRobotLink } = useLabStore.getState();
  if (robotLink.via === 'direct') {
    await disconnectDirectRobot();
    return;
  }
  stopRobotLinkPolling();
  storeLink(null);
  clearRobotLink();
  programRunning = false;
  if (!robotLink.token) return;
  try {
    await postJson('/api/robot/disconnect', { token: robotLink.token });
  } catch {
    // The server dropped the link anyway if it can't be reached.
  }
}

/** Sends the program to the linked robot and reports the outcome in a toast. */
export async function runOnLinkedRobot(sourceCode: string): Promise<void> {
  const { robotLink, manifest, programName, configuration, locale, showToast } =
    useLabStore.getState();
  if (!robotLink.token) return;
  const brick = robotLinkName();
  let body: unknown;
  try {
    const response = await postJson('/api/projectWorkflow', {
      workflow: 'runnative',
      robot: manifest.id,
      programName: programFileName(programName),
      language: locale,
      configuration,
      sourceCode,
      token: robotLink.token,
    });
    body = await response.json();
  } catch {
    showToast('error', t('ROBOT_LINK_SERVER_UNREACHABLE', undefined, locale));
    return;
  }
  const result = ProjectWorkflowResponseSchema.safeParse(body);
  const { setRobotLink } = useLabStore.getState();
  if (result.success && result.data.rc === 'ok') {
    programRunning = true;
    // The play button shows that the program runs.
    setRobotLink({ ...useLabStore.getState().robotLink, state: 'busy' });
  } else if (result.success && result.data.message === 'ROBOT_NOT_CONNECTED') {
    setRobotLink({ ...useLabStore.getState().robotLink, state: 'disconnected' });
    showToast('error', t('ROBOT_NOT_CONNECTED', undefined, locale));
  } else {
    showToast('error', t('ROBOT_LINK_RUN_FAILED', { brick }, locale));
  }
}

/** Restores the link of the last session and drops the link when the robot platform changes. */
export function initRobotLink(): void {
  const stored = readStoredLink();
  const { manifest, setRobotLink } = useLabStore.getState();
  if (
    stored &&
    stored.robot === manifest.id &&
    hardwareManager.pickTransport(manifest.transports)?.kind === 'token-daemon'
  ) {
    setRobotLink({ state: 'waiting', via: 'daemon', token: stored.token });
    void poll();
  }
  useLabStore.subscribe((state, previous) => {
    if (state.manifest.id !== previous.manifest.id && previous.robotLink.state !== 'none') {
      void disconnectRobot();
    }
  });
}

export function stopRobotLinkPolling(): void {
  if (pollTimer) clearTimeout(pollTimer);
  pollTimer = null;
}

/** Takes over the server's view of the link and toasts the changes the user should notice. */
function applyStatus(token: string, status: RobotStatus): void {
  const { robotLink, manifest, locale, showToast, setRobotLink } = useLabStore.getState();
  const previous = robotLink.state;
  const next: RobotLink = {
    state: status.state,
    via: 'daemon',
    token,
    brickName: status.brickName ?? robotLink.brickName,
    batteryVoltage: status.battery ?? robotLink.batteryVoltage,
    batteryType: status.batteryType ?? robotLink.batteryType,
  };
  setRobotLink(next);
  const brick = next.brickName || manifest.displayName;

  if (status.state === 'connected' && programRunning) {
    programRunning = false;
    const code = status.lastExitValue ?? 0;
    if (code === EXIT_VALUE_STOPPED) {
      showToast('info', t('ROBOT_LINK_PROGRAM_STOPPED', { brick }, locale));
    } else if (code !== 0) {
      showToast('error', t('ROBOT_LINK_PROGRAM_FAILED', { brick, code }, locale));
    }
  }
  const wasLinked = previous === 'connected' || previous === 'busy';
  if (status.state === 'connected' && !wasLinked) {
    showToast('success', t('ROBOT_LINK_CONNECTED_TOAST', { brick }, locale));
  } else if (status.state === 'disconnected' && wasLinked) {
    showToast('error', t('ROBOT_LINK_LOST_TOAST', { brick }, locale));
  }
}

function schedulePoll(): void {
  stopRobotLinkPolling();
  pollTimer = setTimeout(() => void poll(), POLL_INTERVAL_MS);
}

/** Fetches the link's state once and schedules the next poll while the link lasts. */
async function poll(): Promise<void> {
  pollTimer = null;
  const token = useLabStore.getState().robotLink.token;
  if (!token) return;
  try {
    const response = await fetch('/api/robot/status', {
      headers: { 'X-Robot-Token': token },
    });
    if (response.status === 401 || response.status === 403 || response.status === 404) {
      if (useLabStore.getState().robotLink.token === token) {
        storeLink(null);
        applyStatus(token, { state: 'disconnected' });
      }
      return;
    }
    const status = RobotStatusSchema.safeParse(await response.json());
    // The link may have ended or changed while the request was under way.
    if (status.success && useLabStore.getState().robotLink.token === token) {
      applyStatus(token, status.data);
    }
  } catch {
    // The server is unreachable for now; the link keeps its last state until it answers again.
  }
  // A lost robot may come back, so polling goes on until the link ends.
  if (useLabStore.getState().robotLink.token === token && !pollTimer) schedulePoll();
}

function readStoredLink(): StoredLink | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'token' in parsed &&
      'robot' in parsed &&
      typeof parsed.token === 'string' &&
      typeof parsed.robot === 'string'
    ) {
      return { token: parsed.token, robot: parsed.robot };
    }
  } catch {
    // Storage is unavailable or holds something else; the user connects again.
  }
  return null;
}

/** Keeps the link across reloads of the tab; null forgets it. */
function storeLink(link: StoredLink | null): void {
  try {
    if (link) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(link));
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Without storage the link just doesn't survive a reload.
  }
}
