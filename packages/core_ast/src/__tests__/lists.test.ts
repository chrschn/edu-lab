import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { RobotId } from '@edulab/protocol';
import { C } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { NepoExpr, NepoProgram, NepoStmt } from '../index.js';
import {
  checkProgramTypes,
  generateCppSource,
  generateJavaSource,
  generatePythonSource,
  generateStackMachineBytecode,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
} from '../index.js';

const num = (id: string, value: number) =>
  `<block type="math_number" id="${id}"><field name="NUM">${value}</field></block>`;

/** A legacy list of the numbers 1 to 4. */
const LIST =
  '<block type="robLists_create_with" id="list"><mutation items="4" list_type="Number"></mutation>' +
  '<field name="LIST_TYPE">Number</field>' +
  [1, 2, 3, 4].map((n, i) => `<value name="ADD${i}">${num(`item${i}`, n)}</value>`).join('') +
  '</block>';

/** Shows the sub-list from #1 to #0 from the end, then removes the item #1 from the end. */
const STATEMENTS =
  '<block type="robActions_display_text" id="show"><field name="TYPE">TEXT</field><value name="OUT">' +
  '<block type="robLists_getSublist" id="sub"><mutation at1="true" at2="true"></mutation>' +
  '<field name="WHERE1">FROM_START</field><field name="WHERE2">FROM_END</field>' +
  `<value name="LIST">${LIST}</value><value name="AT1">${num('at1', 1)}</value>` +
  `<value name="AT2">${num('at2', 0)}</value></block></value></block>` +
  '<block type="robLists_getIndex" id="remove">' +
  '<mutation statement="true" at="true" datatype="Number"></mutation>' +
  '<field name="MODE">REMOVE</field><field name="WHERE">FROM_END</field>' +
  `<value name="VALUE">${LIST}</value><value name="AT">${num('at', 1)}</value></block>`;

/** The program, migrated from legacy XML and parsed for `robot`. */
function listProgram(robot: RobotId): NepoProgram {
  const xml =
    '<export xmlns="http://de.fhg.iais.roberta.blockly"><program>' +
    `<block_set xmlns="http://de.fhg.iais.roberta.blockly" robottype="${robot}" xmlversion="3.1">` +
    '<instance x="0" y="0"><block type="robControls_start" id="start" deletable="false">' +
    '<mutation declare="false"></mutation><field name="DEBUG">FALSE</field></block>' +
    `${STATEMENTS}</instance></block_set></program></export>`;
  return parseBlocklyWorkspaceToAst(migrateLegacyXml(xml, robot).programWorkspace, robot);
}

const meta = (blockId: string) => ({ blockId, blockType: 'test' });
const ref = (name: string): NepoExpr => ({ kind: 'VarRef', meta: meta(name), name });
const numConst = (value: number): NepoExpr => ({ kind: 'NumConst', meta: meta('n'), value });

/** `x := sub-list of l`, with the given ends. */
const sublist = (
  from: 'FROM_START' | 'FROM_END' | 'FIRST',
  to: 'FROM_START' | 'FROM_END' | 'LAST',
): NepoStmt => ({
  kind: 'AssignStmt',
  meta: meta('x'),
  varName: 'x',
  expr: {
    kind: 'ListGetSublistExpr',
    meta: meta('sub'),
    from,
    to,
    list: ref('l'),
    ...(from === 'FIRST' ? {} : { fromIndex: numConst(1) }),
    ...(to === 'LAST' ? {} : { toIndex: numConst(2) }),
  },
});

const program = (robot: RobotId, mainStatements: NepoStmt[]): NepoProgram => ({
  robot,
  startMeta: meta('start'),
  globalVariables: [],
  methods: [],
  mainStatements,
});

const codegen = (robot: RobotId) => getRequiredPlatformManifest(robot).codegen;

describe('list blocks', () => {
  it('parses legacy sub-lists and remove statements', () => {
    const [show, remove] = listProgram('microbit').mainStatements;
    expect(show).toMatchObject({
      kind: 'DisplayTextActionStmt',
      text: {
        kind: 'ListGetSublistExpr',
        from: 'FROM_START',
        to: 'FROM_END',
        fromIndex: { kind: 'NumConst', value: 1 },
        toIndex: { kind: 'NumConst', value: 0 },
      },
    });
    expect(remove).toMatchObject({
      kind: 'ListSetIndexStmt',
      op: 'REMOVE',
      position: 'FROM_END',
      index: { kind: 'NumConst', value: 1 },
    });
    expect(checkProgramTypes(listProgram('microbit'))).toEqual([]);
  });

  it('includes both ends of a sub-list in Python', () => {
    const python = (statement: NepoStmt) =>
      generatePythonSource(
        program('microbit', [statement]),
        { robot: 'microbit', components: {} },
        codegen('microbit'),
      );
    expect(python(sublist('FROM_START', 'FROM_START'))).toContain('___x = ___l[1:2 + 1]');
    expect(python(sublist('FROM_END', 'FROM_END'))).toContain('___x = ___l[-1 - 1:len(___l) - 2]');
    expect(python(sublist('FIRST', 'LAST'))).toContain('___x = ___l[:]');
  });

  it('generates sub-lists in C++ and Java', () => {
    const cpp = generateCppSource(
      program('uno', [sublist('FROM_END', 'LAST')]),
      { robot: 'uno', components: {} },
      codegen('uno'),
    );
    expect(cpp).toContain('___x = _getSubList(___l, ___l.size() - 1 - 1, ___l.size() - 1);');
    const java = generateJavaSource(
      program('ev3lejosv1', [sublist('FIRST', 'FROM_START')]),
      { robot: 'ev3lejosv1', components: {} },
      codegen('ev3lejosv1'),
    );
    expect(java).toContain('___x = new ArrayList<>(___l.subList((int) (0), (int) (2f) + 1));');
  });

  it('compiles sub-lists and remove statements for the stack machine', () => {
    const robot: RobotId = 'microbit';
    const { ops } = generateStackMachineBytecode(
      listProgram(robot),
      getRequiredPlatformManifest(robot).presetConfigurations[0].configuration,
    );
    expect(ops).toContainEqual(
      expect.objectContaining({
        [C.EXPR]: C.LIST_GET_SUBLIST,
        [C.POSITION]: [C.FROM_START, C.FROM_END],
      }),
    );
    expect(ops).toContainEqual(
      expect.objectContaining({
        opc: C.LIST_OPERATION,
        [C.OP]: C.REMOVE,
        [C.POSITION]: C.FROM_END,
      }),
    );
  });
});
