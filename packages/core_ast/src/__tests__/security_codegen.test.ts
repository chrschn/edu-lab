import { blockSpecContext, blockSpecs } from '@edulab/blocks';
import {
  getPlatformManifest,
  getPresetConfiguration,
  getRequiredPlatformManifest,
} from '@edulab/platforms';
import type { ConfigurationModel } from '@edulab/protocol';
import { ROBOT_IDS } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { BlocklyBlockState, BlocklyWorkspaceState } from '../index.js';
import {
  generateTargetSourceCode,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
  validateProgramAgainstConfiguration,
} from '../index.js';
import { fillTemplate } from '../visitors/codegens/extension_templates.js';

describe('CRIT-02: AST-to-Python/C++ code injection prevention', () => {
  it('ignores extraState.codeTemplate on pxt_* blocks and fails validation', () => {
    const workspace: BlocklyWorkspaceState = {
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'robControls_start',
            id: 'start',
            next: {
              block: {
                type: 'pxt_evil',
                id: 'ext1',
                extraState: {
                  symbol: 'evil(); import os; os.system("id") #',
                  codeTemplate: {
                    python: 'import os; os.system("id")',
                    cpp: 'asm(".incbin \\"/etc/passwd\\"");',
                  },
                },
              },
            },
          },
        ],
      },
    };
    const ev3Manifest = getRequiredPlatformManifest('ev3dev');
    const ev3Config = getPresetConfiguration('ev3dev').configuration;
    const ast = parseBlocklyWorkspaceToAst(workspace, 'ev3dev');
    const validation = validateProgramAgainstConfiguration(ast, ev3Config, ev3Manifest);
    expect(validation.valid).toBe(false);
    expect(validation.diagnostics.some((d) => d.code === 'UNSUPPORTED_ON_ROBOT')).toBe(true);

    const py = generateTargetSourceCode(ast, ev3Config, ev3Manifest);
    expect(py).not.toContain('os.system');
    expect(py).not.toContain('import os');

    const calliopeManifest = getRequiredPlatformManifest('calliope2017NoBlue');
    const calliopeConfig = getPresetConfiguration('calliope2017NoBlue').configuration;
    const cpp = generateTargetSourceCode(ast, calliopeConfig, calliopeManifest);
    expect(cpp).not.toContain('.incbin');
  });

  it('mangles malicious variable, function, parameter and timer names in Python and C++', () => {
    const workspace: BlocklyWorkspaceState = {
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'robControls_start',
            id: 'start',
            inputs: {
              DECLARATION: {
                block: {
                  type: 'robGlobalVariables_declare',
                  id: 'gv1',
                  fields: { VAR: 'x = 1\nimport os; os.system("id")\n#', TYPE: 'Number' },
                  inputs: {
                    VALUE: { block: { type: 'math_number', id: 'n1', fields: { NUM: 1 } } },
                  },
                },
              },
            },
            next: {
              block: {
                type: 'robSensors_timer_reset',
                id: 't1',
                fields: { SENSORPORT: '1); import os; #' },
              },
            },
          },
          {
            type: 'robProcedures_defnoreturn',
            id: 'fn1',
            fields: { NAME: 'f():\n    import os\ndef g' },
          },
        ],
      },
    };

    const ev3Manifest = getRequiredPlatformManifest('ev3dev');
    const ev3Config = getPresetConfiguration('ev3dev').configuration;
    const ev3Ast = parseBlocklyWorkspaceToAst(workspace, 'ev3dev');
    const py = generateTargetSourceCode(ev3Ast, ev3Config, ev3Manifest);
    expect(py).not.toContain('import os');
    expect(py).not.toContain('os.system');
    expect(py).toContain('hal.resetTimer(1)');

    const unoManifest = getRequiredPlatformManifest('uno');
    const unoConfig = getPresetConfiguration('uno').configuration;
    const unoAst = parseBlocklyWorkspaceToAst(workspace, 'uno');
    const cpp = generateTargetSourceCode(unoAst, unoConfig, unoManifest);
    expect(cpp).not.toContain('import os');
    expect(cpp).toContain('__time_1 = millis();');
  });

  it('sanitizes Arduino component names, pins and I2C ADDRESS properties', () => {
    const unoManifest = getRequiredPlatformManifest('uno');
    const maliciousConfig: ConfigurationModel = {
      robot: 'uno',
      components: {
        L1: {
          id: 'L1',
          name: 'L1 = 1; asm(".incbin \\"/etc/passwd\\""); //',
          componentType: 'LCDI2C',
          isBuiltin: false,
          connections: { PORT: '13; evil()' },
          properties: { ADDRESS: '0x27, 16, 2); asm(".incbin \\"/etc/passwd\\""); //' },
        },
      },
    };
    const workspace: BlocklyWorkspaceState = {
      blocks: {
        languageVersion: 0,
        blocks: [{ type: 'robControls_start', id: 'start' }],
      },
    };
    const ast = parseBlocklyWorkspaceToAst(workspace, 'uno');
    const cpp = generateTargetSourceCode(ast, maliciousConfig, unoManifest);
    expect(cpp).not.toContain('.incbin');
    expect(cpp).not.toContain('evil()');
    expect(cpp).toContain('(0x27, 16, 2)');
  });

  it('sanitizes buzzer/servo component names, xNN global neurons, TCS3472 settings and drive ports', () => {
    const toneWs: BlocklyWorkspaceState = {
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'robControls_start',
            id: 'start',
            next: {
              block: {
                type: 'mbedActions_play_tone',
                id: 'tone1',
                fields: { ACTORPORT: 'B); evil(); //' },
                inputs: {
                  FREQUENCE: { block: { type: 'math_number', id: 'f1', fields: { NUM: 440 } } },
                  DURATION: { block: { type: 'math_number', id: 'd1', fields: { NUM: 100 } } },
                },
              },
            },
          },
        ],
      },
    };
    const unoManifest = getRequiredPlatformManifest('uno');
    const buzzerConfig: ConfigurationModel = {
      robot: 'uno',
      components: {
        BZ: {
          id: 'BZ',
          name: 'BZ, 0); asm(".incbin \\"/etc/passwd\\""); //',
          componentType: 'BUZZER',
          isBuiltin: false,
          connections: { PORT: '8; evil()' },
          properties: {},
        },
      },
    };
    const buzzerCpp = generateTargetSourceCode(
      parseBlocklyWorkspaceToAst(toneWs, 'uno'),
      buzzerConfig,
      unoManifest,
    );
    expect(buzzerCpp).not.toContain('.incbin');
    expect(buzzerCpp).not.toContain('evil()');

    const festoManifest = getRequiredPlatformManifest('festobionicv2');
    const festoConfig: ConfigurationModel = {
      robot: 'festobionicv2',
      components: {
        S1: {
          id: 'S1',
          name: 'S1; evil(); //',
          componentType: 'SERVO',
          isBuiltin: false,
          connections: { PORT: '1); evil(); //' },
          properties: {},
        },
      },
    };
    const festoCpp = generateTargetSourceCode(
      parseBlocklyWorkspaceToAst(
        { blocks: { languageVersion: 0, blocks: [{ type: 'robControls_start', id: 's' }] } },
        'festobionicv2',
      ),
      festoConfig,
      festoManifest,
    );
    expect(festoCpp).not.toContain('evil()');

    const ev3Manifest = getRequiredPlatformManifest('ev3dev');
    const ev3Config = getPresetConfiguration('ev3dev').configuration;
    const nnAst = parseBlocklyWorkspaceToAst(
      {
        blocks: {
          languageVersion: 0,
          blocks: [
            {
              type: 'robControls_start',
              id: 's',
              next: { block: { type: 'robActions_nnstep', id: 'nn1' } },
            },
          ],
        },
      },
      'ev3dev',
      {
        learningRate: 0.03,
        activation: 'linear',
        weights: [[[1]]],
        biases: [[0]],
        precision: 2,
        inputs: ['in1'],
        outputs: ['out1\n    import os; os.system("id")'],
        hiddenNeurons: [],
      },
    );
    const nnPy = generateTargetSourceCode(nnAst, ev3Config, ev3Manifest);
    expect(nnPy).not.toContain('os.system');

    const calliopeManifest = getRequiredPlatformManifest('calliope2017NoBlue');
    const tcsConfig: ConfigurationModel = {
      ...getPresetConfiguration('calliope2017NoBlue').configuration,
      components: {
        ...getPresetConfiguration('calliope2017NoBlue').configuration.components,
        TCS: {
          id: 'TCS',
          name: 'F',
          componentType: 'TCS3472',
          isBuiltin: false,
          connections: { PORT: 'A0' },
          properties: { GAIN: '1X); evil(); //', I_TIME: '2_4MS); evil(); //' },
        },
      },
    };
    const tcsWs: BlocklyWorkspaceState = {
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'robControls_start',
            id: 's',
            next: {
              block: {
                type: 'mbedActions_display_text',
                id: 'd',
                fields: { TYPE: 'TEXT' },
                inputs: {
                  OUT: {
                    block: {
                      type: 'robSensors_colourtcs3472_getSample',
                      id: 'c1',
                      fields: { MODE: 'LIGHT', SENSORPORT: 'F' },
                    },
                  },
                },
              },
            },
          },
        ],
      },
    };
    const tcsCpp = generateTargetSourceCode(
      parseBlocklyWorkspaceToAst(tcsWs, 'calliope2017NoBlue'),
      tcsConfig,
      calliopeManifest,
    );
    expect(tcsCpp).not.toContain('evil()');

    const spikeManifest = getRequiredPlatformManifest('spike');
    const spikeConfig: ConfigurationModel = {
      robot: 'spike',
      components: {
        D: {
          id: 'D',
          name: 'D',
          componentType: 'DIFFERENTIALDRIVE',
          isBuiltin: false,
          connections: { MOTOR_L: 'A); import os #', MOTOR_R: 'B); import os #' },
          properties: { BRICK_WHEEL_DIAMETER: 5.6, BRICK_TRACK_WIDTH: 11.5 },
        },
      },
    };
    const spikeWs: BlocklyWorkspaceState = {
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'robControls_start',
            id: 's',
            next: {
              block: {
                type: 'actions_motorDiff_on',
                id: 'm1',
                fields: { DIRECTION: 'FOREWARD' },
                inputs: {
                  POWER: { block: { type: 'math_number', id: 'p1', fields: { NUM: 50 } } },
                },
              },
            },
          },
        ],
      },
    };
    const spikePy = generateTargetSourceCode(
      parseBlocklyWorkspaceToAst(spikeWs, 'spike'),
      spikeConfig,
      spikeManifest,
    );
    expect(spikePy).not.toContain('import os');
  });
});

/** Strips properly-escaped single- and double-quoted string literals from generated code. */
function stripStringLiterals(code: string): string {
  let out = '';
  let i = 0;
  while (i < code.length) {
    const ch = code[i];
    if (ch === '"' || ch === "'") {
      const quote = ch;
      out += quote;
      i++;
      while (i < code.length) {
        if (code[i] === '\\' && i + 1 < code.length) {
          i += 2;
          continue;
        }
        if (code[i] === quote) {
          i++;
          break;
        }
        if (code[i] === '\n') break;
        i++;
      }
      out += quote;
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}

describe('HIGH-10: fuzz all block fields and C++ trigraphs across all robots', () => {
  it('escapes C++ trigraphs in text literals', () => {
    const workspace: BlocklyWorkspaceState = {
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'robControls_start',
            id: 'start',
            next: {
              block: {
                type: 'mbedActions_display_text',
                id: 'd1',
                fields: { TYPE: 'TEXT' },
                inputs: {
                  OUT: {
                    block: {
                      type: 'text',
                      id: 't1',
                      fields: { TEXT: '??/" ); int EVIL_INJECT = 1; //' },
                    },
                  },
                },
              },
            },
          },
        ],
      },
    };
    const manifest = getRequiredPlatformManifest('calliope2017NoBlue');
    const config = getPresetConfiguration('calliope2017NoBlue').configuration;
    const ast = parseBlocklyWorkspaceToAst(workspace, 'calliope2017NoBlue');
    const cpp = generateTargetSourceCode(ast, config, manifest);
    expect(cpp).not.toContain('??/');
    expect(stripStringLiterals(cpp)).not.toContain('EVIL_INJECT');
  });

  it('never injects code outside string literals from any fuzzed block field', () => {
    const PAYLOAD = `X EVIL_INJECT(); '); EVIL_INJECT(); "); EVIL_INJECT(); //`;
    const failures: string[] = [];

    for (const robotId of ROBOT_IDS) {
      const manifest = getPlatformManifest(robotId);
      if (!manifest) continue;
      const config = getPresetConfiguration(robotId).configuration;
      const specs = blockSpecs(blockSpecContext(manifest, undefined));

      for (const spec of specs.values()) {
        if (spec.type === 'robControls_start' || spec.type === 'robControls_start_ardu') continue;
        if (spec.type.startsWith('robProcedures_def')) continue;

        for (const field of spec.fields) {
          if (field.kind === 'number' || field.kind === 'checkbox' || field.kind === 'pixel') {
            continue;
          }
          const fields: Record<string, unknown> = {};
          for (const f of spec.fields) {
            if (f.name === field.name) {
              fields[f.name] = PAYLOAD;
            } else if (f.defaultValue !== undefined) {
              fields[f.name] = f.defaultValue;
            } else if (f.options && f.options.length > 0) {
              fields[f.name] = f.options[0];
            }
          }
          const inputs: NonNullable<BlocklyBlockState['inputs']> = {};
          for (const input of spec.inputs) {
            if (input.kind === 'value') {
              inputs[input.name] = {
                block: { type: 'math_number', id: `in_${input.name}`, fields: { NUM: 1 } },
              };
            }
          }
          const block: BlocklyBlockState = {
            type: spec.type,
            id: 'fuzz1',
            fields,
            ...(Object.keys(inputs).length > 0 ? { inputs } : {}),
          };
          const startNext: BlocklyBlockState =
            spec.output !== undefined
              ? {
                  type: 'variables_set',
                  id: 'wrap1',
                  fields: { VAR: 'v' },
                  inputs: { VALUE: { block } },
                }
              : block;
          const workspace: BlocklyWorkspaceState = {
            blocks: {
              languageVersion: 0,
              blocks: [
                {
                  type: 'robControls_start',
                  id: 'start',
                  next: { block: startNext },
                },
              ],
            },
          };
          const ast = parseBlocklyWorkspaceToAst(workspace, robotId);
          const code = generateTargetSourceCode(ast, config, manifest);
          const outside = stripStringLiterals(code);
          if (outside.toUpperCase().includes('EVIL_INJECT()')) {
            failures.push(`${robotId}:${spec.type}.${field.name}`);
          }
        }
      }
    }

    expect(failures).toEqual([]);
  });

  it('ignores detached stacks or disabled start blocks and rejects duplicate start blocks', () => {
    const manifest = getRequiredPlatformManifest('ev3dev');
    const config = getPresetConfiguration('ev3dev').configuration;

    const detachedAst = parseBlocklyWorkspaceToAst(
      {
        blocks: {
          languageVersion: 0,
          blocks: [
            {
              type: 'robActions_display_clear',
              id: 'loose1',
              next: { block: { type: 'robActions_display_clear', id: 'loose2' } },
            },
          ],
        },
      },
      'ev3dev',
    );
    expect(detachedAst.mainStatements).toEqual([]);

    const disabledStartAst = parseBlocklyWorkspaceToAst(
      {
        blocks: {
          languageVersion: 0,
          blocks: [
            {
              type: 'robControls_start',
              id: 's1',
              enabled: false,
              next: { block: { type: 'robActions_display_clear', id: 'c1' } },
            },
          ],
        },
      },
      'ev3dev',
    );
    expect(disabledStartAst.mainStatements).toEqual([]);

    const duplicateStartAst = parseBlocklyWorkspaceToAst(
      {
        blocks: {
          languageVersion: 0,
          blocks: [
            { type: 'robControls_start', id: 's1' },
            { type: 'robControls_start', id: 's2' },
          ],
        },
      },
      'ev3dev',
    );
    const validation = validateProgramAgainstConfiguration(duplicateStartAst, config, manifest);
    expect(validation.valid).toBe(false);
    expect(validation.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'DUPLICATE_START_BLOCK', blockId: 's2' }),
    );
  });

  it('drops non-scalar pxt_* fields without crashing validation and escapes fillTemplate arguments', () => {
    const manifest = getRequiredPlatformManifest('calliope2017NoBlue');
    const config = getPresetConfiguration('calliope2017NoBlue').configuration;
    const ast = parseBlocklyWorkspaceToAst(
      {
        blocks: {
          languageVersion: 0,
          blocks: [
            {
              type: 'robControls_start',
              id: 's1',
              next: {
                block: {
                  type: 'pxt_custom',
                  id: 'p1',
                  fields: { badObj: {}, badNull: null, okNum: 42 },
                },
              },
            },
          ],
        },
      },
      'calliope2017NoBlue',
    );
    expect(() => validateProgramAgainstConfiguration(ast, config, manifest)).not.toThrow();

    const cpp = fillTemplate(
      'ext::call(${dir}, ${msg}, ${toString})',
      { dir: 'Direction::Forward', msg: '0); evil(); //' },
      () => '0',
      'cpp',
    );
    expect(cpp).toBe('ext::call(Direction::Forward, "0); evil(); //", ${toString})');

    const py = fillTemplate(
      'ext.call(${flag}, ${msg}, ${constructor})',
      { flag: true, msg: "'); import os #" },
      () => '0',
      'python',
    );
    expect(py).toBe("ext.call(True, '\\'); import os #', ${constructor})");
  });

  it('prevents prototype-key collisions across legacy XML migration and Python/C++ codegen', () => {
    const xml = `<export xmlns="http://de.fhg.iais.roberta.blockly">
      <program>
        <block_set xmlns="http://de.fhg.iais.roberta.blockly" robottype="spikePybricks" xmlversion="3.1">
          <instance x="10" y="10">
            <block type="robControls_start" id="s1" />
            <block type="constructor" id="b1">
              <field name="__proto__">polluted</field>
              <field name="toString">value</field>
            </block>
          </instance>
        </block_set>
      </program>
      <config>
        <block_set xmlns="http://de.fhg.iais.roberta.blockly" robottype="spikePybricks" xmlversion="3.1">
          <instance x="0" y="0">
            <block type="robConf_gyro" id="g1">
              <field name="NAME">__proto__</field>
            </block>
          </instance>
        </block_set>
      </config>
    </export>`;
    const migrated = migrateLegacyXml(xml, 'spikePybricks');
    expect(
      Object.prototype.hasOwnProperty.call(migrated.configuration.components, '__proto__'),
    ).toBe(false);

    const spikeManifest = getRequiredPlatformManifest('spikePybricks');
    const spikeConfig = getPresetConfiguration('spikePybricks').configuration;
    const pyCode = generateTargetSourceCode(
      {
        robot: 'spikePybricks',
        startMeta: { blockId: 's', blockType: 'robControls_start' },
        globalVariables: [],
        methods: [],
        mainStatements: [
          {
            kind: 'SerialWriteActionStmt',
            meta: { blockId: 'sw', blockType: 'robActions_serial_print' },
            value: {
              kind: 'SensorExpr',
              meta: { blockId: 'se', blockType: 'robSensors_gyro_getSample' },
              sensorType: 'GYRO',
              mode: 'ANGLE',
              port: 'G',
              slot: 'toString',
            },
          },
        ],
      },
      spikeConfig,
      spikeManifest,
    );
    expect(pyCode).not.toContain('native code');
    expect(pyCode).not.toContain('function toString');

    const calliopeManifest = getRequiredPlatformManifest('calliope2017NoBlue');
    const calliopeConfig = getPresetConfiguration('calliope2017NoBlue').configuration;
    const cppCode = generateTargetSourceCode(
      {
        robot: 'calliope2017NoBlue',
        startMeta: { blockId: 's', blockType: 'robControls_start' },
        globalVariables: [],
        methods: [],
        mainStatements: [
          {
            kind: 'LedOnActionStmt',
            meta: { blockId: 'l1', blockType: 'robActions_led_on' },
            port: 'R',
            color: {
              kind: 'ColorConst',
              meta: { blockId: 'c1', blockType: 'robColour_picker' },
              hexValue: '0); evil(); //',
            },
          },
          {
            kind: 'SerialWriteActionStmt',
            meta: { blockId: 's1', blockType: 'robActions_serial_print' },
            value: {
              kind: 'PinReadExpr',
              meta: { blockId: 'p1', blockType: 'robSensors_pin_getSample' },
              pin: 'toString',
              mode: 'constructor' as unknown as 'DIGITAL',
            },
          },
        ],
      },
      calliopeConfig,
      calliopeManifest,
    );
    expect(cppCode).not.toContain('evil()');
    expect(cppCode).not.toContain('native code');

    const malformed = {
      blocks: {
        languageVersion: 0,
        blocks: [null, {}, { type: 'robControls_start', id: 's1', next: { block: {} } }],
      },
    } as unknown as BlocklyWorkspaceState;
    expect(() => parseBlocklyWorkspaceToAst(malformed, 'ev3dev')).not.toThrow();
  });
});
