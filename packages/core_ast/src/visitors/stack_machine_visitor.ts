import type {
  ConfigurationModel,
  StackMachineInstruction,
  StackMachineProgram,
} from '@edulab/protocol';
import { C, INTERNAL_VARIABLE_PREFIX, Txt4SoundSchema } from '@edulab/protocol';
import type { NepoExpr, NepoNodeKind, NepoProgram, NepoStmt } from '../ast/nodes.js';
import { SPEECH_VOICES } from '../ast/speech_language.js';
import { ADDON_SENSOR_TYPES } from './codegens/calliope_addons.js';
import { runnableNeuralNetwork } from './codegens/neural_network.js';
import type { UnsupportedNode } from './codegens/unsupported.js';
import { UNKNOWN_KINDS } from './codegens/unsupported.js';

/** Node kinds the stack-machine generator (simulation) does not support. */
export const STACK_MACHINE_UNSUPPORTED_KINDS = [
  ...UNKNOWN_KINDS,
] as const satisfies readonly NepoNodeKind[];

/** Why the simulation runs a block only as a stand-in for the robot. */
export type RobotOnlyReason =
  | 'radio'
  | 'bluetooth'
  | 'extension'
  | 'irseeker'
  | 'pin-pulse'
  | 'addon'
  | 'accelerometer'
  | 'display-switch'
  | 'sound-file'
  | 'ir'
  | 'ir-code'
  | 'code-pad';

/** Why the simulation runs the node only as a stand-in, or `undefined` if it runs it fully. */
export function stackMachineRobotOnly(node: NepoExpr | NepoStmt): RobotOnlyReason | undefined {
  switch (node.kind) {
    // The simulated board has no other boards: messages reach no one and none arrive.
    case 'RadioSendStmt':
    case 'RadioSetChannelStmt':
    case 'RadioReceiveExpr':
    case 'RadioRssiExpr':
      return 'radio';
    // No robot in the scene faces another one's infrared receiver.
    case 'IrSendStmt':
    case 'IrReceiveExpr':
      return node.dataType === 'NUMBER' ? 'ir-code' : 'ir';
    // The scene has no other robots to connect to.
    case 'BluetoothConnectExpr':
    case 'BluetoothWaitForConnectionExpr':
    case 'BluetoothReceiveExpr':
    case 'BluetoothCheckConnectExpr':
    case 'BluetoothSendStmt':
      return 'bluetooth';
    // MakeCode extension blocks only provide C++ and Python code templates.
    case 'CustomExtensionExpr':
    case 'CustomExtensionStmt':
      return 'extension';
    // The simulated board has none of the Calliope's add-on modules.
    case 'MotionKitActionStmt':
    case 'FourDigitDisplayShowActionStmt':
    case 'FourDigitDisplayClearActionStmt':
    case 'LedBarSetActionStmt':
      return 'addon';
    // The simulated LED matrix has no pins to free.
    case 'SwitchLedMatrixActionStmt':
      return 'display-switch';
    // The simulation has no recordings of the TXT's sounds.
    case 'PlayFileActionStmt':
      return Txt4SoundSchema.safeParse(node.fileName).success ? 'sound-file' : undefined;
    case 'SensorExpr':
      // The scene has no infrared ball for the EV3 HiTechnic IR seeker to sense.
      if (node.sensorType === 'IRSEEKER') return 'irseeker';
      // The simulated robot has no code card on its code pad.
      if (node.sensorType === 'CODE') return 'code-pad';
      if (ADDON_SENSOR_TYPES.includes(node.sensorType)) return 'addon';
      // The simulated board knows its position, but not its acceleration.
      return node.sensorType === 'ACCELEROMETER' ? 'accelerometer' : undefined;
    // Simulated pins have a voltage but no pulses to time.
    case 'PinReadExpr':
      return node.mode === 'PULSEHIGH' || node.mode === 'PULSELOW' ? 'pin-pulse' : undefined;
    default:
      return undefined;
  }
}

const numConst = (value: number): NepoExpr => ({
  kind: 'NumConst',
  meta: { blockId: '', blockType: 'math_number' },
  value,
});

/** Whether a list position takes an index operand. */
const needsIndex = (position: string) => position === 'FROM_START' || position === 'FROM_END';

/** Compiles the program into the stack-machine bytecode of the simulation and the WeDo. */
export function generateStackMachineBytecode(
  program: NepoProgram,
  config?: ConfigurationModel,
): StackMachineProgram {
  const ops: StackMachineInstruction[] = [];
  /** The port of a configured motor or sensor, under which the simulation knows it; else `name`. */
  const portOf = (name: string): string => {
    const components = config?.components;
    const comp =
      (components && Object.hasOwn(components, name) ? components[name] : undefined) ??
      Object.values(components ?? {}).find((c) => c.name === name);
    return comp?.connections.PORT || name;
  };
  /** Unregulated motor blocks say so; the others are regulated. */
  const regulation = (node: { regulated?: boolean }) =>
    node.regulated === false ? { [C.REGULATED]: false } : {};
  /** The stop mode of a block that has one. */
  const stopMode = (mode: 'FLOAT' | 'NONFLOAT' | undefined) =>
    mode ? { [C.MODE]: mode === 'FLOAT' ? C.FLOAT : C.NONFLOAT } : {};
  const loopBreakTargets: number[][] = [];
  const loopContinueTargets: number[][] = [];
  /** Indices of the `call` ops per function name, patched with the function's start. */
  const callPatches = new Map<string, number[]>();

  function emit(op: StackMachineInstruction): number {
    const idx = ops.length;
    ops.push(op);
    return idx;
  }

  /** Pushes the constant `value` of the expression type `type`, for the block `blockId`. */
  function emitConst(type: string, value: number | string | boolean, blockId: string): void {
    emit({ opc: C.EXPR, [C.EXPR]: type, [C.VALUE]: value, [C.BLOCK_ID]: blockId });
  }

  const neuralNetwork = runnableNeuralNetwork(program);
  if (neuralNetwork) emit({ opc: C.NEURAL_NETWORK, [C.NEURAL_NETWORK]: neuralNetwork });

  function visitExpr(expr: NepoExpr): void {
    switch (expr.kind) {
      case 'NumConst':
        emit({
          opc: C.EXPR,
          [C.EXPR]: C.NUM_CONST,
          [C.VALUE]: expr.value,
          [C.BLOCK_ID]: expr.meta.blockId,
        });
        break;
      case 'BoolConst':
        emit({
          opc: C.EXPR,
          [C.EXPR]: C.BOOL_CONST,
          [C.VALUE]: expr.value,
          [C.BLOCK_ID]: expr.meta.blockId,
        });
        break;
      case 'StringConst':
        emit({
          opc: C.EXPR,
          [C.EXPR]: C.STRING_CONST,
          [C.VALUE]: expr.value,
          [C.BLOCK_ID]: expr.meta.blockId,
        });
        break;
      case 'ColorConst':
        emit({
          opc: C.EXPR,
          [C.EXPR]: C.COLOR_CONST,
          [C.VALUE]: expr.hexValue,
          [C.BLOCK_ID]: expr.meta.blockId,
        });
        break;
      case 'RgbColorExpr':
        visitExpr(expr.r);
        visitExpr(expr.g);
        visitExpr(expr.b);
        emit({ opc: C.EXPR, [C.EXPR]: C.RGB_COLOR_CONST, [C.BLOCK_ID]: expr.meta.blockId });
        break;
      case 'ImageConst':
        emit({
          opc: C.EXPR,
          [C.EXPR]: C.IMAGE_CONST,
          [C.VALUE]: expr.grid,
          [C.BLOCK_ID]: expr.meta.blockId,
        });
        break;
      case 'ImageInvertExpr':
        visitExpr(expr.image);
        emit({ opc: C.IMAGE_INVERT_ACTION, [C.BLOCK_ID]: expr.meta.blockId });
        break;
      case 'ImageShiftExpr':
        visitExpr(expr.image);
        visitExpr(expr.count);
        emit({
          opc: C.IMAGE_SHIFT_ACTION,
          [C.DIRECTION]: expr.direction.toLowerCase(),
          [C.BLOCK_ID]: expr.meta.blockId,
        });
        break;
      case 'NullConst':
        emit({ opc: C.EXPR, [C.EXPR]: C.NULL_CONST, [C.BLOCK_ID]: expr.meta.blockId });
        break;
      case 'MathConst':
        emit({
          opc: C.EXPR,
          [C.EXPR]: C.MATH_CONST,
          [C.VALUE]: expr.constant,
          [C.BLOCK_ID]: expr.meta.blockId,
        });
        break;
      case 'VarRef':
        emit({
          opc: C.EXPR,
          [C.EXPR]: C.VAR,
          [C.NAME]: expr.name,
          [C.BLOCK_ID]: expr.meta.blockId,
        });
        break;
      case 'BinaryExpr':
        visitExpr(expr.left);
        visitExpr(expr.right);
        emit({ opc: C.EXPR, [C.EXPR]: C.BINARY, [C.OP]: expr.op, [C.BLOCK_ID]: expr.meta.blockId });
        break;
      case 'UnaryExpr':
        visitExpr(expr.expr);
        emit({ opc: C.EXPR, [C.EXPR]: C.UNARY, [C.OP]: expr.op, [C.BLOCK_ID]: expr.meta.blockId });
        break;
      case 'TernaryExpr': {
        visitExpr(expr.condition);
        const jumpIfFalseIdx = emit({
          opc: C.JUMP,
          [C.CONDITIONAL]: false,
          [C.TARGET]: -1,
          [C.BLOCK_ID]: expr.meta.blockId,
        });
        visitExpr(expr.thenExpr);
        const jumpEndIdx = emit({ opc: C.JUMP, [C.CONDITIONAL]: C.ALWAYS, [C.TARGET]: -1 });
        ops[jumpIfFalseIdx][C.TARGET] = ops.length;
        visitExpr(expr.elseExpr);
        ops[jumpEndIdx][C.TARGET] = ops.length;
        break;
      }
      case 'MathSingleExpr':
        visitExpr(expr.arg);
        emit({
          opc: C.EXPR,
          [C.EXPR]: C.SINGLE_FUNCTION,
          [C.OP]: expr.func,
          [C.BLOCK_ID]: expr.meta.blockId,
        });
        break;
      case 'MathPropExpr':
        visitExpr(expr.arg1);
        if (expr.prop === 'DIVISIBLE_BY') visitExpr(expr.arg2 ?? numConst(1));
        emit({
          opc: C.EXPR,
          [C.EXPR]: C.MATH_PROP_FUNCT,
          [C.OP]: expr.prop,
          [C.BLOCK_ID]: expr.meta.blockId,
        });
        break;
      case 'MathConstrainExpr':
        visitExpr(expr.value);
        visitExpr(expr.low);
        visitExpr(expr.high);
        emit({ opc: C.EXPR, [C.EXPR]: C.MATH_CONSTRAIN_FUNCTION, [C.BLOCK_ID]: expr.meta.blockId });
        break;
      case 'MathRandomIntExpr':
        visitExpr(expr.from);
        visitExpr(expr.to);
        emit({ opc: C.EXPR, [C.EXPR]: C.RANDOM_INT, [C.BLOCK_ID]: expr.meta.blockId });
        break;
      case 'MathRandomFloatExpr':
        emit({ opc: C.EXPR, [C.EXPR]: C.RANDOM_DOUBLE, [C.BLOCK_ID]: expr.meta.blockId });
        break;
      case 'NumberCastExpr':
        visitExpr(expr.value);
        emit({
          opc: C.EXPR,
          [C.EXPR]: expr.to === 'CHAR' ? C.CAST_CHAR : C.CAST_STRING,
          [C.BLOCK_ID]: expr.meta.blockId,
        });
        break;
      case 'TextToNumberExpr':
        visitExpr(expr.value);
        emit({ opc: C.EXPR, [C.EXPR]: C.CAST_STRING_NUMBER, [C.BLOCK_ID]: expr.meta.blockId });
        break;
      case 'CharCodeExpr':
        visitExpr(expr.text);
        visitExpr(expr.index);
        emit({ opc: C.EXPR, [C.EXPR]: C.CAST_CHAR_NUMBER, [C.BLOCK_ID]: expr.meta.blockId });
        break;
      case 'MathOnListExpr':
        visitExpr(expr.list);
        emit({
          opc: C.EXPR,
          [C.EXPR]: C.MATH_ON_LIST,
          [C.OP]: expr.op,
          [C.BLOCK_ID]: expr.meta.blockId,
        });
        break;
      case 'TextJoinExpr':
        expr.items.forEach(visitExpr);
        emit({
          opc: C.EXPR,
          [C.EXPR]: C.TEXT_JOIN,
          [C.NUMBER]: expr.items.length,
          [C.BLOCK_ID]: expr.meta.blockId,
        });
        break;
      case 'ListCreateExpr':
        expr.items.forEach(visitExpr);
        emit({
          opc: C.EXPR,
          [C.EXPR]: C.CREATE_LIST,
          [C.NUMBER]: expr.items.length,
          [C.BLOCK_ID]: expr.meta.blockId,
        });
        break;
      case 'ListRepeatExpr':
        visitExpr(expr.item);
        visitExpr(expr.count);
        emit({ opc: C.EXPR, [C.EXPR]: C.CREATE_LIST_REPEAT, [C.BLOCK_ID]: expr.meta.blockId });
        break;
      case 'ListLengthExpr':
        visitExpr(expr.list);
        emit({ opc: C.EXPR, [C.EXPR]: C.LIST_LENGTH, [C.BLOCK_ID]: expr.meta.blockId });
        break;
      case 'ListIsEmptyExpr':
        visitExpr(expr.list);
        emit({ opc: C.EXPR, [C.EXPR]: C.LIST_IS_EMPTY, [C.BLOCK_ID]: expr.meta.blockId });
        break;
      case 'ListGetIndexExpr':
        visitExpr(expr.list);
        if (needsIndex(expr.position)) visitExpr(expr.index ?? numConst(0));
        emit({
          opc: C.EXPR,
          [C.EXPR]: C.LIST_GET_INDEX,
          [C.OP]: expr.op,
          [C.POSITION]: expr.position.toLowerCase(),
          [C.BLOCK_ID]: expr.meta.blockId,
        });
        break;
      case 'ListGetSublistExpr':
        visitExpr(expr.list);
        if (needsIndex(expr.from)) visitExpr(expr.fromIndex ?? numConst(0));
        if (needsIndex(expr.to)) visitExpr(expr.toIndex ?? numConst(0));
        emit({
          opc: C.EXPR,
          [C.EXPR]: C.LIST_GET_SUBLIST,
          [C.POSITION]: [expr.from.toLowerCase(), expr.to.toLowerCase()],
          [C.BLOCK_ID]: expr.meta.blockId,
        });
        break;
      case 'ListIndexOfExpr':
        visitExpr(expr.list);
        visitExpr(expr.item);
        emit({
          opc: C.EXPR,
          [C.EXPR]: C.LIST_FIND_ITEM,
          [C.POSITION]: expr.position.toLowerCase(),
          [C.BLOCK_ID]: expr.meta.blockId,
        });
        break;
      case 'SensorExpr':
        if (stackMachineRobotOnly(expr)) {
          // A colour sensor sees black, and no red, green or blue.
          if (expr.sensorType === 'TCS3472' && expr.mode === 'COLOUR') {
            emitConst(C.COLOR_CONST, '#000000', expr.meta.blockId);
          } else if (expr.sensorType === 'TCS3472' && expr.mode === 'RGB') {
            for (let i = 0; i < 3; i++) emitConst(C.NUM_CONST, 0, expr.meta.blockId);
            emit({
              opc: C.EXPR,
              [C.EXPR]: C.CREATE_LIST,
              [C.NUMBER]: 3,
              [C.BLOCK_ID]: expr.meta.blockId,
            });
          } else {
            emitConst(C.NUM_CONST, 0, expr.meta.blockId);
          }
          break;
        }
        emit({
          opc: C.GET_SAMPLE,
          [C.SENSOR_TYPE]: expr.sensorType.toLowerCase(),
          [C.SENSOR_MODE]: expr.mode.toLowerCase(),
          // Keys are known by their name, timers by their number.
          [C.PORT]:
            expr.sensorType === 'KEYS' || expr.sensorType === 'TIMER'
              ? expr.port
              : portOf(expr.port),
          ...(expr.slot ? { [C.SLOT]: expr.slot } : {}),
          [C.BLOCK_ID]: expr.meta.blockId,
        });
        break;
      case 'MotorGetPowerExpr':
        emit({
          opc: C.MOTOR_GET_POWER,
          [C.PORT]: portOf(expr.port).toLowerCase(),
          [C.BLOCK_ID]: expr.meta.blockId,
        });
        break;
      case 'GetVolumeExpr':
        emit({ opc: C.GET_VOLUME, [C.BLOCK_ID]: expr.meta.blockId });
        break;
      case 'DisplayGetBrightnessExpr':
        emit({ opc: C.DISPLAY_GET_BRIGHTNESS_ACTION, [C.BLOCK_ID]: expr.meta.blockId });
        break;
      case 'DisplayGetPixelExpr':
        visitExpr(expr.x);
        visitExpr(expr.y);
        emit({ opc: C.DISPLAY_GET_PIXEL_BRIGHTNESS_ACTION, [C.BLOCK_ID]: expr.meta.blockId });
        break;
      case 'PinReadExpr':
        if (stackMachineRobotOnly(expr)) {
          emitConst(C.NUM_CONST, 0, expr.meta.blockId);
          break;
        }
        emit({
          opc: C.GET_SAMPLE,
          [C.SENSOR_TYPE]: C.PIN,
          [C.SENSOR_MODE]: expr.mode.toLowerCase(),
          [C.PORT]: expr.pin,
          [C.BLOCK_ID]: expr.meta.blockId,
        });
        break;
      case 'NnGetOutputNeuronExpr':
        emit({
          opc: C.EXPR,
          [C.EXPR]: C.NN_GETOUTPUTNEURON_VAL,
          [C.NAME]: expr.neuronName,
          [C.BLOCK_ID]: expr.meta.blockId,
        });
        break;
      case 'NnGetWeightExpr':
        emit({
          opc: C.EXPR,
          [C.EXPR]: C.NN_GETWEIGHT,
          [C.FROM]: expr.fromNeuron,
          [C.TO]: expr.toNeuron,
          [C.BLOCK_ID]: expr.meta.blockId,
        });
        break;
      case 'NnGetBiasExpr':
        emit({
          opc: C.EXPR,
          [C.EXPR]: C.NN_GETBIAS,
          [C.NAME]: expr.neuronName,
          [C.BLOCK_ID]: expr.meta.blockId,
        });
        break;
      case 'MethodCallExpr':
        emitCall(expr.name, expr.args, expr.meta.blockId);
        break;
      // Stand-ins for the robot (see `stackMachineRobotOnly`). No message arrives, so the blocks
      // return what they return on a robot that received none.
      case 'RadioReceiveExpr':
        if (expr.dataType === 'STRING') emitConst(C.STRING_CONST, '', expr.meta.blockId);
        else if (expr.dataType === 'BOOLEAN') emitConst(C.BOOL_CONST, false, expr.meta.blockId);
        else emitConst(C.NUM_CONST, 0, expr.meta.blockId);
        break;
      case 'RadioRssiExpr':
        emitConst(C.NUM_CONST, 0, expr.meta.blockId);
        break;
      // Codes are numbers from 0 to 255, and -1 says that none arrived.
      case 'IrReceiveExpr':
        if (expr.dataType === 'NUMBER') emitConst(C.NUM_CONST, -1, expr.meta.blockId);
        else emitConst(C.STRING_CONST, '', expr.meta.blockId);
        break;
      case 'RecallExpr':
        emit({ opc: C.RECALL, [C.BLOCK_ID]: expr.meta.blockId });
        break;
      case 'BluetoothReceiveExpr':
        emitConst(C.STRING_CONST, '', expr.meta.blockId);
        break;
      // No robot ever connects, so connecting and waiting end at once without a connection.
      case 'BluetoothConnectExpr':
      case 'BluetoothWaitForConnectionExpr':
        emit({ opc: C.EXPR, [C.EXPR]: C.NULL_CONST, [C.BLOCK_ID]: expr.meta.blockId });
        break;
      case 'BluetoothCheckConnectExpr':
        emitConst(C.BOOL_CONST, false, expr.meta.blockId);
        break;
      case 'CustomExtensionExpr':
        emitConst(C.NUM_CONST, 0, expr.meta.blockId);
        break;
      default:
        expr satisfies UnsupportedNode<NepoExpr, typeof STACK_MACHINE_UNSUPPORTED_KINDS>;
        emit({ opc: C.EXPR, [C.EXPR]: C.NUM_CONST, [C.VALUE]: 0 });
        break;
    }
  }

  /** Pushes the arguments and calls the function. */
  function emitCall(name: string, args: NepoExpr[], blockId: string): void {
    // `call` binds the parameters (`names`) to the arguments; the target is patched in later.
    args.forEach(visitExpr);
    const parameters = program.methods.find((m) => m.name === name)?.parameters ?? [];
    const idx = emit({
      opc: C.CALL,
      [C.NAME]: name,
      [C.NAMES]: parameters.map((p) => p.name),
      [C.TARGET]: -1,
      [C.BLOCK_ID]: blockId,
    });
    const patches = callPatches.get(name) ?? [];
    patches.push(idx);
    callPatches.set(name, patches);
  }

  function visitStmt(stmt: NepoStmt): void {
    switch (stmt.kind) {
      case 'AssignStmt':
        visitExpr(stmt.expr);
        emit({ opc: C.ASSIGN_STMT, [C.NAME]: stmt.varName, [C.BLOCK_ID]: stmt.meta.blockId });
        break;
      case 'VarDeclarationStmt':
        visitExpr(stmt.value);
        emit({
          opc: C.VAR_DECLARATION,
          [C.NAME]: stmt.name,
          [C.TYPE]: stmt.varType,
          [C.BLOCK_ID]: stmt.meta.blockId,
        });
        break;
      case 'IfStmt': {
        const endJumps: number[] = [];
        for (const branch of stmt.branches) {
          visitExpr(branch.condition);
          const jumpIfFalseIdx = emit({
            opc: C.JUMP,
            [C.CONDITIONAL]: false,
            [C.TARGET]: -1,
            [C.BLOCK_ID]: stmt.meta.blockId,
          });
          branch.statements.forEach(visitStmt);
          const jumpEndIdx = emit({
            opc: C.JUMP,
            [C.CONDITIONAL]: C.ALWAYS,
            [C.TARGET]: -1,
          });
          endJumps.push(jumpEndIdx);
          ops[jumpIfFalseIdx][C.TARGET] = ops.length;
        }
        stmt.elseStatements.forEach(visitStmt);
        for (const jIdx of endJumps) {
          ops[jIdx][C.TARGET] = ops.length;
        }
        break;
      }
      case 'RepeatStmt': {
        const breakPatches: number[] = [];
        const continuePatches: number[] = [];
        loopBreakTargets.push(breakPatches);
        loopContinueTargets.push(continuePatches);

        if (stmt.mode === 'FOREVER') {
          const loopStart = ops.length;
          stmt.statements.forEach(visitStmt);
          for (const cIdx of continuePatches) {
            ops[cIdx][C.TARGET] = loopStart;
          }
          emit({
            opc: C.JUMP,
            [C.CONDITIONAL]: C.ALWAYS,
            [C.TARGET]: loopStart,
            [C.BLOCK_ID]: stmt.meta.blockId,
          });
        } else if (stmt.mode === 'WHILE' || stmt.mode === 'UNTIL') {
          const loopStart = ops.length;
          if (stmt.condition) {
            visitExpr(stmt.condition);
          } else {
            emit({ opc: C.EXPR, [C.EXPR]: C.BOOL_CONST, [C.VALUE]: true });
          }
          if (stmt.mode === 'UNTIL') {
            emit({ opc: C.EXPR, [C.EXPR]: C.UNARY, [C.OP]: C.NOT });
          }
          const exitJumpIdx = emit({
            opc: C.JUMP,
            [C.CONDITIONAL]: false,
            [C.TARGET]: -1,
            [C.BLOCK_ID]: stmt.meta.blockId,
          });
          breakPatches.push(exitJumpIdx);
          stmt.statements.forEach(visitStmt);
          for (const cIdx of continuePatches) {
            ops[cIdx][C.TARGET] = loopStart;
          }
          emit({
            opc: C.JUMP,
            [C.CONDITIONAL]: C.ALWAYS,
            [C.TARGET]: loopStart,
          });
        } else if (stmt.mode === 'TIMES') {
          const counterName = `${INTERNAL_VARIABLE_PREFIX}rep_${ops.length}`;
          emit({ opc: C.EXPR, [C.EXPR]: C.NUM_CONST, [C.VALUE]: 0 });
          emit({ opc: C.VAR_DECLARATION, [C.NAME]: counterName, [C.TYPE]: C.NUMBER });
          const loopStart = ops.length;
          emit({ opc: C.EXPR, [C.EXPR]: C.VAR, [C.NAME]: counterName });
          if (stmt.times) {
            visitExpr(stmt.times);
          } else {
            emit({ opc: C.EXPR, [C.EXPR]: C.NUM_CONST, [C.VALUE]: 10 });
          }
          emit({ opc: C.EXPR, [C.EXPR]: C.BINARY, [C.OP]: C.LT });
          const exitJumpIdx = emit({
            opc: C.JUMP,
            [C.CONDITIONAL]: false,
            [C.TARGET]: -1,
            [C.BLOCK_ID]: stmt.meta.blockId,
          });
          breakPatches.push(exitJumpIdx);
          stmt.statements.forEach(visitStmt);
          const contTarget = ops.length;
          for (const cIdx of continuePatches) {
            ops[cIdx][C.TARGET] = contTarget;
          }
          emit({ opc: C.EXPR, [C.EXPR]: C.VAR, [C.NAME]: counterName });
          emit({ opc: C.EXPR, [C.EXPR]: C.NUM_CONST, [C.VALUE]: 1 });
          emit({ opc: C.EXPR, [C.EXPR]: C.BINARY, [C.OP]: C.ADD });
          emit({ opc: C.ASSIGN_STMT, [C.NAME]: counterName });
          emit({ opc: C.JUMP, [C.CONDITIONAL]: C.ALWAYS, [C.TARGET]: loopStart });
        } else if (stmt.mode === 'FOR') {
          const vName = stmt.varName || 'i';
          if (stmt.from) visitExpr(stmt.from);
          else emit({ opc: C.EXPR, [C.EXPR]: C.NUM_CONST, [C.VALUE]: 0 });
          emit({ opc: C.VAR_DECLARATION, [C.NAME]: vName, [C.TYPE]: C.NUMBER });
          const loopStart = ops.length;
          emit({ opc: C.EXPR, [C.EXPR]: C.VAR, [C.NAME]: vName });
          if (stmt.to) visitExpr(stmt.to);
          else emit({ opc: C.EXPR, [C.EXPR]: C.NUM_CONST, [C.VALUE]: 10 });
          emit({ opc: C.EXPR, [C.EXPR]: C.BINARY, [C.OP]: C.LT });
          const exitJumpIdx = emit({
            opc: C.JUMP,
            [C.CONDITIONAL]: false,
            [C.TARGET]: -1,
            [C.BLOCK_ID]: stmt.meta.blockId,
          });
          breakPatches.push(exitJumpIdx);
          stmt.statements.forEach(visitStmt);
          const contTarget = ops.length;
          for (const cIdx of continuePatches) {
            ops[cIdx][C.TARGET] = contTarget;
          }
          emit({ opc: C.EXPR, [C.EXPR]: C.VAR, [C.NAME]: vName });
          if (stmt.step) visitExpr(stmt.step);
          else emit({ opc: C.EXPR, [C.EXPR]: C.NUM_CONST, [C.VALUE]: 1 });
          emit({ opc: C.EXPR, [C.EXPR]: C.BINARY, [C.OP]: C.ADD });
          emit({ opc: C.ASSIGN_STMT, [C.NAME]: vName });
          emit({ opc: C.JUMP, [C.CONDITIONAL]: C.ALWAYS, [C.TARGET]: loopStart });
        }

        const loopEnd = ops.length;
        for (const bIdx of breakPatches) {
          ops[bIdx][C.TARGET] = loopEnd;
        }
        loopBreakTargets.pop();
        loopContinueTargets.pop();
        break;
      }
      case 'FlowControlStmt': {
        const targetList =
          stmt.mode === 'BREAK'
            ? loopBreakTargets[loopBreakTargets.length - 1]
            : loopContinueTargets[loopContinueTargets.length - 1];
        const jIdx = emit({
          opc: C.JUMP,
          [C.CONDITIONAL]: C.ALWAYS,
          [C.TARGET]: -1,
          [C.BLOCK_ID]: stmt.meta.blockId,
        });
        targetList?.push(jIdx);
        break;
      }
      case 'WaitStmt': {
        const waitLoopStart = ops.length;
        const endJumps: number[] = [];
        for (const branch of stmt.branches) {
          visitExpr(branch.condition);
          const nextBranchJump = emit({
            opc: C.JUMP,
            [C.CONDITIONAL]: false,
            [C.TARGET]: -1,
            [C.BLOCK_ID]: stmt.meta.blockId,
          });
          branch.statements.forEach(visitStmt);
          const doneJump = emit({
            opc: C.JUMP,
            [C.CONDITIONAL]: C.ALWAYS,
            [C.TARGET]: -1,
          });
          endJumps.push(doneJump);
          ops[nextBranchJump][C.TARGET] = ops.length;
        }
        emit({ opc: C.EXPR, [C.EXPR]: C.NUM_CONST, [C.VALUE]: 1 });
        emit({ opc: C.WAIT_TIME_STMT, [C.BLOCK_ID]: stmt.meta.blockId });
        emit({ opc: C.JUMP, [C.CONDITIONAL]: C.ALWAYS, [C.TARGET]: waitLoopStart });
        for (const jIdx of endJumps) {
          ops[jIdx][C.TARGET] = ops.length;
        }
        break;
      }
      case 'WaitTimeStmt':
        visitExpr(stmt.durationMs);
        emit({ opc: C.WAIT_TIME_STMT, [C.BLOCK_ID]: stmt.meta.blockId });
        break;
      case 'MathChangeStmt':
        emit({ opc: C.EXPR, [C.EXPR]: C.VAR, [C.NAME]: stmt.varName });
        visitExpr(stmt.delta);
        emit({ opc: C.MATH_CHANGE, [C.NAME]: stmt.varName, [C.BLOCK_ID]: stmt.meta.blockId });
        break;
      case 'DriveActionStmt':
        visitExpr(stmt.speed);
        if (stmt.distance) {
          visitExpr(stmt.distance);
        }
        emit({
          opc: C.DRIVE_ACTION,
          [C.DRIVE_DIRECTION]: stmt.direction,
          [C.SPEED_ONLY]: !stmt.distance,
          ...regulation(stmt),
          [C.BLOCK_ID]: stmt.meta.blockId,
        });
        break;
      case 'CurveActionStmt':
        visitExpr(stmt.speedLeft);
        visitExpr(stmt.speedRight);
        if (stmt.distance) {
          visitExpr(stmt.distance);
        }
        emit({
          opc: C.CURVE_ACTION,
          [C.DRIVE_DIRECTION]: stmt.direction,
          [C.SPEED_ONLY]: !stmt.distance,
          ...regulation(stmt),
          [C.BLOCK_ID]: stmt.meta.blockId,
        });
        break;
      case 'TurnActionStmt':
        visitExpr(stmt.speed);
        if (stmt.angle) {
          visitExpr(stmt.angle);
        }
        emit({
          opc: C.TURN_ACTION,
          [C.TURN_DIRECTION]: stmt.direction.toLowerCase(),
          [C.SPEED_ONLY]: !stmt.angle,
          ...regulation(stmt),
          [C.BLOCK_ID]: stmt.meta.blockId,
        });
        break;
      case 'StopDriveStmt':
        emit({ opc: C.STOP_DRIVE, ...stopMode(stmt.mode), [C.BLOCK_ID]: stmt.meta.blockId });
        break;
      case 'MotorOnActionStmt':
        visitExpr(stmt.speed);
        if (stmt.durationValue) {
          visitExpr(stmt.durationValue);
        }
        emit({
          opc: C.MOTOR_ON_ACTION,
          [C.PORT]: portOf(stmt.port).toLowerCase(),
          [C.SPEED_ONLY]: !stmt.durationValue,
          ...regulation(stmt),
          ...(stmt.durationMode ? { [C.MOTOR_DURATION]: stmt.durationMode.toLowerCase() } : {}),
          [C.BLOCK_ID]: stmt.meta.blockId,
        });
        break;
      case 'MotorSetPowerActionStmt':
        visitExpr(stmt.power);
        emit({
          opc: C.MOTOR_SET_POWER,
          [C.PORT]: portOf(stmt.port).toLowerCase(),
          [C.BLOCK_ID]: stmt.meta.blockId,
        });
        break;
      case 'MotorStopActionStmt':
        emit({
          opc: C.MOTOR_STOP,
          [C.PORT]: portOf(stmt.port).toLowerCase(),
          ...stopMode(stmt.mode),
          [C.BLOCK_ID]: stmt.meta.blockId,
        });
        break;
      // Each motor of the pair starts as a single motor would.
      case 'MotorPairOnActionStmt':
        for (const [port, speed] of [
          [stmt.portA, stmt.speedA],
          [stmt.portB, stmt.speedB],
        ] as const) {
          visitExpr(speed);
          emit({
            opc: C.MOTOR_ON_ACTION,
            [C.PORT]: portOf(port).toLowerCase(),
            [C.SPEED_ONLY]: true,
            [C.BLOCK_ID]: stmt.meta.blockId,
          });
        }
        break;
      case 'MotorPairStopActionStmt':
        for (const motor of Object.values(config?.components ?? {})) {
          if (motor.componentType !== 'MOTOR') continue;
          emit({
            opc: C.MOTOR_STOP,
            [C.PORT]: portOf(motor.name).toLowerCase(),
            [C.BLOCK_ID]: stmt.meta.blockId,
          });
        }
        break;
      case 'OmniDriveActionStmt':
        visitExpr(stmt.xSpeed);
        visitExpr(stmt.ySpeed);
        if (stmt.thetaSpeed) visitExpr(stmt.thetaSpeed);
        if (stmt.distance) visitExpr(stmt.distance);
        emit({
          opc: stmt.distance ? C.OMNI_DRIVE_DIST : C.OMNI_DRIVE,
          [C.BLOCK_ID]: stmt.meta.blockId,
        });
        break;
      case 'DisplayTextActionStmt': {
        visitExpr(stmt.text);
        // Text at a position has both, column 0 or row 0 where the block leaves one out.
        const positioned = stmt.col !== undefined || stmt.row !== undefined;
        if (positioned) {
          visitExpr(stmt.col ?? numConst(0));
          visitExpr(stmt.row ?? numConst(0));
        }
        emit({
          opc: C.SHOW_TEXT_ACTION,
          [C.MODE]: stmt.mode.toLowerCase(),
          ...(positioned ? { [C.POSITION]: true } : {}),
          [C.BLOCK_ID]: stmt.meta.blockId,
        });
        break;
      }
      case 'DisplayImageActionStmt':
        visitExpr(stmt.image);
        emit({
          opc: C.SHOW_IMAGE_ACTION,
          [C.MODE]: stmt.mode.toLowerCase(),
          [C.BLOCK_ID]: stmt.meta.blockId,
        });
        break;
      case 'ShowPictureActionStmt':
        visitExpr(stmt.x);
        visitExpr(stmt.y);
        emit({
          opc: C.SHOW_PICTURE_ACTION,
          [C.PICTURE]: stmt.picture,
          [C.BLOCK_ID]: stmt.meta.blockId,
        });
        break;
      case 'ClearDisplayActionStmt':
        emit({ opc: C.CLEAR_DISPLAY_ACTION, [C.BLOCK_ID]: stmt.meta.blockId });
        break;
      case 'DisplaySetBrightnessActionStmt':
        visitExpr(stmt.brightness);
        emit({ opc: C.DISPLAY_SET_BRIGHTNESS_ACTION, [C.BLOCK_ID]: stmt.meta.blockId });
        break;
      case 'DisplaySetPixelActionStmt':
        visitExpr(stmt.x);
        visitExpr(stmt.y);
        visitExpr(stmt.brightness);
        emit({ opc: C.DISPLAY_SET_PIXEL_BRIGHTNESS_ACTION, [C.BLOCK_ID]: stmt.meta.blockId });
        break;
      case 'LedOnActionStmt':
        if (stmt.color) {
          visitExpr(stmt.color);
          emit({
            opc: C.RGBLED_ON_ACTION,
            [C.PORT]: stmt.port,
            ...(stmt.slot ? { [C.SLOT]: stmt.slot } : {}),
            [C.BLOCK_ID]: stmt.meta.blockId,
          });
        } else {
          if (stmt.brightness) visitExpr(stmt.brightness);
          emit({
            opc: C.LED_ACTION,
            [C.PORT]: stmt.port,
            [C.MODE]: C.ON,
            [C.BLOCK_ID]: stmt.meta.blockId,
          });
        }
        break;
      case 'LedOffActionStmt':
        emit({
          opc: C.RGBLED_OFF_ACTION,
          [C.PORT]: stmt.port,
          ...(stmt.slot ? { [C.SLOT]: stmt.slot } : {}),
          [C.BLOCK_ID]: stmt.meta.blockId,
        });
        break;
      case 'StatusLightActionStmt':
        emit({
          opc: C.LIGHT_ACTION,
          [C.PORT]: stmt.port,
          [C.MODE]: stmt.mode.toLowerCase(),
          ...(stmt.color ? { [C.COLOR]: stmt.color.toLowerCase() } : {}),
          [C.BLOCK_ID]: stmt.meta.blockId,
        });
        break;
      case 'ToneActionStmt':
        visitExpr(stmt.frequency);
        visitExpr(stmt.duration);
        emit({ opc: C.TONE_ACTION, [C.BLOCK_ID]: stmt.meta.blockId });
        break;
      case 'PlayNoteActionStmt':
        emit({ opc: C.EXPR, [C.EXPR]: C.NUM_CONST, [C.VALUE]: stmt.frequency });
        emit({ opc: C.EXPR, [C.EXPR]: C.NUM_CONST, [C.VALUE]: stmt.duration });
        emit({ opc: C.TONE_ACTION, [C.BLOCK_ID]: stmt.meta.blockId });
        break;
      case 'PinWriteActionStmt':
        visitExpr(stmt.value);
        emit({
          opc: C.WRITE_PIN_ACTION,
          [C.PIN]: stmt.pin,
          [C.MODE]: stmt.mode.toLowerCase(),
          [C.BLOCK_ID]: stmt.meta.blockId,
        });
        break;
      case 'SerialWriteActionStmt':
        visitExpr(stmt.value);
        emit({ opc: C.SERIAL_WRITE_ACTION, [C.BLOCK_ID]: stmt.meta.blockId });
        break;
      case 'SensorResetStmt':
        if (stmt.sensorType === 'ENCODER') {
          emit({
            opc: C.ENCODER_SENSOR_RESET,
            [C.PORT]: portOf(stmt.port),
            [C.BLOCK_ID]: stmt.meta.blockId,
          });
        } else if (stmt.sensorType === 'GYRO') {
          emit({ opc: C.GYRO_SENSOR_RESET, [C.PORT]: stmt.port, [C.BLOCK_ID]: stmt.meta.blockId });
        } else if (stmt.sensorType === 'ODOMETRY') {
          emit({
            opc: C.ODOMETRY_SENSOR_RESET,
            ...(stmt.slot ? { [C.SLOT]: stmt.slot } : {}),
            [C.BLOCK_ID]: stmt.meta.blockId,
          });
        } else {
          emit({ opc: C.TIMER_SENSOR_RESET, [C.PORT]: stmt.port, [C.BLOCK_ID]: stmt.meta.blockId });
        }
        break;
      case 'NnStepStmt':
        emit({ opc: C.NN_STEP_STMT, [C.BLOCK_ID]: stmt.meta.blockId });
        break;
      case 'NnSetInputNeuronStmt':
        visitExpr(stmt.value);
        emit({
          opc: C.NN_SETINPUTNEURON_STMT,
          [C.NAME]: stmt.neuronName,
          [C.BLOCK_ID]: stmt.meta.blockId,
        });
        break;
      case 'NnSetWeightStmt':
        visitExpr(stmt.value);
        emit({
          opc: C.NN_SETWEIGHT_STMT,
          [C.FROM]: stmt.fromNeuron,
          [C.TO]: stmt.toNeuron,
          [C.BLOCK_ID]: stmt.meta.blockId,
        });
        break;
      case 'NnSetBiasStmt':
        visitExpr(stmt.value);
        emit({
          opc: C.NN_SETBIAS_STMT,
          [C.NAME]: stmt.neuronName,
          [C.BLOCK_ID]: stmt.meta.blockId,
        });
        break;
      case 'TextAppendStmt':
        emit({ opc: C.EXPR, [C.EXPR]: C.VAR, [C.NAME]: stmt.varName });
        visitExpr(stmt.text);
        emit({ opc: C.TEXT_APPEND, [C.NAME]: stmt.varName, [C.BLOCK_ID]: stmt.meta.blockId });
        break;
      case 'ListSetIndexStmt':
        visitExpr(stmt.list);
        if (needsIndex(stmt.position)) visitExpr(stmt.index ?? numConst(0));
        if (stmt.op !== 'REMOVE') visitExpr(stmt.value ?? numConst(0));
        emit({
          opc: C.LIST_OPERATION,
          [C.OP]: stmt.op.toLowerCase(),
          [C.POSITION]: stmt.position.toLowerCase(),
          [C.BLOCK_ID]: stmt.meta.blockId,
        });
        break;
      case 'PlayFileActionStmt':
        emit({ opc: C.PLAY_FILE_ACTION, [C.FILE]: stmt.fileName, [C.BLOCK_ID]: stmt.meta.blockId });
        break;
      case 'SetVolumeActionStmt':
        visitExpr(stmt.volume);
        emit({ opc: C.SET_VOLUME_ACTION, [C.BLOCK_ID]: stmt.meta.blockId });
        break;
      case 'SpeakerSwitchActionStmt':
        emit({
          opc: C.SPEAKER_SWITCH_ACTION,
          [C.VALUE]: stmt.on,
          [C.BLOCK_ID]: stmt.meta.blockId,
        });
        break;
      case 'SetLanguageActionStmt':
        emit({
          opc: C.SET_LANGUAGE_ACTION,
          [C.LANGUAGE]: SPEECH_VOICES[stmt.language],
          [C.BLOCK_ID]: stmt.meta.blockId,
        });
        break;
      case 'SayTextActionStmt':
        visitExpr(stmt.text);
        visitExpr(stmt.speed ?? numConst(30));
        visitExpr(stmt.pitch ?? numConst(50));
        emit({ opc: C.SAY_TEXT_ACTION, [C.BLOCK_ID]: stmt.meta.blockId });
        break;
      case 'MethodCallVoidStmt':
        emitCall(stmt.name, stmt.args, stmt.meta.blockId);
        break;
      case 'MethodReturnStmt': {
        let skipIdx: number | undefined;
        if (stmt.condition) {
          visitExpr(stmt.condition);
          skipIdx = emit({ opc: C.JUMP, [C.CONDITIONAL]: false, [C.TARGET]: -1 });
        }
        if (stmt.returnValue) visitExpr(stmt.returnValue);
        emit({
          opc: C.RETURN,
          [C.VALUES]: Boolean(stmt.returnValue),
          [C.BLOCK_ID]: stmt.meta.blockId,
        });
        if (skipIdx !== undefined) ops[skipIdx][C.TARGET] = ops.length;
        break;
      }
      case 'RememberStmt':
        visitExpr(stmt.value);
        emit({ opc: C.REMEMBER, [C.BLOCK_ID]: stmt.meta.blockId });
        break;
      // Stand-ins for the robot that do nothing (see `stackMachineRobotOnly`).
      case 'RadioSendStmt':
      case 'RadioSetChannelStmt':
      case 'IrSendStmt':
      case 'BluetoothSendStmt':
      case 'CustomExtensionStmt':
      case 'MotionKitActionStmt':
      case 'SwitchLedMatrixActionStmt':
      case 'FourDigitDisplayShowActionStmt':
      case 'FourDigitDisplayClearActionStmt':
      case 'LedBarSetActionStmt':
      case 'RelayActionStmt':
        break;
      default:
        stmt satisfies UnsupportedNode<NepoStmt, typeof STACK_MACHINE_UNSUPPORTED_KINDS>;
        break;
    }
  }

  for (const v of program.globalVariables) {
    if (v.value) {
      visitExpr(v.value);
    } else {
      emit({ opc: C.EXPR, [C.EXPR]: C.NUM_CONST, [C.VALUE]: 0 });
    }
    emit({
      opc: C.VAR_DECLARATION,
      [C.NAME]: v.name,
      [C.TYPE]: v.varType,
      [C.BLOCK_ID]: v.meta.blockId,
    });
  }

  program.mainStatements.forEach(visitStmt);
  if (program.arduinoLoopStatements && program.arduinoLoopStatements.length > 0) {
    const loopStart = ops.length;
    program.arduinoLoopStatements.forEach(visitStmt);
    emit({ opc: C.JUMP, [C.CONDITIONAL]: C.ALWAYS, [C.TARGET]: loopStart });
  }

  emit({ opc: C.STOP });

  // Functions follow the main program and are only reached by `call`.
  for (const m of program.methods) {
    const start = ops.length;
    m.statements.forEach(visitStmt);
    if (m.returnExpr) visitExpr(m.returnExpr);
    emit({ opc: C.RETURN, [C.VALUES]: Boolean(m.returnExpr), [C.BLOCK_ID]: m.meta.blockId });
    for (const idx of callPatches.get(m.name) ?? []) {
      ops[idx][C.TARGET] = start;
    }
  }

  return { ops };
}
