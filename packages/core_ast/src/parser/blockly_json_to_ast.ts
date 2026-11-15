import type {
  BinaryOp,
  NepoDataType,
  NepoExpr,
  NepoMethodDecl,
  NepoMethodParam,
  NepoProgram,
  NepoSourceMeta,
  NepoStmt,
  NepoVarDecl,
  NeuralNetworkDefinition,
} from '../ast/nodes.js';
import type { RobotId } from '@edulab/protocol';
import { DEFAULT_ROBOT_ID, isRobotId } from '@edulab/protocol';

/** The type of field `F` of the expression node of kind `K`. */
type ExprField<
  K extends NepoExpr['kind'],
  F extends keyof Extract<NepoExpr, { kind: K }>,
> = Extract<NepoExpr, { kind: K }>[F];

/** The type of field `F` of the statement node of kind `K`. */
type StmtField<
  K extends NepoStmt['kind'],
  F extends keyof Extract<NepoStmt, { kind: K }>,
> = Extract<NepoStmt, { kind: K }>[F];

/** Serialized Blockly block (`Blockly.serialization.blocks.State`). */
export interface BlocklyBlockState {
  type: string;
  id: string;
  x?: number;
  y?: number;
  enabled?: boolean;
  collapsed?: boolean;
  inline?: boolean;
  data?: string;
  extraState?: Record<string, unknown>;
  icons?: {
    comment?: {
      text: string;
      pinned?: boolean;
      height?: number;
      width?: number;
    };
  };
  fields?: Record<string, unknown>;
  inputs?: Record<
    string,
    {
      block?: BlocklyBlockState;
      shadow?: BlocklyBlockState;
    }
  >;
  next?: {
    block?: BlocklyBlockState;
  };
}

/** Serialized Blockly workspace (`Blockly.serialization.workspaces.State`). */
export interface BlocklyWorkspaceState {
  blocks: {
    languageVersion: number;
    blocks: BlocklyBlockState[];
  };
  variables?: Array<{
    name: string;
    id: string;
    type?: string;
  }>;
  edulabMeta?: {
    robot?: string;
    xmlVersion?: string;
    description?: string;
    tags?: string;
    neuralNetwork?: NeuralNetworkDefinition;
  };
}

function extractMeta(block: BlocklyBlockState): NepoSourceMeta {
  return {
    blockId: block.id,
    blockType: block.type,
    disabled: block.enabled === false,
    collapsed: block.collapsed,
    inline: block.inline,
    comment: block.icons?.comment?.text,
    position:
      block.x !== undefined && block.y !== undefined ? { x: block.x, y: block.y } : undefined,
  };
}

function getInputBlock(block: BlocklyBlockState, inputName: string): BlocklyBlockState | undefined {
  const input = block.inputs?.[inputName];
  return input?.block ?? input?.shadow;
}

function getFieldString(block: BlocklyBlockState, fieldName: string, fallback = ''): string {
  const val = block.fields?.[fieldName];
  if (val === undefined || val === null) {
    return fallback;
  }
  if (typeof val === 'object' && 'name' in val) {
    return String((val as { name: unknown }).name);
  }
  return isScalar(val) ? String(val) : fallback;
}

function isScalar(value: unknown): value is string | number | boolean {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean';
}

/** Reads a scalar `extraState` entry as a string, or returns `fallback` if it is missing. */
function getExtraStateString(block: BlocklyBlockState, key: string, fallback: string): string {
  const val = block.extraState?.[key];
  return isScalar(val) ? String(val) : fallback;
}

/** The AST data type of a Blockly or legacy type name, e.g. `Array_Number`. */
export function normalizeDataType(raw: string | undefined): NepoDataType {
  switch ((raw ?? 'NUMBER').toUpperCase()) {
    case 'NUMBER':
    case 'NUMERIC':
      return 'NUMBER';
    case 'STRING':
      return 'STRING';
    case 'BOOLEAN':
      return 'BOOLEAN';
    case 'COLOUR':
    case 'COLOR':
      return 'COLOUR';
    case 'IMAGE':
      return 'IMAGE';
    case 'ARRAY_NUMBER':
      return 'ARRAY_NUMBER';
    case 'ARRAY_STRING':
      return 'ARRAY_STRING';
    case 'ARRAY_BOOLEAN':
      return 'ARRAY_BOOLEAN';
    case 'ARRAY_COLOUR':
      return 'ARRAY_COLOUR';
    case 'ARRAY_IMAGE':
      return 'ARRAY_IMAGE';
    case 'VOID':
      return 'VOID';
    default:
      return 'ANY';
  }
}

/** Name of the EV3's built-in brick light in its configuration. */
const EV3_BRICK_LIGHT_PORT = '_L';

const PREDEFINED_5X5_IMAGES: Record<string, number[][]> = {
  HEART: [
    [0, 9, 0, 9, 0],
    [9, 9, 9, 9, 9],
    [9, 9, 9, 9, 9],
    [0, 9, 9, 9, 0],
    [0, 0, 9, 0, 0],
  ],
  HAPPY: [
    [0, 0, 0, 0, 0],
    [0, 9, 0, 9, 0],
    [0, 0, 0, 0, 0],
    [9, 0, 0, 0, 9],
    [0, 9, 9, 9, 0],
  ],
  SAD: [
    [0, 0, 0, 0, 0],
    [0, 9, 0, 9, 0],
    [0, 0, 0, 0, 0],
    [0, 9, 9, 9, 0],
    [9, 0, 0, 0, 9],
  ],
  YES: [
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 9],
    [0, 0, 0, 9, 0],
    [9, 0, 9, 0, 0],
    [0, 9, 0, 0, 0],
  ],
  NO: [
    [9, 0, 0, 0, 9],
    [0, 9, 0, 9, 0],
    [0, 0, 9, 0, 0],
    [0, 9, 0, 9, 0],
    [9, 0, 0, 0, 9],
  ],
};

/** The arguments of a call, one per parameter of its signature, empty ones as placeholders. */
function parseCallArgs(block: BlocklyBlockState): NepoExpr[] {
  const signatureArgs = block.extraState?.args;
  if (Array.isArray(signatureArgs)) {
    return signatureArgs.map((_, i) => parseExprBlock(getInputBlock(block, `ARG${i}`)));
  }
  // Calls without a signature take their connected arguments.
  const args: NepoExpr[] = [];
  for (let i = 0; i < 16; i++) {
    const argBlock = getInputBlock(block, `ARG${i}`);
    if (argBlock) args.push(parseExprBlock(argBlock));
  }
  return args;
}

function defaultNumConst(value = 0): NepoExpr {
  return {
    kind: 'NumConst',
    meta: { blockId: 'synthetic-num', blockType: 'math_number' },
    value,
  };
}

function defaultBoolConst(value = true): NepoExpr {
  return {
    kind: 'BoolConst',
    meta: { blockId: 'synthetic-bool', blockType: 'logic_boolean' },
    value,
  };
}

function defaultStringConst(value = ''): NepoExpr {
  return {
    kind: 'StringConst',
    meta: { blockId: 'synthetic-str', blockType: 'text' },
    value,
  };
}

export function parseExprBlock(block: BlocklyBlockState | NepoExpr | undefined): NepoExpr {
  if (!block) {
    return defaultNumConst(0);
  }
  if ('kind' in block) {
    return block;
  }
  const meta = extractMeta(block);
  const t = block.type;

  switch (t) {
    case 'math_number':
    case 'robMath_number':
    case 'math_integer': {
      const num = Number(getFieldString(block, 'NUM', '0'));
      return { kind: 'NumConst', meta, value: Number.isFinite(num) ? num : 0 };
    }
    case 'logic_boolean': {
      const val = getFieldString(block, 'BOOL', 'TRUE').toUpperCase() === 'TRUE';
      return { kind: 'BoolConst', meta, value: val };
    }
    case 'text': {
      return { kind: 'StringConst', meta, value: getFieldString(block, 'TEXT', '') };
    }
    case 'robColour_picker':
    case 'mbedColour_picker':
    case 'colour_picker': {
      return { kind: 'ColorConst', meta, hexValue: getFieldString(block, 'COLOUR', '#ffffff') };
    }
    case 'robColour_rgb':
    case 'mbedColour_rgb': {
      return {
        kind: 'RgbColorExpr',
        meta,
        r: parseExprBlock(getInputBlock(block, 'RED')),
        g: parseExprBlock(getInputBlock(block, 'GREEN')),
        b: parseExprBlock(getInputBlock(block, 'BLUE')),
        a: getInputBlock(block, 'WHITE')
          ? parseExprBlock(getInputBlock(block, 'WHITE'))
          : undefined,
      };
    }
    case 'mbedImage_get_image': {
      const name = getFieldString(block, 'IMAGE', 'HEART').toUpperCase();
      return {
        kind: 'ImageConst',
        meta,
        predefinedName: name,
        grid: PREDEFINED_5X5_IMAGES[name] ?? PREDEFINED_5X5_IMAGES.HEART,
      };
    }
    case 'mbedImage_image': {
      const grid: number[][] = [];
      for (let r = 0; r < 5; r++) {
        const row: number[] = [];
        for (let c = 0; c < 5; c++) {
          const cell = getFieldString(block, `P${c}${r}`, '');
          row.push(cell === '#' ? 9 : Number(cell) || 0);
        }
        grid.push(row);
      }
      return { kind: 'ImageConst', meta, grid };
    }
    case 'logic_null':
      return { kind: 'NullConst', meta };

    case 'math_constant': {
      const constant = getFieldString(block, 'CONSTANT', 'PI') as
        | 'PI'
        | 'E'
        | 'GOLDEN_RATIO'
        | 'SQRT2'
        | 'SQRT1_2'
        | 'INFINITY';
      return { kind: 'MathConst', meta, constant };
    }
    case 'variables_get': {
      return { kind: 'VarRef', meta, name: getFieldString(block, 'VAR') };
    }
    case 'math_arithmetic':
    case 'logic_compare':
    case 'logic_operation': {
      const rawOp = getFieldString(block, 'OP', 'ADD').toUpperCase();
      const opMap: Record<string, BinaryOp> = {
        ADD: 'ADD',
        MINUS: 'MINUS',
        MULTIPLY: 'MULTIPLY',
        DIVIDE: 'DIVIDE',
        POWER: 'POWER',
        EQ: 'EQ',
        NEQ: 'NEQ',
        LT: 'LT',
        LTE: 'LTE',
        GT: 'GT',
        GTE: 'GTE',
        AND: 'AND',
        OR: 'OR',
      };
      return {
        kind: 'BinaryExpr',
        meta,
        op: opMap[rawOp] ?? 'ADD',
        left: parseExprBlock(getInputBlock(block, 'A')),
        right: parseExprBlock(getInputBlock(block, 'B')),
      };
    }
    case 'math_modulo': {
      return {
        kind: 'BinaryExpr',
        meta,
        op: 'MOD',
        left: parseExprBlock(getInputBlock(block, 'DIVIDEND')),
        right: parseExprBlock(getInputBlock(block, 'DIVISOR')),
      };
    }
    case 'logic_negate': {
      return {
        kind: 'UnaryExpr',
        meta,
        op: 'NOT',
        expr: parseExprBlock(getInputBlock(block, 'BOOL') ?? defaultBoolConst(true)),
      };
    }
    case 'math_single':
    case 'math_trig':
    case 'math_round': {
      const rawOp = getFieldString(block, 'OP', 'ABS').toUpperCase();
      if (rawOp === 'NEG') {
        return {
          kind: 'UnaryExpr',
          meta,
          op: 'NEG',
          expr: parseExprBlock(getInputBlock(block, 'NUM')),
        };
      }
      return {
        kind: 'MathSingleExpr',
        meta,
        func: rawOp as ExprField<'MathSingleExpr', 'func'>,
        arg: parseExprBlock(getInputBlock(block, 'NUM')),
      };
    }
    case 'math_number_property': {
      const prop = getFieldString(block, 'PROPERTY', 'EVEN').toUpperCase() as ExprField<
        'MathPropExpr',
        'prop'
      >;
      return {
        kind: 'MathPropExpr',
        meta,
        prop,
        arg1: parseExprBlock(getInputBlock(block, 'NUMBER_TO_CHECK')),
        arg2: getInputBlock(block, 'DIVISOR')
          ? parseExprBlock(getInputBlock(block, 'DIVISOR'))
          : undefined,
      };
    }
    case 'math_constrain': {
      return {
        kind: 'MathConstrainExpr',
        meta,
        value: parseExprBlock(getInputBlock(block, 'VALUE')),
        low: parseExprBlock(getInputBlock(block, 'LOW')),
        high: parseExprBlock(getInputBlock(block, 'HIGH')),
      };
    }
    case 'math_random_int': {
      return {
        kind: 'MathRandomIntExpr',
        meta,
        from: parseExprBlock(getInputBlock(block, 'FROM')),
        to: parseExprBlock(getInputBlock(block, 'TO')),
      };
    }
    case 'math_random_float': {
      return { kind: 'MathRandomFloatExpr', meta };
    }
    case 'math_on_list': {
      return {
        kind: 'MathOnListExpr',
        meta,
        op: getFieldString(block, 'OP', 'SUM').toUpperCase() as ExprField<'MathOnListExpr', 'op'>,
        list: parseExprBlock(getInputBlock(block, 'LIST')),
      };
    }
    case 'robText_join':
    case 'text_join': {
      const items: NepoExpr[] = [];
      const itemCount = Number(block.extraState?.itemCount ?? 2);
      for (let i = 0; i < Math.max(itemCount, 10); i++) {
        const sub = getInputBlock(block, `ADD${i}`);
        if (sub) {
          items.push(parseExprBlock(sub));
        }
      }
      return { kind: 'TextJoinExpr', meta, items };
    }
    case 'robLists_create_with':
    case 'lists_create_with': {
      const items: NepoExpr[] = [];
      const itemCount = Number(block.extraState?.itemCount ?? 3);
      for (let i = 0; i < Math.max(itemCount, 12); i++) {
        const sub = getInputBlock(block, `ADD${i}`);
        if (sub) {
          items.push(parseExprBlock(sub));
        }
      }
      const listType = normalizeDataType(
        getFieldString(block, 'LIST_TYPE', getExtraStateString(block, 'listType', 'NUMBER')),
      );
      return { kind: 'ListCreateExpr', meta, itemType: listType, items };
    }
    case 'robLists_repeat':
    case 'lists_repeat': {
      return {
        kind: 'ListRepeatExpr',
        meta,
        itemType: normalizeDataType(getFieldString(block, 'LIST_TYPE', 'NUMBER')),
        item: parseExprBlock(getInputBlock(block, 'ITEM')),
        count: parseExprBlock(getInputBlock(block, 'NUM')),
      };
    }
    case 'robLists_length':
    case 'lists_length': {
      return {
        kind: 'ListLengthExpr',
        meta,
        list: parseExprBlock(getInputBlock(block, 'VALUE')),
      };
    }
    case 'robLists_isEmpty':
    case 'lists_isEmpty': {
      return {
        kind: 'ListIsEmptyExpr',
        meta,
        list: parseExprBlock(getInputBlock(block, 'VALUE')),
      };
    }
    case 'robLists_getIndex':
    case 'lists_getIndex': {
      return {
        kind: 'ListGetIndexExpr',
        meta,
        op: getFieldString(block, 'MODE', 'GET') as 'GET' | 'GET_REMOVE',
        position: getFieldString(block, 'WHERE', 'FROM_START') as ExprField<
          'ListGetIndexExpr',
          'position'
        >,
        list: parseExprBlock(getInputBlock(block, 'VALUE')),
        index: getInputBlock(block, 'AT') ? parseExprBlock(getInputBlock(block, 'AT')) : undefined,
      };
    }
    case 'robLists_indexOf':
    case 'lists_indexOf': {
      return {
        kind: 'ListIndexOfExpr',
        meta,
        position: getFieldString(block, 'END', 'FIRST') as 'FIRST' | 'LAST',
        list: parseExprBlock(getInputBlock(block, 'VALUE')),
        item: parseExprBlock(getInputBlock(block, 'FIND')),
      };
    }
    case 'robProcedures_callreturn': {
      const name = getExtraStateString(block, 'name', getFieldString(block, 'NAME', 'func'));
      const args = parseCallArgs(block);
      return {
        kind: 'MethodCallExpr',
        meta,
        name,
        args,
        // `output_type` is the legacy mutation attribute, also used by the Blockly block.
        returnType: normalizeDataType(
          getExtraStateString(
            block,
            'output_type',
            getExtraStateString(block, 'outputType', 'NUMBER'),
          ),
        ),
      };
    }
    case 'robSensors_get_outputneuron_val': {
      return {
        kind: 'NnGetOutputNeuronExpr',
        meta,
        neuronName: getFieldString(block, 'NAME', 'o1'),
      };
    }
    case 'robSensors_get_weight': {
      return {
        kind: 'NnGetWeightExpr',
        meta,
        fromNeuron: getFieldString(block, 'FROM', 'i1'),
        toNeuron: getFieldString(block, 'TO', 'o1'),
      };
    }
    case 'robSensors_get_bias': {
      return {
        kind: 'NnGetBiasExpr',
        meta,
        neuronName: getFieldString(block, 'NAME', 'o1'),
      };
    }
    default: {
      // Check for sensor blocks (`robSensors_*_getSample` or `robSensors_getSample`)
      if (t.startsWith('robSensors_')) {
        if (t === 'robSensors_getSample') {
          const sensorTypeAndMode = getFieldString(block, 'SENSORTYPE', 'ULTRASONIC_DISTANCE');
          const [sensorType, ...modeParts] = sensorTypeAndMode.split('_');
          const mode = modeParts.join('_') || getFieldString(block, 'MODE', 'DISTANCE');
          const port = getFieldString(block, 'SENSORPORT', '1');
          const slot = getFieldString(block, 'SLOT', '');
          return {
            kind: 'SensorExpr',
            meta,
            sensorType: sensorType.toUpperCase(),
            mode: mode.toUpperCase(),
            port: port || 'NO_PORT',
            slot: slot || undefined,
          };
        }
        const match = /^robSensors_([a-zA-Z0-9]+)_getSample$/.exec(t);
        if (match) {
          const rawSensor = match[1].toUpperCase();
          const sensorMap: Record<string, string> = {
            COLOUR: 'COLOR',
            COLOR: 'COLOR',
            ULTRASONIC: 'ULTRASONIC',
            TOUCH: 'TOUCH',
            GYRO: 'GYRO',
            INFRARED: 'INFRARED',
            LIGHT: 'LIGHT',
            COMPASS: 'COMPASS',
            ENCODER: 'ENCODER',
            KEY: 'KEYS',
            KEYS: 'KEYS',
            TIMER: 'TIMER',
            SOUND: 'SOUND',
            TEMPERATURE: 'TEMPERATURE',
            PIN: 'PIN',
            PINTOUCH: 'PINTOUCH',
            GESTURE: 'GESTURE',
            ODOMETRY: 'ODOMETRY',
            OPTICAL: 'OPTICAL',
          };
          const sensorType = sensorMap[rawSensor] ?? rawSensor;
          const defaultMode = sensorType === 'KEYS' ? 'PRESSED' : 'VALUE';
          const mode = getFieldString(block, 'MODE', defaultMode).toUpperCase();
          const port = getFieldString(block, 'SENSORPORT', 'NO_PORT');
          const slot = getFieldString(block, 'SLOT', '');
          if (sensorType === 'PIN') {
            return {
              kind: 'PinReadExpr',
              meta,
              pin: port,
              mode: (mode as ExprField<'PinReadExpr', 'mode'>) || 'DIGITAL',
            };
          }
          return {
            kind: 'SensorExpr',
            meta,
            sensorType,
            mode,
            port,
            slot: slot || undefined,
          };
        }
      }
      if (t.startsWith('pxt_')) {
        return {
          kind: 'CustomExtensionExpr',
          meta,
          extensionId: getExtraStateString(block, 'extensionId', 'pxt'),
          symbol: getExtraStateString(block, 'symbol', t),
          args: { ...(block.fields as Record<string, string | number | boolean> | undefined) },
          codeTemplate: block.extraState?.codeTemplate as
            | { cpp?: string; python?: string }
            | undefined,
        };
      }
      return defaultNumConst(0);
    }
  }
}

export function parseStatementChain(firstBlock: BlocklyBlockState | undefined): NepoStmt[] {
  const stmts: NepoStmt[] = [];
  let current = firstBlock;
  while (current) {
    if (current.enabled !== false) {
      const parsed = parseSingleStatement(current);
      if (parsed) {
        stmts.push(parsed);
      }
    }
    current = current.next?.block;
  }
  return stmts;
}

function parseSingleStatement(block: BlocklyBlockState): NepoStmt | null {
  const meta = extractMeta(block);
  const t = block.type;

  switch (t) {
    case 'variables_set': {
      return {
        kind: 'AssignStmt',
        meta,
        varName: getFieldString(block, 'VAR'),
        expr: parseExprBlock(getInputBlock(block, 'VALUE')),
      };
    }
    case 'robLocalVariables_declare': {
      return {
        kind: 'VarDeclarationStmt',
        meta,
        name: getFieldString(block, 'VAR', 'item'),
        varType: normalizeDataType(getFieldString(block, 'TYPE', 'NUMBER')),
        value: parseExprBlock(getInputBlock(block, 'VALUE')),
      };
    }
    case 'robControls_if':
    case 'robControls_ifElse':
    case 'controls_if': {
      const branches: Array<{ condition: NepoExpr; statements: NepoStmt[] }> = [];
      const elseIfCount = Number(block.extraState?.elseIfCount ?? 0);
      for (let i = 0; i <= Math.max(elseIfCount, 8); i++) {
        const condBlock = getInputBlock(block, `IF${i}`);
        const doBlock = getInputBlock(block, `DO${i}`);
        if (condBlock || doBlock || i === 0) {
          if (i > 0 && !condBlock && !doBlock) {
            continue;
          }
          branches.push({
            condition: parseExprBlock(condBlock ?? defaultBoolConst(true)),
            statements: parseStatementChain(doBlock),
          });
        }
      }
      const elseBlock = getInputBlock(block, 'ELSE');
      return {
        kind: 'IfStmt',
        meta,
        branches,
        elseStatements: parseStatementChain(elseBlock),
      };
    }
    case 'robControls_loopForever':
    case 'robControls_loopForever_ardu': {
      return {
        kind: 'RepeatStmt',
        meta,
        mode: 'FOREVER',
        statements: parseStatementChain(getInputBlock(block, 'DO')),
      };
    }
    case 'controls_repeat_ext':
    case 'robControls_repeat_ext': {
      return {
        kind: 'RepeatStmt',
        meta,
        mode: 'TIMES',
        times: parseExprBlock(getInputBlock(block, 'TIMES')),
        statements: parseStatementChain(getInputBlock(block, 'DO')),
      };
    }
    case 'controls_whileUntil':
    case 'robControls_whileUntil': {
      const mode =
        getFieldString(block, 'MODE', 'WHILE').toUpperCase() === 'UNTIL' ? 'UNTIL' : 'WHILE';
      return {
        kind: 'RepeatStmt',
        meta,
        mode,
        condition: parseExprBlock(getInputBlock(block, 'BOOL') ?? defaultBoolConst(true)),
        statements: parseStatementChain(getInputBlock(block, 'DO')),
      };
    }
    case 'robControls_for':
    case 'controls_for': {
      return {
        kind: 'RepeatStmt',
        meta,
        mode: 'FOR',
        varName: getFieldString(block, 'VAR', 'i'),
        varType: 'NUMBER',
        from: parseExprBlock(getInputBlock(block, 'FROM') ?? defaultNumConst(0)),
        to: parseExprBlock(getInputBlock(block, 'TO') ?? defaultNumConst(10)),
        step: parseExprBlock(getInputBlock(block, 'BY') ?? defaultNumConst(1)),
        statements: parseStatementChain(getInputBlock(block, 'DO')),
      };
    }
    case 'robControls_forEach':
    case 'controls_forEach': {
      return {
        kind: 'RepeatStmt',
        meta,
        mode: 'FOR_EACH',
        varName: getFieldString(block, 'VAR', 'item'),
        varType: normalizeDataType(getFieldString(block, 'TYPE', 'NUMBER')),
        listExpr: parseExprBlock(getInputBlock(block, 'LIST')),
        statements: parseStatementChain(getInputBlock(block, 'DO')),
      };
    }
    case 'robControls_wait':
    case 'robControls_wait_for': {
      const branches: Array<{ condition: NepoExpr; statements: NepoStmt[] }> = [];
      const waitCount = Number(block.extraState?.waitCount ?? 0);
      for (let i = 0; i <= Math.max(waitCount, 8); i++) {
        const condBlock = getInputBlock(block, `WAIT${i}`);
        const doBlock = getInputBlock(block, `DO${i}`);
        if (condBlock || doBlock || i === 0) {
          if (i > 0 && !condBlock && !doBlock) {
            continue;
          }
          branches.push({
            condition: parseExprBlock(condBlock ?? defaultBoolConst(true)),
            statements: parseStatementChain(doBlock),
          });
        }
      }
      return { kind: 'WaitStmt', meta, branches };
    }
    case 'robControls_wait_time': {
      return {
        kind: 'WaitTimeStmt',
        meta,
        durationMs: parseExprBlock(getInputBlock(block, 'WAIT') ?? defaultNumConst(500)),
      };
    }
    case 'controls_flow_statements': {
      const mode =
        getFieldString(block, 'FLOW', 'BREAK').toUpperCase() === 'CONTINUE' ? 'CONTINUE' : 'BREAK';
      return { kind: 'FlowControlStmt', meta, mode };
    }
    case 'math_change': {
      return {
        kind: 'MathChangeStmt',
        meta,
        varName: getFieldString(block, 'VAR'),
        delta: parseExprBlock(getInputBlock(block, 'DELTA') ?? defaultNumConst(1)),
      };
    }
    case 'robText_append': {
      return {
        kind: 'TextAppendStmt',
        meta,
        varName: getFieldString(block, 'VAR'),
        text: parseExprBlock(getInputBlock(block, 'TEXT') ?? defaultStringConst('')),
      };
    }
    case 'robLists_setIndex':
    case 'lists_setIndex': {
      return {
        kind: 'ListSetIndexStmt',
        meta,
        op: getFieldString(block, 'MODE', 'SET') as 'SET' | 'INSERT' | 'REMOVE',
        position: getFieldString(block, 'WHERE', 'FROM_START') as StmtField<
          'ListSetIndexStmt',
          'position'
        >,
        list: parseExprBlock(getInputBlock(block, 'LIST')),
        index: getInputBlock(block, 'AT') ? parseExprBlock(getInputBlock(block, 'AT')) : undefined,
        value: getInputBlock(block, 'TO') ? parseExprBlock(getInputBlock(block, 'TO')) : undefined,
      };
    }
    // Differential Drive Actions
    case 'robActions_motorDiff_on':
    case 'robActions_motorDiff_on_for': {
      const direction =
        getFieldString(block, 'DIRECTION', 'FOREWARD').toUpperCase() === 'BACKWARD'
          ? 'BACKWARD'
          : 'FOREWARD';
      const actorPort = getFieldString(block, 'ACTORPORT', '');
      return {
        kind: 'DriveActionStmt',
        meta,
        direction,
        speed: parseExprBlock(getInputBlock(block, 'POWER') ?? defaultNumConst(50)),
        distance: getInputBlock(block, 'DISTANCE')
          ? parseExprBlock(getInputBlock(block, 'DISTANCE'))
          : undefined,
        actorPort: actorPort || undefined,
      };
    }
    case 'robActions_motorDiff_curve':
    case 'robActions_motorDiff_curve_for': {
      const direction =
        getFieldString(block, 'DIRECTION', 'FOREWARD').toUpperCase() === 'BACKWARD'
          ? 'BACKWARD'
          : 'FOREWARD';
      const actorPort = getFieldString(block, 'ACTORPORT', '');
      return {
        kind: 'CurveActionStmt',
        meta,
        direction,
        speedLeft: parseExprBlock(getInputBlock(block, 'POWER_LEFT') ?? defaultNumConst(30)),
        speedRight: parseExprBlock(getInputBlock(block, 'POWER_RIGHT') ?? defaultNumConst(60)),
        distance: getInputBlock(block, 'DISTANCE')
          ? parseExprBlock(getInputBlock(block, 'DISTANCE'))
          : undefined,
        actorPort: actorPort || undefined,
      };
    }
    case 'robActions_motorDiff_turn':
    case 'robActions_motorDiff_turn_for': {
      const direction =
        getFieldString(block, 'DIRECTION', 'RIGHT').toUpperCase() === 'LEFT' ? 'LEFT' : 'RIGHT';
      const actorPort = getFieldString(block, 'ACTORPORT', '');
      return {
        kind: 'TurnActionStmt',
        meta,
        direction,
        speed: parseExprBlock(getInputBlock(block, 'POWER') ?? defaultNumConst(50)),
        angle: getInputBlock(block, 'DEGREE')
          ? parseExprBlock(getInputBlock(block, 'DEGREE'))
          : undefined,
        actorPort: actorPort || undefined,
      };
    }
    case 'robActions_motorDiff_stop': {
      const actorPort = getFieldString(block, 'ACTORPORT', '');
      return {
        kind: 'StopDriveStmt',
        meta,
        actorPort: actorPort || undefined,
      };
    }
    // Single Motor & Servo Actions
    case 'robActions_motor_on':
    case 'robActions_motor_on_for':
    case 'robActions_motor_on_for_ardu':
    case 'robActions_servo_on_for_ardu':
    case 'mbedActions_motor_on': {
      const port = getFieldString(block, 'MOTORPORT', 'A');
      const isServo = t.includes('servo') || t === 'robActions_motor_on_for_ardu';
      const durationMode = getFieldString(
        block,
        'MOTORROTATION',
        'ROTATIONS',
      ).toUpperCase() as StmtField<'MotorOnActionStmt', 'durationMode'>;
      return {
        kind: 'MotorOnActionStmt',
        meta,
        port,
        speed: parseExprBlock(getInputBlock(block, 'POWER') ?? defaultNumConst(50)),
        durationMode: getInputBlock(block, 'VALUE') ? durationMode : undefined,
        durationValue: getInputBlock(block, 'VALUE')
          ? parseExprBlock(getInputBlock(block, 'VALUE'))
          : undefined,
        isServo,
      };
    }
    case 'robActions_motor_stop':
    case 'mbedActions_motor_stop': {
      return {
        kind: 'MotorStopActionStmt',
        meta,
        port: getFieldString(block, 'MOTORPORT', 'A'),
        mode: getFieldString(block, 'MODE', 'FLOAT') as 'FLOAT' | 'NONFLOAT',
      };
    }
    // Display Actions
    case 'robActions_display_text':
    case 'mbedActions_display_text': {
      return {
        kind: 'DisplayTextActionStmt',
        meta,
        mode:
          getFieldString(block, 'TYPE', 'TEXT').toUpperCase() === 'CHARACTER'
            ? 'CHARACTER'
            : 'TEXT',
        text: parseExprBlock(getInputBlock(block, 'OUT') ?? defaultStringConst('Hallo')),
        col: getInputBlock(block, 'COL') ? parseExprBlock(getInputBlock(block, 'COL')) : undefined,
        row: getInputBlock(block, 'ROW') ? parseExprBlock(getInputBlock(block, 'ROW')) : undefined,
        port: getFieldString(block, 'ACTORPORT', '') || undefined,
      };
    }
    case 'robActions_display_picture_new':
    case 'mbedActions_display_image': {
      return {
        kind: 'DisplayImageActionStmt',
        meta,
        mode:
          getFieldString(block, 'TYPE', 'IMAGE').toUpperCase() === 'ANIMATION'
            ? 'ANIMATION'
            : 'IMAGE',
        image: parseExprBlock(getInputBlock(block, 'VALUE')),
        port: getFieldString(block, 'ACTORPORT', '') || undefined,
      };
    }
    case 'robActions_display_clear':
    case 'mbedActions_display_clear': {
      return {
        kind: 'ClearDisplayActionStmt',
        meta,
        port: getFieldString(block, 'ACTORPORT', '') || undefined,
      };
    }
    // LED & Light Actions
    case 'robActions_led_on':
    case 'mbedActions_leds_on':
    case 'actions_rgbLed_on':
    case 'robActions_rgbLed_on': {
      return {
        kind: 'LedOnActionStmt',
        meta,
        port: getFieldString(block, 'ACTORPORT', 'R'),
        color: getInputBlock(block, 'COLOR')
          ? parseExprBlock(getInputBlock(block, 'COLOR'))
          : undefined,
        brightness: getInputBlock(block, 'BRIGHTNESS')
          ? parseExprBlock(getInputBlock(block, 'BRIGHTNESS'))
          : undefined,
        ledIndex: getInputBlock(block, 'LED')
          ? parseExprBlock(getInputBlock(block, 'LED'))
          : undefined,
      };
    }
    case 'robActions_led_off':
    case 'mbedActions_leds_off':
    case 'actions_rgbLed_off':
    case 'robActions_rgbLed_off': {
      return {
        kind: 'LedOffActionStmt',
        meta,
        port: getFieldString(block, 'ACTORPORT', 'R'),
        ledIndex: getInputBlock(block, 'LED')
          ? parseExprBlock(getInputBlock(block, 'LED'))
          : undefined,
      };
    }
    // The EV3 brick light
    case 'robActions_brickLight_on':
      return {
        kind: 'StatusLightActionStmt',
        meta,
        port: EV3_BRICK_LIGHT_PORT,
        mode: getFieldString(block, 'MODE', 'ON') as StmtField<'StatusLightActionStmt', 'mode'>,
        color: getFieldString(block, 'COLOUR', 'GREEN') as StmtField<
          'StatusLightActionStmt',
          'color'
        >,
      };
    case 'robActions_brickLight_off':
      return {
        kind: 'StatusLightActionStmt',
        meta,
        port: EV3_BRICK_LIGHT_PORT,
        mode: getFieldString(block, 'MODE', 'OFF') === 'RESET' ? 'RESET' : 'OFF',
      };
    // Sound Actions
    case 'robActions_play_tone':
    case 'mbedActions_play_tone': {
      return {
        kind: 'ToneActionStmt',
        meta,
        frequency: parseExprBlock(getInputBlock(block, 'FREQUENCE') ?? defaultNumConst(300)),
        duration: parseExprBlock(getInputBlock(block, 'DURATION') ?? defaultNumConst(100)),
        port: getFieldString(block, 'ACTORPORT', '') || undefined,
      };
    }
    case 'robActions_play_note':
    case 'mbedActions_play_note': {
      return {
        kind: 'PlayNoteActionStmt',
        meta,
        frequency: Number(getFieldString(block, 'FREQUENCE', '261.626')),
        duration: Number(getFieldString(block, 'DURATION', '500')),
        port: getFieldString(block, 'ACTORPORT', '') || undefined,
      };
    }
    case 'robActions_play_file': {
      return {
        kind: 'PlayFileActionStmt',
        meta,
        fileName: getFieldString(block, 'FILE', '1'),
        port: getFieldString(block, 'ACTORPORT', '') || undefined,
      };
    }
    case 'robActions_play_setVolume': {
      return {
        kind: 'SetVolumeActionStmt',
        meta,
        volume: parseExprBlock(getInputBlock(block, 'VOLUME') ?? defaultNumConst(50)),
        port: getFieldString(block, 'ACTORPORT', '') || undefined,
      };
    }
    case 'robActions_sayText':
    case 'robActions_sayText_parameters': {
      return {
        kind: 'SayTextActionStmt',
        meta,
        text: parseExprBlock(getInputBlock(block, 'OUT') ?? defaultStringConst('Hello')),
        speed: getInputBlock(block, 'VOICESPEED')
          ? parseExprBlock(getInputBlock(block, 'VOICESPEED'))
          : undefined,
        pitch: getInputBlock(block, 'VOICEPITCH')
          ? parseExprBlock(getInputBlock(block, 'VOICEPITCH'))
          : undefined,
      };
    }
    // Pin & Serial Actions
    case 'robActions_write_pin':
    case 'mbedActions_write_to_pin': {
      return {
        kind: 'PinWriteActionStmt',
        meta,
        pin: getFieldString(block, 'PIN', '0'),
        mode:
          getFieldString(block, 'VALUETYPE', 'DIGITAL').toUpperCase() === 'ANALOG'
            ? 'ANALOG'
            : 'DIGITAL',
        value: parseExprBlock(getInputBlock(block, 'VALUE') ?? defaultNumConst(1)),
      };
    }
    case 'robActions_serial_print': {
      return {
        kind: 'SerialWriteActionStmt',
        meta,
        value: parseExprBlock(getInputBlock(block, 'OUT') ?? defaultStringConst('')),
      };
    }
    // Sensor Resets
    case 'robSensors_encoder_reset':
    case 'robSensors_gyro_reset':
    case 'robSensors_timer_reset':
    case 'robSensors_odometry_reset': {
      const sensorType = t.includes('encoder')
        ? 'ENCODER'
        : t.includes('gyro')
          ? 'GYRO'
          : t.includes('odometry')
            ? 'ODOMETRY'
            : 'TIMER';
      return {
        kind: 'SensorResetStmt',
        meta,
        sensorType,
        port: getFieldString(block, 'SENSORPORT', '1'),
        slot: getFieldString(block, 'SLOT', '') || undefined,
      };
    }
    // Procedure Calls & Returns
    case 'robProcedures_callnoreturn': {
      const name = getExtraStateString(block, 'name', getFieldString(block, 'NAME', 'func'));
      const args = parseCallArgs(block);
      return { kind: 'MethodCallVoidStmt', meta, name, args };
    }
    case 'robProcedures_ifreturn': {
      return {
        kind: 'MethodReturnStmt',
        meta,
        condition: getInputBlock(block, 'CONDITION')
          ? parseExprBlock(getInputBlock(block, 'CONDITION'))
          : undefined,
        returnValue: getInputBlock(block, 'VALUE')
          ? parseExprBlock(getInputBlock(block, 'VALUE'))
          : undefined,
      };
    }
    // Neural Network (`xNN`) Statements
    case 'robActions_nnstep': {
      return { kind: 'NnStepStmt', meta };
    }
    case 'robActions_set_inputneuron_val': {
      return {
        kind: 'NnSetInputNeuronStmt',
        meta,
        neuronName: getFieldString(block, 'NAME', 'i1'),
        value: parseExprBlock(getInputBlock(block, 'VALUE') ?? defaultNumConst(0)),
      };
    }
    case 'robActions_set_weight': {
      return {
        kind: 'NnSetWeightStmt',
        meta,
        fromNeuron: getFieldString(block, 'FROM', 'i1'),
        toNeuron: getFieldString(block, 'TO', 'o1'),
        value: parseExprBlock(getInputBlock(block, 'VALUE') ?? defaultNumConst(0)),
      };
    }
    case 'robActions_set_bias': {
      return {
        kind: 'NnSetBiasStmt',
        meta,
        neuronName: getFieldString(block, 'NAME', 'o1'),
        value: parseExprBlock(getInputBlock(block, 'VALUE') ?? defaultNumConst(0)),
      };
    }
    default: {
      if (t.startsWith('pxt_')) {
        return {
          kind: 'CustomExtensionStmt',
          meta,
          extensionId: getExtraStateString(block, 'extensionId', 'pxt'),
          symbol: getExtraStateString(block, 'symbol', t),
          args: { ...(block.fields as Record<string, string | number | boolean> | undefined) },
          codeTemplate: block.extraState?.codeTemplate as
            | { cpp?: string; python?: string }
            | undefined,
        };
      }
      return null;
    }
  }
}

function parseGlobalDeclarations(firstBlock: BlocklyBlockState | undefined): NepoVarDecl[] {
  const vars: NepoVarDecl[] = [];
  let current = firstBlock;
  while (current) {
    if (current.type === 'robGlobalVariables_declare' && current.enabled !== false) {
      vars.push({
        meta: extractMeta(current),
        name: getFieldString(current, 'VAR', 'item'),
        varType: normalizeDataType(getFieldString(current, 'TYPE', 'NUMBER')),
        value: getInputBlock(current, 'VALUE')
          ? parseExprBlock(getInputBlock(current, 'VALUE'))
          : undefined,
      });
    }
    current = current.next?.block;
  }
  return vars;
}

function parseMethodDeclaration(block: BlocklyBlockState): NepoMethodDecl {
  const meta = extractMeta(block);
  const name = getFieldString(block, 'NAME', 'doSomething');
  const returnType =
    block.type === 'robProcedures_defreturn'
      ? normalizeDataType(
          getFieldString(block, 'TYPE', getExtraStateString(block, 'returnType', 'NUMBER')),
        )
      : 'VOID';

  const parameters: NepoMethodParam[] = [];
  let paramBlock = getInputBlock(block, 'ST');
  while (paramBlock) {
    if (paramBlock.type === 'robLocalVariables_declare') {
      parameters.push({
        name: getFieldString(paramBlock, 'VAR', 'x'),
        paramType: normalizeDataType(getFieldString(paramBlock, 'TYPE', 'NUMBER')),
      });
    }
    paramBlock = paramBlock.next?.block;
  }

  const statements = parseStatementChain(getInputBlock(block, 'STACK'));
  const returnExpr =
    block.type === 'robProcedures_defreturn' && getInputBlock(block, 'RETURN')
      ? parseExprBlock(getInputBlock(block, 'RETURN'))
      : undefined;

  return {
    meta,
    name,
    parameters,
    returnType,
    statements,
    returnExpr,
  };
}

/** Converts a Blockly workspace state into a `NepoProgram` AST. */
export function parseBlocklyWorkspaceToAst(
  workspace: BlocklyWorkspaceState,
  defaultRobot: RobotId = DEFAULT_ROBOT_ID,
): NepoProgram {
  const topBlocks = workspace.blocks?.blocks ?? [];
  const startBlock =
    topBlocks.find((b) => b.type === 'robControls_start' || b.type === 'robControls_start_ardu') ??
    topBlocks[0];

  const startMeta: NepoSourceMeta = startBlock
    ? extractMeta(startBlock)
    : { blockId: 'start-default', blockType: 'robControls_start' };

  const globalVariables = startBlock
    ? parseGlobalDeclarations(getInputBlock(startBlock, 'ST'))
    : [];

  const mainStatements = startBlock ? parseStatementChain(startBlock.next?.block) : [];
  const arduinoLoopStatements =
    startBlock?.type === 'robControls_start_ardu'
      ? parseStatementChain(getInputBlock(startBlock, 'DO'))
      : undefined;

  const methods: NepoMethodDecl[] = [];
  for (const b of topBlocks) {
    if (
      (b.type === 'robProcedures_defnoreturn' || b.type === 'robProcedures_defreturn') &&
      b.enabled !== false
    ) {
      methods.push(parseMethodDeclaration(b));
    }
  }

  // Imported programs may name retired robots.
  const robot = workspace.edulabMeta?.robot;
  return {
    robot: isRobotId(robot) ? robot : defaultRobot,
    startMeta,
    neuralNetwork: workspace.edulabMeta?.neuralNetwork,
    globalVariables,
    methods,
    mainStatements,
    arduinoLoopStatements,
  };
}
