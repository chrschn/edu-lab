/** The packed C++ libraries in `resources/` and the compilers that build against them. */
import { execFile } from 'node:child_process';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as util from 'node:util';
import * as zlib from 'node:zlib';

/** A folder of `resources/` with library packs. */
export type SdkFolder = 'calliope' | 'avr';

const RESOURCE_DIR = fileURLToPath(new URL('../resources/', import.meta.url));
const CACHE_DIR = fileURLToPath(new URL('../.cache/', import.meta.url));

const zstdDecompress = util.promisify(zlib.zstdDecompress);
const unpacked = new Map<string, Promise<string | undefined>>();

/**
 * The folder of the unpacked libraries of `resources/<folder>/<name>.tar.zst`, or undefined when
 * the pack isn't installed. `EDU_LAB_SDK_DIR` overrides `resources/` and accepts unpacked folders.
 */
export function sdkDir(folder: SdkFolder, name: string): Promise<string | undefined> {
  const root = process.env.EDU_LAB_SDK_DIR;
  const key = `${root ?? ''}:${folder}/${name}`;
  let dir = unpacked.get(key);
  if (!dir) {
    dir = unpackSdk(folder, name, root).then((resolved) => {
      // Retry on the next compile when the pack wasn't installed yet.
      if (!resolved) unpacked.delete(key);
      return resolved;
    });
    // A failed attempt is retried on the next compile.
    dir.catch(() => unpacked.delete(key));
    unpacked.set(key, dir);
  }
  return dir;
}

async function unpackSdk(
  folder: SdkFolder,
  name: string,
  root: string | undefined,
): Promise<string | undefined> {
  if (root) {
    const direct = path.join(root, folder, name);
    if (await exists(direct)) return direct;
  }
  let archive: Buffer;
  try {
    archive = await fs.readFile(path.join(root ?? RESOURCE_DIR, folder, `${name}.tar.zst`));
  } catch (error) {
    if (isNotFound(error)) return undefined;
    throw error;
  }
  const hash = crypto.createHash('sha256').update(archive).digest('hex').slice(0, 16);
  const prefix = `${folder}-${name}`;
  const target = path.join(CACHE_DIR, `${prefix}-${hash}`);
  if (await exists(target)) return target;

  await fs.mkdir(CACHE_DIR, { recursive: true });
  const temp = await fs.mkdtemp(path.join(CACHE_DIR, `${prefix}-`));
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

function isNotFound(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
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

/**
 * The `bin` folder of the toolchain with the compiler `tool`: from the environment variable, else
 * one unpacked for development (see README.md); undefined if it is looked up in the `PATH`.
 */
export async function toolchainDir(envVar: string, tool: string): Promise<string | undefined> {
  const configured = process.env[envVar];
  if (configured) return configured;
  const local = path.join(CACHE_DIR, 'toolchain');
  for (const name of (await exists(local)) ? await fs.readdir(local) : []) {
    const bin = path.join(local, name, 'bin');
    if (await exists(path.join(bin, tool))) return bin;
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
