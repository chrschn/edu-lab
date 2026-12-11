/** The AVR boards that the lab compiles C++ programs for and flashes over STK500v1. */
import type { RobotId, Stk500Bootloader } from '@edulab/protocol';
import { isRobotId } from '@edulab/protocol';

/** A library pack of the compiler worker, `resources/avr/<sdk>.tar.zst`. */
export type AvrSdk = 'mbot' | 'arduino_uno' | 'arduino_nano';

export interface AvrTarget {
  /** The microcontroller, as `-mmcu` names it. */
  mcu: string;
  /** The board's define of the Arduino core, e.g. `ARDUINO_AVR_UNO`. */
  boardDefine: string;
  /** The clock in Hz. */
  fCpu: number;
  sdk: AvrSdk;
  ramBytes: number;
  /** The bootloader with the most flash for programs, which the compiler checks the size against. */
  bootloader: Stk500Bootloader;
}

/** The Optiboot bootloader of the Arduino Uno on an ATmega328P, in the last 512 bytes. */
export const OPTIBOOT_ATMEGA328P: Stk500Bootloader = {
  baudRate: 115_200,
  signature: [0x1e, 0x95, 0x0f],
  pageSize: 128,
  flashBytes: 32_256,
};

/** The bootloader of older Arduino Nanos (ATmegaBOOT), in the last 2 KB. */
export const ATMEGABOOT_ATMEGA328P: Stk500Bootloader = {
  baudRate: 57_600,
  signature: [0x1e, 0x95, 0x0f],
  pageSize: 128,
  flashBytes: 30_720,
};

const ATMEGA328P_UNO: Omit<AvrTarget, 'sdk'> = {
  mcu: 'atmega328p',
  boardDefine: 'ARDUINO_AVR_UNO',
  fCpu: 16_000_000,
  ramBytes: 2048,
  bootloader: OPTIBOOT_ATMEGA328P,
};

/** The robots whose C++ programs the lab compiles to AVR HEX files. */
export const AVR_TARGETS: Partial<Record<RobotId, AvrTarget>> = {
  mbot: { ...ATMEGA328P_UNO, sdk: 'mbot' },
  uno: { ...ATMEGA328P_UNO, sdk: 'arduino_uno' },
  nano: { ...ATMEGA328P_UNO, boardDefine: 'ARDUINO_AVR_NANO', sdk: 'arduino_nano' },
};

/** The robot's AVR target; undefined if the lab doesn't compile its programs. */
export function avrTarget(robot: string): AvrTarget | undefined {
  return isRobotId(robot) ? AVR_TARGETS[robot] : undefined;
}
