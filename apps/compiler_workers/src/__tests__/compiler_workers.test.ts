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
