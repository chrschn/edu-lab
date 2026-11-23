/** The C++ libraries of the Calliope mini and the compiler for them. */
import { execFile } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as util from 'node:util';
import * as zlib from 'node:zlib';

/** The library set of a Calliope generation: the 2016 edition, or 1.3 and later. */
export type CalliopeSdk = 'sdk2016' | 'sdk2017';

export const CALLIOPE_SDKS: readonly CalliopeSdk[] = ['sdk2016', 'sdk2017'];

const RESOURCE_DIR = fileURLToPath(new URL('../resources/calliope/', import.meta.url));
const CACHE_DIR = fileURLToPath(new URL('../.cache/', import.meta.url));

const zstdDecompress = util.promisify(zlib.zstdDecompress);
const unpacked = new Map<CalliopeSdk, Promise<string>>();

/** The folder of the unpacked libraries. */
export function calliopeSdkDir(sdk: CalliopeSdk): Promise<string> {
  let dir = unpacked.get(sdk);
  if (!dir) {
    dir = unpackSdk(sdk);
    // A failed attempt is retried on the next compile.
    dir.catch(() => unpacked.delete(sdk));
    unpacked.set(sdk, dir);
  }
  return dir;
}

async function unpackSdk(sdk: CalliopeSdk): Promise<string> {
  const archive = await fs.readFile(path.join(RESOURCE_DIR, `${sdk}.tar.zst`));
  const hash = crypto.createHash('sha256').update(archive).digest('hex').slice(0, 16);
  const target = path.join(CACHE_DIR, `${sdk}-${hash}`);
  if (await exists(target)) return target;

  await fs.mkdir(CACHE_DIR, { recursive: true });
  const temp = await fs.mkdtemp(path.join(CACHE_DIR, `${sdk}-`));
  try {
    await extractTar(await zstdDecompress(archive), temp);
    // Renamed as a whole, so that no one sees a half unpacked folder.
    await fs.rename(temp, target);
  } catch (error) {
    await fs.rm(temp, { recursive: true, force: true });
    // Another process was faster.
    if (!(await exists(target))) throw error;
  }
  return target;
}

function extractTar(tar: Buffer, dir: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = execFile('tar', ['-xf', '-', '-C', dir], (error) =>
      error ? reject(new Error(error.message)) : resolve(),
    );
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(tar);
  });
}

/** The folder of `arm-none-eabi-g++`; undefined if it is looked up in the `PATH`. */
export async function armToolchainDir(): Promise<string | undefined> {
  if (process.env.ARM_GCC_BIN_DIR) return process.env.ARM_GCC_BIN_DIR;
  // A toolchain unpacked for development, see README.md.
  const local = path.join(CACHE_DIR, 'toolchain');
  for (const name of (await exists(local)) ? await fs.readdir(local) : []) {
    const bin = path.join(local, name, 'bin');
    if (await exists(path.join(bin, 'arm-none-eabi-g++'))) return bin;
  }
  return undefined;
}

async function exists(file: string): Promise<boolean> {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}
