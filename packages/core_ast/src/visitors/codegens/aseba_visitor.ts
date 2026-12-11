import type { CodegenProfile, ConfigurationModel } from '@edulab/protocol';
import { C, isOfType, soundFiles } from '@edulab/protocol';
import type { NepoExpr, NepoNodeKind, NepoProgram, NepoStmt } from '../../ast/nodes.js';
import { ASEBA_BINARY_OPS } from './operators.js';
import type { UnsupportedNode } from './unsupported.js';
import { UNKNOWN_KINDS } from './unsupported.js';

/** Node kinds the Aseba generator does not support yet. */
export const ASEBA_UNSUPPORTED_KINDS = [
  ...UNKNOWN_KINDS,
  'RelayActionStmt',
  // The legacy generator's timer-driven state machine, which implements waits and functions, is
  // not ported.
  'StringConst',
  'ColorConst',
  'RgbColorExpr',
  'ImageConst',
  'ImageInvertExpr',
  'ImageShiftExpr',
  'NullConst',
  'MathConst',
  'UnaryExpr',
  // Aseba has no conditional expression.
  'TernaryExpr',
  'MathSingleExpr',
  'MathPropExpr',
  'MathConstrainExpr',
  'MathRandomIntExpr',
  'MathRandomFloatExpr',
  'MathOnListExpr',
  'TextJoinExpr',
  'NumberCastExpr',
  'TextToNumberExpr',
  'CharCodeExpr',
  'ListCreateExpr',
  'ListRepeatExpr',
  'ListLengthExpr',
  'ListIsEmptyExpr',
  'ListGetIndexExpr',
  'ListGetSublistExpr',
  'ListIndexOfExpr',
  'PinReadExpr',
  'MotorGetPowerExpr',
  'GetVolumeExpr',
  'MethodCallExpr',
  'NnGetOutputNeuronExpr',
  'NnGetWeightExpr',
  'NnGetBiasExpr',
  'CustomExtensionExpr',
  'AssignStmt',
  'VarDeclarationStmt',
  'IfStmt',
  'RepeatStmt',
  'WaitStmt',
  'WaitTimeStmt',
  'FlowControlStmt',
  'MathChangeStmt',
  'TextAppendStmt',
  'ListSetIndexStmt',
  'CurveActionStmt',
  'TurnActionStmt',
  'MotorOnActionStmt',
  'MotorStopActionStmt',
  'MotorPairOnActionStmt',
  'MotorPairStopActionStmt',
  'MotionKitActionStmt',
  'SwitchLedMatrixActionStmt',
  'FourDigitDisplayShowActionStmt',
  'FourDigitDisplayClearActionStmt',
  'LedBarSetActionStmt',
  'MotorSetPowerActionStmt',
  'OmniDriveActionStmt',
  'DisplayTextActionStmt',
  'DisplayImageActionStmt',
  'ShowPictureActionStmt',
  'BluetoothConnectExpr',
  'BluetoothWaitForConnectionExpr',
  'BluetoothReceiveExpr',
  'BluetoothCheckConnectExpr',
  'BluetoothSendStmt',
  'RadioReceiveExpr',
  'RadioRssiExpr',
  'RadioSendStmt',
  'RadioSetChannelStmt',
  'ClearDisplayActionStmt',
  'DisplaySetBrightnessActionStmt',
  'DisplayGetBrightnessExpr',
  'DisplaySetPixelActionStmt',
  'DisplayGetPixelExpr',
  'StatusLightActionStmt',
  'SetVolumeActionStmt',
  'SpeakerSwitchActionStmt',
  'SayTextActionStmt',
  'SetLanguageActionStmt',
  'PinWriteActionStmt',
  'SerialWriteActionStmt',
  'SensorResetStmt',
  'MethodCallVoidStmt',
  'MethodReturnStmt',
  'NnStepStmt',
  'NnSetInputNeuronStmt',
  'NnSetWeightStmt',
  'NnSetBiasStmt',
  'CustomExtensionStmt',
  'IrSendStmt',
  'IrReceiveExpr',
] as const satisfies readonly NepoNodeKind[];

/** Whether the Aseba generator can translate the node: arithmetic and, of the sensors, buttons. */
export function asebaSupports(node: NepoExpr | NepoStmt, _codegen: CodegenProfile): boolean {
  switch (node.kind) {
    case 'BinaryExpr':
      return ASEBA_BINARY_OPS[node.op] !== null;
    case 'SensorExpr':
      return node.sensorType === 'KEYS';
    case 'PlayFileActionStmt':
      return soundFiles('aseba').some((file) => file === node.fileName);
    default:
      return true;
  }
}

/** Generates Aseba (`.aesl`) source code for the Thymio. */

export function generateAsebaSource(program: NepoProgram, config: ConfigurationModel): string {
  const lines: string[] = [];
  lines.push('<!DOCTYPE aesl-source>');
  lines.push('<network>');
  lines.push('<node nodeId="1" name="thymio-II">');
  lines.push('var _state = 0');

  const keys = Object.values(config.components).filter((c) => isOfType(c, ['KEYS']));

  /** Whether the button `port` is pressed; the configured pin names it. */
  function buttonPressed(port: string): string {
    const read = (name: string) =>
      `(button.${(keys.find((c) => c.name === name)?.connections.PORT ?? name).toLowerCase()} == 1)`;
    return port === C.ANY ? `(${keys.map((c) => read(c.name)).join(' or ')})` : read(port);
  }

  function emitExpr(expr: NepoExpr): string {
    switch (expr.kind) {
      case 'NumConst':
        return String(Math.round(expr.value));
      case 'BoolConst':
        return expr.value ? '1' : '0';
      case 'VarRef':
        return `___${expr.name}`;
      case 'BinaryExpr': {
        const op = ASEBA_BINARY_OPS[expr.op];
        // asebaSupports reports the other operators as errors.
        return op === null ? '0' : `(${emitExpr(expr.left)} ${op} ${emitExpr(expr.right)})`;
      }
      case 'SensorExpr':
        return buttonPressed(expr.port);
      default:
        expr satisfies UnsupportedNode<NepoExpr, typeof ASEBA_UNSUPPORTED_KINDS>;
        return '0';
    }
  }

  function emitStmt(stmt: NepoStmt): void {
    switch (stmt.kind) {
      case 'DriveActionStmt': {
        const sign = stmt.direction === 'BACKWARD' ? '-' : '';
        const spd = emitExpr(stmt.speed);
        lines.push(`motor.left.target = ${sign}(${spd} * 5)`);
        lines.push(`motor.right.target = ${sign}(${spd} * 5)`);
        break;
      }
      case 'StopDriveStmt':
        lines.push('motor.left.target = 0');
        lines.push('motor.right.target = 0');
        break;
      case 'LedOnActionStmt':
        lines.push('call leds.top(32, 0, 0)');
        break;
      case 'LedOffActionStmt':
        lines.push('call leds.top(0, 0, 0)');
        break;
      case 'ToneActionStmt':
        lines.push(`call sound.freq(${emitExpr(stmt.frequency)}, ${emitExpr(stmt.duration)} / 16)`);
        break;
      case 'PlayNoteActionStmt':
        lines.push(`call sound.freq(${Math.trunc(stmt.frequency)}, ${stmt.duration} / 16)`);
        break;
      case 'PlayFileActionStmt':
        lines.push(`call sound.system(${stmt.fileName})`);
        break;
      default:
        stmt satisfies UnsupportedNode<NepoStmt, typeof ASEBA_UNSUPPORTED_KINDS>;
        break;
    }
  }

  program.mainStatements.forEach(emitStmt);
  lines.push('</node>');
  lines.push('</network>');
  return lines.join('\n') + '\n';
}
