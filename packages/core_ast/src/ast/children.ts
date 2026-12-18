import type { NepoExpr, NepoProgram, NepoStmt } from './nodes.js';

type ExtensionArgs = Record<string, NepoExpr | string | number | boolean>;

/** Whether `expr` is a placeholder the parser put into an empty input; it has no block. */
export const isEmptyInput = (expr: NepoExpr) => expr.meta.blockId.startsWith('synthetic-');

/** Whether `value` is a well-formed `NepoExpr` node with `meta`. */
export function isNepoExpr(value: unknown): value is NepoExpr {
  return (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    typeof value.kind === 'string' &&
    'meta' in value &&
    typeof value.meta === 'object' &&
    value.meta !== null
  );
}

const extensionExprs = (args: ExtensionArgs): NepoExpr[] => Object.values(args).filter(isNepoExpr);

/** The expressions directly inside an expression, in source order; empty inputs are `undefined`. */
export function exprChildren(expr: NepoExpr): Array<NepoExpr | undefined> {
  switch (expr.kind) {
    case 'NumConst':
    case 'BoolConst':
    case 'StringConst':
    case 'ColorConst':
    case 'ImageConst':
    case 'NullConst':
    case 'UnknownExpr':
    case 'MathConst':
    case 'VarRef':
    case 'MathRandomFloatExpr':
    case 'SensorExpr':
    case 'MotorGetPowerExpr':
    case 'GetVolumeExpr':
    case 'BluetoothWaitForConnectionExpr':
    case 'PinReadExpr':
    case 'NnGetOutputNeuronExpr':
    case 'NnGetWeightExpr':
    case 'NnGetBiasExpr':
    case 'DisplayGetBrightnessExpr':
    case 'RadioReceiveExpr':
    case 'RadioRssiExpr':
    case 'IrReceiveExpr':
    case 'RecallExpr':
      return [];
    case 'DisplayGetPixelExpr':
      return [expr.x, expr.y];
    case 'ImageInvertExpr':
      return [expr.image];
    case 'ImageShiftExpr':
      return [expr.image, expr.count];
    case 'RgbColorExpr':
      return [expr.r, expr.g, expr.b, expr.a];
    case 'BinaryExpr':
      return [expr.left, expr.right];
    case 'UnaryExpr':
      return [expr.expr];
    case 'TernaryExpr':
      return [expr.condition, expr.thenExpr, expr.elseExpr];
    case 'MathSingleExpr':
      return [expr.arg];
    case 'MathPropExpr':
      return [expr.arg1, expr.arg2];
    case 'MathConstrainExpr':
      return [expr.value, expr.low, expr.high];
    case 'NumberCastExpr':
    case 'TextToNumberExpr':
      return [expr.value];
    case 'CharCodeExpr':
      return [expr.text, expr.index];
    case 'MathRandomIntExpr':
      return [expr.from, expr.to];
    case 'MathOnListExpr':
    case 'ListLengthExpr':
    case 'ListIsEmptyExpr':
      return [expr.list];
    case 'TextJoinExpr':
    case 'ListCreateExpr':
      return expr.items;
    case 'ListRepeatExpr':
      return [expr.item, expr.count];
    case 'ListGetIndexExpr':
      return [expr.list, expr.index];
    case 'ListGetSublistExpr':
      return [expr.list, expr.fromIndex, expr.toIndex];
    case 'ListIndexOfExpr':
      return [expr.list, expr.item];
    case 'MethodCallExpr':
      return expr.args;
    case 'BluetoothConnectExpr':
      return [expr.address];
    case 'BluetoothReceiveExpr':
    case 'BluetoothCheckConnectExpr':
      return [expr.connection];
    case 'CustomExtensionExpr':
      return extensionExprs(expr.args);
  }
}

/** The expressions of a statement itself, not those of its nested statements. */
export function stmtExprs(stmt: NepoStmt): Array<NepoExpr | undefined> {
  switch (stmt.kind) {
    case 'FlowControlStmt':
    case 'UnknownStmt':
    case 'StopDriveStmt':
    case 'MotorStopActionStmt':
    case 'RelayActionStmt':
    case 'MotorPairStopActionStmt':
    case 'MotionKitActionStmt':
    case 'SwitchLedMatrixActionStmt':
    case 'FourDigitDisplayClearActionStmt':
    case 'ClearDisplayActionStmt':
    case 'SetLanguageActionStmt':
    case 'StatusLightActionStmt':
    case 'PlayNoteActionStmt':
    case 'PlayFileActionStmt':
    case 'SpeakerSwitchActionStmt':
    case 'SensorResetStmt':
    case 'NnStepStmt':
      return [];
    case 'AssignStmt':
      return [stmt.expr];
    case 'VarDeclarationStmt':
      return [stmt.value];
    case 'IfStmt':
    case 'WaitStmt':
      return stmt.branches.map((b) => b.condition);
    case 'RepeatStmt':
      return [stmt.condition, stmt.times, stmt.from, stmt.to, stmt.step, stmt.listExpr];
    case 'WaitTimeStmt':
      return [stmt.durationMs];
    case 'MathChangeStmt':
      return [stmt.delta];
    case 'TextAppendStmt':
      return [stmt.text];
    case 'ListSetIndexStmt':
      return [stmt.list, stmt.index, stmt.value];
    case 'DriveActionStmt':
      return [stmt.speed, stmt.distance];
    case 'CurveActionStmt':
      return [stmt.speedLeft, stmt.speedRight, stmt.distance];
    case 'TurnActionStmt':
      return [stmt.speed, stmt.angle];
    case 'MotorOnActionStmt':
      return [stmt.speed, stmt.durationValue];
    case 'MotorPairOnActionStmt':
      return [stmt.speedA, stmt.speedB];
    case 'MotorSetPowerActionStmt':
      return [stmt.power];
    case 'BluetoothSendStmt':
      return [stmt.message, stmt.connection];
    case 'RadioSendStmt':
    case 'IrSendStmt':
      return [stmt.message];
    case 'RememberStmt':
      return [stmt.value];
    case 'RadioSetChannelStmt':
      return [stmt.channel];
    case 'OmniDriveActionStmt':
      return [stmt.xSpeed, stmt.ySpeed, stmt.thetaSpeed, stmt.distance];
    case 'DisplayTextActionStmt':
      return [stmt.text, stmt.col, stmt.row];
    case 'DisplayImageActionStmt':
      return [stmt.image];
    case 'ShowPictureActionStmt':
      return [stmt.x, stmt.y];
    case 'DisplaySetBrightnessActionStmt':
      return [stmt.brightness];
    case 'DisplaySetPixelActionStmt':
      return [stmt.x, stmt.y, stmt.brightness];
    case 'FourDigitDisplayShowActionStmt':
      return [stmt.value, stmt.position, stmt.colon];
    case 'LedBarSetActionStmt':
      return [stmt.led, stmt.brightness];
    case 'LedOnActionStmt':
      return [stmt.color, stmt.brightness, stmt.ledIndex];
    case 'LedOffActionStmt':
      return [stmt.ledIndex];
    case 'ToneActionStmt':
      return [stmt.frequency, stmt.duration];
    case 'SetVolumeActionStmt':
      return [stmt.volume];
    case 'SayTextActionStmt':
      return [stmt.text, stmt.speed, stmt.pitch];
    case 'PinWriteActionStmt':
    case 'SerialWriteActionStmt':
    case 'NnSetInputNeuronStmt':
    case 'NnSetWeightStmt':
    case 'NnSetBiasStmt':
      return [stmt.value];
    case 'MethodCallVoidStmt':
      return stmt.args;
    case 'MethodReturnStmt':
      return [stmt.condition, stmt.returnValue];
    case 'CustomExtensionStmt':
      return extensionExprs(stmt.args);
  }
}

/** The statement lists nested in a statement, in source order. */
export function stmtBodies(stmt: NepoStmt): NepoStmt[][] {
  switch (stmt.kind) {
    case 'IfStmt':
      return [...stmt.branches.map((b) => b.statements), stmt.elseStatements];
    case 'WaitStmt':
      return stmt.branches.map((b) => b.statements);
    case 'RepeatStmt':
      return [stmt.statements];
    default:
      return [];
  }
}

/** Calls `fn` for every enabled expression and statement of the program, parents first. */
export function forEachNode(program: NepoProgram, fn: (node: NepoExpr | NepoStmt) => void): void {
  const visitExpr = (expr: NepoExpr | undefined): void => {
    if (!expr || expr.meta.disabled) return;
    fn(expr);
    exprChildren(expr).forEach(visitExpr);
  };
  const visitStmt = (stmt: NepoStmt): void => {
    if (stmt.meta.disabled) return;
    fn(stmt);
    stmtExprs(stmt).forEach(visitExpr);
    stmtBodies(stmt).forEach((body) => body.forEach(visitStmt));
  };
  program.globalVariables.forEach((v) => visitExpr(v.value));
  for (const method of program.methods) {
    method.statements.forEach(visitStmt);
    visitExpr(method.returnExpr);
  }
  program.mainStatements.forEach(visitStmt);
  program.arduinoLoopStatements?.forEach(visitStmt);
}
