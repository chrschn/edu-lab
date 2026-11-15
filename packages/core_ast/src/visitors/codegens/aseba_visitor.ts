import type { ConfigurationModel, RobotId } from '@edulab/protocol';
import { C } from '@edulab/protocol';
import type { NepoExpr, NepoNodeKind, NepoProgram, NepoStmt } from '../../ast/nodes.js';
import type { UnsupportedNode } from './unsupported.js';

/** Node kinds the Aseba generator does not support yet. */
export const ASEBA_UNSUPPORTED_KINDS = [
  // The legacy generator's timer-driven state machine, which implements waits and functions, is
  // not ported.
  'StringConst',
  'ColorConst',
  'RgbColorExpr',
  'ImageConst',
  'NullConst',
  'MathConst',
  'UnaryExpr',
  'MathSingleExpr',
  'MathPropExpr',
  'MathConstrainExpr',
  'MathRandomIntExpr',
  'MathRandomFloatExpr',
  'MathOnListExpr',
  'TextJoinExpr',
  'ListCreateExpr',
  'ListRepeatExpr',
  'ListLengthExpr',
  'ListIsEmptyExpr',
  'ListGetIndexExpr',
  'ListIndexOfExpr',
  'PinReadExpr',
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
  'OmniDriveActionStmt',
  'DisplayTextActionStmt',
  'DisplayImageActionStmt',
  'ClearDisplayActionStmt',
  'StatusLightActionStmt',
  'PlayNoteActionStmt',
  'PlayFileActionStmt',
  'SetVolumeActionStmt',
  'SayTextActionStmt',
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
] as const satisfies readonly NepoNodeKind[];

/** Generates Aseba (`.aesl`) source code for the Thymio. */
/** Whether the Aseba generator can translate the node: of the sensors, it reads the buttons. */
export function asebaSupports(node: NepoExpr | NepoStmt, _robot: RobotId): boolean {
  return node.kind !== 'SensorExpr' || node.sensorType === 'KEYS';
}

export function generateAsebaSource(program: NepoProgram, config: ConfigurationModel): string {
  const lines: string[] = [];
  lines.push('<!DOCTYPE aesl-source>');
  lines.push('<network>');
  lines.push('<node nodeId="1" name="thymio-II">');
  lines.push('var _state = 0');

  const keys = Object.values(config.components).filter(
    (c) => c.componentType.toUpperCase() === 'KEYS',
  );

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
      case 'BinaryExpr':
        return `(${emitExpr(expr.left)} + ${emitExpr(expr.right)})`;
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
