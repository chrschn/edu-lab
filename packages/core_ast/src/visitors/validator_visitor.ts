import type {
  BlockPlacement,
  ComponentType,
  ConfigComponentInstance,
  ConfigurationModel,
  MatrixSize,
  RobotPluginManifest,
  Tier,
  ValidationDiagnostic,
} from '@edulab/protocol';
import type { MessageKey } from '@edulab/i18n';
import { configuredLedMatrix, isLedMatrixModule } from '@edulab/platforms';
import { C, componentParts, isComponentType, isOfType } from '@edulab/protocol';
import type { NepoExpr, NepoMethodDecl, NepoProgram, NepoStmt } from '../ast/nodes.js';
import { exprChildren, forEachNode, isEmptyInput, stmtBodies, stmtExprs } from '../ast/children.js';
import { neuronBias, neuronWeight } from '../neural_network/nn_model.js';
import { invalidNeuronNames } from '../neural_network/nn_names.js';
import { motionKitPinConflict } from './codegens/calliope_addons.js';
import { supportsNode } from './codegens/index.js';
import { needsDecimals } from './codegens/integers.js';
import { validateConfiguration } from './configuration_validator.js';
import type { KeyedDiagnostic } from './keyed_diagnostic.js';
import { checkProgramTypes } from './type_checker.js';
import type { ExpectedType, TypeMismatch } from './type_checker.js';
import { stackMachineRobotOnly } from './stack_machine_visitor.js';
import type { RobotOnlyReason } from './stack_machine_visitor.js';

/** Messages for a neural network block naming a neuron the network lacks, by the role. */
const NN_ROLE_MESSAGES: Record<'input' | 'output' | 'bias', MessageKey> = {
  input: 'VALIDATION_NN_UNKNOWN_INPUT',
  output: 'VALIDATION_NN_UNKNOWN_OUTPUT',
  bias: 'VALIDATION_NN_NO_BIAS',
};

/** How blocks that the simulation only stands in for behave there, by the reason. */
const ROBOT_ONLY_MESSAGES: Record<RobotOnlyReason, MessageKey> = {
  radio: 'VALIDATION_ROBOT_ONLY_RADIO',
  bluetooth: 'VALIDATION_ROBOT_ONLY_BLUETOOTH',
  extension: 'VALIDATION_ROBOT_ONLY_EXTENSION',
  irseeker: 'VALIDATION_ROBOT_ONLY_IRSEEKER',
  'pin-pulse': 'VALIDATION_ROBOT_ONLY_PIN_PULSE',
  addon: 'VALIDATION_ROBOT_ONLY_ADDON',
  accelerometer: 'VALIDATION_ROBOT_ONLY_ACCELEROMETER',
  'display-switch': 'VALIDATION_ROBOT_ONLY_DISPLAY_SWITCH',
  'sound-file': 'VALIDATION_ROBOT_ONLY_SOUND_FILE',
  ir: 'VALIDATION_ROBOT_ONLY_IR',
  'ir-code': 'VALIDATION_ROBOT_ONLY_IR_CODE',
  'code-pad': 'VALIDATION_ROBOT_ONLY_CODE_PAD',
};

/** A type name as a message reference, which messages show translated. */
const typeLabel = (type: ExpectedType) => `%{BKY_VARIABLES_TYPE_${type}}`;

/** The error of a block whose type does not fit where it is used. */
function typeMismatchDiagnostic(mismatch: TypeMismatch): KeyedDiagnostic {
  const types = { expected: typeLabel(mismatch.expected), actual: typeLabel(mismatch.actual) };
  return mismatch.variable === undefined
    ? {
        severity: 'error',
        code: 'TYPE_MISMATCH',
        messageI18nKey: 'VALIDATION_TYPE_MISMATCH',
        messageParams: types,
        blockId: mismatch.blockId,
      }
    : {
        severity: 'error',
        code: 'VARIABLE_TYPE_MISMATCH',
        messageI18nKey: 'VALIDATION_VARIABLE_TYPE_MISMATCH',
        messageParams: { ...types, name: mismatch.variable },
        blockId: mismatch.blockId,
      };
}

export interface UsedHardwareSummary {
  usedSensors: Array<{ port: string; sensorType: string; mode: string }>;
  usedActors: Array<{ port: string; actorType: string }>;
  usedPins: Array<{ pin: string; direction: 'IN' | 'OUT'; mode: string }>;
  usesDifferentialDrive: boolean;
  usesOmniDrive: boolean;
  usesTimer: boolean;
  usesNeuralNetwork: boolean;
}

export interface ValidationResult {
  valid: boolean;
  diagnostics: ValidationDiagnostic[];
  usedHardware: UsedHardwareSummary;
}

const IMPLICIT_SENSORS = new Set([
  'TIMER',
  'TIME',
  'GESTURE',
  'COMPASS',
  'GYRO',
  'TEMPERATURE',
  'LIGHT',
  'SOUND',
]);

const PIN_COMPONENT_TYPES: readonly ComponentType[] = [
  'DIGITALIN',
  'ANALOGIN',
  'DIGITALOUT',
  'ANALOGOUT',
];

/**
 * Statements whose empty inputs take a default: the position of an EV3 picture, and the value of
 * a function parameter, which its block has no input for.
 */
const OPTIONAL_INPUT_STATEMENTS: ReadonlySet<NepoStmt['kind']> = new Set([
  'ShowPictureActionStmt',
  'VarDeclarationStmt',
]);

/** The error of a block with an empty input. */
const missingInput = (blockId: string): KeyedDiagnostic => ({
  severity: 'error',
  code: 'MISSING_INPUT',
  messageI18nKey: 'VALIDATION_MISSING_INPUT',
  messageParams: {},
  blockId,
});

/** Whether a diagnostic prevents running the program on the robot. */
export const blocksRobotRun = (d: ValidationDiagnostic) => d.severity === 'error';

/** Whether a diagnostic prevents running the program in the simulation. */
export const blocksSimulationRun = (d: ValidationDiagnostic) =>
  d.severity === 'error' && d.code !== 'UNSUPPORTED_ON_ROBOT' && d.code !== 'DECIMALS_ON_ROBOT';

/** Configuration component types that can serve each sensor type. */
const SENSOR_COMPONENT_TYPES: Record<string, readonly ComponentType[]> = {
  ULTRASONIC: ['ULTRASONIC'],
  COLOR: ['COLOR', 'OPTICAL'],
  TOUCH: ['TOUCH'],
  GYRO: ['GYRO', 'ACCELEROMETER', 'IMU'],
  COMPASS: ['COMPASS', 'IMU'],
  INFRARED: ['INFRARED'],
  // The remote's buttons are read by the infrared sensor.
  IRREMOTE: ['INFRARED'],
  LIGHT: ['LIGHT', 'COLOR'],
  SOUND: ['SOUND'],
  ENCODER: ['ENCODER', 'MOTOR', 'DIFFERENTIALDRIVE'],
  KEYS: ['KEYS'],
  TEMPERATURE: ['TEMPERATURE'],
  ODOMETRY: ['ODOMETRY', 'OMNIDRIVE'],
  OPTICAL: ['OPTICAL', 'COLOR'],
  LED: ['LED', 'RGBLED'],
};

/** The component types that a configured component includes, according to the robot's catalogue. */
function partsOf(
  component: ConfigComponentInstance,
  manifest?: RobotPluginManifest,
): readonly ComponentType[] {
  return manifest?.hardware ? componentParts(manifest.hardware, component) : [];
}

/** Whether the component is of one of the types or includes a part of one of them. */
function fitsTypes(
  component: ConfigComponentInstance,
  accepted: readonly ComponentType[],
  manifest?: RobotPluginManifest,
): boolean {
  return (
    isOfType(component, accepted) || partsOf(component, manifest).some((t) => accepted.includes(t))
  );
}

/** The component types that can serve the sensor type. */
function sensorComponentTypes(sensorType: string): readonly ComponentType[] {
  return SENSOR_COMPONENT_TYPES[sensorType] ?? (isComponentType(sensorType) ? [sensorType] : []);
}

/** Names of the configured components that can serve as port for the sensor type. */
export function getSensorPortNames(config: ConfigurationModel, sensorType: string): string[] {
  const accepted = sensorComponentTypes(sensorType);
  const names = Object.values(config.components)
    .filter((c) => isOfType(c, accepted))
    .map((c) => c.name);
  return accepted === SENSOR_COMPONENT_TYPES.KEYS && names.length > 1 ? [...names, C.ANY] : names;
}

function hasDifferentialDriveInConfig(
  config: ConfigurationModel,
  manifest?: RobotPluginManifest,
): boolean {
  if (manifest?.configurationStyle === 'fixed') {
    return manifest.kinematics === 'differential';
  }
  const comps = Object.values(config.components);
  // Without a drive, any two motors can drive.
  return (
    comps.some((c) => fitsTypes(c, ['DIFFERENTIALDRIVE'], manifest)) ||
    comps.filter((c) => isOfType(c, ['MOTOR', 'ENCODER'])).length >= 2
  );
}

function findComponentForPortOrType(
  config: ConfigurationModel,
  port: string | undefined,
  acceptedTypes: readonly ComponentType[],
  manifest?: RobotPluginManifest,
): boolean {
  if (manifest?.configurationStyle === 'fixed') {
    return true;
  }
  const comps = Object.values(config.components);

  if (port === C.ANY && acceptedTypes.includes('KEYS')) {
    return getSensorPortNames(config, 'KEYS').includes(C.ANY);
  }
  if (port && port !== 'NO_PORT' && port !== '') {
    const byName =
      (Object.hasOwn(config.components, port) ? config.components[port] : undefined) ??
      comps.find((c) => c.name === port || c.connections.PORT === port);
    if (byName && isOfType(byName, acceptedTypes)) {
      return true;
    }
    // A component that includes the part, like a Calli:bot, serves every port of it.
    return comps.some((c) => partsOf(c, manifest).some((t) => acceptedTypes.includes(t)));
  }

  return comps.some((c) => fitsTypes(c, acceptedTypes, manifest));
}

/** Validates the program against the configuration and robot, without changing it. */
export function validateProgramAgainstConfiguration(
  program: NepoProgram,
  config: ConfigurationModel,
  manifest?: RobotPluginManifest,
): ValidationResult {
  const diagnostics: KeyedDiagnostic[] = [];
  const usedHardware: UsedHardwareSummary = {
    usedSensors: [],
    usedActors: [],
    usedPins: [],
    usesDifferentialDrive: false,
    usesOmniDrive: false,
    usesTimer: false,
    usesNeuralNetwork: false,
  };

  for (const blockId of program.duplicateStartBlockIds ?? []) {
    diagnostics.push({
      severity: 'error',
      code: 'DUPLICATE_START_BLOCK',
      messageI18nKey: 'VALIDATION_DUPLICATE_START_BLOCK',
      messageParams: {},
      blockId,
    });
  }

  // Blocks the parser doesn't know generate no code; the program runs without them.
  const isUnknown = (node: NepoExpr | NepoStmt) =>
    node.kind === 'UnknownExpr' || node.kind === 'UnknownStmt';
  forEachNode(program, (node) => {
    if (!isUnknown(node)) return;
    diagnostics.push({
      severity: 'warning',
      code: 'UNKNOWN_BLOCK',
      messageI18nKey: 'VALIDATION_UNKNOWN_BLOCK',
      messageParams: {},
      blockId: node.meta.blockId,
    });
  });

  // Blocks the robot's codegen cannot translate, and those the simulation only stands in for
  if (manifest) {
    // `json` targets run the simulation bytecode on the robot, which the robot check covers.
    const checkSimulation = manifest.hasSimulation && manifest.targetLanguage !== 'json';
    forEachNode(program, (node) => {
      if (isUnknown(node)) return;
      const onRobot = supportsNode(manifest.targetLanguage, node, manifest.codegen);
      if (!onRobot && manifest.codegen.integersOnly && needsDecimals(node)) {
        diagnostics.push({
          severity: 'error',
          code: 'DECIMALS_ON_ROBOT',
          messageI18nKey: 'VALIDATION_DECIMALS_ON_ROBOT',
          messageParams: { robot: manifest.displayName },
          blockId: node.meta.blockId,
        });
      } else if (!onRobot) {
        diagnostics.push({
          severity: 'error',
          code: 'UNSUPPORTED_ON_ROBOT',
          messageI18nKey: 'VALIDATION_UNSUPPORTED_ON_ROBOT',
          messageParams: { robot: manifest.displayName },
          blockId: node.meta.blockId,
        });
      }
      const robotOnly = stackMachineRobotOnly(node);
      if (checkSimulation && onRobot && robotOnly) {
        diagnostics.push({
          severity: 'info',
          code: 'ROBOT_ONLY',
          messageI18nKey: ROBOT_ONLY_MESSAGES[robotOnly],
          messageParams: {},
          blockId: node.meta.blockId,
        });
      }
    });
  }

  diagnostics.push(...validateConfiguration(config, manifest));
  diagnostics.push(
    ...checkProgramTypes(program, manifest?.codegen.features).map(typeMismatchDiagnostic),
  );

  // Parameters are only in scope in the body of their function.
  const parameterOwners = new Map<string, string>();
  for (const m of program.methods) {
    for (const p of m.parameters) parameterOwners.set(p.name, m.name);
  }
  for (const v of program.globalVariables) parameterOwners.delete(v.name);
  const globalNames = new Set(program.globalVariables.map((v) => v.name));
  let currentMethod: NepoMethodDecl | undefined;
  // Variables of the loops enclosing the statement being visited.
  const loopVariables: string[] = [];
  // Loops enclosing the statement being visited, within its function or the main program.
  let loopDepth = 0;

  // A program without a network has no neurons for its neural network blocks to name.
  const network = program.neuralNetwork;

  /** Reports a neural network block naming a neuron the network lacks in that role. */
  function checkNeuron(role: 'input' | 'output' | 'bias', name: string, blockId: string): void {
    const found =
      network &&
      (role === 'input'
        ? network.inputs.includes(name)
        : role === 'output'
          ? network.outputs.includes(name)
          : neuronBias(network, name) !== undefined);
    if (found) return;
    diagnostics.push({
      severity: 'error',
      code: 'NN_UNKNOWN_NEURON',
      messageI18nKey: NN_ROLE_MESSAGES[role],
      messageParams: { name },
      blockId,
    });
  }

  /** Reports a neural network block naming two neurons that no weight connects. */
  function checkConnection(from: string, to: string, blockId: string): void {
    if (network && neuronWeight(network, from, to) !== undefined) return;
    diagnostics.push({
      severity: 'error',
      code: 'NN_NOT_CONNECTED',
      messageI18nKey: 'VALIDATION_NN_NOT_CONNECTED',
      messageParams: { from, to },
      blockId,
    });
  }

  /** Reports a reference to no variable, an undeclared one, or a parameter out of scope. */
  function checkVariableScope(name: string, blockId: string): void {
    if (name === '') {
      diagnostics.push({
        severity: 'error',
        code: 'VARIABLE_MISSING',
        messageI18nKey: 'VALIDATION_VARIABLE_MISSING',
        messageParams: {},
        blockId,
      });
      return;
    }
    const isParameter = currentMethod?.parameters.some((p) => p.name === name) ?? false;
    if (isParameter || globalNames.has(name) || loopVariables.includes(name)) return;
    const owner = parameterOwners.get(name);
    if (owner === undefined) {
      diagnostics.push({
        severity: 'error',
        code: 'VARIABLE_UNDECLARED',
        messageI18nKey: 'VALIDATION_VARIABLE_UNDECLARED',
        messageParams: { name },
        blockId,
      });
      return;
    }
    diagnostics.push({
      severity: 'error',
      code: 'VARIABLE_OUT_OF_SCOPE',
      messageI18nKey: 'VALIDATION_VARIABLE_OUT_OF_SCOPE',
      messageParams: { name, function: owner },
      blockId,
    });
  }

  const methodNames = new Set(program.methods.map((m) => m.name));
  const disabledMethodNames = new Set(program.disabledMethodNames);

  /** Reports a call of a function that is disabled or not defined. */
  function checkCall(name: string, blockId: string): void {
    if (methodNames.has(name)) return;
    diagnostics.push({
      severity: 'error',
      code: 'FUNCTION_UNDEFINED',
      messageI18nKey: disabledMethodNames.has(name)
        ? 'VALIDATION_FUNCTION_DISABLED'
        : 'VALIDATION_FUNCTION_UNDEFINED',
      messageParams: { name },
      blockId,
    });
  }

  /** Reports the block if one of its inputs is empty or holds a disabled block. */
  function checkInputs(inputs: ReadonlyArray<NepoExpr | undefined>, blockId: string): void {
    const missing = inputs.some((e) => e !== undefined && (isEmptyInput(e) || e.meta.disabled));
    if (missing) diagnostics.push(missingInput(blockId));
  }

  /** Records the use of a motor and reports it if it isn't configured. */
  function useMotor(port: string, blockId: string): void {
    usedHardware.usedActors.push({ port, actorType: 'MOTOR' });
    if (!findComponentForPortOrType(config, port, ['MOTOR', 'ENCODER'], manifest)) {
      diagnostics.push({
        severity: 'error',
        code: 'MISSING_CONFIG_COMPONENT',
        messageI18nKey: 'VALIDATION_MISSING_COMPONENT',
        messageParams: { componentType: 'MOTOR', port },
        blockId,
      });
    }
  }

  /** Reports a display block if the robot's LED matrix is a module that isn't configured. */
  function useLedMatrix(blockId: string, port?: string): void {
    if (!manifest || !isLedMatrixModule(manifest)) return;
    const configured = port
      ? Object.values(config.components).some((c) => c.name === port && isOfType(c, ['LEDMATRIX']))
      : configuredLedMatrix(manifest, config) !== undefined;
    if (configured) return;
    diagnostics.push({
      severity: 'error',
      code: 'MISSING_CONFIG_COMPONENT',
      messageI18nKey: 'VALIDATION_MISSING_COMPONENT',
      messageParams: { componentType: 'LEDMATRIX', port: port ?? '' },
      blockId,
    });
  }

  /** Records the use of a module and reports it if no component of its type is configured. */
  function useModule(port: string, componentType: ComponentType, blockId: string): void {
    usedHardware.usedActors.push({ port, actorType: componentType });
    if (!findComponentForPortOrType(config, port, [componentType], manifest)) {
      diagnostics.push({
        severity: 'error',
        code: 'MISSING_CONFIG_COMPONENT',
        messageI18nKey: 'VALIDATION_MISSING_COMPONENT',
        messageParams: { componentType, port },
        blockId,
      });
    }
  }

  function visitExpr(expr: NepoExpr | undefined): void {
    if (!expr || expr.meta.disabled) return;
    checkInputs(exprChildren(expr), expr.meta.blockId);
    exprChildren(expr).forEach(visitExpr);

    switch (expr.kind) {
      case 'VarRef':
        checkVariableScope(expr.name, expr.meta.blockId);
        break;
      case 'MethodCallExpr':
        checkCall(expr.name, expr.meta.blockId);
        break;
      case 'MotorGetPowerExpr':
        useMotor(expr.port, expr.meta.blockId);
        break;
      case 'DisplayGetPixelExpr':
      case 'DisplayGetBrightnessExpr':
        useLedMatrix(expr.meta.blockId);
        break;
      case 'IrReceiveExpr':
        useModule('', 'IR_TRANSCEIVER', expr.meta.blockId);
        break;
      case 'PinReadExpr':
        usedHardware.usedPins.push({ pin: expr.pin, direction: 'IN', mode: expr.mode });
        if (
          manifest?.configurationStyle === 'new-visual' &&
          // In the legacy naming, DIGITALOUT and ANALOGOUT read a pin (and the others write one).
          !findComponentForPortOrType(config, expr.pin, ['DIGITALOUT', 'ANALOGOUT'], manifest)
        ) {
          // Only robots whose catalogue offers pin components need one for the pin.
          const offersPinComponents = manifest.hardware?.componentTypes.some((t) =>
            PIN_COMPONENT_TYPES.includes(t.type),
          );
          if (offersPinComponents) {
            diagnostics.push({
              severity: 'error',
              code: 'MISSING_CONFIG_COMPONENT',
              messageI18nKey: 'VALIDATION_MISSING_COMPONENT',
              messageParams: { componentType: `${expr.mode}_PIN`, port: expr.pin },
              blockId: expr.meta.blockId,
            });
          }
        }
        break;
      case 'SensorExpr': {
        if (expr.sensorType === 'TIMER') {
          usedHardware.usesTimer = true;
          return;
        }
        usedHardware.usedSensors.push({
          port: expr.port,
          sensorType: expr.sensorType,
          mode: expr.mode,
        });

        // The touchable pins are part of the board.
        if (expr.sensorType === 'PINTOUCH') break;
        const accepted = sensorComponentTypes(expr.sensorType);
        const found = findComponentForPortOrType(config, expr.port, accepted, manifest);
        if (!found && !(expr.port === 'NO_PORT' && IMPLICIT_SENSORS.has(expr.sensorType))) {
          diagnostics.push({
            severity: 'error',
            code: 'MISSING_CONFIG_COMPONENT',
            messageI18nKey: 'VALIDATION_MISSING_COMPONENT',
            messageParams: {
              componentType: expr.sensorType,
              port: expr.port || 'default',
            },
            blockId: expr.meta.blockId,
          });
        }
        break;
      }
      case 'NnGetOutputNeuronExpr':
        usedHardware.usesNeuralNetwork = true;
        checkNeuron('output', expr.neuronName, expr.meta.blockId);
        break;
      case 'NnGetWeightExpr':
        usedHardware.usesNeuralNetwork = true;
        checkConnection(expr.fromNeuron, expr.toNeuron, expr.meta.blockId);
        break;
      case 'NnGetBiasExpr':
        usedHardware.usesNeuralNetwork = true;
        checkNeuron('bias', expr.neuronName, expr.meta.blockId);
        break;
      case 'CustomExtensionExpr':
        if (
          (manifest?.supportedExtensions && !manifest.supportedExtensions.includes('pxt')) ||
          !expr.codeTemplate
        ) {
          diagnostics.push({
            severity: 'error',
            code: 'UNSUPPORTED_ON_ROBOT',
            messageI18nKey: 'VALIDATION_UNSUPPORTED_ON_ROBOT',
            messageParams: {
              blockType: expr.meta.blockType,
              robot: manifest?.displayName ?? program.robot,
            },
            blockId: expr.meta.blockId,
          });
        }
        break;
      default:
        break;
    }
  }

  function visitStmt(stmt: NepoStmt): void {
    if (stmt.meta.disabled) return;
    if (!OPTIONAL_INPUT_STATEMENTS.has(stmt.kind)) checkInputs(stmtExprs(stmt), stmt.meta.blockId);
    stmtExprs(stmt).forEach(visitExpr);

    switch (stmt.kind) {
      case 'AssignStmt':
        checkVariableScope(stmt.varName, stmt.meta.blockId);
        break;
      case 'IfStmt':
      case 'WaitStmt':
        stmtBodies(stmt).forEach((body) => body.forEach(visitStmt));
        break;
      case 'RepeatStmt':
        if (stmt.varName !== undefined) loopVariables.push(stmt.varName);
        loopDepth++;
        stmt.statements.forEach(visitStmt);
        loopDepth--;
        if (stmt.varName !== undefined) loopVariables.pop();
        break;
      case 'FlowControlStmt':
        if (loopDepth === 0) {
          diagnostics.push({
            severity: 'error',
            code: 'FLOW_CONTROL_OUTSIDE_LOOP',
            messageI18nKey: 'VALIDATION_FLOW_CONTROL_OUTSIDE_LOOP',
            messageParams: {},
            blockId: stmt.meta.blockId,
          });
        }
        break;
      case 'MathChangeStmt':
        checkVariableScope(stmt.varName, stmt.meta.blockId);
        break;
      case 'TextAppendStmt':
        checkVariableScope(stmt.varName, stmt.meta.blockId);
        break;
      case 'DriveActionStmt':
      case 'CurveActionStmt':
      case 'TurnActionStmt':
      case 'StopDriveStmt':
        usedHardware.usesDifferentialDrive = true;
        if (!hasDifferentialDriveInConfig(config, manifest)) {
          diagnostics.push({
            severity: 'error',
            code: 'MISSING_DIFF_DRIVE',
            messageI18nKey: 'VALIDATION_MISSING_DIFF_DRIVE',
            messageParams: {},
            blockId: stmt.meta.blockId,
          });
        }
        break;
      case 'MotorOnActionStmt': {
        const actorType = stmt.isServo ? 'SERVO' : 'MOTOR';
        usedHardware.usedActors.push({ port: stmt.port, actorType });
        const accepted: readonly ComponentType[] = stmt.isServo
          ? ['SERVO', 'MOTOR']
          : ['MOTOR', 'ENCODER', 'SERVO', 'STEPMOTOR'];
        if (!findComponentForPortOrType(config, stmt.port, accepted, manifest)) {
          diagnostics.push({
            severity: 'error',
            code: 'MISSING_CONFIG_COMPONENT',
            messageI18nKey: 'VALIDATION_MISSING_COMPONENT',
            messageParams: { componentType: actorType, port: stmt.port },
            blockId: stmt.meta.blockId,
          });
        }
        break;
      }
      case 'MotorStopActionStmt':
      case 'MotorSetPowerActionStmt':
        useMotor(stmt.port, stmt.meta.blockId);
        break;
      case 'RelayActionStmt':
        usedHardware.usedActors.push({ port: stmt.port, actorType: 'RELAY' });
        if (!findComponentForPortOrType(config, stmt.port, ['RELAY'], manifest)) {
          diagnostics.push({
            severity: 'error',
            code: 'MISSING_CONFIG_COMPONENT',
            messageI18nKey: 'VALIDATION_MISSING_COMPONENT',
            messageParams: { componentType: 'RELAY', port: stmt.port },
            blockId: stmt.meta.blockId,
          });
        }
        break;
      case 'MotorPairOnActionStmt':
        useMotor(stmt.portA, stmt.meta.blockId);
        useMotor(stmt.portB, stmt.meta.blockId);
        // One motor can't run at two speeds.
        if (stmt.portA === stmt.portB) {
          diagnostics.push({
            severity: 'error',
            code: 'SAME_MOTOR_TWICE',
            messageI18nKey: 'VALIDATION_SAME_MOTOR_TWICE',
            messageParams: { port: stmt.portA },
            blockId: stmt.meta.blockId,
          });
        }
        break;
      case 'MotorPairStopActionStmt':
        if (!findComponentForPortOrType(config, undefined, ['MOTOR'], manifest)) {
          diagnostics.push({
            severity: 'error',
            code: 'MISSING_CONFIG_COMPONENT',
            messageI18nKey: 'VALIDATION_MISSING_COMPONENT',
            messageParams: { componentType: 'MOTOR', port: '' },
            blockId: stmt.meta.blockId,
          });
        }
        break;
      case 'OmniDriveActionStmt':
        usedHardware.usesOmniDrive = true;
        break;
      case 'FourDigitDisplayShowActionStmt':
      case 'FourDigitDisplayClearActionStmt':
        useModule(stmt.port, 'FOURDIGITDISPLAY', stmt.meta.blockId);
        break;
      case 'DisplayTextActionStmt':
      case 'DisplayImageActionStmt':
      case 'ClearDisplayActionStmt':
      case 'DisplaySetBrightnessActionStmt':
        useLedMatrix(stmt.meta.blockId, stmt.port);
        break;
      case 'DisplaySetPixelActionStmt':
        useLedMatrix(stmt.meta.blockId);
        break;
      case 'LedBarSetActionStmt':
        useModule(stmt.port, 'LEDBAR', stmt.meta.blockId);
        break;
      case 'IrSendStmt':
        useModule('', 'IR_TRANSCEIVER', stmt.meta.blockId);
        break;
      // The Motion Kit takes the Grove sockets and their pins.
      case 'MotionKitActionStmt': {
        const conflict = motionKitPinConflict(config);
        if (conflict !== undefined) {
          diagnostics.push({
            severity: 'error',
            code: 'PINS_IN_USE',
            messageI18nKey: 'VALIDATION_MOTION_KIT_PINS_IN_USE',
            messageParams: { name: conflict },
            blockId: stmt.meta.blockId,
          });
        }
        break;
      }
      case 'LedOnActionStmt':
        usedHardware.usedActors.push({ port: stmt.port, actorType: 'LED' });
        if (!findComponentForPortOrType(config, stmt.port, ['LED', 'RGBLED', 'LIGHT'], manifest)) {
          diagnostics.push({
            severity: 'error',
            code: 'MISSING_CONFIG_COMPONENT',
            messageI18nKey: 'VALIDATION_MISSING_COMPONENT',
            messageParams: { componentType: 'LED', port: stmt.port },
            blockId: stmt.meta.blockId,
          });
        }
        break;
      case 'LedOffActionStmt':
        usedHardware.usedActors.push({ port: stmt.port, actorType: 'LED' });
        if (!findComponentForPortOrType(config, stmt.port, ['LED', 'RGBLED', 'LIGHT'], manifest)) {
          diagnostics.push({
            severity: 'error',
            code: 'MISSING_CONFIG_COMPONENT',
            messageI18nKey: 'VALIDATION_MISSING_COMPONENT',
            messageParams: { componentType: 'LED', port: stmt.port },
            blockId: stmt.meta.blockId,
          });
        }
        break;
      case 'ToneActionStmt':
        usedHardware.usedActors.push({ port: stmt.port ?? '_B', actorType: 'BUZZER' });
        break;
      case 'PinWriteActionStmt':
        usedHardware.usedPins.push({ pin: stmt.pin, direction: 'OUT', mode: stmt.mode });
        break;
      case 'SensorResetStmt':
        if (stmt.sensorType === 'TIMER') {
          usedHardware.usesTimer = true;
        }
        break;
      case 'MethodCallVoidStmt':
        checkCall(stmt.name, stmt.meta.blockId);
        break;
      case 'MethodReturnStmt':
        if (!currentMethod) {
          diagnostics.push({
            severity: 'error',
            code: 'RETURN_OUTSIDE_FUNCTION',
            messageI18nKey: 'VALIDATION_RETURN_OUTSIDE_FUNCTION',
            messageParams: {},
            blockId: stmt.meta.blockId,
          });
        }
        break;
      case 'NnStepStmt':
        usedHardware.usesNeuralNetwork = true;
        break;
      case 'NnSetInputNeuronStmt':
        usedHardware.usesNeuralNetwork = true;
        checkNeuron('input', stmt.neuronName, stmt.meta.blockId);
        break;
      case 'NnSetWeightStmt':
        usedHardware.usesNeuralNetwork = true;
        checkConnection(stmt.fromNeuron, stmt.toNeuron, stmt.meta.blockId);
        break;
      case 'NnSetBiasStmt':
        usedHardware.usesNeuralNetwork = true;
        checkNeuron('bias', stmt.neuronName, stmt.meta.blockId);
        break;
      case 'CustomExtensionStmt':
        if (
          (manifest?.supportedExtensions && !manifest.supportedExtensions.includes('pxt')) ||
          !stmt.codeTemplate
        ) {
          diagnostics.push({
            severity: 'error',
            code: 'UNSUPPORTED_ON_ROBOT',
            messageI18nKey: 'VALIDATION_UNSUPPORTED_ON_ROBOT',
            messageParams: {
              blockType: stmt.meta.blockType,
              robot: manifest?.displayName ?? program.robot,
            },
            blockId: stmt.meta.blockId,
          });
        }
        break;
      default:
        break;
    }
  }

  for (const v of program.globalVariables) {
    if (v.value === undefined) diagnostics.push(missingInput(v.meta.blockId));
    checkInputs([v.value], v.meta.blockId);
    visitExpr(v.value);
  }
  for (const m of program.methods) {
    currentMethod = m;
    if (m.returnType !== 'VOID' && m.returnExpr === undefined) {
      diagnostics.push(missingInput(m.meta.blockId));
    }
    checkInputs([m.returnExpr], m.meta.blockId);
    m.statements.forEach(visitStmt);
    visitExpr(m.returnExpr);
  }
  currentMethod = undefined;
  program.mainStatements.forEach(visitStmt);
  program.arduinoLoopStatements?.forEach(visitStmt);

  // The network's names become variables only if its blocks are used.
  const invalidNames = network && usedHardware.usesNeuralNetwork ? invalidNeuronNames(network) : [];
  if (invalidNames.length > 0) {
    diagnostics.push({
      severity: 'error',
      code: 'NN_INVALID_NAMES',
      messageI18nKey: 'VALIDATION_NN_INVALID_NAMES',
      messageParams: { names: invalidNames.join(', ') },
    });
  }
  if (network && usedHardware.usesNeuralNetwork && manifest) {
    const offered = manifest.nnActivations;
    // An imported network may use an activation the robot can't compute.
    if (offered && !offered.includes(network.activation)) {
      diagnostics.push({
        severity: 'error',
        code: 'NN_UNSUPPORTED_ACTIVATION',
        messageI18nKey: 'VALIDATION_NN_UNSUPPORTED_ACTIVATION',
        messageParams: { activation: network.activation, activations: offered.join(', ') },
      });
    }
    const values = [...network.weights.flat(2), ...network.biases.flat()];
    if (manifest.nnIntegersOnly && !values.every(Number.isInteger)) {
      diagnostics.push({
        severity: 'error',
        code: 'NN_NOT_INTEGER',
        messageI18nKey: 'VALIDATION_NN_NOT_INTEGER',
        messageParams: {},
      });
    }
  }

  return {
    valid: diagnostics.every((d) => d.severity !== 'error'),
    diagnostics,
    usedHardware,
  };
}

/** Whether the robot has an LED matrix, of `size` if given. */
function hasLedMatrixOfSize(manifest: RobotPluginManifest, size?: MatrixSize): boolean {
  const matrix = manifest.robotView?.matrix;
  if (!matrix) return false;
  return !size || (matrix.rows === size.rows && matrix.columns === size.columns);
}

/** Whether the robot offers the placement for some tier, configuration, and extensions. */
export function robotOffersPlacement(
  manifest: RobotPluginManifest,
  placement: BlockPlacement,
): boolean {
  const features = manifest.codegen.features ?? [];
  if (placement.codegenFeature && !features.includes(placement.codegenFeature)) return false;
  if (placement.unlessCodegenFeatures?.some((f) => features.includes(f))) return false;
  const hasLedMatrix = manifest.robotView?.matrix !== undefined;
  if (placement.unlessLedMatrix && hasLedMatrix) return false;

  const rule = placement.availabilityRule;
  switch (rule.kind) {
    case 'requiresLedMatrix':
      return hasLedMatrixOfSize(manifest, rule.size);
    case 'requiresExtension':
      return (
        manifest.supportedExtensions.includes(rule.extensionId) ||
        (manifest.builtinExtensions ?? []).includes(rule.extensionId)
      );
    case 'always':
    case 'requiresDifferentialDrive':
    case 'requiresComponent':
      // These depend on the configuration.
      return true;
  }
}

/** Whether the expert toolbox splits a category's placements into subcategories: two or more. */
export function showsSubcategories(placements: readonly BlockPlacement[]): boolean {
  return new Set(placements.flatMap((p) => (p.subcategory ? [p.subcategory] : []))).size > 1;
}

/** The block placements the toolbox offers for the tier, configuration, and extensions. */
export function filterToolboxPlacements(
  manifest: RobotPluginManifest,
  config: ConfigurationModel,
  tier: Tier,
  activeExtensions: string[] = [],
): BlockPlacement[] {
  const comps = Object.values(config.components);

  return manifest.programmingBlocks.filter((placement) => {
    // The expert tier also offers the beginner blocks.
    if (tier === 'beginner' && placement.tier === 'expert') {
      return false;
    }

    if (!robotOffersPlacement(manifest, placement)) return false;

    const rule = placement.availabilityRule;
    switch (rule.kind) {
      case 'always':
        return true;
      case 'requiresExtension':
        return activeExtensions.includes(rule.extensionId);
      case 'requiresDifferentialDrive':
        return hasDifferentialDriveInConfig(config, manifest);
      case 'requiresLedMatrix':
        return (
          hasLedMatrixOfSize(manifest, rule.size) &&
          configuredLedMatrix(manifest, config) !== undefined
        );
      case 'requiresComponent': {
        const matchingCount = comps.filter((c) =>
          fitsTypes(c, rule.componentTypes, manifest),
        ).length;
        return matchingCount >= rule.minCount;
      }
    }
  });
}
