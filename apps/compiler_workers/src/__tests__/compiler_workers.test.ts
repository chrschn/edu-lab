import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import { describe, expect, it } from 'vitest';
import { LocalProcessCompilerRunner } from '../index.js';

describe('@edulab/compiler-workers', () => {
  it('compiles MicroPython Intel HEX merge images for calliopev3 and packages C++ for festobionicv2', async () => {
    const runner = new LocalProcessCompilerRunner();
    const calliopeV3 = getRequiredPlatformManifest('calliopev3');
    const resHex = await runner.compile({
      manifest: calliopeV3,
      programName: 'NEPOprog',
      sourceCode: 'from calliopemini import *\ndisplay.scroll("Hi")\n',
    });
    expect(resHex.success).toBe(true);
    expect(resHex.binaryExtension).toBe('hex');
    const decodedHex = Buffer.from(resHex.compiledBase64!, 'base64').toString('utf8');
    expect(decodedHex).toContain(':020000040003F7');
    expect(decodedHex).toContain(':00000001FF');

    const festoV2 = getRequiredPlatformManifest('festobionicv2');
    const resFesto = await runner.compile({
      manifest: festoV2,
      programName: 'BionicsV2',
      sourceCode: 'void setup() { pinMode(33, OUTPUT); digitalWrite(33, HIGH); } void loop() {}',
    });
    expect(resFesto.success).toBe(true);
    expect(resFesto.binaryExtension).toBe('bin');
  });
});

/** A stand-in for `mpy-cross-v6`: a shell script with the given body. */
async function fakeCompiler(body: string): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'edu-fake-mpy-'));
  const file = path.join(dir, 'mpy-cross-v6');
  await fs.writeFile(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  return file;
}

describe('compiling Pybricks programs', () => {
  const job = {
    manifest: getRequiredPlatformManifest('spikePybricks'),
    programName: 'NEPOprog',
    sourceCode: 'print(1)\n',
  };

  it('returns the .mpy file that mpy-cross writes, as the main module', async () => {
    // Arguments: -s __main__.py -o <out> <source>
    const compiler = await fakeCompiler('[ "$2" = __main__.py ] && printf \'M\\006\' > "$4"');
    const result = await new LocalProcessCompilerRunner(compiler).compile(job);
    expect(result).toMatchObject({ success: true, binaryExtension: 'mpy' });
    expect(Buffer.from(result.compiledBase64 ?? '', 'base64')).toEqual(Buffer.from([0x4d, 6]));
  });

  it("fails with the compiler's errors, or if it isn't installed", async () => {
    const compiler = await fakeCompiler('echo "SyntaxError: invalid syntax" >&2; exit 1');
    expect(await new LocalProcessCompilerRunner(compiler).compile(job)).toEqual({
      success: false,
      binaryExtension: 'mpy',
      compilerOutput: 'SyntaxError: invalid syntax',
    });
    const missing = await new LocalProcessCompilerRunner('/nonexistent/mpy-cross-v6').compile(job);
    expect(missing).toMatchObject({
      success: false,
      compilerOutput: 'The compiler is not installed.',
    });
  });
});
