import * as fs from 'node:fs';
import * as path from 'node:path';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { ConfigurationModel } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { NepoExpr, NepoProgram, NepoStmt } from '../index.js';
import {
  generateTargetSourceCode,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
  validateProgramAgainstConfiguration,
} from '../index.js';

const manifest = getRequiredPlatformManifest('mbot');
const preset = manifest.presetConfigurations[0].configuration;

const meta = (blockId: string) => ({ blockId, blockType: 'test' });
const num = (value: number): NepoExpr => ({ kind: 'NumConst', meta: meta('n'), value });
const ref = (name: string): NepoExpr => ({ kind: 'VarRef', meta: meta(name), name });
const text = (value: string): NepoExpr => ({ kind: 'StringConst', meta: meta('s'), value });
const sensor = (sensorType: string, mode: string, port: string, slot?: string): NepoExpr => ({
  kind: 'SensorExpr',
  meta: meta('sensor'),
  sensorType,
  mode,
  port,
  ...(slot ? { slot } : {}),
});
const show = (value: NepoExpr): NepoStmt => ({
  kind: 'DisplayTextActionStmt',
  meta: meta('show'),
  mode: 'TEXT',
  text: value,
});
const image = (pixels: ReadonlyArray<readonly [number, number]>): NepoExpr => {
  const grid = Array.from({ length: 8 }, () => new Array<number>(16).fill(0));
  for (const [x, y] of pixels) grid[y][x] = 9;
  return { kind: 'ImageConst', meta: meta('image'), grid };
};
const showImage = (value: NepoExpr): NepoStmt => ({
  kind: 'DisplayImageActionStmt',
  meta: meta('image'),
  mode: 'IMAGE',
  image: value,
});

/** The mBot's C++ code of the statements, in the preset configuration. */
function cpp(mainStatements: NepoStmt[], extra: Partial<NepoProgram> = {}): string {
  const program: NepoProgram = {
    robot: 'mbot',
    startMeta: meta('start'),
    globalVariables: [],
    methods: [],
    mainStatements,
    ...extra,
  };
  return generateTargetSourceCode(program, preset, manifest);
}

describe('mBot C++ generator', () => {
  it('includes the Makeblock libraries and creates only the parts the program uses', () => {
    const code = cpp([]);
    expect(code).toContain('#include <MeMCore.h>\n#include <NEPODefs.h>');
    expect(code).not.toMatch(/^Me\w+ /m);
  });

  it('drives with the configured left and right motors', () => {
    const code = cpp([
      {
        kind: 'DriveActionStmt',
        meta: meta('drive'),
        direction: 'BACKWARD',
        speed: num(50),
        distance: num(20),
      },
      { kind: 'StopDriveStmt', meta: meta('stop') },
    ]);
    expect(code).toContain('MeDCMotor _meDCmotor1(M1);\nMeDCMotor _meDCmotor2(M2);');
    expect(code).toContain('    _meDCmotor1.run(-_motorPower(left));');
    expect(code).toContain(
      '    _move(50, -1, -1, 20);\n    _meDCmotor1.stop(); _meDCmotor2.stop();',
    );
  });

  it('runs single motors, the left one backwards', () => {
    const code = cpp([
      {
        kind: 'MotorOnActionStmt',
        meta: meta('on'),
        port: 'M1',
        speed: num(30),
        durationMode: 'MILLISECONDS',
        durationValue: num(500),
      },
      { kind: 'MotorOnActionStmt', meta: meta('on'), port: 'M2', speed: num(30) },
      { kind: 'MotorStopActionStmt', meta: meta('stop'), port: 'M2' },
    ]);
    expect(code).toContain('MeDCMotor _meDCmotor1(M1);\nMeDCMotor _meDCmotor2(M2);');
    expect(code).toContain(
      [
        '    _runMotor(_meDCmotor1, -(30), 500);',
        '    _meDCmotor2.run(_motorPower(30));',
        '    _meDCmotor2.stop();',
      ].join('\n'),
    );
  });

  it('runs the motors from the least power that turns them up to full power', () => {
    const code = cpp([{ kind: 'MotorOnActionStmt', meta: meta('on'), port: 'M2', speed: num(30) }]);
    expect(code).toContain('int power = (int)round(70 + 185 * fmin(fabs(percent), 100) / 100);');
    expect(code).not.toContain('_drive(');
  });

  it('reads the sensors on their ports', () => {
    const code = cpp([
      show(sensor('ULTRASONIC', 'DISTANCE', '3')),
      show(sensor('LIGHT', 'LIGHT', 'INTERNAL')),
      show(sensor('INFRARED', 'LINE', '2', '1')),
      show(sensor('INFRARED', 'LINE', '2', '2')),
      show(sensor('KEYS', 'PRESSED', 'BUTTON')),
      show(sensor('TIMER', 'VALUE', '1')),
    ]);
    expect(code).toContain('MeUltrasonicSensor _meUltraSensor3(PORT_3);');
    expect(code).toContain('MeLightSensor _meLight6(PORT_6);');
    expect(code).toContain('MeLineFollower __meLineFollower2(PORT_2);');
    expect(code).toContain('unsigned long __time_1 = millis();');
    for (const read of [
      '_meUltraSensor3.distanceCm()',
      '_meLight6.read() * ANALOG2PERCENT',
      '!__meLineFollower2.readSensor1()',
      '!__meLineFollower2.readSensor2()',
      '(analogRead(A7) < 512)',
      '(int) (millis() - __time_1)',
    ]) {
      expect(code).toContain(`drawStrLEDMatrix(&__meLEDMatrix_1, String(${read}), 100);`);
    }
  });

  it('lights the left and the right RGB LED in any colour', () => {
    const code = cpp([
      {
        kind: 'LedOnActionStmt',
        meta: meta('on'),
        port: 'RGB_L',
        color: { kind: 'ColorConst', meta: meta('c'), hexValue: '#CC0033' },
      },
      { kind: 'LedOnActionStmt', meta: meta('on'), port: 'RGB_R', color: ref('colour') },
      {
        kind: 'LedOnActionStmt',
        meta: meta('on'),
        port: 'RGB_R',
        color: { kind: 'RgbColorExpr', meta: meta('c'), r: num(1), g: num(2), b: num(3) },
      },
      {
        kind: 'LedOnActionStmt',
        meta: meta('on'),
        port: 'RGB_L',
        color: {
          kind: 'TernaryExpr',
          meta: meta('t'),
          condition: ref('on'),
          thenExpr: ref('colour'),
          elseExpr: ref('colour'),
        },
      },
      { kind: 'LedOffActionStmt', meta: meta('off'), port: 'RGB_L' },
    ]);
    expect(code).toContain('MeRGBLed _meRgbLed(7, 2);\nint _v_colour_temp;');
    expect(code).toContain(
      [
        '    _meRgbLed.setColor(2, 0xcc, 0x00, 0x33);',
        '    _meRgbLed.show();',
        '    _meRgbLed.setColor(1, RCHANNEL(___colour), GCHANNEL(___colour), BCHANNEL(___colour));',
        '    _meRgbLed.show();',
        '    _meRgbLed.setColor(1, 1, 2, 3);',
        '    _meRgbLed.show();',
        '    _v_colour_temp = (___on ? ___colour : ___colour);',
        '    _meRgbLed.setColor(2, RCHANNEL(_v_colour_temp), GCHANNEL(_v_colour_temp), BCHANNEL(_v_colour_temp));',
        '    _meRgbLed.show();',
        '    _meRgbLed.setColor(2, 0, 0, 0);',
        '    _meRgbLed.show();',
      ].join('\n'),
    );
  });

  it('shows images as bitmaps of a byte per column, with the top row in bit 7', () => {
    const code = cpp([
      showImage(image([[3, 5]])),
      showImage(image([[3, 5]])),
      showImage(image([])),
    ]);
    const bytes = (column: number, bits: string) =>
      Array.from({ length: 16 }, (_, x) => (x === column ? bits : '0x0')).join(', ');
    expect(code).toContain(`std::vector<uint8_t> __ledMatrix0 = {${bytes(3, '0x4')}};`);
    expect(code).toContain(`std::vector<uint8_t> __ledMatrix1 = {${bytes(-1, '')}};`);
    expect(code).not.toContain('__ledMatrix2');
    expect(code).toContain(
      [
        '    __meLEDMatrix_1.drawBitmap(0, 0, 16, &__ledMatrix0[0]);',
        '    __meLEDMatrix_1.drawBitmap(0, 0, 16, &__ledMatrix0[0]);',
        '    __meLEDMatrix_1.drawBitmap(0, 0, 16, &__ledMatrix1[0]);',
      ].join('\n'),
    );
  });

  it('scrolls texts and numbers over the LED matrix', () => {
    const code = cpp([show(text('Hi')), show(num(3))]);
    expect(code).toContain('MeLEDMatrix __meLEDMatrix_1(1);');
    expect(code).toContain('drawStrLEDMatrix(&__meLEDMatrix_1, String("Hi"), 100);');
    expect(code).toContain('drawStrLEDMatrix(&__meLEDMatrix_1, String(3), 100);');
  });

  it('shifts and inverts images', () => {
    const shift = (direction: 'UP' | 'LEFT'): NepoExpr => ({
      kind: 'ImageShiftExpr',
      meta: meta('shift'),
      direction,
      image: ref('image'),
      count: num(2),
    });
    const code = cpp([
      showImage(shift('UP')),
      showImage(shift('LEFT')),
      showImage({ kind: 'ImageInvertExpr', meta: meta('invert'), image: ref('image') }),
    ]);
    expect(code).toContain('inline std::vector<uint8_t> _shiftImage(');
    expect(code).toContain('&_shiftImage(___image, 0, 2)[0]');
    expect(code).toContain('&_shiftImage(___image, -(2), 0)[0]');
    expect(code).toContain('&invertLEDMatrixVec(___image)[0]');
  });

  it('dims the LED matrix and reads back the brightness of the blocks', () => {
    const code = cpp([
      { kind: 'DisplaySetBrightnessActionStmt', meta: meta('dim'), brightness: num(4) },
      show({ kind: 'DisplayGetBrightnessExpr', meta: meta('get') }),
    ]);
    expect(code).toContain('int _matrixBrightness = 9;');
    expect(code).toContain('matrix.setBrightness((uint8_t)round(_matrixBrightness * 8 / 9.0));');
    expect(code).toContain('    Serial.begin(9600);\n    _setBrightness(__meLEDMatrix_1, 9);');
    expect(code).toContain('    _setBrightness(__meLEDMatrix_1, 4);');
    expect(code).toContain('String(_matrixBrightness)');
  });

  it('remembers what the LED matrix shows for the pixel blocks', () => {
    const code = cpp([
      showImage(image([[0, 0]])),
      {
        kind: 'DisplaySetPixelActionStmt',
        meta: meta('pixel'),
        x: num(15),
        y: num(7),
        brightness: num(9),
      },
      show({ kind: 'DisplayGetPixelExpr', meta: meta('get'), x: num(0), y: num(0) }),
      { kind: 'ClearDisplayActionStmt', meta: meta('clear') },
    ]);
    expect(code).toContain('std::vector<uint8_t> _matrixScreen(16, 0);');
    expect(code.indexOf('_matrixScreen(16, 0)')).toBeLessThan(
      code.indexOf('inline void _showImage'),
    );
    expect(code).toContain('if (x >= 0 && x < 16 && y >= 0 && y < 8) {');
    expect(code).toContain(
      [
        '    _showImage(__meLEDMatrix_1, __ledMatrix0);',
        '    _setPixel(__meLEDMatrix_1, 15, 7, 9);',
        '    drawStrLEDMatrix(&__meLEDMatrix_1, String(_getPixel(0, 0)), 100);',
        '    _clearImage(__meLEDMatrix_1);',
      ].join('\n'),
    );
  });

  it('drives the LED matrix on the port that a display block names', () => {
    const config: ConfigurationModel = {
      ...preset,
      components: {
        ...preset.components,
        '4': {
          id: 'matrix4',
          name: '4',
          componentType: 'LEDMATRIX',
          isBuiltin: false,
          connections: { PORT: '4' },
          properties: {},
        },
      },
    };
    const program: NepoProgram = {
      robot: 'mbot',
      startMeta: meta('start'),
      globalVariables: [],
      methods: [],
      mainStatements: [
        {
          kind: 'DisplayTextActionStmt',
          meta: meta('show'),
          mode: 'TEXT',
          text: text('Hi'),
          port: '4',
        },
        {
          kind: 'DisplayImageActionStmt',
          meta: meta('image'),
          mode: 'IMAGE',
          image: image([[0, 0]]),
          port: '1',
        },
        { kind: 'ClearDisplayActionStmt', meta: meta('clear'), port: '4' },
        {
          kind: 'DisplaySetBrightnessActionStmt',
          meta: meta('dim'),
          brightness: num(4),
          port: '4',
        },
      ],
    };
    const code = generateTargetSourceCode(program, config, manifest);
    expect(code).toContain('MeLEDMatrix __meLEDMatrix_1(1);');
    expect(code).toContain('MeLEDMatrix __meLEDMatrix_4(4);');
    expect(code).toContain(
      [
        '    drawStrLEDMatrix(&__meLEDMatrix_4, String("Hi"), 100);',
        '    __meLEDMatrix_1.drawBitmap(0, 0, 16, &__ledMatrix0[0]);',
        '    __meLEDMatrix_4.clearScreen();',
        '    _setBrightness(__meLEDMatrix_4, 4);',
      ].join('\n'),
    );
    expect(validateProgramAgainstConfiguration(program, config, manifest).diagnostics).toEqual([]);
  });

  it('reports a display block whose LED matrix port has no matrix', () => {
    const program: NepoProgram = {
      robot: 'mbot',
      startMeta: meta('start'),
      globalVariables: [],
      methods: [],
      mainStatements: [{ kind: 'ClearDisplayActionStmt', meta: meta('clear'), port: '2' }],
    };
    const { diagnostics } = validateProgramAgainstConfiguration(program, preset, manifest);
    expect(diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'MISSING_CONFIG_COMPONENT',
        messageParams: { componentType: 'LEDMATRIX', port: '2' },
        blockId: 'clear',
      }),
    );
  });

  it('sends and receives texts by infrared', () => {
    const program: NepoStmt[] = [
      { kind: 'IrSendStmt', dataType: 'STRING', meta: meta('send'), message: text('Hi') },
      show({ kind: 'IrReceiveExpr', meta: meta('receive'), dataType: 'STRING' }),
    ];
    const code = cpp(program);
    expect(code).toContain('MeIR _meIr;');
    expect(code).toContain('    _meIr.sendString(String("Hi"));');
    expect(code).toContain('drawStrLEDMatrix(&__meLEDMatrix_1, _meIr.getString(), 100);');
    const { diagnostics } = validateProgramAgainstConfiguration(
      {
        robot: 'mbot',
        startMeta: meta('start'),
        globalVariables: [],
        methods: [],
        mainStatements: program,
      },
      preset,
      manifest,
    );
    expect(diagnostics.filter((d) => d.code === 'UNSUPPORTED_ON_ROBOT')).toEqual([]);
  });
});

const LEGACY_PROGRAMS = path.resolve(import.meta.dirname, 'fixtures/legacy_programs/mbot');

/**
 * Lines of the legacy lab's C++ code of its mBot test programs, which the lab's code has too. The
 * motor blocks differ: they map the speed onto the power that turns the motors, without MeDrive.
 */
const LEGACY_LINES: Readonly<Record<string, readonly string[]>> = {
  'actions.xml': [
    'MeDCMotor _meDCmotor1(M1);',
    'MeDCMotor _meDCmotor2(M2);',
    'MeLEDMatrix __meLEDMatrix_1(1);',
    'MeBuzzer _meBuzzer;',
    'MeRGBLed _meRgbLed(7, 2);',
    '_move(___numVar, 1, 1, ___numVar);',
    '_move(___numVar, -1, -1, ___numVar);',
    '_move(___numVar, 1, -1, ___numVar);',
    '_drive(-(___numVar), -(___numVar), ___numVar);',
    '_meDCmotor1.stop(); _meDCmotor2.stop();',
    '_meDCmotor1.run(_motorPower(-(___numVar)));',
    '_meDCmotor2.run(_motorPower(___numVar));',
    'drawStrLEDMatrix(&__meLEDMatrix_1, String(___numVar), 100);',
    'drawStrLEDMatrix(&__meLEDMatrix_1, ___stringVar, 100);',
    '__meLEDMatrix_1.drawBitmap(0, 0, 16, &___imageVar[0]);',
    'drawAnimationLEDMatrix(&__meLEDMatrix_1, ___imageList, 200);',
    '__meLEDMatrix_1.clearScreen();',
    '_meBuzzer.tone(8, 261.626, 2000);',
    '_meRgbLed.setColor(2, RCHANNEL(___colourVar), GCHANNEL(___colourVar), BCHANNEL(___colourVar));',
    '_meRgbLed.setColor(1, 0, 0, 0);',
  ],
  'sensors.xml': [
    'MeUltrasonicSensor _meUltraSensor3(PORT_3);',
    'MeLineFollower __meLineFollower2(PORT_2);',
    'MeLightSensor _meLight6(PORT_6);',
    'MeLightSensor _meLight4(PORT_4);',
    'drawStrLEDMatrix(&__meLEDMatrix_1, String(_meUltraSensor3.distanceCm()), 100);',
    'drawStrLEDMatrix(&__meLEDMatrix_1, String(!__meLineFollower2.readSensor2()), 100);',
    'drawStrLEDMatrix(&__meLEDMatrix_1, String(_meLight6.read() * ANALOG2PERCENT), 100);',
    'drawStrLEDMatrix(&__meLEDMatrix_1, String((int) (millis() - __time_1)), 100);',
  ],
  'text_images_colours_messages_functions.xml': [
    'MeIR _meIr;',
    'std::vector<uint8_t> ___imageVar;',
    'std::list<std::vector<uint8_t>> ___imageList;',
    '___imageVar = invertLEDMatrixVec(___imageVar);',
    '_meIr.sendString(___stringVar);',
    '_meRgbLed.setColor(2, 0x00, 0xcc, 0xcc);',
    '__meLEDMatrix_1.drawBitmap(0, 0, 16, &____function_return_imageVar()[0]);',
  ],
};

describe('the mBot C++ code of legacy programs', () => {
  const files = fs.readdirSync(LEGACY_PROGRAMS).filter((file) => file.endsWith('.xml'));
  it.each(files)('translates every block of %s as the legacy lab', (file) => {
    const migrated = migrateLegacyXml(
      fs.readFileSync(path.join(LEGACY_PROGRAMS, file), 'utf8'),
      'mbot',
    );
    const configuration = { ...migrated.configuration, robot: manifest.id };
    const program = parseBlocklyWorkspaceToAst(migrated.programWorkspace);
    const { diagnostics } = validateProgramAgainstConfiguration(program, configuration, manifest);
    expect(diagnostics.filter((d) => d.code === 'UNSUPPORTED_ON_ROBOT')).toEqual([]);
    const code = generateTargetSourceCode(program, configuration, manifest);
    for (const line of LEGACY_LINES[file] ?? []) expect(code).toContain(line);
  });
});
