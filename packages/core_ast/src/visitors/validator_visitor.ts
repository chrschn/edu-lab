import type {
  BlockPlacement,
  ComponentType,
  ConfigurationModel,
  RobotPluginManifest,
  ValidationDiagnostic,
} from '@edulab/protocol';
import { C, isComponentType, isOfType } from '@edulab/protocol';
import type {
  NepoExpr,
  NepoMethodDecl,
  NepoProgram,
  NepoSourceMeta,
  NepoStmt,
} from '../ast/nodes.js';
import { supportsNode } from './codegens/index.js';
import { validateConfiguration } from './configuration_validator.js';
import type { KeyedDiagnostic } from './keyed_diagnostic.js';
import { checkProgramTypes } from './type_checker.js';
import type { ExpectedType, TypeMismatch } from './type_checker.js';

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

/** Calls `fn` for every enabled expression and statement node in `value`. */
function forEachNode(value: unknown, fn: (node: NepoExpr | NepoStmt) => void): void {
  if (Array.isArray(value)) {
    value.forEach((v) => forEachNode(v, fn));
    return;
  }
  if (!value || typeof value !== 'object') return;
  const obj = value as Record<string, unknown>;
  const meta = obj['meta'] as NepoSourceMeta | undefined;
  if (meta?.disabled) return;
  if (typeof obj['kind'] === 'string' && meta) {
    fn(obj as NepoExpr | NepoStmt);
  }
  for (const [key, child] of Object.entries(obj)) {
    if (key !== 'meta') forEachNode(child, fn);
  }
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

/** Whether a diagnostic prevents running the program on the robot. */
export const blocksRobotRun = (d: ValidationDiagnostic) =>
  d.severity === 'error' && d.code !== 'UNSUPPORTED_IN_SIMULATION';

/** Whether a diagnostic prevents running the program in the simulation. */
export const blocksSimulationRun = (d: ValidationDiagnostic) =>
  d.severity === 'error' && d.code !== 'UNSUPPORTED_ON_ROBOT';

/** Configuration component types that can serve each sensor type. */
export const SENSOR_COMPONENT_TYPES: Record<string, readonly ComponentType[]> = {
  ULTRASONIC: ['ULTRASONIC'],
  COLOR: ['COLOR', 'OPTICAL'],
  TOUCH: ['TOUCH'],
  GYRO: ['GYRO', 'ACCELEROMETER', 'IMU'],
  COMPASS: ['COMPASS', 'IMU'],
  INFRARED: ['INFRARED'],
  LIGHT: ['LIGHT', 'COLOR'],
  SOUND: ['SOUND'],
  ENCODER: ['ENCODER', 'MOTOR', 'DIFFERENTIALDRIVE'],
  KEYS: ['KEYS'],
  TEMPERATURE: ['TEMPERATURE'],
  ODOMETRY: ['ODOMETRY', 'OMNIDRIVE'],
  OPTICAL: ['OPTICAL', 'COLOR'],
  LED: ['LED', 'RGBLED'],
};

/** Parts that a Calli:bot provides without being configured separately. */
const CALLIBOT_PARTS: readonly ComponentType[] = [
  'MOTOR',
  'RGBLED',
  'LED',
  'ULTRASONIC',
  'INFRARED',
];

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
  if (comps.some((c) => isOfType(c, ['DIFFERENTIALDRIVE', 'CALLIBOT']))) {
    return true;
  }
  const motors = comps.filter((c) => isOfType(c, ['MOTOR', 'ENCODER']));
  if (motors.length < 2) {
    return false;
  }
  const hasLeft = motors.some(
    (m) => String(m.properties.MOTOR_DRIVE ?? '').toUpperCase() === 'LEFT',
  );
  const hasRight = motors.some(
    (m) => String(m.properties.MOTOR_DRIVE ?? '').toUpperCase() === 'RIGHT',
  );
  return (hasLeft && hasRight) || motors.length >= 2;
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
      config.components[port] ?? comps.find((c) => c.name === port || c.connections.PORT === port);
    if (byName && isOfType(byName, acceptedTypes)) {
      return true;
    }
    // Check if a composite chassis (like Calli:bot 2) provides this component
    if (
      comps.some((c) => isOfType(c, ['CALLIBOT', 'DIFFERENTIALDRIVE'])) &&
      acceptedTypes.some((t) => CALLIBOT_PARTS.includes(t))
    ) {
      return true;
    }
    return false;
  }

  return comps.some((c) => isOfType(c, acceptedTypes));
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
    usesNeuralNetwork: Boolean(program.neuralNetwork),
  };

  // Blocks the robot's code generator or the simulation cannot translate yet
  if (manifest) {
    // `json` targets run the simulation bytecode, which the robot check already covers.
    const checkSimulation = manifest.hasSimulation && manifest.targetLanguage !== 'json';
    forEachNode(program, (node) => {
      if (!supportsNode(manifest.targetLanguage, node, manifest.codegen)) {
        diagnostics.push({
          severity: 'error',
          code: 'UNSUPPORTED_ON_ROBOT',
          messageI18nKey: 'VALIDATION_UNSUPPORTED_ON_ROBOT',
          messageParams: { robot: manifest.displayName },
          blockId: node.meta.blockId,
        });
      }
      if (checkSimulation && !supportsNode('simulation', node, manifest.codegen)) {
        diagnostics.push({
          severity: 'error',
          code: 'UNSUPPORTED_IN_SIMULATION',
          messageI18nKey: 'VALIDATION_UNSUPPORTED_IN_SIMULATION',
          messageParams: {},
          blockId: node.meta.blockId,
        });
      }
    });
  }

  diagnostics.push(...validateConfiguration(config, manifest));
  diagnostics.push(...checkProgramTypes(program).map(typeMismatchDiagnostic));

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

  function visitExpr(expr: NepoExpr | undefined): void {
    if (!expr || expr.meta.disabled) return;

    switch (expr.kind) {
      case 'VarRef':
        checkVariableScope(expr.name, expr.meta.blockId);
        break;
      case 'BinaryExpr':
        visitExpr(expr.left);
        visitExpr(expr.right);
        break;
      case 'UnaryExpr':
        visitExpr(expr.expr);
        break;
      case 'MathSingleExpr':
        visitExpr(expr.arg);
        break;
      case 'MathPropExpr':
        visitExpr(expr.arg1);
        visitExpr(expr.arg2);
        break;
      case 'MathConstrainExpr':
        visitExpr(expr.value);
        visitExpr(expr.low);
        visitExpr(expr.high);
        break;
      case 'MathRandomIntExpr':
        visitExpr(expr.from);
        visitExpr(expr.to);
        break;
      case 'MathOnListExpr':
      case 'ListLengthExpr':
      case 'ListIsEmptyExpr':
        visitExpr(expr.list);
        break;
      case 'TextJoinExpr':
      case 'ListCreateExpr':
        expr.items.forEach(visitExpr);
        break;
      case 'ListRepeatExpr':
        visitExpr(expr.item);
        visitExpr(expr.count);
        break;
      case 'ListGetIndexExpr':
        visitExpr(expr.list);
        visitExpr(expr.index);
        break;
      case 'ListIndexOfExpr':
        visitExpr(expr.list);
        visitExpr(expr.item);
        break;
      case 'RgbColorExpr':
        visitExpr(expr.r);
        visitExpr(expr.g);
        visitExpr(expr.b);
        visitExpr(expr.a);
        break;
      case 'MethodCallExpr':
        expr.args.forEach(visitExpr);
        break;
      case 'PinReadExpr':
        usedHardware.usedPins.push({ pin: expr.pin, direction: 'IN', mode: expr.mode });
        if (
          manifest?.configurationStyle === 'new-visual' &&
          !findComponentForPortOrType(config, expr.pin, ['DIGITALIN', 'ANALOGIN'], manifest)
        ) {
          // Only warn if the platform requires explicit pin configuration blocks
          const hasAnyPinBlocks = manifest.configBlocks.some(
            (b) => b.includes('digital') || b.includes('analog'),
          );
          if (hasAnyPinBlocks) {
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
      case 'NnGetWeightExpr':
      case 'NnGetBiasExpr':
        usedHardware.usesNeuralNetwork = true;
        break;
      default:
        break;
    }
  }

  function visitStmt(stmt: NepoStmt): void {
    if (stmt.meta.disabled) return;

    switch (stmt.kind) {
      case 'AssignStmt':
        checkVariableScope(stmt.varName, stmt.meta.blockId);
        visitExpr(stmt.expr);
        break;
      case 'VarDeclarationStmt':
        visitExpr(stmt.value);
        break;
      case 'IfStmt':
        for (const b of stmt.branches) {
          visitExpr(b.condition);
          b.statements.forEach(visitStmt);
        }
        stmt.elseStatements.forEach(visitStmt);
        break;
      case 'RepeatStmt':
        visitExpr(stmt.condition);
        visitExpr(stmt.times);
        visitExpr(stmt.from);
        visitExpr(stmt.to);
        visitExpr(stmt.step);
        visitExpr(stmt.listExpr);
        if (stmt.varName !== undefined) loopVariables.push(stmt.varName);
        stmt.statements.forEach(visitStmt);
        if (stmt.varName !== undefined) loopVariables.pop();
        break;
      case 'WaitStmt':
        for (const b of stmt.branches) {
          visitExpr(b.condition);
          b.statements.forEach(visitStmt);
        }
        break;
      case 'WaitTimeStmt':
        visitExpr(stmt.durationMs);
        break;
      case 'MathChangeStmt':
        checkVariableScope(stmt.varName, stmt.meta.blockId);
        visitExpr(stmt.delta);
        break;
      case 'TextAppendStmt':
        checkVariableScope(stmt.varName, stmt.meta.blockId);
        visitExpr(stmt.text);
        break;
      case 'ListSetIndexStmt':
        visitExpr(stmt.list);
        visitExpr(stmt.index);
        visitExpr(stmt.value);
        break;
      case 'DriveActionStmt':
        visitExpr(stmt.speed);
        visitExpr(stmt.distance);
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
      case 'CurveActionStmt':
        visitExpr(stmt.speedLeft);
        visitExpr(stmt.speedRight);
        visitExpr(stmt.distance);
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
      case 'TurnActionStmt':
        visitExpr(stmt.speed);
        visitExpr(stmt.angle);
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
        visitExpr(stmt.speed);
        visitExpr(stmt.durationValue);
        const actorType = stmt.isServo ? 'SERVO' : 'MOTOR';
        usedHardware.usedActors.push({ port: stmt.port, actorType });
        const accepted: readonly ComponentType[] = stmt.isServo
          ? ['SERVO', 'MOTOR']
          : ['MOTOR', 'ENCODER', 'SERVO', 'CALLIBOT', 'DIFFERENTIALDRIVE'];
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
      case 'MotorStopActionStmt': {
        usedHardware.usedActors.push({ port: stmt.port, actorType: 'MOTOR' });
        if (
          !findComponentForPortOrType(
            config,
            stmt.port,
            ['MOTOR', 'ENCODER', 'CALLIBOT', 'DIFFERENTIALDRIVE'],
            manifest,
          )
        ) {
          diagnostics.push({
            severity: 'error',
            code: 'MISSING_CONFIG_COMPONENT',
            messageI18nKey: 'VALIDATION_MISSING_COMPONENT',
            messageParams: { componentType: 'MOTOR', port: stmt.port },
            blockId: stmt.meta.blockId,
          });
        }
        break;
      }
      case 'OmniDriveActionStmt':
        visitExpr(stmt.xSpeed);
        visitExpr(stmt.ySpeed);
        visitExpr(stmt.thetaSpeed);
        visitExpr(stmt.distance);
        usedHardware.usesOmniDrive = true;
        break;
      case 'DisplayTextActionStmt':
        visitExpr(stmt.text);
        visitExpr(stmt.col);
        visitExpr(stmt.row);
        break;
      case 'DisplayImageActionStmt':
        visitExpr(stmt.image);
        break;
      case 'LedOnActionStmt':
        visitExpr(stmt.color);
        visitExpr(stmt.brightness);
        visitExpr(stmt.ledIndex);
        usedHardware.usedActors.push({ port: stmt.port, actorType: 'LED' });
        if (
          !findComponentForPortOrType(
            config,
            stmt.port,
            ['LED', 'RGBLED', 'CALLIBOT', 'LIGHT'],
            manifest,
          )
        ) {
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
        visitExpr(stmt.ledIndex);
        usedHardware.usedActors.push({ port: stmt.port, actorType: 'LED' });
        if (
          !findComponentForPortOrType(
            config,
            stmt.port,
            ['LED', 'RGBLED', 'CALLIBOT', 'LIGHT'],
            manifest,
          )
        ) {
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
        visitExpr(stmt.frequency);
        visitExpr(stmt.duration);
        usedHardware.usedActors.push({ port: stmt.port ?? '_B', actorType: 'BUZZER' });
        break;
      case 'SetVolumeActionStmt':
        visitExpr(stmt.volume);
        break;
      case 'SayTextActionStmt':
        visitExpr(stmt.text);
        visitExpr(stmt.speed);
        visitExpr(stmt.pitch);
        break;
      case 'PinWriteActionStmt':
        visitExpr(stmt.value);
        usedHardware.usedPins.push({ pin: stmt.pin, direction: 'OUT', mode: stmt.mode });
        break;
      case 'SerialWriteActionStmt':
        visitExpr(stmt.value);
        break;
      case 'SensorResetStmt':
        if (stmt.sensorType === 'TIMER') {
          usedHardware.usesTimer = true;
        }
        break;
      case 'MethodCallVoidStmt':
        stmt.args.forEach(visitExpr);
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
        visitExpr(stmt.condition);
        visitExpr(stmt.returnValue);
        break;
      case 'NnStepStmt':
        usedHardware.usesNeuralNetwork = true;
        break;
      case 'NnSetInputNeuronStmt':
      case 'NnSetWeightStmt':
      case 'NnSetBiasStmt':
        usedHardware.usesNeuralNetwork = true;
        visitExpr(stmt.value);
        break;
      default:
        break;
    }
  }

  for (const v of program.globalVariables) {
    visitExpr(v.value);
  }
  for (const m of program.methods) {
    currentMethod = m;
    m.statements.forEach(visitStmt);
    visitExpr(m.returnExpr);
  }
  currentMethod = undefined;
  program.mainStatements.forEach(visitStmt);
  program.arduinoLoopStatements?.forEach(visitStmt);

  return {
    valid: diagnostics.every((d) => d.severity !== 'error'),
    diagnostics,
    usedHardware,
  };
}

/** The block placements the toolbox offers for the tier, configuration, and extensions. */
export function filterToolboxPlacements(
  manifest: RobotPluginManifest,
  config: ConfigurationModel,
  tier: 'beginner' | 'expert',
  activeExtensions: string[] = [],
): BlockPlacement[] {
  const comps = Object.values(config.components);

  return manifest.programmingBlocks.filter((placement) => {
    // The expert tier also offers the beginner blocks.
    if (tier === 'beginner' && placement.tier === 'expert') {
      return false;
    }

    const rule = placement.availabilityRule;
    switch (rule.kind) {
      case 'always':
        return true;
      case 'requiresExtension':
        return activeExtensions.includes(rule.extensionId);
      case 'requiresDifferentialDrive':
        return hasDifferentialDriveInConfig(config, manifest);
      case 'requiresComponent': {
        const providesPart = rule.componentTypes.some((t) => CALLIBOT_PARTS.includes(t));
        const matchingCount = comps.filter(
          (c) =>
            isOfType(c, rule.componentTypes) ||
            // A Calli:bot chassis provides its parts.
            (providesPart && isOfType(c, ['CALLIBOT'])),
        ).length;
        return matchingCount >= rule.minCount;
      }
    }
  });
}
