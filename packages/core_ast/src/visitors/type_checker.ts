/** Type rules of blocks: the type of each expression and the types each input accepts. */
import type { CodegenFeature } from '@edulab/protocol';
import type { BinaryOp, NepoDataType, NepoExpr, NepoProgram, NepoStmt } from '../ast/nodes.js';
import { isEmptyInput, isNepoExpr } from '../ast/children.js';

/** What an input accepts: one data type, any simple value, or any list. */
export type ExpectedType = NepoDataType | 'PRIM' | 'ARRAY';

/** Parameter and return types of a function. */
export interface MethodSignature {
  parameters: readonly NepoDataType[];
  returnType: NepoDataType;
}

/** The types known at a place in the program. */
export interface TypeScope {
  variables: ReadonlyMap<string, NepoDataType>;
  methods: ReadonlyMap<string, MethodSignature>;
  /** Return type of the enclosing function; `undefined` outside of functions. */
  returnType?: NepoDataType;
  /** The robot's codegen features, which decide the type of some sensors. */
  features?: readonly CodegenFeature[];
}

/** A block whose type does not fit where it is used. */
export interface TypeMismatch {
  blockId: string;
  expected: ExpectedType;
  actual: NepoDataType;
  /** The variable of a block that names it in a field, e.g. the change block. */
  variable?: string;
}

/** Element types and the list types holding them. */
const LIST_TYPES: ReadonlyArray<readonly [element: NepoDataType, list: NepoDataType]> = [
  ['NUMBER', 'ARRAY_NUMBER'],
  ['STRING', 'ARRAY_STRING'],
  ['BOOLEAN', 'ARRAY_BOOLEAN'],
  ['COLOUR', 'ARRAY_COLOUR'],
  ['IMAGE', 'ARRAY_IMAGE'],
  ['CONNECTION', 'ARRAY_CONNECTION'],
];

const listOf = (element: NepoDataType): NepoDataType =>
  LIST_TYPES.find(([e]) => e === element)?.[1] ?? 'ANY';

const elementOf = (list: NepoDataType): NepoDataType =>
  LIST_TYPES.find(([, l]) => l === list)?.[0] ?? 'ANY';

/** The type of a ternary branch; an empty one takes the type of the other branch. */
const branchType = (expr: NepoExpr, scope: TypeScope): NepoDataType =>
  isEmptyInput(expr) ? 'ANY' : expressionType(expr, scope);

/** Whether a value of type `actual` fits where `expected` is accepted. */
function fitsType(actual: NepoDataType, expected: ExpectedType): boolean {
  if (actual === 'ANY' || expected === 'ANY' || expected === 'VOID') return true;
  if (expected === 'PRIM')
    return actual === 'NUMBER' || actual === 'BOOLEAN' || actual === 'STRING';
  if (expected === 'ARRAY') return elementOf(actual) !== 'ANY';
  return actual === expected;
}

/** Results of sensors by type, and by mode where the mode decides it. */
// Keyed by string, as sensor types and modes come from block fields.
const SENSOR_TYPES: Partial<Record<string, NepoDataType | Partial<Record<string, NepoDataType>>>> =
  {
    // Touch sensors without a mode are pressed or not; SPIKE's also measure the force.
    TOUCH: { VALUE: 'BOOLEAN', PRESSED: 'BOOLEAN', FORCE: 'NUMBER' },
    KEYS: 'BOOLEAN',
    PINTOUCH: 'BOOLEAN',
    COLOR: {
      COLOUR: 'COLOUR',
      LIGHT: 'NUMBER',
      AMBIENTLIGHT: 'NUMBER',
      REDCHANNEL: 'NUMBER',
      GREENCHANNEL: 'NUMBER',
      BLUECHANNEL: 'NUMBER',
      RGB: 'ARRAY_NUMBER',
      DISTANCE: 'NUMBER',
    },
    GESTURE: 'BOOLEAN',
    ULTRASONIC: { DISTANCE: 'NUMBER' },
    INFRARED: 'NUMBER',
    IRREMOTE: 'BOOLEAN',
    LIGHT: 'NUMBER',
    GYRO: 'NUMBER',
    COMPASS: 'NUMBER',
    HT_COLOR: { COLOUR: 'COLOUR', LIGHT: 'NUMBER', AMBIENTLIGHT: 'NUMBER', RGB: 'ARRAY_NUMBER' },
    IRSEEKER: 'NUMBER',
    TEMPERATURE: 'NUMBER',
    SOUND: 'NUMBER',
    ENCODER: 'NUMBER',
    TIMER: 'NUMBER',
    ACCELEROMETER: 'NUMBER',
    HUMIDITY: 'NUMBER',
    MOISTURE: 'NUMBER',
    TCS3472: { COLOUR: 'COLOUR', LIGHT: 'NUMBER', RGB: 'ARRAY_NUMBER' },
    DROP: 'NUMBER',
    MOTION: 'BOOLEAN',
    PULSE: 'NUMBER',
    POTENTIOMETER: 'NUMBER',
    RFID: { IDONE: 'STRING', PRESENCE: 'BOOLEAN' },
  };

function sensorType(sensor: string, mode: string, scope: TypeScope): NepoDataType {
  // A side of a two-sided line follower sees a line or not.
  if (sensor === 'INFRARED' && scope.features?.includes('line-sides')) return 'BOOLEAN';
  // An IR receiver wired to a board's pin got a code or not.
  if (sensor === 'INFRARED' && mode === 'PRESENCE' && scope.features?.includes('wired-parts')) {
    return 'BOOLEAN';
  }
  // Seeking beacons gives the heading and distance of each of the 4 channels.
  if (sensor === 'INFRARED' && mode === 'PRESENCE') return 'ARRAY_NUMBER';
  const type = SENSOR_TYPES[sensor];
  return (typeof type === 'object' ? type[mode] : type) ?? 'ANY';
}

const ARITHMETIC_OPS: ReadonlySet<BinaryOp> = new Set<BinaryOp>([
  'ADD',
  'MINUS',
  'MULTIPLY',
  'DIVIDE',
  'MOD',
  'POWER',
]);

/** The type of `expr`, or `ANY` if it is not known. */
export function expressionType(expr: NepoExpr, scope: TypeScope): NepoDataType {
  switch (expr.kind) {
    case 'NumConst':
    case 'MathConst':
    case 'MathSingleExpr':
    case 'MathConstrainExpr':
    case 'MathRandomIntExpr':
    case 'MathRandomFloatExpr':
    case 'MathOnListExpr':
    case 'TextToNumberExpr':
    case 'CharCodeExpr':
    case 'ListLengthExpr':
    case 'ListIndexOfExpr':
    case 'PinReadExpr':
    case 'NnGetOutputNeuronExpr':
    case 'NnGetWeightExpr':
    case 'NnGetBiasExpr':
      return 'NUMBER';
    case 'BoolConst':
    case 'MathPropExpr':
    case 'ListIsEmptyExpr':
      return 'BOOLEAN';
    case 'StringConst':
    case 'TextJoinExpr':
    case 'NumberCastExpr':
      return 'STRING';
    case 'ColorConst':
    case 'RgbColorExpr':
      return 'COLOUR';
    case 'ImageConst':
    case 'ImageInvertExpr':
    case 'ImageShiftExpr':
      return 'IMAGE';
    case 'VarRef':
      return scope.variables.get(expr.name) ?? 'ANY';
    case 'BinaryExpr':
      return ARITHMETIC_OPS.has(expr.op) ? 'NUMBER' : 'BOOLEAN';
    case 'UnaryExpr':
      return expr.op === 'NEG' ? 'NUMBER' : 'BOOLEAN';
    case 'TernaryExpr': {
      const thenType = branchType(expr.thenExpr, scope);
      return thenType === 'ANY' ? branchType(expr.elseExpr, scope) : thenType;
    }
    case 'ListCreateExpr':
    case 'ListRepeatExpr':
      return listOf(expr.itemType);
    case 'ListGetIndexExpr':
      return elementOf(expressionType(expr.list, scope));
    case 'ListGetSublistExpr':
      return expressionType(expr.list, scope);
    case 'SensorExpr':
      return sensorType(expr.sensorType, expr.mode, scope);
    case 'MotorGetPowerExpr':
    case 'GetVolumeExpr':
    case 'DisplayGetPixelExpr':
    case 'DisplayGetBrightnessExpr':
      return 'NUMBER';
    case 'BluetoothConnectExpr':
    case 'BluetoothWaitForConnectionExpr':
      return 'CONNECTION';
    case 'BluetoothReceiveExpr':
      return 'STRING';
    case 'BluetoothCheckConnectExpr':
      return 'BOOLEAN';
    case 'RadioReceiveExpr':
      return expr.dataType;
    case 'IrReceiveExpr':
      return expr.dataType;
    case 'RecallExpr':
      return 'NUMBER';
    case 'RadioRssiExpr':
      return 'NUMBER';
    case 'MethodCallExpr':
      return scope.methods.get(expr.name)?.returnType ?? expr.returnType;
    case 'NullConst':
    case 'UnknownExpr':
    case 'CustomExtensionExpr':
      return 'ANY';
  }
}

/** Collects the type mismatches of a statement or expression and the blocks inside it. */
class TypeWalker {
  readonly mismatches: TypeMismatch[] = [];

  /** Checks that `expr` fits `expected`, then checks its own inputs. */
  expr(expr: NepoExpr | undefined, expected: ExpectedType, scope: TypeScope): void {
    if (!expr || expr.meta.disabled || isEmptyInput(expr)) return;
    const actual = expressionType(expr, scope);
    if (!fitsType(actual, expected)) {
      this.mismatches.push({ blockId: expr.meta.blockId, expected, actual });
    }
    this.exprInputs(expr, scope);
  }

  private exprInputs(expr: NepoExpr, scope: TypeScope): void {
    switch (expr.kind) {
      case 'RgbColorExpr':
        for (const channel of [expr.r, expr.g, expr.b, expr.a]) this.expr(channel, 'NUMBER', scope);
        break;
      case 'BinaryExpr':
        if (expr.op === 'EQ' || expr.op === 'NEQ') {
          this.expr(expr.left, 'ANY', scope);
          this.expr(expr.right, expressionType(expr.left, scope), scope);
        } else {
          const operand = expr.op === 'AND' || expr.op === 'OR' ? 'BOOLEAN' : 'NUMBER';
          this.expr(expr.left, operand, scope);
          this.expr(expr.right, operand, scope);
        }
        break;
      case 'UnaryExpr':
        this.expr(expr.expr, expr.op === 'NEG' ? 'NUMBER' : 'BOOLEAN', scope);
        break;
      case 'TernaryExpr': {
        this.expr(expr.condition, 'BOOLEAN', scope);
        // Each branch expects the other's type, but differing branches are only reported on ELSE.
        const thenType = branchType(expr.thenExpr, scope);
        const elseType = branchType(expr.elseExpr, scope);
        this.expr(expr.thenExpr, fitsType(elseType, thenType) ? elseType : 'ANY', scope);
        this.expr(expr.elseExpr, thenType, scope);
        break;
      }
      case 'MathSingleExpr':
        this.expr(expr.arg, 'NUMBER', scope);
        break;
      case 'MathPropExpr':
        this.expr(expr.arg1, 'NUMBER', scope);
        this.expr(expr.arg2, 'NUMBER', scope);
        break;
      case 'MathConstrainExpr':
        for (const e of [expr.value, expr.low, expr.high]) this.expr(e, 'NUMBER', scope);
        break;
      case 'MathRandomIntExpr':
        this.expr(expr.from, 'NUMBER', scope);
        this.expr(expr.to, 'NUMBER', scope);
        break;
      case 'MathOnListExpr':
        this.expr(expr.list, 'ARRAY_NUMBER', scope);
        break;
      case 'TextJoinExpr':
        for (const item of expr.items) this.expr(item, 'PRIM', scope);
        break;
      case 'NumberCastExpr':
        this.expr(expr.value, 'NUMBER', scope);
        break;
      case 'TextToNumberExpr':
        this.expr(expr.value, 'STRING', scope);
        break;
      case 'CharCodeExpr':
        this.expr(expr.text, 'STRING', scope);
        this.expr(expr.index, 'NUMBER', scope);
        break;
      case 'ListCreateExpr':
        for (const item of expr.items) this.expr(item, expr.itemType, scope);
        break;
      case 'ListRepeatExpr':
        this.expr(expr.item, expr.itemType, scope);
        this.expr(expr.count, 'NUMBER', scope);
        break;
      case 'ListLengthExpr':
      case 'ListIsEmptyExpr':
        this.expr(expr.list, 'ARRAY', scope);
        break;
      case 'ListGetIndexExpr':
        this.expr(expr.list, 'ARRAY', scope);
        this.expr(expr.index, 'NUMBER', scope);
        break;
      case 'ListGetSublistExpr':
        this.expr(expr.list, 'ARRAY', scope);
        this.expr(expr.fromIndex, 'NUMBER', scope);
        this.expr(expr.toIndex, 'NUMBER', scope);
        break;
      case 'ListIndexOfExpr':
        this.expr(expr.list, 'ARRAY', scope);
        this.expr(expr.item, elementOf(expressionType(expr.list, scope)), scope);
        break;
      case 'MethodCallExpr':
        this.args(expr.name, expr.args, scope);
        break;
      case 'BluetoothConnectExpr':
        this.expr(expr.address, 'PRIM', scope);
        break;
      case 'BluetoothReceiveExpr':
      case 'BluetoothCheckConnectExpr':
        this.expr(expr.connection, 'CONNECTION', scope);
        break;
      case 'CustomExtensionExpr':
        this.extensionArgs(expr.args, scope);
        break;
      case 'ImageInvertExpr':
        this.expr(expr.image, 'IMAGE', scope);
        break;
      case 'ImageShiftExpr':
        this.expr(expr.image, 'IMAGE', scope);
        this.expr(expr.count, 'NUMBER', scope);
        break;
      case 'DisplayGetPixelExpr':
        this.expr(expr.x, 'NUMBER', scope);
        this.expr(expr.y, 'NUMBER', scope);
        break;
      default:
        break;
    }
  }

  private args(method: string, args: readonly NepoExpr[], scope: TypeScope): void {
    const parameters = scope.methods.get(method)?.parameters ?? [];
    args.forEach((arg, i) => this.expr(arg, parameters[i] ?? 'ANY', scope));
  }

  private extensionArgs(
    args: Record<string, NepoExpr | string | number | boolean>,
    scope: TypeScope,
  ): void {
    for (const arg of Object.values(args)) {
      if (isNepoExpr(arg)) this.expr(arg, 'ANY', scope);
    }
  }

  /** Reports the variable of a block naming it in a field, if its type does not fit. */
  private variable(blockId: string, name: string, expected: ExpectedType, scope: TypeScope): void {
    const actual = scope.variables.get(name) ?? 'ANY';
    if (!fitsType(actual, expected)) {
      this.mismatches.push({ blockId, expected, actual, variable: name });
    }
  }

  stmts(stmts: readonly NepoStmt[], scope: TypeScope): void {
    for (const stmt of stmts) this.stmt(stmt, scope);
  }

  stmt(stmt: NepoStmt, scope: TypeScope): void {
    if (stmt.meta.disabled) return;
    const number = (...exprs: Array<NepoExpr | undefined>) => {
      for (const e of exprs) this.expr(e, 'NUMBER', scope);
    };
    switch (stmt.kind) {
      case 'AssignStmt':
        this.expr(stmt.expr, scope.variables.get(stmt.varName) ?? 'ANY', scope);
        break;
      case 'VarDeclarationStmt':
        this.expr(stmt.value, stmt.varType, scope);
        break;
      case 'IfStmt':
      case 'WaitStmt':
        for (const branch of stmt.branches) {
          this.expr(branch.condition, 'BOOLEAN', scope);
          this.stmts(branch.statements, scope);
        }
        if (stmt.kind === 'IfStmt') this.stmts(stmt.elseStatements, scope);
        break;
      case 'RepeatStmt': {
        this.expr(stmt.condition, 'BOOLEAN', scope);
        number(stmt.times, stmt.from, stmt.to, stmt.step);
        const varType = stmt.varType ?? 'NUMBER';
        this.expr(stmt.listExpr, listOf(varType), scope);
        const variables = new Map(scope.variables);
        if (stmt.varName !== undefined) variables.set(stmt.varName, varType);
        this.stmts(stmt.statements, { ...scope, variables });
        break;
      }
      case 'WaitTimeStmt':
        number(stmt.durationMs);
        break;
      case 'MathChangeStmt':
        this.variable(stmt.meta.blockId, stmt.varName, 'NUMBER', scope);
        number(stmt.delta);
        break;
      case 'TextAppendStmt':
        this.variable(stmt.meta.blockId, stmt.varName, 'STRING', scope);
        this.expr(stmt.text, 'PRIM', scope);
        break;
      case 'ListSetIndexStmt':
        this.expr(stmt.list, 'ARRAY', scope);
        number(stmt.index);
        this.expr(stmt.value, elementOf(expressionType(stmt.list, scope)), scope);
        break;
      case 'DriveActionStmt':
        number(stmt.speed, stmt.distance);
        break;
      case 'CurveActionStmt':
        number(stmt.speedLeft, stmt.speedRight, stmt.distance);
        break;
      case 'TurnActionStmt':
        number(stmt.speed, stmt.angle);
        break;
      case 'MotorOnActionStmt':
        number(stmt.speed, stmt.durationValue);
        break;
      case 'MotorPairOnActionStmt':
        number(stmt.speedA, stmt.speedB);
        break;
      case 'MotorSetPowerActionStmt':
        number(stmt.power);
        break;
      case 'BluetoothSendStmt':
        this.expr(stmt.message, 'PRIM', scope);
        this.expr(stmt.connection, 'CONNECTION', scope);
        break;
      case 'RadioSendStmt':
        this.expr(stmt.message, stmt.dataType, scope);
        break;
      case 'IrSendStmt':
        this.expr(stmt.message, stmt.dataType, scope);
        break;
      case 'RememberStmt':
        number(stmt.value);
        break;
      case 'RadioSetChannelStmt':
        number(stmt.channel);
        break;
      case 'OmniDriveActionStmt':
        number(stmt.xSpeed, stmt.ySpeed, stmt.thetaSpeed, stmt.distance);
        break;
      case 'DisplayTextActionStmt':
        this.expr(stmt.text, 'ANY', scope);
        number(stmt.col, stmt.row);
        break;
      case 'ShowPictureActionStmt':
        number(stmt.x, stmt.y);
        break;
      case 'DisplaySetBrightnessActionStmt':
        number(stmt.brightness);
        break;
      case 'DisplaySetPixelActionStmt':
        number(stmt.x, stmt.y, stmt.brightness);
        break;
      case 'FourDigitDisplayShowActionStmt':
        number(stmt.value, stmt.position);
        this.expr(stmt.colon, 'BOOLEAN', scope);
        break;
      case 'LedBarSetActionStmt':
        number(stmt.led, stmt.brightness);
        break;
      case 'DisplayImageActionStmt':
        this.expr(stmt.image, stmt.mode === 'ANIMATION' ? 'ARRAY_IMAGE' : 'IMAGE', scope);
        break;
      case 'LedOnActionStmt':
        this.expr(stmt.color, 'COLOUR', scope);
        number(stmt.brightness, stmt.ledIndex);
        break;
      case 'LedOffActionStmt':
        number(stmt.ledIndex);
        break;
      case 'ToneActionStmt':
        number(stmt.frequency, stmt.duration);
        break;
      case 'SetVolumeActionStmt':
        number(stmt.volume);
        break;
      case 'SayTextActionStmt':
        this.expr(stmt.text, 'PRIM', scope);
        number(stmt.speed, stmt.pitch);
        break;
      case 'PinWriteActionStmt':
        number(stmt.value);
        break;
      // Colours are printed too.
      case 'SerialWriteActionStmt': {
        const printed = expressionType(stmt.value, scope) === 'COLOUR' ? 'COLOUR' : 'PRIM';
        this.expr(stmt.value, printed, scope);
        break;
      }
      case 'MethodCallVoidStmt':
        this.args(stmt.name, stmt.args, scope);
        break;
      case 'MethodReturnStmt':
        this.expr(stmt.condition, 'BOOLEAN', scope);
        this.expr(stmt.returnValue, scope.returnType ?? 'ANY', scope);
        break;
      case 'NnSetInputNeuronStmt':
      case 'NnSetWeightStmt':
      case 'NnSetBiasStmt':
        number(stmt.value);
        break;
      case 'CustomExtensionStmt':
        this.extensionArgs(stmt.args, scope);
        break;
      default:
        break;
    }
  }
}

/** The type mismatches of a statement and the blocks inside it. */
export function statementTypeMismatches(stmt: NepoStmt, scope: TypeScope): TypeMismatch[] {
  const walker = new TypeWalker();
  walker.stmt(stmt, scope);
  return walker.mismatches;
}

/** The type mismatches of the blocks inside an expression; it may be used anywhere itself. */
export function expressionTypeMismatches(expr: NepoExpr, scope: TypeScope): TypeMismatch[] {
  const walker = new TypeWalker();
  walker.expr(expr, 'ANY', scope);
  return walker.mismatches;
}

/** The signatures of the program's functions. */
function methodSignatures(program: NepoProgram): Map<string, MethodSignature> {
  return new Map(
    program.methods.map((m) => [
      m.name,
      { parameters: m.parameters.map((p) => p.paramType), returnType: m.returnType },
    ]),
  );
}

/** The type mismatches of a whole program. */
export function checkProgramTypes(
  program: NepoProgram,
  features?: readonly CodegenFeature[],
): TypeMismatch[] {
  const walker = new TypeWalker();
  const methods = methodSignatures(program);
  const globals = new Map(program.globalVariables.map((v) => [v.name, v.varType]));
  const globalScope: TypeScope = { variables: globals, methods, features };

  for (const v of program.globalVariables) walker.expr(v.value, v.varType, globalScope);
  for (const m of program.methods) {
    const variables = new Map(globals);
    for (const p of m.parameters) variables.set(p.name, p.paramType);
    const scope: TypeScope = { variables, methods, returnType: m.returnType, features };
    walker.stmts(m.statements, scope);
    walker.expr(m.returnExpr, m.returnType, scope);
  }
  walker.stmts(program.mainStatements, globalScope);
  walker.stmts(program.arduinoLoopStatements ?? [], globalScope);
  return walker.mismatches;
}
