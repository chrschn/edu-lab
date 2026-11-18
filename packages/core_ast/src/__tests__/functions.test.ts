import type { RobotPluginManifest, TargetLanguage } from '@edulab/protocol';
import { C } from '@edulab/protocol';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import { describe, expect, it } from 'vitest';
import type { BlocklyWorkspaceState, NepoProgram } from '../index.js';
import {
  generateCppSource,
  generateJavaSource,
  generatePythonSource,
  generateStackMachineBytecode,
  parseBlocklyWorkspaceToAst,
  validateProgramAgainstConfiguration,
} from '../index.js';

const num = (id: string, value: number) => ({ type: 'math_number', id, fields: { NUM: value } });
const get = (id: string, name: string) => ({ type: 'variables_get', id, fields: { VAR: name } });

/** `item := twice(21)`, with `twice(x)` returning `x * 2` early if `x > 0`, else `0`. */
function functionProgram(robot: string): BlocklyWorkspaceState {
  return {
    edulabMeta: { robot },
    blocks: {
      languageVersion: 0,
      blocks: [
        {
          type: 'robControls_start',
          id: 'start',
          inputs: {
            ST: {
              block: {
                type: 'robGlobalVariables_declare',
                id: 'g',
                fields: { VAR: 'item', TYPE: 'Number' },
                inputs: { VALUE: { block: num('g0', 0) } },
              },
            },
          },
          next: {
            block: {
              type: 'variables_set',
              id: 'set',
              fields: { VAR: 'item' },
              inputs: {
                VALUE: {
                  block: {
                    type: 'robProcedures_callreturn',
                    id: 'call',
                    extraState: {
                      name: 'twice',
                      args: [{ name: 'x', type: 'Number' }],
                      output_type: 'Number',
                    },
                    inputs: { ARG0: { block: num('arg', 21) } },
                  },
                },
              },
            },
          },
        },
        {
          type: 'robProcedures_defreturn',
          id: 'def',
          fields: { NAME: 'twice', TYPE: 'Number' },
          inputs: {
            ST: {
              block: {
                type: 'robLocalVariables_declare',
                id: 'p',
                fields: { VAR: 'x', TYPE: 'Number' },
              },
            },
            STACK: {
              block: {
                type: 'robProcedures_ifreturn',
                id: 'ifret',
                extraState: { value: 1 },
                inputs: {
                  CONDITION: {
                    block: {
                      type: 'logic_compare',
                      id: 'cmp',
                      fields: { OP: 'GT' },
                      inputs: { A: { block: get('gx', 'x') }, B: { block: num('zero', 0) } },
                    },
                  },
                  VALUE: {
                    block: {
                      type: 'math_arithmetic',
                      id: 'mul',
                      fields: { OP: 'MULTIPLY' },
                      inputs: { A: { block: get('gx2', 'x') }, B: { block: num('two', 2) } },
                    },
                  },
                },
              },
            },
            RETURN: { block: num('ret', 0) },
          },
        },
      ],
    },
  };
}

describe('functions in the code generators', () => {
  it('generates C++ prototypes, definitions, calls, and conditional returns', () => {
    const ast = parseBlocklyWorkspaceToAst(functionProgram('uno'));
    const code = generateCppSource(
      ast,
      { robot: 'uno', components: {} },
      getRequiredPlatformManifest('uno').codegen,
    );
    expect(code).toContain('double ____twice(double ___x);');
    expect(code).toContain('double ____twice(double ___x) {');
    expect(code).toContain('if ((___x > 0)) return (___x * 2);');
    expect(code).toContain('    return 0;');
    expect(code).toContain('___item = ____twice(21);');
    // Prototypes come before their use.
    expect(code.indexOf('double ____twice(double ___x);')).toBeLessThan(
      code.indexOf('____twice(21)'),
    );
  });

  it('generates Java methods and global variables', () => {
    const ast = parseBlocklyWorkspaceToAst(functionProgram('ev3lejosv1'));
    const code = generateJavaSource(
      ast,
      { robot: 'ev3lejosv1', components: {} },
      getRequiredPlatformManifest('ev3lejosv1').codegen,
    );
    expect(code).toContain('    private float ___item;');
    expect(code).toContain('        ___item = 0f;');
    expect(code).toContain('    private float ____twice(float ___x) {');
    expect(code).toContain('if ((___x > 0f)) return (___x * 2f);');
    expect(code).toContain('___item = ____twice(21f);');
  });

  it.each(['microbit', 'ev3dev'] as const)(
    'prefixes the names of variables and functions in Python for %s',
    (robot) => {
      const ast = parseBlocklyWorkspaceToAst(functionProgram(robot));
      const code = generatePythonSource(
        ast,
        { robot, components: {} },
        getRequiredPlatformManifest(robot).codegen,
      );
      expect(code).toContain('___item = 0\n');
      expect(code).toContain('def ____twice(___x):\n    global ___item\n');
      expect(code).toContain('___item = ____twice(21)');
    },
  );

  it('compiles calls to the simulation bytecode', () => {
    const ast = parseBlocklyWorkspaceToAst(functionProgram('ev3lejosv1'));
    const { ops } = generateStackMachineBytecode(ast);
    const call = ops.find((op) => op.opc === C.CALL)!;
    expect(call[C.NAMES]).toEqual(['x']);
    // The call targets the function, which follows the main program.
    const stop = ops.findIndex((op) => op.opc === C.STOP);
    expect(Number(call[C.TARGET])).toBe(stop + 1);
    expect(ops.filter((op) => op.opc === C.RETURN)).toHaveLength(2);
  });
});

describe('blocks a code generator does not support', () => {
  it('are reported for the robot and the simulation separately', () => {
    const appendText = (robot: string): BlocklyWorkspaceState => ({
      edulabMeta: { robot },
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'robControls_start',
            id: 'start',
            next: { block: { type: 'robText_append', id: 'append', fields: { VAR: 'item' } } },
          },
        ],
      },
    });
    const codes = (
      targetLanguage: TargetLanguage,
      program: BlocklyWorkspaceState | NepoProgram,
    ) => {
      const ast = 'blocks' in program ? parseBlocklyWorkspaceToAst(program) : program;
      const manifest = {
        displayName: 'Robot',
        targetLanguage,
        codegen: getRequiredPlatformManifest(ast.robot).codegen,
        hasSimulation: true,
        configurationStyle: 'new-visual',
      } as unknown as RobotPluginManifest;
      return validateProgramAgainstConfiguration(
        ast,
        { robot: ast.robot, components: {} },
        manifest,
      )
        .diagnostics.filter((d) => d.code.startsWith('UNSUPPORTED'))
        .map((d) => [d.code, d.blockId]);
    };
    // Assigns the value of a MakeCode extension block, which only has a Python code template.
    const extensionValue: NepoProgram = {
      robot: 'calliopev3',
      startMeta: { blockId: 'start', blockType: 'robControls_start' },
      globalVariables: [],
      methods: [],
      mainStatements: [
        {
          kind: 'AssignStmt',
          meta: { blockId: 'set', blockType: 'variables_set' },
          varName: 'item',
          expr: {
            kind: 'CustomExtensionExpr',
            meta: { blockId: 'ext', blockType: 'pxt_block' },
            extensionId: 'pxt',
            symbol: 'value',
            args: {},
            codeTemplate: { python: 'value()' },
          },
        },
      ],
    };

    // Python, C++, and the simulation support appending text, Aseba does not.
    expect(codes('python', appendText('microbit'))).toEqual([]);
    expect(codes('cpp', appendText('uno'))).toEqual([]);
    expect(codes('aseba', appendText('thymio'))).toContainEqual(['UNSUPPORTED_ON_ROBOT', 'append']);
    // Python supports MakeCode extension values, the simulation does not.
    expect(codes('python', extensionValue)).toEqual([['UNSUPPORTED_IN_SIMULATION', 'ext']]);
    // Functions are supported everywhere except on the Thymio (Aseba).
    expect(codes('cpp', functionProgram('calliope2017NoBlue'))).toEqual([]);
    expect(codes('aseba', functionProgram('thymio')).map(([, id]) => id)).toEqual(
      expect.arrayContaining(['call', 'ifret']),
    );
  });
});
