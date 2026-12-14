/** The AVR boards and robots that the lab compiles C++ programs for. */
import type { IspTarget, RobotId, Stk500Bootloader } from '@edulab/protocol';
import { isRobotId } from '@edulab/protocol';

/** A library pack of the compiler worker, `resources/avr/<sdk>.tar.zst`. */
export type AvrSdk = 'mbot' | 'arduino_uno' | 'arduino_nano' | 'rob3rta' | 'bob3';

export interface AvrTarget {
  /** The microcontroller, as `-mmcu` names it. */
  mcu: string;
  /** The preprocessor defines of the pack's libraries, e.g. `ARDUINO_AVR_UNO`. */
  defines: readonly string[];
  /** The clock in Hz. */
  fCpu: number;
  sdk: AvrSdk;
  ramBytes: number;
  /**
   * The flash for programs, which the compiler checks the size against: what the bootloader with
   * the least space leaves free, or all of it on boards that are programmed over ISP.
   */
  flashBytes: number;
  /** Intel HEX records in front of the program, by which the vendor's upload tool knows the robot. */
  hexPrefix?: readonly string[];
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

/** The ATmega328PB of the ROB3RTA, which the ProgBob programs over ISP. */
export const ISP_ATMEGA328PB: IspTarget = {
  signatures: [[0x1e, 0x95, 0x16]],
  pageSize: 128,
  flashBytes: 32_768,
};

/**
 * The ATmega88 of the BOB3, which the ProgBob programs over ISP. The legacy lab expected the
 * ATmega88; its P, PA and PB variants have the same flash and pages and run the same code.
 */
export const ISP_ATMEGA88: IspTarget = {
  signatures: [
    [0x1e, 0x93, 0x0a],
    [0x1e, 0x93, 0x0f],
    [0x1e, 0x93, 0x16],
  ],
  pageSize: 64,
  flashBytes: 8192,
};

/** The defines of the Arduino AVR core for a board. */
function arduinoDefines(board: string): readonly string[] {
  return ['ARDUINO=10810', board, 'ARDUINO_ARCH_AVR'];
}

const ATMEGA328P_UNO: Omit<AvrTarget, 'sdk'> = {
  mcu: 'atmega328p',
  defines: arduinoDefines('ARDUINO_AVR_UNO'),
  fCpu: 16_000_000,
  ramBytes: 2048,
  flashBytes: OPTIBOOT_ATMEGA328P.flashBytes,
};

/** The robots whose C++ programs the lab compiles to AVR HEX files. */
export const AVR_TARGETS: Partial<Record<RobotId, AvrTarget>> = {
  mbot: { ...ATMEGA328P_UNO, sdk: 'mbot' },
  uno: { ...ATMEGA328P_UNO, sdk: 'arduino_uno' },
  nano: { ...ATMEGA328P_UNO, defines: arduinoDefines('ARDUINO_AVR_NANO'), sdk: 'arduino_nano' },
  rob3rta: {
    mcu: 'atmega328pb',
    defines: ['_ROB3RTA_'],
    fCpu: 8_000_000,
    sdk: 'rob3rta',
    ramBytes: 2048,
    flashBytes: ISP_ATMEGA328PB.flashBytes,
    hexPrefix: [':02000002BE330B', ':020000020000FC'],
  },
  bob3: {
    mcu: 'atmega88',
    defines: ['_BOB3_'],
    fCpu: 8_000_000,
    sdk: 'bob3',
    ramBytes: 1024,
    flashBytes: ISP_ATMEGA88.flashBytes,
    hexPrefix: [':02000002B0B399', ':020000020000FC'],
  },
};

/** The robot's AVR target; undefined if the lab doesn't compile its programs. */
export function avrTarget(robot: string): AvrTarget | undefined {
  return isRobotId(robot) ? AVR_TARGETS[robot] : undefined;
}
