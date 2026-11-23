/** The link to robots that the browser connects to itself, e.g. over Bluetooth or USB serial. */
import { HardwareError, WebHardwareConnectionManager } from '@edulab/hardware-web';
import type { DriverEvent, FlashPayload, HardwareTransportDriver } from '@edulab/hardware-web';
import { t } from '@edulab/i18n';
import type { MessageKey } from '@edulab/i18n';
import type { TransportDescriptor } from '@edulab/protocol';
import { useLabStore } from '../store/use_lab_store.js';

/** The connection manager of all robot transports. */
export const hardwareManager = new WebHardwareConnectionManager();

/** Keeps this many characters of the program's output, enough for a traceback. */
const OUTPUT_LIMIT = 4000;

let driver: HardwareTransportDriver | null = null;
let unsubscribe: (() => void) | null = null;
/** Whether a program is being sent, so that a second one waits for it. */
let sending = false;
/** What the running program printed. */
let output = '';

/** The robot's name for messages: its device name, else the platform's name. */
function brickName(): string {
  const { robotLink, manifest } = useLabStore.getState();
  return robotLink.brickName || manifest.displayName;
}

/** Connects the robot if needed, sends the program that `buildPayload` returns and starts it. */
export async function runOnDirectRobot(
  transport: TransportDescriptor,
  buildPayload: () => Promise<FlashPayload | null>,
): Promise<void> {
  const { locale, showToast } = useLabStore.getState();
  if (sending) {
    showToast('info', t('HARDWARE_ERROR_BUSY', { brick: brickName() }, locale));
    return;
  }
  sending = true;
  try {
    const connected = await connectedDriver(transport);
    if (!connected) return;
    const payload = await buildPayload();
    // A compiler error returns a null payload.
    if (!payload) return;
    showToast('info', t('ROBOT_DIRECT_SENDING', { brick: brickName() }, locale));
    output = '';
    await connected.flashAndRun(payload);
    setLinkState('busy');
    showToast('success', t('ROBOT_DIRECT_STARTED', { brick: brickName() }, locale));
  } catch (error) {
    showHardwareError(error);
  } finally {
    sending = false;
  }
}

/** Stops the program on the robot. */
export async function stopDirectRobot(): Promise<void> {
  if (!driver?.isConnected() || !driver.interrupt) return;
  try {
    await driver.interrupt();
  } catch (error) {
    showHardwareError(error);
  }
}

/** Disconnects the robot and ends the link. */
export async function disconnectDirectRobot(): Promise<void> {
  const current = driver;
  dropDriver();
  useLabStore.getState().clearRobotLink();
  try {
    await current?.disconnect();
  } catch {
    // The robot is gone anyway.
  }
}

/** The driver of the transport, connecting it first; null if the user selected no robot. */
async function connectedDriver(
  transport: TransportDescriptor,
): Promise<HardwareTransportDriver | null> {
  if (driver?.kind === transport.kind && driver.isConnected()) return driver;
  dropDriver();
  const created = hardwareManager.createDriver(transport.kind);
  if (!created) throw new HardwareError('NOT_SUPPORTED');
  const { setRobotLink, clearRobotLink, locale, showToast } = useLabStore.getState();
  setRobotLink({ state: 'waiting', via: 'direct', token: null });
  try {
    await created.connect(transport);
  } catch (error) {
    clearRobotLink();
    if (error instanceof HardwareError && error.code === 'NO_DEVICE_SELECTED') return null;
    throw error;
  }
  driver = created;
  unsubscribe = created.onEvent(onDriverEvent);
  // The hub may have reported its battery while connecting, before the subscription.
  setRobotLink({
    state: 'connected',
    via: 'direct',
    token: null,
    brickName: created.deviceName(),
    batteryLevel: created.batteryLevel?.(),
  });
  showToast('success', t('ROBOT_LINK_CONNECTED_TOAST', { brick: brickName() }, locale));
  return created;
}

function onDriverEvent(event: DriverEvent): void {
  const { locale, showToast } = useLabStore.getState();
  switch (event.kind) {
    case 'disconnected':
      dropDriver();
      setLinkState('disconnected');
      showToast('error', t('ROBOT_LINK_LOST_TOAST', { brick: brickName() }, locale));
      return;
    case 'running':
      setLinkState(event.running ? 'busy' : 'connected');
      if (!event.running) reportProgramEnd();
      return;
    case 'output':
      output = (output + event.text).slice(-OUTPUT_LIMIT);
      return;
    case 'battery': {
      const { robotLink, setRobotLink } = useLabStore.getState();
      if (robotLink.via === 'direct' && robotLink.state !== 'none')
        setRobotLink({ ...robotLink, batteryLevel: event.level });
    }
  }
}

/** Shows the error that ended the program, if its output ends with a Python traceback. */
function reportProgramEnd(): void {
  const { locale, showToast } = useLabStore.getState();
  if (!output.includes('Traceback')) return;
  const lines = output.trim().split(/\r?\n/);
  output = '';
  showToast(
    'error',
    t('ROBOT_DIRECT_PROGRAM_FAILED', { brick: brickName(), error: lines.at(-1) ?? '' }, locale),
  );
}

function setLinkState(state: 'connected' | 'busy' | 'disconnected'): void {
  const { robotLink, setRobotLink } = useLabStore.getState();
  if (robotLink.via === 'direct' && robotLink.state !== 'none')
    setRobotLink({ ...robotLink, state });
}

function dropDriver(): void {
  unsubscribe?.();
  unsubscribe = null;
  driver = null;
}

const HARDWARE_ERROR_KEYS: Record<HardwareError['code'], MessageKey> = {
  NOT_SUPPORTED: 'HARDWARE_ERROR_NOT_SUPPORTED',
  NO_DEVICE_SELECTED: 'HARDWARE_ERROR_NO_DEVICE_SELECTED',
  NOT_CONNECTED: 'HARDWARE_ERROR_NOT_CONNECTED',
  CAPABILITIES: 'HARDWARE_ERROR_CAPABILITIES',
  PROGRAM_TOO_LARGE: 'HARDWARE_ERROR_PROGRAM_TOO_LARGE',
  FLASH_FAILED: 'HARDWARE_ERROR_FLASH_FAILED',
  INTERFACE_OUTDATED: 'HARDWARE_ERROR_INTERFACE_OUTDATED',
  BUSY: 'HARDWARE_ERROR_BUSY',
  COMMUNICATION: 'HARDWARE_ERROR_COMMUNICATION',
  STOP_FAILED: 'HARDWARE_ERROR_STOP_FAILED',
};

function showHardwareError(error: unknown): void {
  const { locale, showToast } = useLabStore.getState();
  // Errors of the browser APIs themselves count as a failed connection.
  const code = error instanceof HardwareError ? error.code : 'COMMUNICATION';
  showToast('error', t(HARDWARE_ERROR_KEYS[code], { brick: brickName() }, locale));
}
