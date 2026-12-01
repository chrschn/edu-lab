/** The AVR boards that the lab compiles C++ programs for and flashes over STK500v1. */
import type { RobotId } from '@edulab/protocol';
import { isRobotId } from '@edulab/protocol';

/** A library pack of the compiler worker, `resources/avr/<sdk>.tar.zst`. */
export type AvrSdk = 'mbot';

export interface AvrTarget {
  /** The microcontroller, as `-mmcu` names it. */
  mcu: string;
  /** The board's define of the Arduino core, e.g. `ARDUINO_AVR_UNO`. */
  boardDefine: string;
  /** The clock in Hz. */
  fCpu: number;
  sdk: AvrSdk;
  /** The flash that programs may use, without the bootloader. */
  flashBytes: number;
  ramBytes: number;
  /** The three signature bytes that the bootloader reports. */
  signature: readonly [number, number, number];
  /** The flash page size in bytes. */
  pageSize: number;
}

/** An ATmega328P with the Optiboot bootloader of the Arduino Uno. */
const ATMEGA328P_UNO: Omit<AvrTarget, 'sdk'> = {
  mcu: 'atmega328p',
  boardDefine: 'ARDUINO_AVR_UNO',
  fCpu: 16_000_000,
  flashBytes: 32_256,
  ramBytes: 2048,
  signature: [0x1e, 0x95, 0x0f],
  pageSize: 128,
};

/** The robots whose C++ programs the lab compiles to AVR HEX files. */
export const AVR_TARGETS: Partial<Record<RobotId, AvrTarget>> = {
  mbot: { ...ATMEGA328P_UNO, sdk: 'mbot' },
};

/** The robot's AVR target; undefined if the lab doesn't compile its programs. */
export function avrTarget(robot: string): AvrTarget | undefined {
  return isRobotId(robot) ? AVR_TARGETS[robot] : undefined;
}
