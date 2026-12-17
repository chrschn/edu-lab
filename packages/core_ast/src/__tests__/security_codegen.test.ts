import { getPresetConfiguration, getRequiredPlatformManifest } from '@edulab/platforms';
import type { ConfigurationModel } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { BlocklyWorkspaceState } from '../index.js';
import {
  generateTargetSourceCode,
  parseBlocklyWorkspaceToAst,
  validateProgramAgainstConfiguration,
} from '../index.js';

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
});
