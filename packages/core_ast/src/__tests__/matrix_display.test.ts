import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { RobotId } from '@edulab/protocol';
import { C } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { BlocklyBlockState, NepoExpr, NepoProgram, NepoStmt } from '../index.js';
import {
  generateCppSource,
  generatePythonSource,
  generateStackMachineBytecode,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
  parseExprBlock,
  parseStatementChain,
  supportsNode,
} from '../index.js';

const meta = (blockId: string) => ({ blockId, blockType: 'test' });
const num = (value: number): NepoExpr => ({ kind: 'NumConst', meta: meta('n'), value });
const numBlock = (id: string, value: number): BlocklyBlockState => ({
  type: 'math_number',
  id,
  fields: { NUM: value },
});

const getBrightness: NepoExpr = { kind: 'DisplayGetBrightnessExpr', meta: meta('dimmed') };
const setBrightness: NepoStmt = {
  kind: 'DisplaySetBrightnessActionStmt',
  meta: meta('dim'),
  brightness: num(5),
};
const setPixel: NepoStmt = {
  kind: 'DisplaySetPixelActionStmt',
  meta: meta('set'),
  x: num(1),
  y: num(2),
  brightness: num(9),
};
const getPixel: NepoExpr = { kind: 'DisplayGetPixelExpr', meta: meta('get'), x: num(3), y: num(4) };
const showText = (text: NepoExpr): NepoStmt => ({
  kind: 'DisplayTextActionStmt',
  meta: meta('text'),
  mode: 'TEXT',
  text,
});

const program = (robot: RobotId, mainStatements: NepoStmt[]): NepoProgram => ({
  robot,
  startMeta: meta('start'),
  globalVariables: [],
  methods: [],
  mainStatements,
});

const python = (robot: RobotId, statements: NepoStmt[]) =>
  generatePythonSource(
    program(robot, statements),
    { robot, components: {} },
    getRequiredPlatformManifest(robot).codegen,
    { matrix: getRequiredPlatformManifest(robot).robotView?.matrix },
  );

describe('matrix display blocks', () => {
  it('are the legacy blocks, with x as the column and y as the row from 0', () => {
    const [dim, set] = parseStatementChain({
      type: 'mbedActions_display_setBrightness',
      id: 'b',
      inputs: { BRIGHTNESS: { block: numBlock('v', 3) } },
      next: {
        block: {
          type: 'mbedActions_display_setPixel',
          id: 's',
          inputs: {
            X: { block: numBlock('x', 1) },
            Y: { block: numBlock('y', 2) },
            BRIGHTNESS: { block: numBlock('v2', 4) },
          },
        },
      },
    });
    expect(dim).toMatchObject({ kind: 'DisplaySetBrightnessActionStmt', brightness: { value: 3 } });
    expect(set).toMatchObject({
      kind: 'DisplaySetPixelActionStmt',
      x: { value: 1 },
      y: { value: 2 },
      brightness: { value: 4 },
    });
    expect(
      parseExprBlock({
        type: 'mbedActions_display_getPixel',
        id: 'g',
        inputs: { X: { block: numBlock('x', 3) }, Y: { block: numBlock('y', 4) } },
      }),
    ).toMatchObject({ kind: 'DisplayGetPixelExpr', x: { value: 3 }, y: { value: 4 } });
  });

  it('are kept from legacy Calliope programs', () => {
    const number = (id: string, value: number) =>
      `<block type="math_number" id="${id}"><field name="NUM">${value}</field></block>`;
    const xml = `<export xmlns="http://de.fhg.iais.roberta.blockly"><program><block_set robottype="calliope" xmlversion="3.1"><instance x="0" y="0"><block type="robControls_start" id="start"></block><block type="mbedActions_display_setPixel" id="p"><value name="X">${number('x', 2)}</value><value name="Y">${number('y', 3)}</value><value name="BRIGHTNESS">${number('b', 7)}</value></block></instance></block_set></program></export>`;
    const { programWorkspace } = migrateLegacyXml(xml, 'calliope2017');
    expect(parseBlocklyWorkspaceToAst(programWorkspace).mainStatements).toMatchObject([
      {
        kind: 'DisplaySetPixelActionStmt',
        x: { value: 2 },
        y: { value: 3 },
        brightness: { value: 7 },
      },
    ]);
  });

  it('generate MicroPython for the micro:bit with its brightness levels from 0 to 9', () => {
    const code = python('microbit', [setPixel, showText(getPixel)]);
    expect(code).toContain(
      ['_setPixel(1, 2, 9)', 'display.scroll(str(_getPixel(3, 4)))'].join('\n'),
    );
    expect(code).toContain('display.set_pixel(x, y, int(min(max(brightness, 0), 9) + 0.5))');
    expect(code).toContain('return display.get_pixel(x, y) if 0 <= x < 5 and 0 <= y < 5 else 0');
  });

  it('generate helpers for the size of the matrix', () => {
    const code = generatePythonSource(
      program('microbit', [setPixel, showText(getPixel)]),
      { robot: 'microbit', components: {} },
      getRequiredPlatformManifest('microbit').codegen,
      { matrix: { rows: 8, columns: 16 } },
    );
    expect(code).toContain('return display.get_pixel(x, y) if 0 <= x < 16 and 0 <= y < 8 else 0');
  });

  it('generate Python for the SPIKE firmware, whose LEDs take percent', () => {
    const code = python('spike', [setPixel, showText(getPixel)]);
    expect(code).toContain(
      ['    set_pixel(1, 2, 9)', '    await show_text(str(get_pixel(3, 4)))'].join('\n'),
    );
    expect(code).toContain(
      'light_matrix.set_pixel(x, y, int(min(max(brightness, 0), 9) + 0.5) * 100 // 9)',
    );
    expect(code).toContain('int(light_matrix.get_pixel(x, y) * 9 / 100 + 0.5)');
  });

  it('generate Pybricks code that takes the row first', () => {
    const code = python('spikePybricks', [setPixel]);
    expect(code).toContain('    set_pixel(1, 2, 9)');
    expect(code).toContain(
      'hub.display.pixel(y, x, int(min(max(brightness, 0), 9) + 0.5) * 100 // 9)',
    );
    // Without reading pixels, the display is used directly.
    expect(code).not.toContain('Screen');
  });

  it('let Pybricks read pixels from a copy of what the display was told to show', () => {
    const heart: NepoExpr = {
      kind: 'ImageConst',
      meta: meta('i'),
      grid: Array.from({ length: 5 }, () => [9, 0, 9, 0, 9]),
    };
    const code = python('spikePybricks', [
      { kind: 'DisplayImageActionStmt', meta: meta('d'), mode: 'IMAGE', image: heart },
      setPixel,
      { kind: 'ClearDisplayActionStmt', meta: meta('c') },
      showText(getPixel),
    ]);
    expect(code).toContain('class Screen:');
    expect(code).toContain('screen = Screen(hub.display)');
    expect(code).toMatch(
      /screen\.icon\(Matrix\(\[.*\]\)\)\n {4}set_pixel\(1, 2, 9\)\n {4}screen\.off\(\)\n {4}display_text\(str\(get_pixel\(3, 4\)\)\)/,
    );
    expect(code).toContain('screen.pixel(y, x, ');
    expect(code).toContain('screen.text("".join(');
    expect(code).toContain('return screen.levels[y][x] if 0 <= x < 5 and 0 <= y < 5 else 0');
    expect(code).not.toContain('hub.display.icon(Matrix([[100');
  });

  it('generate C++ for the Calliope, pixels in greyscale mode', () => {
    const robot: RobotId = 'calliope2017';
    const code = generateCppSource(
      program(robot, [setBrightness, setPixel, showText(getPixel), showText(getBrightness)]),
      { robot, components: {} },
      getRequiredPlatformManifest(robot).codegen,
      { matrix: getRequiredPlatformManifest(robot).robotView?.matrix },
    );
    expect(code).toContain(
      '_uBit.display.scroll(ManagedString(round(_uBit.display.getBrightness() * 9 / 255.0)));',
    );
    expect(code).toContain('_uBit.display.setDisplayMode(DISPLAY_MODE_GREYSCALE);');
    expect(code).toContain(
      '    _uBit.display.setBrightness(_brightness(5));\n    _setPixel(1, 2, 9);',
    );
    expect(code).toContain('_getPixel(3, 4)');
    // Each helper once, `_brightness` before `_setPixel`, which calls it.
    expect(code.match(/inline int _brightness/g)).toHaveLength(1);
    expect(code.indexOf('inline int _brightness')).toBeLessThan(
      code.indexOf('inline void _setPixel'),
    );
  });

  it('dim the display only on the Calliope, and are read on all matrix robots', () => {
    const supports = (robot: RobotId, node: NepoExpr | NepoStmt) => {
      const manifest = getRequiredPlatformManifest(robot);
      return supportsNode(manifest.targetLanguage, node, manifest.codegen);
    };
    const nodes = [setBrightness, getBrightness, setPixel, getPixel];
    expect(nodes.map((n) => supports('calliope2017', n))).toEqual([true, true, true, true]);
    for (const robot of ['microbit', 'calliopev3', 'spike'] as const) {
      expect(nodes.map((n) => supports(robot, n))).toEqual([false, false, true, true]);
    }
    expect(nodes.map((n) => supports('spikePybricks', n))).toEqual([false, false, true, true]);
    for (const robot of ['ev3dev', 'uno', 'ev3lejosv1'] as const) {
      expect(nodes.some((n) => supports(robot, n))).toBe(false);
    }
    expect(getRequiredPlatformManifest('calliope2017').codegen.features).toContain(
      'display-brightness',
    );
  });

  it('compile to the legacy stack machine instructions', () => {
    const { ops } = generateStackMachineBytecode(
      program('calliope2017', [
        setBrightness,
        setPixel,
        showText(getPixel),
        showText(getBrightness),
      ]),
    );
    expect(ops.map((op) => op.opc)).toEqual(
      expect.arrayContaining([
        C.DISPLAY_SET_BRIGHTNESS_ACTION,
        C.DISPLAY_GET_BRIGHTNESS_ACTION,
        C.DISPLAY_SET_PIXEL_BRIGHTNESS_ACTION,
        C.DISPLAY_GET_PIXEL_BRIGHTNESS_ACTION,
      ]),
    );
  });
});
