import * as fs from 'node:fs';
import * as nodeModule from 'node:module';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { compileMpy, toBase64 } from '../hardware/mpy_compiler.js';

const WASM_PATH = nodeModule
  .createRequire(import.meta.url)
  .resolve('@pybricks/mpy-cross-v6/build/mpy-cross-v6.wasm');

beforeAll(() => {
  // The compiler fetches its WebAssembly file, as in the browser; here it comes from disk.
  vi.stubGlobal('fetch', () =>
    Promise.resolve(
      new Response(fs.readFileSync(WASM_PATH), { headers: { 'Content-Type': 'application/wasm' } }),
    ),
  );
});

describe('compileMpy', () => {
  it('compiles a program to .mpy bytecode of ABI version 6', async () => {
    const { mpy, errors } = await compileMpy(
      'from pybricks.tools import wait\nwait(10)\n',
      WASM_PATH,
    );
    expect(errors).toEqual([]);
    // Every .mpy file starts with `M` and the ABI version.
    expect(mpy?.slice(0, 2)).toEqual(new Uint8Array([0x4d, 6]));
  });

  it('reports syntax errors with their line', async () => {
    const { mpy, errors } = await compileMpy('x = 1\n1 = x\ny = 2\n', WASM_PATH);
    expect(mpy).toBeUndefined();
    expect(errors.join('\n')).toMatch(/line 2/);
    expect(errors.join('\n')).toMatch(/SyntaxError/);
  });

  it('encodes bytes as base64', () => {
    expect(toBase64(new Uint8Array([0x4d, 6, 0xff]))).toBe('TQb/');
  });
});
