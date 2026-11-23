import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { RobotId } from '@edulab/protocol';
import { C } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { NepoProgram } from '../index.js';
import {
  generateCppSource,
  generateJavaSource,
  generatePythonSource,
  generateStackMachineBytecode,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
  supportsNode,
  validateProgramAgainstConfiguration,
} from '../index.js';

const num = (id: string, value: number) =>
  `<block type="math_number" id="${id}"><field name="NUM">${value}</field></block>`;

/** `x := test <condition> if true 1 else 2`, with `x` a global number. */
function ternaryProgram(robot: RobotId, condition: string): NepoProgram {
  const xml =
    '<export xmlns="http://de.fhg.iais.roberta.blockly"><program>' +
    `<block_set xmlns="http://de.fhg.iais.roberta.blockly" robottype="${robot}" xmlversion="3.1">` +
    '<instance x="0" y="0"><block type="robControls_start" id="start" deletable="false">' +
    '<mutation declare="true"></mutation><field name="DEBUG">FALSE</field>' +
    '<statement name="ST"><block type="robGlobalVariables_declare" id="decl">' +
    '<mutation next="false" declaration_type="Number"></mutation>' +
    '<field name="VAR">x</field><field name="TYPE">Number</field>' +
    `<value name="VALUE">${num('init', 0)}</value></block></statement></block>` +
    '<block type="variables_set" id="set"><mutation datatype="Number"></mutation>' +
    '<field name="VAR">x</field><value name="VALUE"><block type="logic_ternary" id="ternary">' +
    `<value name="IF">${condition}</value>` +
    `<value name="THEN">${num('then', 1)}</value><value name="ELSE">${num('else', 2)}</value>` +
    '</block></value></block></instance></block_set></program></export>';
  return parseBlocklyWorkspaceToAst(migrateLegacyXml(xml, robot).programWorkspace, robot);
}

const TRUE = '<block type="logic_boolean" id="cond"><field name="BOOL">TRUE</field></block>';

const codegen = (robot: RobotId) => getRequiredPlatformManifest(robot).codegen;

describe('ternary expression', () => {
  it('parses the legacy block', () => {
    const [assign] = ternaryProgram('ev3dev', TRUE).mainStatements;
    expect(assign).toMatchObject({
      kind: 'AssignStmt',
      expr: {
        kind: 'TernaryExpr',
        condition: { kind: 'BoolConst', value: true },
        thenExpr: { kind: 'NumConst', value: 1 },
        elseExpr: { kind: 'NumConst', value: 2 },
      },
    });
  });

  it('generates Python, C++ and Java', () => {
    const generate = (robot: RobotId, gen: typeof generatePythonSource) =>
      gen(ternaryProgram(robot, TRUE), { robot, components: {} }, codegen(robot));
    expect(generate('ev3dev', generatePythonSource)).toContain('(1 if True else 2)');
    expect(generate('mbot', generateCppSource)).toContain('(true ? 1 : 2)');
    expect(generate('ev3lejosv1', generateJavaSource)).toContain('(true ? 1f : 2f)');
  });

  it('is not supported in Aseba', () => {
    const [assign] = ternaryProgram('thymio', TRUE).mainStatements;
    if (assign?.kind !== 'AssignStmt') throw new Error('expected an assignment');
    expect(supportsNode('aseba', assign.expr, codegen('thymio'))).toBe(false);
  });

  it('jumps over the branch not taken in the stack machine', () => {
    const robot: RobotId = 'microbit';
    const { ops } = generateStackMachineBytecode(
      ternaryProgram(robot, TRUE),
      getRequiredPlatformManifest(robot).presetConfigurations[0].configuration,
    );
    const ifFalse = ops.findIndex((op) => op.opc === C.JUMP && op[C.CONDITIONAL] === false);
    const toEnd = ops.findIndex((op) => op.opc === C.JUMP && op[C.CONDITIONAL] === C.ALWAYS);
    expect(ops[ifFalse - 1]).toMatchObject({ [C.EXPR]: C.BOOL_CONST, [C.VALUE]: true });
    expect(ops[ifFalse + 1]).toMatchObject({ [C.EXPR]: C.NUM_CONST, [C.VALUE]: 1 });
    expect(ops[ifFalse]?.[C.TARGET]).toBe(toEnd + 1);
    expect(ops[toEnd + 1]).toMatchObject({ [C.EXPR]: C.NUM_CONST, [C.VALUE]: 2 });
    expect(ops[toEnd]?.[C.TARGET]).toBe(toEnd + 2);
    expect(ops[toEnd + 2]).toMatchObject({ opc: C.ASSIGN_STMT, [C.NAME]: 'x' });
  });

  it('reports a condition that is not a boolean and branches of other types', () => {
    const program = ternaryProgram('ev3lejosv1', num('cond', 3));
    const [assign] = program.mainStatements;
    if (assign?.kind !== 'AssignStmt' || assign.expr.kind !== 'TernaryExpr') {
      throw new Error('expected a ternary assignment');
    }
    assign.expr.elseExpr = { kind: 'StringConst', meta: assign.expr.elseExpr.meta, value: 'a' };
    const mismatches = validateProgramAgainstConfiguration(program, {
      robot: 'ev3lejosv1',
      components: {},
    })
      .diagnostics.filter((d) => d.code === 'TYPE_MISMATCH')
      .map((d) => d.blockId);
    expect(mismatches).toEqual(['cond', 'else']);
  });
});
