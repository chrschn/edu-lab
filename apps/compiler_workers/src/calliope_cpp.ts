/** Compiles C++ programs for the Calliope mini 1.x and 2.x to Intel HEX. */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { CompileError, CompileResult, RobotId } from '@edulab/protocol';
import type { CalliopeSdk } from './calliope_sdk.js';
import { armToolchainDir, calliopeSdkDir } from './calliope_sdk.js';
import { HexOverlapError, mergeHexFiles } from './intel_hex.js';
import type { ToolResult } from './run_tool.js';
import { runTool } from './run_tool.js';

interface CalliopeTarget {
  sdk: CalliopeSdk;
  /** Links the library variants with the Bluetooth services. */
  bluetooth: boolean;
}

/** The boards that run C++ programs. */
const TARGETS: Partial<Record<RobotId, CalliopeTarget>> = {
  calliope2016: { sdk: 'sdk2016', bluetooth: false },
  calliope2017: { sdk: 'sdk2017', bluetooth: true },
  calliope2017NoBlue: { sdk: 'sdk2017', bluetooth: false },
};

const NRF51_COMPONENTS = 'nrf51-sdk/source/nordic_sdk/components';
const MBED_NRF51822 = 'mbed-classic/targets/hal/TARGET_NORDIC/TARGET_MCU_NRF51822';
const CMSIS_NRF51822 = 'mbed-classic/targets/cmsis/TARGET_NORDIC/TARGET_MCU_NRF51822';

const INCLUDE_DIRS = [
  'microbit',
  'microbit-dal',
  'mbed-classic',
  'ble',
  'ble-nrf51822',
  'nrf51-sdk',
  'microbit/inc',
  'microbit-dal/inc/core',
  'microbit-dal/inc/types',
  'microbit-dal/inc/drivers',
  'microbit-dal/inc/bluetooth',
  'microbit-dal/inc/platform',
  'mbed-classic/api',
  'mbed-classic/hal',
  'mbed-classic/targets/hal',
  'mbed-classic/targets/cmsis',
  'ble-nrf51822/source/btle',
  'ble-nrf51822/source/btle/custom',
  'ble-nrf51822/source/common',
  `${NRF51_COMPONENTS}/ble/ble_radio_notification`,
  `${NRF51_COMPONENTS}/ble/ble_services/ble_dfu`,
  `${NRF51_COMPONENTS}/ble/common`,
  `${NRF51_COMPONENTS}/ble/device_manager`,
  `${NRF51_COMPONENTS}/ble/device_manager/config`,
  `${NRF51_COMPONENTS}/ble/peer_manager`,
  `${NRF51_COMPONENTS}/device`,
  `${NRF51_COMPONENTS}/drivers_nrf/ble_flash`,
  `${NRF51_COMPONENTS}/drivers_nrf/delay`,
  `${NRF51_COMPONENTS}/drivers_nrf/hal`,
  `${NRF51_COMPONENTS}/drivers_nrf/pstorage`,
  `${NRF51_COMPONENTS}/drivers_nrf/pstorage/config`,
  `${NRF51_COMPONENTS}/libraries/bootloader_dfu`,
  `${NRF51_COMPONENTS}/libraries/bootloader_dfu/hci_transport`,
  `${NRF51_COMPONENTS}/libraries/crc16`,
  `${NRF51_COMPONENTS}/libraries/hci`,
  `${NRF51_COMPONENTS}/libraries/scheduler`,
  `${NRF51_COMPONENTS}/libraries/timer`,
  `${NRF51_COMPONENTS}/libraries/util`,
  `${NRF51_COMPONENTS}/libraries/fds`,
  `${NRF51_COMPONENTS}/libraries/fstorage`,
  `${NRF51_COMPONENTS}/libraries/experimental_section_vars`,
  `${NRF51_COMPONENTS}/softdevice/common/softdevice_handler`,
  `${NRF51_COMPONENTS}/softdevice/s130/headers`,
  `${NRF51_COMPONENTS}/toolchain`,
  'mbed-classic/targets',
  'mbed-classic/targets/hal/TARGET_NORDIC',
  MBED_NRF51822,
  `${MBED_NRF51822}/TARGET_NRF51_CALLIOPE`,
  `${MBED_NRF51822}/Lib`,
  `${MBED_NRF51822}/Lib/nordic_sdk`,
  `${MBED_NRF51822}/Lib/nordic_sdk/components`,
  `${MBED_NRF51822}/Lib/nordic_sdk/components/libraries`,
  `${MBED_NRF51822}/Lib/nordic_sdk/components/libraries/util`,
  `${MBED_NRF51822}/Lib/nordic_sdk/components/libraries/scheduler`,
  `${MBED_NRF51822}/Lib/nordic_sdk/components/libraries/crc16`,
  `${MBED_NRF51822}/Lib/s130_nrf51822_1_0_0`,
  `${MBED_NRF51822}/Lib/s110_nrf51822_8_0_0`,
  'mbed-classic/targets/cmsis/TARGET_NORDIC',
  CMSIS_NRF51822,
  `${CMSIS_NRF51822}/TOOLCHAIN_GCC_ARM`,
  `${CMSIS_NRF51822}/TOOLCHAIN_GCC_ARM/TARGET_MCU_NRF51_16K_S110`,
  'FourDigitDisplay',
  'Grove_LED_Bar',
  'Sht31',
];

const DEFINES = [
  '__thumb2__',
  'NDEBUG',
  'TOOLCHAIN_GCC',
  'TOOLCHAIN_GCC_ARM',
  'MBED_OPERATORS',
  'NRF51',
  'TARGET_NORDIC',
  'TARGET_M0',
  '__MBED__=1',
  'MCU_NORDIC_16K',
  'TARGET_NRF51_CALLIOPE',
  'TARGET_MCU_NORDIC_16K',
  'TARGET_MCU_NRF51_16K_S110',
  'TARGET_NRF_LFCLK_RC',
  '__CORTEX_M0',
  'ARM_MATH_CM0',
];

const COMPILE_FLAGS = [
  '-mcpu=cortex-m0',
  '-mthumb',
  '-std=c++11',
  '-Os',
  '-fwrapv',
  '-fno-exceptions',
  '-fno-unwind-tables',
  '-fno-rtti',
  '-fno-threadsafe-statics',
  '-ffunction-sections',
  '-fdata-sections',
  // Only errors are reported, as the libraries' headers cause many warnings.
  '-w',
  '-fmax-errors=10',
  '-fdiagnostics-color=never',
];

const LINK_FLAGS = [
  '-mcpu=cortex-m0',
  '-mthumb',
  '-fno-exceptions',
  '-fno-unwind-tables',
  '--specs=nano.specs',
  '-Wl,--no-wchar-size-warning',
  '-Wl,--gc-sections',
  '-Wl,--sort-common',
  '-Wl,--sort-section=alignment',
  '-Wl,-wrap,main',
];

const LIBRARIES = [
  'microbit',
  'ble',
  'microbit-dal',
  'ble-nrf51822',
  'nrf51-sdk',
  'mbed-classic',
  'FourDigitDisplay',
  'Grove_LED_Bar',
  'Sht31',
];

const SYSTEM_LIBRARIES = ['-lstdc++', '-lsupc++', '-lm', '-lc', '-lgcc'];

/** The libraries that have a variant with the Bluetooth services. */
const BLUETOOTH_VARIANTS: ReadonlySet<string> = new Set([
  'microbit',
  'microbit-dal',
  'mbed-classic',
]);

/** The linker's messages about programs that don't fit into the flash or the RAM. */
const TOO_LARGE = /region `?\w+'? overflowed|will not fit in region/;

const TOOL_TIMEOUT_MS = 30_000;
const MAX_PARALLEL = 2;
const MAX_WAITING = 32;

let running = 0;
const waiting: Array<() => void> = [];

/** Compiles the program for the board to the HEX file that its flash is programmed with. */
export async function compileCalliopeCpp(
  robot: RobotId,
  sourceCode: string,
): Promise<CompileResult> {
  const target = TARGETS[robot];
  if (!target) return failure('FAILED', `${robot} runs no C++ programs.`);
  if (running >= MAX_PARALLEL) {
    if (waiting.length >= MAX_WAITING) return failure('BUSY', 'Too many programs are compiled.');
    await new Promise<void>((resolve) => waiting.push(resolve));
  } else {
    running++;
  }
  try {
    return await build(target, sourceCode);
  } finally {
    // The next program takes over this one's place.
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

async function build(target: CalliopeTarget, sourceCode: string): Promise<CompileResult> {
  const sdk = await calliopeSdkDir(target.sdk);
  const bin = await armToolchainDir();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'edu-compile-calliope-'));
  const tool = (name: string, args: string[]): Promise<ToolResult> =>
    runTool(bin ? path.join(bin, name) : name, args, {
      cwd: dir,
      env: {
        PATH: [bin, process.env.PATH].filter(Boolean).join(path.delimiter),
        LC_ALL: 'C',
        TMPDIR: dir,
      },
      timeoutMs: TOOL_TIMEOUT_MS,
    });
  const clean = (output: string): string =>
    output.replaceAll(`${dir}/`, '').replaceAll(`${sdk}/`, '').trim();

  try {
    // A fixed file name: the program's name must not become part of a path.
    await fs.writeFile(path.join(dir, 'program.cpp'), sourceCode, 'utf8');
    const libraries = LIBRARIES.map((name) => {
      const variant = target.bluetooth && BLUETOOTH_VARIANTS.has(name) ? '-b' : '';
      return path.join(sdk, `${name}${variant}.a`);
    });
    const steps: Array<[string, string[]]> = [
      [
        'arm-none-eabi-g++',
        [
          ...INCLUDE_DIRS.map((include) => `-I${path.join(sdk, include)}`),
          ...COMPILE_FLAGS,
          ...DEFINES.map((define) => `-D${define}`),
          '-c',
          'program.cpp',
          '-o',
          'program.o',
        ],
      ],
      [
        'arm-none-eabi-g++',
        [
          ...LINK_FLAGS,
          '-T',
          path.join(sdk, 'NRF51822_16K.ld'),
          '-Wl,--start-group',
          'program.o',
          ...libraries,
          '-lnosys',
          ...SYSTEM_LIBRARIES,
          // Twice, as g++ moves one `-lc` behind the group, where `-lnosys` can't complete it.
          ...SYSTEM_LIBRARIES,
          '-Wl,--end-group',
          '-o',
          'program.elf',
        ],
      ],
      ['arm-none-eabi-objcopy', ['-O', 'ihex', 'program.elf', 'program.hex']],
    ];
    for (const [name, args] of steps) {
      const { outcome, output } = await tool(name, args);
      if (outcome === 'ok') continue;
      if (outcome === 'not-installed') return failure('UNAVAILABLE', `${name} is not installed.`);
      if (outcome === 'timeout') return failure('TIMEOUT', clean(output));
      return failure(TOO_LARGE.test(output) ? 'TOO_LARGE' : 'FAILED', clean(output));
    }

    const files = [
      path.join(sdk, 'BLE_BOOTLOADER_RESERVED.hex'),
      path.join(sdk, 's110_nrf51822_8.0.0_softdevice.hex'),
      path.join(dir, 'program.hex'),
    ];
    const hex = mergeHexFiles(await Promise.all(files.map((file) => fs.readFile(file, 'ascii'))));
    return {
      success: true,
      compiledBase64: Buffer.from(hex, 'ascii').toString('base64'),
      binaryExtension: 'hex',
      compilerOutput: 'Compiled the program for the Calliope mini.',
    };
  } catch (error) {
    // The linker allows more flash than the bootloader at its end leaves.
    if (error instanceof HexOverlapError) return failure('TOO_LARGE', error.message);
    throw error;
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

function failure(error: CompileError, compilerOutput: string): CompileResult {
  return { success: false, binaryExtension: 'hex', error, compilerOutput };
}
