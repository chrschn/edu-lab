/** The link to robots that the browser connects to itself, e.g. over Bluetooth or USB serial. */
import { HardwareError, WebHardwareConnectionManager } from '@edulab/hardware-web';
import type { DriverEvent, FlashPayload, HardwareTransportDriver } from '@edulab/hardware-web';
import { t } from '@edulab/i18n';
import type { MessageKey } from '@edulab/i18n';
import type { TransportDescriptor } from '@edulab/protocol';
import type { RobotLinkProgress, TransportProblem } from '../store/use_lab_store.js';
import { useLabStore } from '../store/use_lab_store.js';

/** The connection manager of all robot transports. */
export const hardwareManager = new WebHardwareConnectionManager();

/** Keeps this many characters of the program's output, enough for a traceback. */
const OUTPUT_LIMIT = 4000;

let driver: HardwareTransportDriver | null = null;
let unsubscribe: (() => void) | null = null;
/** Ask for the device on first run after load, after disconnect, or after loading another program. */
let askForDevice = true;

/** Forces the next direct-robot run to show the device chooser. */
export function requireDevicePrompt(): void {
  askForDevice = true;
}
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
    setLinkProgress({ phase: 'compiling' });
    const payload = await buildPayload();
    // A compiler error returns a null payload.
    if (!payload) return;
    showToast('info', t('ROBOT_DIRECT_SENDING', { brick: brickName() }, locale));
    output = '';
    const time = new Date().toLocaleTimeString(locale);
    useLabStore
      .getState()
      .addSerialMarker('robot', t('SERIAL_ROBOT_STARTED', { brick: brickName(), time }, locale));
    setLinkProgress({ phase: 'sending', percent: 0 });
    await connected.flashAndRun(payload, (fraction) =>
      setLinkProgress({ phase: 'sending', percent: Math.round(fraction * 100) }),
    );
    // Without an end to wait for, the next program can be sent at once.
    if (connected.reportsProgramEnd) setLinkState('busy');
    showToast('success', t('ROBOT_DIRECT_STARTED', { brick: brickName() }, locale));
  } catch (error) {
    const problem = transportProblem(transport, error);
    if (problem) useLabStore.getState().setTransportProblem(problem);
    else if (!selectedNone(error)) showHardwareError(error);
  } finally {
    sending = false;
    setLinkProgress(undefined);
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

/** Disconnects the robot and ends the link; the next program can go to another robot. */
export async function disconnectDirectRobot(): Promise<void> {
  const current = driver;
  dropDriver();
  askForDevice = true;
  useLabStore.getState().clearRobotLink();
  try {
    await current?.disconnect();
  } catch {
    // The robot is gone anyway.
  }
}

/** The driver of the transport, connecting it first. */
async function connectedDriver(transport: TransportDescriptor): Promise<HardwareTransportDriver> {
  if (driver?.kind === transport.kind && driver.isConnected()) return driver;
  dropDriver();
  const created = hardwareManager.createDriver(transport.kind);
  if (!created) throw new HardwareError('NOT_SUPPORTED');
  const { setRobotLink, clearRobotLink, locale, showToast } = useLabStore.getState();
  setRobotLink({ state: 'waiting', via: 'direct', token: null });
  try {
    await created.connect(transport, { askUser: askForDevice });
  } catch (error) {
    clearRobotLink();
    throw error;
  }
  // Not before, so that a canceled selection asks again.
  askForDevice = false;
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
      useLabStore.getState().appendSerialText('robot', event.text);
      return;
    case 'noOutput':
      useLabStore
        .getState()
        .addSerialMarker('robot', t('SERIAL_NO_OUTPUT', { brick: brickName() }, locale));
      return;
    case 'battery': {
      const { robotLink, setRobotLink } = useLabStore.getState();
      if (robotLink.via === 'direct' && robotLink.state !== 'none')
        setRobotLink({ ...robotLink, batteryLevel: event.level });
      return;
    }
    case 'batteryVoltage': {
      const { robotLink, setRobotLink } = useLabStore.getState();
      if (robotLink.via === 'direct' && robotLink.state !== 'none')
        setRobotLink({
          ...robotLink,
          batteryVoltage: String(event.volts),
          batteryType: event.type,
        });
    }
  }
}

/** Shows the error that ended the program, if its output ends with a Python traceback. */
function reportProgramEnd(): void {
  const { locale, showToast } = useLabStore.getState();
  if (!output.includes('Traceback')) return;
  const error = errorOf(output);
  output = '';
  showToast('error', t('ROBOT_DIRECT_PROGRAM_FAILED', { brick: brickName(), error }, locale));
}

/** The exception that ends a Python traceback, with the first line of the hint Pybricks adds. */
export function errorOf(traceback: string): string {
  // Pybricks' hint mentions the "Traceback" too, so look for the whole header.
  const start = Math.max(0, traceback.lastIndexOf('Traceback (most recent call last)'));
  const lines = traceback.slice(start).split(/\r?\n/);
  // The frames and their source lines are indented; the exception is the next line that isn't.
  const at = lines.findIndex((line, i) => i > 0 && line.trim() !== '' && !/^\s/.test(line));
  if (at < 0) return lines.filter((line) => line.trim() !== '').at(-1) ?? '';
  const exception = lines[at]?.trim() ?? '';
  if (!exception.endsWith(':')) return exception;
  const hint = lines.slice(at + 1).find((line) => line.trim() !== '');
  return [exception, hint?.trim()].filter(Boolean).join(' ').replace(/:$/, '');
}

function setLinkState(state: 'connected' | 'busy' | 'disconnected'): void {
  const { robotLink, setRobotLink } = useLabStore.getState();
  if (robotLink.via === 'direct' && robotLink.state !== 'none')
    setRobotLink({ ...robotLink, state });
}

function setLinkProgress(progress: RobotLinkProgress | undefined): void {
  const { robotLink, setRobotLink } = useLabStore.getState();
  if (robotLink.via === 'direct' && robotLink.state !== 'none')
    setRobotLink({ ...robotLink, progress });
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
  PORT_OPEN_FAILED: 'HARDWARE_ERROR_PORT_OPEN_FAILED',
  COMMUNICATION: 'HARDWARE_ERROR_COMMUNICATION',
  STOP_FAILED: 'HARDWARE_ERROR_STOP_FAILED',
  TARGET_NOT_RESPONDING: 'HARDWARE_ERROR_TARGET_NOT_RESPONDING',
  WRONG_TARGET: 'HARDWARE_ERROR_WRONG_TARGET',
};

function selectedNone(error: unknown): boolean {
  return error instanceof HardwareError && error.code === 'NO_DEVICE_SELECTED';
}

/** What a dialog explains about the error, if it has one. */
function transportProblem(
  transport: TransportDescriptor,
  error: unknown,
): TransportProblem | undefined {
  if (error instanceof HardwareError && error.code === 'PORT_OPEN_FAILED') return error.code;
  // Only boards with a drive can run a download.
  if (transport.kind !== 'webhid-daplink' && transport.kind !== 'webusb-daplink') return undefined;
  if (selectedNone(error)) return 'NO_BOARD_SELECTED';
  const outdated = error instanceof HardwareError && error.code === 'INTERFACE_OUTDATED';
  return outdated ? 'INTERFACE_OUTDATED' : undefined;
}

function showHardwareError(error: unknown): void {
  const { locale, showToast } = useLabStore.getState();
  // Errors of the browser APIs themselves count as a failed connection.
  const code = error instanceof HardwareError ? error.code : 'COMMUNICATION';
  showToast('error', t(HARDWARE_ERROR_KEYS[code], { brick: brickName() }, locale));
}
