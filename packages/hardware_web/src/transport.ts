/** What drivers that transfer programs to robots have in common. */
import type { BatteryType, TransportDescriptor, TransportKind } from '@edulab/protocol';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'running';

/** A program to transfer: compiled bytes if the robot runs a binary, else its source. */
export interface FlashPayload {
  programName: string;
  sourceCode?: string;
  compiledBase64?: string;
  binaryExtension: string;
  token?: string;
}

/** Why a driver failed, as a key the UI translates (`HARDWARE_ERROR_<code>`). */
export type HardwareErrorCode =
  | 'NOT_SUPPORTED'
  | 'NO_DEVICE_SELECTED'
  | 'NOT_CONNECTED'
  | 'CAPABILITIES'
  | 'PROGRAM_TOO_LARGE'
  | 'FLASH_FAILED'
  | 'INTERFACE_OUTDATED'
  | 'BUSY'
  | 'PORT_OPEN_FAILED'
  | 'COMMUNICATION'
  | 'STOP_FAILED'
  /** An ISP programmer answers, but not the robot plugged into it. */
  | 'TARGET_NOT_RESPONDING'
  /** The robot plugged into an ISP programmer has another chip. */
  | 'WRONG_TARGET';

/** A failure of a driver, with the code the UI shows. */
export class HardwareError extends Error {
  constructor(
    readonly code: HardwareErrorCode,
    message: string = code,
  ) {
    super(message);
    this.name = 'HardwareError';
  }
}

/** A battery's charge as robots report it that don't tell their voltage. */
export type BatteryLevel = 'ok' | 'low' | 'critical';

/** Something a connected robot reports by itself. */
export type DriverEvent =
  | { kind: 'disconnected' }
  | { kind: 'running'; running: boolean }
  | { kind: 'output'; text: string }
  /** The device can't send the program's output, e.g. with old firmware. */
  | { kind: 'noOutput' }
  | { kind: 'battery'; level: BatteryLevel }
  | { kind: 'batteryVoltage'; volts: number; type: BatteryType };

export type DriverEventListener = (event: DriverEvent) => void;

export interface ConnectOptions {
  /** Asks the user even if the driver could use a device they granted access to before. */
  askUser?: boolean;
}

/** A driver that connects to a robot from the browser and transfers programs to it. */
export interface HardwareTransportDriver {
  readonly kind: TransportKind;
  /** Whether the driver emits `running` events, so that the lab knows when a program ended. */
  readonly reportsProgramEnd: boolean;
  /** Asks the user for the device, so it must be called from a user gesture. */
  connect(descriptor: TransportDescriptor, options?: ConnectOptions): Promise<void>;
  isConnected(): boolean;
  /** The device's name, once connected. */
  deviceName(): string | undefined;
  /** Transfers the program and starts it. */
  flashAndRun(payload: FlashPayload, onProgress?: (fraction: number) => void): Promise<void>;
  /** Stops the running program. */
  interrupt?(): Promise<void>;
  /** The last battery level the robot reported, if it reports one. */
  batteryLevel?(): BatteryLevel | undefined;
  disconnect(): Promise<void>;
  /** Subscribes to the robot's events; returns the unsubscribe function. */
  onEvent(listener: DriverEventListener): () => void;
}

/** The payload's bytes: the compiled program, else the UTF-8 source. */
export function payloadBytes(payload: FlashPayload): Uint8Array<ArrayBuffer> {
  if (payload.compiledBase64) {
    return Uint8Array.from(atob(payload.compiledBase64), (c) => c.charCodeAt(0));
  }
  return new TextEncoder().encode(payload.sourceCode ?? '');
}

/** Listeners of a driver's events. */
export class DriverEvents {
  private readonly listeners = new Set<DriverEventListener>();

  subscribe(listener: DriverEventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(event: DriverEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}
