import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { NepoProgram, NepoStmt } from '@edulab/core-ast';
import {
  generateCppSource,
  generateTargetSourceCode,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
} from '@edulab/core-ast';
import { avrTarget, getRequiredPlatformManifest } from '@edulab/platforms';
import type { RobotId } from '@edulab/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { compileAvrCpp } from '../avr_cpp.js';
import { LocalProcessCompilerRunner } from '../index.js';
import { parseHexSegments } from '../intel_hex.js';
import { createWorkerServer } from '../worker_server.js';
import { TEST_COMPILER } from './test_compiler.js';

const BLINK = `#include <MeMCore.h>
MeRGBLed _meRgbLed(7, 2);
void setup() {}
void loop() {
    _meRgbLed.setColor(0, 255, 0, 0);
    _meRgbLed.show();
    delay(500);
}
`;

const job = (robot: RobotId, sourceCode = BLINK) => ({
  robot,
  programName: 'NEPOprog',
  sourceCode,
});

const toolDirs: string[] = [];

/** A folder with a stand-in for `avr-g++` and minimal unpacked library folders. */
async function fakeToolchain(body: string): Promise<void> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'edu-fake-avr-gcc-'));
  toolDirs.push(dir);
  await fsp.writeFile(path.join(dir, 'avr-g++'), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  await fsp.mkdir(path.join(dir, 'sdk', 'avr', 'mbot', 'libraries'), { recursive: true });
  await fsp.mkdir(path.join(dir, 'sdk', 'avr', 'rob3rta', 'libraries'), { recursive: true });
  vi.stubEnv('AVR_GCC_BIN_DIR', dir);
  vi.stubEnv('EDU_LAB_SDK_DIR', path.join(dir, 'sdk'));
}

afterEach(async () => {
  vi.unstubAllEnvs();
  for (const dir of toolDirs.splice(0)) await fsp.rm(dir, { recursive: true });
});

describe('compiling C++ for AVR boards', () => {
  it('reports a missing compiler instead of pretending to compile', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'edu-fake-avr-sdk-'));
    toolDirs.push(dir);
    await fsp.mkdir(path.join(dir, 'avr', 'mbot', 'libraries'), { recursive: true });
    vi.stubEnv('EDU_LAB_SDK_DIR', dir);
    vi.stubEnv('AVR_GCC_BIN_DIR', '/nonexistent');
    const result = await new LocalProcessCompilerRunner({ compileCpp: true }).compile(job('mbot'));
    expect(result).toMatchObject({ success: false, error: 'UNAVAILABLE' });
    expect(result.compiledBase64).toBeUndefined();
  });

  it('reports missing libraries instead of crashing', async () => {
    vi.stubEnv('EDU_LAB_SDK_DIR', '/nonexistent');
    const result = await compileAvrCpp('mbot', BLINK);
    expect(result).toMatchObject({ success: false, error: 'UNAVAILABLE' });
    expect(result.compilerOutput).toContain('pack_avr_sdk.sh');
  });

  it('reports errors without the paths of the server', async () => {
    await fakeToolchain('echo "$PWD/program.cpp:2:3: error: x" >&2; exit 1');
    const result = await compileAvrCpp('mbot', BLINK);
    expect(result).toMatchObject({ success: false, error: 'FAILED' });
    expect(result.compilerOutput).toBe('program.cpp:2:3: error: x');
  });

  it('reports programs too large for the RAM, without the paths of the toolchain', async () => {
    const ld = '$(dirname "$0")/../lib/gcc/avr/7.3.0/../../../../avr/bin/ld';
    await fakeToolchain(
      `echo "${ld}: address 0x800933 of program.elf section \\\`.bss' is not within region \\\`data'" >&2; exit 1`,
    );
    const result = await compileAvrCpp('rob3rta', BLINK);
    expect(result).toMatchObject({ success: false, error: 'TOO_LARGE' });
    expect(result.compilerOutput).toBe(
      "ld: address 0x800933 of program.elf section `.bss' is not within region `data'",
    );
  });

  it('leaves the AVR robots without a library pack to the stand-in', async () => {
    expect(avrTarget('mega')).toBeUndefined();
    expect(await new LocalProcessCompilerRunner().compile(job('mega'))).toMatchObject({
      success: true,
    });
    expect(await compileAvrCpp('mega', BLINK)).toMatchObject({ error: 'UNAVAILABLE' });
  });

  it('refuses C++ programs by default unless explicitly opted in', async () => {
    const runner = new LocalProcessCompilerRunner();
    expect(await runner.compile(job('mbot'))).toMatchObject({ error: 'UNAVAILABLE' });
  });

  it('lets the worker compile only robots with a C++ compiler', async () => {
    const server = createWorkerServer(() => Promise.reject(new Error('not called')));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const url = `http://127.0.0.1:${typeof address === 'object' ? address?.port : ''}`;
    try {
      const response = await fetch(`${url}/compile`, {
        method: 'POST',
        body: JSON.stringify(job('mega')),
      });
      expect(response.status).toBe(400);
    } finally {
      server.close();
    }
  });

  it('rejects AVR HEX segments that exceed flashBytes even when .text and .data are small', async () => {
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'edu-fake-avr-hex-'));
    toolDirs.push(dir);
    await fsp.writeFile(path.join(dir, 'avr-g++'), '#!/bin/sh\n: > program.o\n', { mode: 0o755 });
    await fsp.writeFile(path.join(dir, 'avr-gcc'), '#!/bin/sh\n: > program.elf\n', { mode: 0o755 });
    // Segment at 0xFFF0 (65520), beyond ATmega328P's 32256-byte flash limit.
    await fsp.writeFile(
      path.join(dir, 'avr-objcopy'),
      '#!/bin/sh\nprintf ":01FFF000AA66\\n:00000001FF\\n" > program.hex\n',
      { mode: 0o755 },
    );
    await fsp.writeFile(
      path.join(dir, 'avr-size'),
      '#!/bin/sh\nprintf "section size addr\\n.text 10 0\\n.data 0 0\\n.bss 0 0\\n"\n',
      { mode: 0o755 },
    );
    await fsp.mkdir(path.join(dir, 'sdk', 'avr', 'mbot', 'libraries'), { recursive: true });
    vi.stubEnv('AVR_GCC_BIN_DIR', dir);
    vi.stubEnv('EDU_LAB_SDK_DIR', path.join(dir, 'sdk'));

    const result = await compileAvrCpp('mbot', BLINK);
    expect(result).toMatchObject({ success: false, error: 'TOO_LARGE' });
  });
});

const LEGACY_PROGRAMS = path.resolve(
  import.meta.dirname,
  '../../../../packages/core_ast/src/__tests__/fixtures/legacy_programs',
);

/** The legacy test programs of the AVR robots, as `[robot, file]`. */
const FIXTURES = (['mbot', 'uno', 'nano', 'rob3rta', 'bob3'] as const).flatMap((robot) => {
  const dir = path.join(LEGACY_PROGRAMS, robot === 'uno' || robot === 'nano' ? 'ardu' : robot);
  const files = fs.readdirSync(dir).filter((file) => file.endsWith('.xml'));
  return files.map((file) => [robot, path.join(dir, file)] as const);
});

const TIMEOUT_MS = 60_000;

/**
 * C++ of a program that feeds the IR sensor into a network with the given layer sizes, steps it,
 * and keeps the first output.
 */
function neuralNetworkSource(robot: 'rob3rta' | 'bob3', layers: number[]): string {
  const meta = { blockId: 'b', blockType: 'test' };
  const names = layers.map((size, l) => Array.from({ length: size }, (_, i) => `n${l}_${i}`));
  const inputs = names[0] ?? [];
  const outputs = names.at(-1) ?? [];
  const values = (l: number) => (names[l + 1] ?? []).map((_, i) => (i + l) / 10);
  const statements: NepoStmt[] = [
    ...inputs.map(
      (neuronName): NepoStmt => ({
        kind: 'NnSetInputNeuronStmt',
        meta,
        neuronName,
        value: { kind: 'SensorExpr', meta, sensorType: 'INFRARED', mode: 'REFLEXION', port: 'IR' },
      }),
    ),
    { kind: 'NnStepStmt', meta },
    {
      kind: 'AssignStmt',
      meta,
      varName: 'out',
      expr: { kind: 'NnGetOutputNeuronExpr', meta, neuronName: outputs[0] ?? '' },
    },
  ];
  const program: NepoProgram = {
    robot,
    startMeta: meta,
    globalVariables: [{ meta, name: 'out', varType: 'NUMBER' }],
    methods: [],
    mainStatements: statements,
    neuralNetwork: {
      inputs,
      hiddenNeurons: names.slice(1, -1),
      outputs,
      weights: names.slice(0, -1).map((layer, l) => layer.map(() => values(l))),
      biases: names.slice(0, -1).map((_, l) => values(l)),
      activation: 'tanh',
      learningRate: 0.03,
    },
  };
  return generateCppSource(
    program,
    { robot, components: {} },
    getRequiredPlatformManifest(robot).codegen,
  );
}

describe.skipIf(!TEST_COMPILER)('with the AVR toolchain', () => {
  it.concurrent.each(FIXTURES)(
    'compiles the legacy program of the %s %s',
    async (robot, file) => {
      const manifest = getRequiredPlatformManifest(robot);
      const xml = fs.readFileSync(file, 'utf8');
      const { programWorkspace, configuration } = migrateLegacyXml(xml, robot);
      const program = parseBlocklyWorkspaceToAst(programWorkspace, robot);
      const source = generateTargetSourceCode(program, { ...configuration, robot }, manifest);
      const result = await compileAvrCpp(robot, source);
      expect(result.success, result.compilerOutput).toBe(true);
      const hex = Buffer.from(result.compiledBase64 ?? '', 'base64').toString('ascii');
      const end = Math.max(...parseHexSegments(hex).map((s) => s.address + s.data.length));
      expect(end).toBeLessThanOrEqual(avrTarget(robot)?.flashBytes ?? 0);
    },
    TIMEOUT_MS,
  );

  it.each([
    ['rob3rta', ':02000002BE330B'],
    ['bob3', ':02000002B0B399'],
  ] as const)(
    "marks %s programs for the vendor's upload tool",
    async (robot, marker) => {
      const result = await compileAvrCpp(robot, 'void setup() {}\nvoid loop() {}\n');
      expect(result.success, result.compilerOutput).toBe(true);
      const hex = Buffer.from(result.compiledBase64 ?? '', 'base64').toString('ascii');
      expect(hex.startsWith(`${marker}\r\n:020000020000FC\r\n:`)).toBe(true);
      expect(parseHexSegments(hex)[0]?.address).toBe(0);
    },
    TIMEOUT_MS,
  );

  it(
    'reports errors with their line',
    async () => {
      const result = await compileAvrCpp('mbot', 'void setup() {\n  foo();\n}\nvoid loop() {}\n');
      expect(result).toMatchObject({ success: false, error: 'FAILED' });
      expect(result.compilerOutput).toMatch(/program\.cpp:2:3: error: 'foo'/);
      expect(result.compilerOutput).not.toContain(os.tmpdir());
    },
    TIMEOUT_MS,
  );

  it(
    'reports programs that exceed the RAM or the flash below the bootloader',
    async () => {
      const program = (global: string, use: string) =>
        BLINK.replace('void setup() {}', `${global}\nvoid setup() { ${use} }`);
      const ram = program('volatile char big[2100];', 'big[0] = 1;');
      const ramResult = await compileAvrCpp('mbot', ram);
      expect(ramResult.error).toBe('TOO_LARGE');
      expect(ramResult.compilerOutput).toMatch(
        /bytes of RAM, and 256 bytes for its stack, of 2048/,
      );
      // Fits, but leaves the stack too little room.
      const stackResult = await compileAvrCpp(
        'mbot',
        program('volatile char big[1900];', 'big[0] = 1;'),
      );
      expect(stackResult.error).toBe('TOO_LARGE');
      // Fits into the linker's 32 KB, but not below the bootloader.
      const flash = program(
        'extern const char big[] PROGMEM;\nconst char big[30300] PROGMEM = {1};\nvolatile int i;',
        'i = pgm_read_byte(&big[i]);',
      );
      const flashResult = await compileAvrCpp('mbot', flash);
      expect(flashResult.error).toBe('TOO_LARGE');
      expect(flashResult.compilerOutput).toMatch(/bytes of flash, of 32256 bytes/);
    },
    TIMEOUT_MS,
  );

  it.each([
    ['rob3rta', [9, 9, 9, 9, 9], [9, 9, 9, 9, 9, 9]],
    ['bob3', [3, 4, 2], [4, 6, 6, 2]],
  ] as const)(
    'compiles neural networks up to the size the %s fits, and reports larger ones',
    async (robot, fits, tooLarge) => {
      const result = await compileAvrCpp(robot, neuralNetworkSource(robot, [...fits]));
      expect(result.success, result.compilerOutput).toBe(true);
      const larger = await compileAvrCpp(robot, neuralNetworkSource(robot, [...tooLarge]));
      expect(larger.error, larger.compilerOutput).toBe('TOO_LARGE');
      expect(larger.compilerOutput).not.toMatch(/\/(bin|lib)\//);
    },
    TIMEOUT_MS,
  );
});
