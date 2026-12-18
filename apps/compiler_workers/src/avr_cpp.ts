/** Compiles C++ programs for the AVR boards (the mBot, the Arduinos, ROB3RTA, BOB3) to Intel HEX. */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { AvrSdk, AvrTarget } from '@edulab/platforms';
import { avrTarget } from '@edulab/platforms';
import type { CompileResult } from '@edulab/protocol';
import type { BuildDir } from './cpp_build.js';
import { failure, inBuildDir, queuedBuild, runSteps } from './cpp_build.js';
import type { HexSegment } from './intel_hex.js';
import { parseHexSegments } from './intel_hex.js';
import { sdkDir, toolchainDir } from './toolchain.js';

/** The library packs, in `resources/avr/`. */
export const AVR_SDKS: readonly AvrSdk[] = [
  'mbot',
  'arduino_uno',
  'arduino_nano',
  'rob3rta',
  'bob3',
];

/**
 * The include folders of a pack: the Arduino core and the variant, in packs that have them, and
 * each library; see `pack_avr_sdk.sh`.
 */
async function includeDirs(sdk: string): Promise<string[]> {
  const libraries = await fs.readdir(path.join(sdk, 'libraries'));
  const arduino = (await hasArduinoCore(sdk)) ? ['core', 'variant'] : [];
  return [
    ...arduino.map((dir) => path.join(sdk, dir)),
    ...libraries.sort().map((library) => path.join(sdk, 'libraries', library)),
  ];
}

/** Whether the pack has the Arduino core, which the libraries of ROB3RTA and BOB3 replace. */
async function hasArduinoCore(sdk: string): Promise<boolean> {
  return fs.access(path.join(sdk, 'lib', 'core.a')).then(
    () => true,
    () => false,
  );
}

const COMPILE_FLAGS = [
  '-Os',
  '-std=gnu++11',
  // The generated code relies on conversions that g++ only allows with it.
  '-fpermissive',
  '-fno-exceptions',
  '-ffunction-sections',
  '-fdata-sections',
  '-fno-threadsafe-statics',
  '-Wno-error=narrowing',
  // Only errors are reported, as the libraries' headers cause many warnings.
  '-w',
  '-fmax-errors=10',
  '-fdiagnostics-color=never',
];

/** The linker's messages about programs that don't fit into the flash or the RAM. */
const TOO_LARGE = /region `?\w+'? overflowed|will not fit in region|is not within region/;

/** The RAM left free for the stack, beside the program's variables. */
const STACK_BYTES = 256;

/** Compiles the program for the robot's board to the HEX file that its flash is programmed with. */
export async function compileAvrCpp(
  robot: string,
  sourceCode: string,
  signal?: AbortSignal,
): Promise<CompileResult> {
  const target = avrTarget(robot);
  if (!target) return failure('UNAVAILABLE', `There is no compiler for ${robot} yet.`);
  return queuedBuild(() => build(target, sourceCode, signal), signal);
}

async function build(
  target: AvrTarget,
  sourceCode: string,
  signal?: AbortSignal,
): Promise<CompileResult> {
  const sdk = await avrSdkDir(target.sdk);
  if (!sdk) {
    return failure(
      'UNAVAILABLE',
      `The ${target.sdk} libraries are not installed. Run pack_avr_sdk.sh to build them.`,
    );
  }
  const bin = await avrToolchainDir();
  const includes = await includeDirs(sdk);
  // The core last, as the libraries need its functions.
  const core = (await hasArduinoCore(sdk)) ? [path.join(sdk, 'lib', 'core.a')] : [];
  return inBuildDir(
    'avr',
    bin,
    sdk,
    sourceCode,
    async (dir) => {
      const mcu = `-mmcu=${target.mcu}`;
      const failed = await runSteps(
        dir,
        [
          [
            'avr-g++',
            [
              ...includes.map((include) => `-I${include}`),
              ...COMPILE_FLAGS,
              mcu,
              `-DF_CPU=${target.fCpu}L`,
              ...target.defines.map((define) => `-D${define}`),
              '-c',
              'program.cpp',
              '-o',
              'program.o',
            ],
          ],
          [
            'avr-gcc',
            [
              '-Os',
              '-Wl,--gc-sections,--relax',
              mcu,
              'program.o',
              `-L${path.join(sdk, 'lib')}`,
              '-lora',
              '-lm',
              ...core,
              '-o',
              'program.elf',
            ],
          ],
          ['avr-objcopy', ['-O', 'ihex', '-R', '.eeprom', 'program.elf', 'program.hex']],
        ],
        TOO_LARGE,
      );
      if (failed) return failed;

      const tooLarge = await checkSize(dir, target);
      if (tooLarge) return tooLarge;
      let program: string;
      let segments: HexSegment[];
      try {
        program = await fs.readFile(path.join(dir.dir, 'program.hex'), 'ascii');
        segments = parseHexSegments(program);
      } catch {
        return failure('FAILED', 'Invalid compiler HEX output.');
      }
      const hexBytes = segments.reduce((sum, seg) => sum + seg.data.length, 0);
      const maxAddress = segments.reduce(
        (max, seg) => Math.max(max, seg.address + seg.data.length),
        0,
      );
      if (hexBytes > target.flashBytes || maxAddress > target.flashBytes) {
        return failure(
          'TOO_LARGE',
          `The program needs ${Math.max(hexBytes, maxAddress)} bytes of flash, of ${target.flashBytes} bytes.`,
        );
      }
      // In objcopy's line endings.
      const hex = target.hexPrefix ? [...target.hexPrefix, program].join('\r\n') : program;
      return {
        success: true,
        compiledBase64: Buffer.from(hex, 'ascii').toString('base64'),
        binaryExtension: 'hex',
        compilerOutput: 'Compiled the program.',
      };
    },
    signal,
  );
}

/**
 * The failure of a program that needs more flash than the board leaves for programs or too little
 * RAM for its stack; undefined if it fits.
 */
async function checkSize(dir: BuildDir, target: AvrTarget): Promise<CompileResult | undefined> {
  const { outcome, output } = await dir.tool('avr-size', ['-A', 'program.elf']);
  if (outcome !== 'ok') return failure('FAILED', dir.clean(output));
  const size = (section: string): number =>
    Number(new RegExp(`^\\.${section}\\s+(\\d+)`, 'm').exec(output)?.[1] ?? 0);
  const flash = size('text') + size('data');
  const ram = size('data') + size('bss');
  if (flash > target.flashBytes) {
    return failure(
      'TOO_LARGE',
      `The program needs ${flash} bytes of flash, of ${target.flashBytes} bytes.`,
    );
  }
  if (ram + STACK_BYTES > target.ramBytes) {
    return failure(
      'TOO_LARGE',
      `The program needs ${ram} bytes of RAM, and ${STACK_BYTES} bytes for its stack, of ${target.ramBytes} bytes.`,
    );
  }
  return undefined;
}

/** The folder of the unpacked libraries, or undefined when the pack isn't installed. */
export function avrSdkDir(sdk: AvrSdk): Promise<string | undefined> {
  return sdkDir('avr', sdk);
}

/** The folder of `avr-g++`; undefined if it is looked up in the `PATH`. */
export function avrToolchainDir(): Promise<string | undefined> {
  return toolchainDir('AVR_GCC_BIN_DIR', 'avr-g++');
}
