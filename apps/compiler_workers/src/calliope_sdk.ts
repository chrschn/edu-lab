/** The C++ libraries of the Calliope mini and the compiler for them. */
import { sdkDir, toolchainDir } from './toolchain.js';

/** The library set of a Calliope generation: the 2016 edition, or 1.3 and later. */
export type CalliopeSdk = 'sdk2016' | 'sdk2017';

export const CALLIOPE_SDKS: readonly CalliopeSdk[] = ['sdk2016', 'sdk2017'];

/** The folder of the unpacked libraries, or undefined when the pack isn't installed. */
export function calliopeSdkDir(sdk: CalliopeSdk): Promise<string | undefined> {
  return sdkDir('calliope', sdk);
}

/** The folder of `arm-none-eabi-g++`; undefined if it is looked up in the `PATH`. */
export function armToolchainDir(): Promise<string | undefined> {
  return toolchainDir('ARM_GCC_BIN_DIR', 'arm-none-eabi-g++');
}
