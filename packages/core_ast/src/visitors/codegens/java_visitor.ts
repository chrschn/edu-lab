import type { CodegenProfile, ConfigurationModel, NnActivation } from '@edulab/protocol';
import { C, UNTITLED_PROGRAM_NAME } from '@edulab/protocol';
import type {
  NepoDataType,
  NepoExpr,
  NepoMethodDecl,
  NepoNodeKind,
  NepoProgram,
  NepoStmt,
} from '../../ast/nodes.js';
import { neuralNetworkSum, neuralNetworkUnits, runnableNeuralNetwork } from './neural_network.js';
import { EV3_COLOURS } from './colour_names.js';
import { C_FAMILY_BINARY_OPS } from './operators.js';
import type { UnsupportedNode } from './unsupported.js';
import { UNKNOWN_KINDS } from './unsupported.js';
import type { CodegenOptions } from './codegen_options.js';
import { usesSpeech } from './speech.js';
import { SPEECH_VOICES, speechVoiceOfLocale } from '../../ast/speech_language.js';

/** Node kinds the Java generator does not support; see {@link javaSupports} for partial ones. */
export const JAVA_UNSUPPORTED_KINDS = [
  ...UNKNOWN_KINDS,
  // The EV3 has no RGB LEDs, pins, or 5x5 images; MakeCode extensions have no Java templates.
  'RgbColorExpr',
  'ImageConst',
  'ImageInvertExpr',
  'ImageShiftExpr',
  'PinReadExpr',
  'CustomExtensionExpr',
  'OmniDriveActionStmt',
  'MotorPairOnActionStmt',
  'MotorPairStopActionStmt',
  'MotionKitActionStmt',
  'SwitchLedMatrixActionStmt',
  'SpeakerSwitchActionStmt',
  'FourDigitDisplayShowActionStmt',
  'FourDigitDisplayClearActionStmt',
  'LedBarSetActionStmt',
  'DisplayImageActionStmt',
  'DisplaySetBrightnessActionStmt',
  'DisplayGetBrightnessExpr',
  'DisplaySetPixelActionStmt',
  'DisplayGetPixelExpr',
  // Only ported to ev3dev.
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
  'LedOnActionStmt',
  'LedOffActionStmt',
  'PinWriteActionStmt',
  'CustomExtensionStmt',
  'IrSendStmt',
  'IrReceiveExpr',
] as const satisfies readonly NepoNodeKind[];

/** Whether the Java generator can translate the node. */
export function javaSupports(node: NepoExpr | NepoStmt, _codegen: CodegenProfile): boolean {
  switch (node.kind) {
    case 'ColorConst':
      return node.hexValue.toUpperCase() in EV3_COLOURS;
    case 'SensorResetStmt':
      return node.sensorType !== 'ODOMETRY';
    // The HiTechnic sensors are only ported to ev3dev, the IR remote to ev3dev and Pybricks.
    case 'SensorExpr':
      return !['HT_COLOR', 'IRSEEKER', 'IRREMOTE'].includes(node.sensorType);
    case 'MotorOnActionStmt':
      // EV3 motors turn for rotations, degrees, or a distance.
      return node.durationMode !== 'MILLISECONDS';
    default:
      return true;
  }
}

/** Helper methods the generated code calls; only those a program uses are added to it. */
const JAVA_HELPERS: Record<string, string> = {
  // Same results as the other targets: non-integers and numbers below 2 are not prime.
  _isPrime: `private boolean _isPrime(float number) {
        if (number != Math.floor(number) || number < 2) return false;
        int n = (int) number;
        if (n == 2) return true;
        if (n % 2 == 0) return false;
        for (int i = 3; i * i <= n; i += 2) {
            if (n % i == 0) return false;
        }
        return true;
    }`,
  _sum: `private float _sum(List<Float> list) {
        float sum = 0.0f;
        for ( Float f : list ) {
            sum += f;
        }
        return sum;
    }`,
  _average: `private float _average(List<Float> list) {
        float sum = 0.0f;
        for ( Float f : list ) {
            sum += f;
        }
        return sum / list.size();
    }`,
  _median: `private float _median(List<Float> list) {
        List<Float> sortedList = new ArrayList<>(list);
        Collections.sort(sortedList);
        int listLen = sortedList.size();
        if (listLen % 2 == 0) {
            return (sortedList.get((listLen - 1) / 2) + sortedList.get((listLen + 1) / 2)) / 2.0f;
        } else {
            return sortedList.get((listLen - 1) / 2);
        }
    }`,
  _standardDeviation: `private float _standardDeviation(List<Float> list) {
        float sum = 0.0f;
        for ( Float f : list ) {
            sum += f;
        }
        float mean = sum / list.size();
        float standardDev = 0;
        for ( Float f : list ) {
            standardDev += (f - mean) * (f - mean);
        }
        return (float) Math.sqrt(standardDev / list.size());
    }`,
};

const LIST_HELPERS: Record<string, string> = {
  SUM: '_sum',
  AVERAGE: '_average',
  MEDIAN: '_median',
  STD_DEV: '_standardDeviation',
};

const MATH_CONSTANTS: Record<string, string> = {
  PI: '(float) Math.PI',
  E: '(float) Math.E',
  GOLDEN_RATIO: '(float) ((1.0 + Math.sqrt(5.0)) / 2.0)',
  SQRT2: '(float) Math.sqrt(2)',
  SQRT1_2: '(float) Math.sqrt(0.5)',
  INFINITY: 'Float.POSITIVE_INFINITY',
};

function mapJavaType(dt: NepoDataType): string {
  switch (dt) {
    case 'BOOLEAN':
      return 'boolean';
    case 'STRING':
      return 'String';
    case 'COLOUR':
      return 'PickColor';
    case 'ARRAY_NUMBER':
      return 'ArrayList<Float>';
    case 'ARRAY_BOOLEAN':
      return 'ArrayList<Boolean>';
    case 'ARRAY_STRING':
      return 'ArrayList<String>';
    case 'ARRAY_COLOUR':
      return 'ArrayList<PickColor>';
    case 'VOID':
      return 'void';
    default:
      return 'float';
  }
}

/** Generates EV3 leJOS Java source code. */
export function generateJavaSource(
  program: NepoProgram,
  config: ConfigurationModel,
  codegen: CodegenProfile,
  { programName = UNTITLED_PROGRAM_NAME, locale }: CodegenOptions = {},
): string {
  const safeClass = programName.replace(/[^A-Za-z0-9_]/g, '_') || UNTITLED_PROGRAM_NAME;
  const lines: string[] = [];

  lines.push('package generated.main;');
  lines.push('');
  lines.push('import de.fhg.iais.roberta.runtime.*;');
  lines.push('import de.fhg.iais.roberta.runtime.ev3.*;');
  lines.push('import de.fhg.iais.roberta.mode.general.*;');
  lines.push('import de.fhg.iais.roberta.mode.action.*;');
  lines.push('import de.fhg.iais.roberta.mode.sensor.*;');
  lines.push('import de.fhg.iais.roberta.usedhardware.*;');
  lines.push('import java.util.LinkedHashSet;');
  lines.push('import java.util.HashMap;');
  lines.push('import java.util.Set;');
  lines.push('import java.util.Map;');
  lines.push('import java.util.List;');
  lines.push('import java.util.ArrayList;');
  lines.push('import java.util.Arrays;');
  lines.push('import java.util.Collections;');
  lines.push('import lejos.remote.nxt.NXTConnection;');
  lines.push('');
  lines.push(`public class ${safeClass} {`);
  lines.push('    private static Configuration brickConfiguration;');
  lines.push('    private Set<UsedSensor> usedSensors = new LinkedHashSet<UsedSensor>();');
  lines.push(`    private Hal hal = new Hal(brickConfiguration, usedSensors);`);
  lines.push('');

  const usedHelpers = new Set<string>();
  const useHelper = (name: string) => {
    usedHelpers.add(name);
    return name;
  };
  const isRegulated = (port: string) => {
    const comp =
      config.components[port] ?? Object.values(config.components).find((c) => c.name === port);
    // Other power consumers than motors have no regulation.
    return (
      String(comp?.properties['MOTOR_REGULATION'] ?? 'TRUE') === 'TRUE' &&
      comp?.properties['MOTOR_TYPE'] !== 'OTHER'
    );
  };
  /** Index of a list position. */
  const listIndex = (list: string, position: string, index: NepoExpr | undefined) => {
    switch (position) {
      case 'FROM_START':
        return index ? emitExpr(index) : '0';
      case 'FROM_END':
        return `(${list}.size() - 1) - ${index ? emitExpr(index) : '0'}`;
      case 'LAST':
        return `${list}.size() - 1`;
      default:
        // `FIRST`, and `RANDOM` for backwards compatibility
        return '0';
    }
  };
  let loopCounter = 0;

  function emitExpr(expr: NepoExpr): string {
    switch (expr.kind) {
      case 'NumConst':
        return `${expr.value}f`;
      case 'BoolConst':
        return expr.value ? 'true' : 'false';
      case 'StringConst':
        return JSON.stringify(expr.value);
      case 'ColorConst':
        return `PickColor.${EV3_COLOURS[expr.hexValue.toUpperCase()] ?? 'NONE'}`;
      case 'VarRef':
        return `___${expr.name}`;
      case 'BinaryExpr': {
        const left = emitExpr(expr.left);
        const right = emitExpr(expr.right);
        if (expr.op === 'POWER') return `((float) Math.pow(${left}, ${right}))`;
        return `(${left} ${C_FAMILY_BINARY_OPS[expr.op]} ${right})`;
      }
      case 'UnaryExpr':
        return expr.op === 'NOT' ? `(!${emitExpr(expr.expr)})` : `(-${emitExpr(expr.expr)})`;
      case 'TernaryExpr':
        return `(${emitExpr(expr.condition)} ? ${emitExpr(expr.thenExpr)} : ${emitExpr(expr.elseExpr)})`;
      case 'SensorExpr':
        if (expr.sensorType === 'KEYS') {
          return `hal.isPressed(BrickKey.${expr.port === C.ANY ? 'ANY' : expr.port})`;
        }
        if (expr.sensorType === 'ULTRASONIC') {
          return `hal.getUltraSonicSensorDistance(SensorPort.S${expr.port})`;
        }
        if (expr.sensorType === 'TOUCH') {
          return `hal.isPressed(SensorPort.S${expr.port})`;
        }
        if (expr.sensorType === 'COLOR') {
          return `hal.getColorSensorColour(SensorPort.S${expr.port})`;
        }
        if (expr.sensorType === 'GYRO') {
          return `hal.getGyroSensorAngle(SensorPort.S${expr.port})`;
        }
        return '0f';
      case 'MethodCallExpr':
        return `____${expr.name}(${expr.args.map(emitExpr).join(', ')})`;
      case 'NullConst':
        return 'null';
      case 'MathConst':
        return MATH_CONSTANTS[expr.constant] ?? '0f';
      case 'MathSingleExpr': {
        const a = emitExpr(expr.arg);
        switch (expr.func) {
          case 'SQUARE':
            return `(float) Math.pow(${a}, 2)`;
          case 'ROOT':
            return `(float) Math.sqrt(${a})`;
          case 'LN':
            return `(float) Math.log(${a})`;
          case 'POW10':
            return `(float) Math.pow(10, ${a})`;
          case 'ROUNDUP':
            return `(float) Math.ceil(${a})`;
          case 'ROUNDDOWN':
            return `(float) Math.floor(${a})`;
          default:
            // ABS, SIN, COS, TAN, ASIN, ACOS, ATAN, EXP, LOG10, ROUND
            return `(float) Math.${expr.func.toLowerCase()}(${a})`;
        }
      }
      case 'MathPropExpr': {
        const a = emitExpr(expr.arg1);
        switch (expr.prop) {
          case 'EVEN':
            return `(${a} % 2 == 0)`;
          case 'ODD':
            return `(${a} % 2 == 1)`;
          case 'PRIME':
            return `${useHelper('_isPrime')}(${a})`;
          case 'WHOLE':
            return `(${a} % 1 == 0)`;
          case 'POSITIVE':
            return `(${a} > 0)`;
          case 'NEGATIVE':
            return `(${a} < 0)`;
          case 'DIVISIBLE_BY':
            return `(${a} % ${expr.arg2 ? emitExpr(expr.arg2) : '1f'} == 0)`;
        }
        break;
      }
      case 'MathConstrainExpr':
        return `Math.min(Math.max(${emitExpr(expr.value)}, ${emitExpr(expr.low)}), ${emitExpr(expr.high)})`;
      case 'MathRandomIntExpr': {
        const [from, to] = [emitExpr(expr.from), emitExpr(expr.to)];
        return `( Math.round(Math.random() * ((${to}) - (${from}))) + (${from}) )`;
      }
      case 'MathRandomFloatExpr':
        return '(float) Math.random()';
      case 'MathOnListExpr': {
        const list = emitExpr(expr.list);
        switch (expr.op) {
          case 'MIN':
            return `Collections.min(${list})`;
          case 'MAX':
            return `Collections.max(${list})`;
          case 'RANDOM':
            // No random element yet: returns the first one.
            return `${list}.get(0)`;
          default:
            return `${useHelper(LIST_HELPERS[expr.op])}(${list})`;
        }
      }
      case 'TextJoinExpr':
        return expr.items.map((item) => `String.valueOf(${emitExpr(item)})`).join(' + ');
      case 'NumberCastExpr':
        return expr.to === 'CHAR'
          ? `String.valueOf((char) (int) (${emitExpr(expr.value)}))`
          : `String.valueOf(${emitExpr(expr.value)})`;
      case 'TextToNumberExpr':
        return `Float.parseFloat(${emitExpr(expr.value)})`;
      case 'CharCodeExpr':
        return `((int) ${emitExpr(expr.text)}.charAt((int) (${emitExpr(expr.index)})))`;
      case 'ListCreateExpr': {
        if (expr.items.length === 0) return 'new ArrayList<>()';
        const typeArgument: Record<string, string> = {
          STRING: '<String>',
          BOOLEAN: '<Boolean>',
          COLOUR: '<PickColor>',
        };
        const items = expr.items.map((item) =>
          expr.itemType === 'NUMBER' ? `(float) ${emitExpr(item)}` : emitExpr(item),
        );
        return `new ArrayList<>(Arrays.${typeArgument[expr.itemType] ?? ''}asList(${items.join(', ')}))`;
      }
      case 'ListRepeatExpr':
        return `new ArrayList<>(Collections.nCopies( (int) ${emitExpr(expr.count)}, ${expr.itemType === 'NUMBER' ? ' (float) ' : ''}${emitExpr(expr.item)}))`;
      case 'ListLengthExpr':
        return `${emitExpr(expr.list)}.size()`;
      case 'ListIsEmptyExpr':
        return `${emitExpr(expr.list)}.isEmpty()`;
      case 'ListGetIndexExpr': {
        const list = emitExpr(expr.list);
        const method = expr.op === 'GET_REMOVE' ? 'remove' : 'get';
        return `${list}.${method}( (int) (${listIndex(list, expr.position, expr.index)}))`;
      }
      case 'ListGetSublistExpr': {
        const list = emitExpr(expr.list);
        // `subList` excludes its end, the block includes it.
        const from = `(int) (${listIndex(list, expr.from, expr.fromIndex)})`;
        const to = `(int) (${listIndex(list, expr.to, expr.toIndex)}) + 1`;
        return `new ArrayList<>(${list}.subList(${from}, ${to}))`;
      }
      case 'ListIndexOfExpr':
        return `${emitExpr(expr.list)}.${expr.position === 'LAST' ? 'lastIndexOf' : 'indexOf'}(${emitExpr(expr.item)})`;
      case 'NnGetOutputNeuronExpr':
        return `____${expr.neuronName}`;
      case 'NnGetWeightExpr':
        return `____w_${expr.fromNeuron}_${expr.toNeuron}`;
      case 'NnGetBiasExpr':
        return `____b_${expr.neuronName}`;
      case 'MotorGetPowerExpr': {
        const regulated = isRegulated(expr.port) ? 'Regulated' : 'Unregulated';
        return `hal.get${regulated}MotorSpeed(ActorPort.${expr.port})`;
      }
      case 'GetVolumeExpr':
        return 'hal.getVolume()';
      default:
        expr satisfies UnsupportedNode<NepoExpr, typeof JAVA_UNSUPPORTED_KINDS>;
        return '0f';
    }
    return '0f';
  }

  function emitStmt(stmt: NepoStmt, indent: string): void {
    switch (stmt.kind) {
      case 'AssignStmt':
        lines.push(`${indent}___${stmt.varName} = ${emitExpr(stmt.expr)};`);
        break;
      case 'VarDeclarationStmt':
        lines.push(
          `${indent}${mapJavaType(stmt.varType)} ___${stmt.name} = ${emitExpr(stmt.value)};`,
        );
        break;
      case 'MethodCallVoidStmt':
        lines.push(`${indent}____${stmt.name}(${stmt.args.map(emitExpr).join(', ')});`);
        break;
      case 'MethodReturnStmt': {
        const ret = `return${stmt.returnValue ? ` ${emitExpr(stmt.returnValue)}` : ''};`;
        lines.push(
          stmt.condition ? `${indent}if (${emitExpr(stmt.condition)}) ${ret}` : `${indent}${ret}`,
        );
        break;
      }
      case 'DriveActionStmt': {
        const dir =
          stmt.direction === 'BACKWARD' ? 'DriveDirection.BACKWARD' : 'DriveDirection.FOREWARD';
        if (stmt.distance) {
          lines.push(
            `${indent}hal.regulatedDrive(${dir}, ${emitExpr(stmt.speed)}, ${emitExpr(stmt.distance)});`,
          );
        } else {
          lines.push(`${indent}hal.drive(${dir}, ${emitExpr(stmt.speed)});`);
        }
        break;
      }
      case 'TurnActionStmt': {
        const dir = stmt.direction === 'LEFT' ? 'TurnDirection.LEFT' : 'TurnDirection.RIGHT';
        if (stmt.angle) {
          lines.push(
            `${indent}hal.rotateDirectionAngle(${dir}, ${emitExpr(stmt.speed)}, ${emitExpr(stmt.angle)});`,
          );
        } else {
          lines.push(`${indent}hal.rotateDirectionRegulated(${dir}, ${emitExpr(stmt.speed)});`);
        }
        break;
      }
      case 'StopDriveStmt':
        lines.push(`${indent}hal.stopRegulatedDrive();`);
        break;
      case 'DisplayTextActionStmt':
        lines.push(
          `${indent}hal.drawText(String.valueOf(${emitExpr(stmt.text)}), ${stmt.col ? emitExpr(stmt.col) : '0'}, ${stmt.row ? emitExpr(stmt.row) : '0'});`,
        );
        break;
      case 'WaitTimeStmt':
        lines.push(`${indent}hal.waitFor(${emitExpr(stmt.durationMs)});`);
        break;
      case 'IfStmt':
        stmt.branches.forEach((b, idx) => {
          lines.push(`${indent}${idx === 0 ? 'if' : 'else if'} ( ${emitExpr(b.condition)} ) {`);
          b.statements.forEach((s) => emitStmt(s, `${indent}    `));
          lines.push(`${indent}}`);
        });
        if (stmt.elseStatements.length > 0) {
          lines.push(`${indent}else {`);
          stmt.elseStatements.forEach((s) => emitStmt(s, `${indent}    `));
          lines.push(`${indent}}`);
        }
        break;
      case 'RepeatStmt': {
        const body = () => stmt.statements.forEach((s) => emitStmt(s, `${indent}    `));
        const condition = stmt.condition ? emitExpr(stmt.condition) : 'true';
        switch (stmt.mode) {
          case 'FOREVER':
            // `if ( true )` keeps code after the endless loop reachable for the Java compiler.
            lines.push(`${indent}if ( true ) {`);
            lines.push(`${indent}while ( true ) {`);
            body();
            lines.push(`${indent}}`);
            lines.push(`${indent}}`);
            return;
          case 'WHILE':
            lines.push(`${indent}while ( ${condition} ) {`);
            break;
          case 'UNTIL':
            lines.push(`${indent}while ( !(${condition}) ) {`);
            break;
          case 'TIMES': {
            const k = `k${loopCounter++}`;
            lines.push(
              `${indent}for ( int ${k} = 0; ${k} < ${stmt.times ? emitExpr(stmt.times) : '10f'}; ${k}+=1 ) {`,
            );
            break;
          }
          case 'FOR': {
            const v = `___${stmt.varName || 'i'}`;
            const [from, to, step] = [stmt.from, stmt.to, stmt.step].map((e, i) =>
              e ? emitExpr(e) : ['0f', '10f', '1f'][i],
            );
            lines.push(`${indent}for ( float ${v} = ${from}; ${v} < ${to}; ${v} += ${step} ) {`);
            break;
          }
          case 'FOR_EACH':
            lines.push(
              `${indent}for ( float ___${stmt.varName || 'item'} : ${stmt.listExpr ? emitExpr(stmt.listExpr) : 'new ArrayList<Float>()'} ) {`,
            );
            break;
        }
        body();
        lines.push(`${indent}}`);
        break;
      }
      case 'WaitStmt':
        lines.push(`${indent}while ( true ) {`);
        for (const branch of stmt.branches) {
          lines.push(`${indent}    if ( ${emitExpr(branch.condition)} ) {`);
          branch.statements.forEach((s) => emitStmt(s, `${indent}        `));
          lines.push(`${indent}        break;`);
          lines.push(`${indent}    }`);
        }
        lines.push(`${indent}    hal.waitFor(15);`);
        lines.push(`${indent}}`);
        break;
      case 'FlowControlStmt':
        lines.push(`${indent}${stmt.mode === 'BREAK' ? 'break' : 'continue'};`);
        break;
      case 'MathChangeStmt':
        lines.push(`${indent}___${stmt.varName} += ${emitExpr(stmt.delta)};`);
        break;
      case 'TextAppendStmt':
        lines.push(`${indent}___${stmt.varName} += String.valueOf(${emitExpr(stmt.text)});`);
        break;
      case 'ListSetIndexStmt': {
        const list = emitExpr(stmt.list);
        const value = stmt.value ? emitExpr(stmt.value) : '0f';
        const ix = `(int) (${listIndex(list, stmt.position, stmt.index)})`;
        if (stmt.op === 'REMOVE') {
          lines.push(`${indent}${list}.remove( ${ix});`);
        } else if (stmt.op === 'SET') {
          lines.push(`${indent}${list}.set(${ix}, ${value});`);
        } else if (stmt.position === 'LAST') {
          lines.push(`${indent}${list}.add(${value});`);
        } else {
          lines.push(`${indent}${list}.add(${ix}, ${value});`);
        }
        break;
      }
      case 'CurveActionStmt': {
        const distance = stmt.distance ? `, ${emitExpr(stmt.distance)}` : '';
        lines.push(
          `${indent}hal.driveInCurve(DriveDirection.${stmt.direction}, ${emitExpr(stmt.speedLeft)}, ${emitExpr(stmt.speedRight)}${distance});`,
        );
        break;
      }
      case 'MotorOnActionStmt': {
        if (!javaSupports(stmt, codegen)) break;
        const regulated = isRegulated(stmt.port) ? 'Regulated' : 'Unregulated';
        const speed = emitExpr(stmt.speed);
        if (stmt.durationMode && stmt.durationValue) {
          lines.push(
            `${indent}hal.rotate${regulated}Motor(ActorPort.${stmt.port}, ${speed}, MotorMoveMode.${stmt.durationMode}, ${emitExpr(stmt.durationValue)});`,
          );
        } else {
          lines.push(`${indent}hal.turnOn${regulated}Motor(ActorPort.${stmt.port}, ${speed});`);
        }
        break;
      }
      case 'MotorSetPowerActionStmt': {
        const regulated = isRegulated(stmt.port) ? 'Regulated' : 'Unregulated';
        lines.push(
          `${indent}hal.set${regulated}MotorSpeed(ActorPort.${stmt.port}, ${emitExpr(stmt.power)});`,
        );
        break;
      }
      case 'MotorStopActionStmt': {
        const regulated = isRegulated(stmt.port) ? 'Regulated' : 'Unregulated';
        lines.push(
          `${indent}hal.stop${regulated}Motor(ActorPort.${stmt.port}, MotorStopMode.${stmt.mode ?? 'FLOAT'});`,
        );
        break;
      }
      case 'ClearDisplayActionStmt':
        lines.push(`${indent}hal.clearDisplay();`);
        break;
      case 'StatusLightActionStmt':
        if (stmt.mode === 'OFF') lines.push(`${indent}hal.ledOff();`);
        else if (stmt.mode === 'RESET') lines.push(`${indent}hal.resetLED();`);
        else
          lines.push(
            `${indent}hal.ledOn(BrickLedColor.${stmt.color ?? 'GREEN'}, BlinkMode.${stmt.mode});`,
          );
        break;
      case 'ToneActionStmt':
        lines.push(
          `${indent}hal.playTone(${emitExpr(stmt.frequency)}, ${emitExpr(stmt.duration)});`,
        );
        break;
      case 'PlayNoteActionStmt':
        lines.push(`${indent}hal.playTone( (float) ${stmt.frequency},  (float) ${stmt.duration});`);
        break;
      case 'PlayFileActionStmt':
        lines.push(`${indent}hal.playFile(${stmt.fileName});`);
        break;
      case 'SetVolumeActionStmt':
        lines.push(`${indent}hal.setVolume(${emitExpr(stmt.volume)});`);
        break;
      case 'SetLanguageActionStmt':
        lines.push(`${indent}hal.setLanguage("${SPEECH_VOICES[stmt.language]}");`);
        break;
      case 'SayTextActionStmt': {
        const text =
          stmt.text.kind === 'StringConst'
            ? emitExpr(stmt.text)
            : `String.valueOf(${emitExpr(stmt.text)})`;
        const voice =
          stmt.speed && stmt.pitch ? `,${emitExpr(stmt.speed)},${emitExpr(stmt.pitch)}` : '';
        lines.push(`${indent}hal.sayText(${text}${voice});`);
        break;
      }
      case 'SerialWriteActionStmt':
        lines.push(`${indent}System.out.println(${emitExpr(stmt.value)});`);
        break;
      case 'SensorResetStmt':
        if (!javaSupports(stmt, codegen)) break;
        if (stmt.sensorType === 'TIMER') {
          lines.push(`${indent}hal.resetTimer(${stmt.port});`);
        } else if (stmt.sensorType === 'ENCODER') {
          const regulated = isRegulated(stmt.port) ? 'Regulated' : 'Unregulated';
          lines.push(`${indent}hal.reset${regulated}MotorTacho(ActorPort.${stmt.port});`);
        } else {
          lines.push(`${indent}hal.resetGyroSensor(SensorPort.S${stmt.port});`);
        }
        break;
      case 'NnStepStmt':
        lines.push(`${indent}____nnStep();`);
        break;
      case 'NnSetInputNeuronStmt':
        lines.push(`${indent}____${stmt.neuronName} = ${emitExpr(stmt.value)};`);
        break;
      case 'NnSetWeightStmt':
        lines.push(`${indent}____w_${stmt.fromNeuron}_${stmt.toNeuron} = ${emitExpr(stmt.value)};`);
        break;
      case 'NnSetBiasStmt':
        lines.push(`${indent}____b_${stmt.neuronName} = ${emitExpr(stmt.value)};`);
        break;
      default:
        stmt satisfies UnsupportedNode<NepoStmt, typeof JAVA_UNSUPPORTED_KINDS>;
        break;
    }
  }

  for (const gv of program.globalVariables) {
    lines.push(`    private ${mapJavaType(gv.varType)} ___${gv.name};`);
  }
  if (program.globalVariables.length > 0) lines.push('');

  // Neural network: neuron, weight, and bias fields and the step method
  const nn = runnableNeuralNetwork(program);
  if (nn) {
    const { neurons, units } = neuralNetworkUnits(nn);
    for (const neuron of neurons) {
      lines.push(`    private float ____${neuron};`);
    }
    const steps: string[] = [];
    for (const unit of units) {
      const target = `____${unit.neuron}`;
      lines.push(`    private float ____b_${unit.neuron} = ${unit.bias}f;`);
      for (const input of unit.inputs) {
        lines.push(`    private float ____w_${input.neuron}_${unit.neuron} = ${input.weight}f;`);
      }
      steps.push(`        ${target} = ${neuralNetworkSum(unit)};`);
      const activation: Partial<Record<NnActivation, string>> = {
        relu: `(float) Math.max(0, ${target})`,
        tanh: `(float) Math.tanh(${target})`,
        sigmoid: `(float) 1 / (1 + (float) Math.exp(-${target}))`,
        bool: `${target} < 1 ? 0 : 1`,
      };
      if (activation[nn.activation]) {
        steps.push(`        ${target} = ${activation[nn.activation]};`);
      }
    }
    lines.push('', '    private void ____nnStep() {', ...steps, '    }', '');
  }

  lines.push('    public static void main(String[] args) {');
  lines.push('        try {');
  lines.push(`             brickConfiguration = new EV3Configuration.Builder()`);
  lines.push(`                .setWheelDiameter(${config.wheelDiameterCm ?? 5.6})`);
  lines.push(`                .setTrackWidth(${config.trackWidthCm ?? 18.0})`);
  lines.push(`                .build();`);
  lines.push(`            new ${safeClass}().run();`);
  lines.push('        } catch ( Exception e ) {');
  lines.push('            Hal.displayExceptionWaitForKeyPress(e);');
  lines.push('        }');
  lines.push('    }');
  lines.push('');
  lines.push('    public void run() throws Exception {');
  if (usesSpeech(program)) lines.push(`        hal.setLanguage("${speechVoiceOfLocale(locale)}");`);
  for (const gv of program.globalVariables) {
    if (gv.value) lines.push(`        ___${gv.name} = ${emitExpr(gv.value)};`);
  }
  program.mainStatements.forEach((s) => emitStmt(s, '        '));
  lines.push('        hal.closeResources();');
  lines.push('    }');

  const signature = (m: NepoMethodDecl) =>
    `private ${mapJavaType(m.returnType)} ____${m.name}(${m.parameters.map((p) => `${mapJavaType(p.paramType)} ___${p.name}`).join(', ')})`;
  for (const m of program.methods) {
    lines.push('');
    lines.push(`    ${signature(m)} {`);
    m.statements.forEach((s) => emitStmt(s, '        '));
    if (m.returnExpr) {
      lines.push(`        return ${emitExpr(m.returnExpr)};`);
    }
    lines.push('    }');
  }
  for (const name of Object.keys(JAVA_HELPERS).filter((n) => usedHelpers.has(n))) {
    lines.push('', `    ${JAVA_HELPERS[name]}`);
  }
  lines.push('}');

  return lines.join('\n') + '\n';
}
