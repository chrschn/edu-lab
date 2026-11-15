import type {
  BlockPlacement,
  ConfigurationModel,
  RobotPluginManifest,
  ValidationDiagnostic,
} from '@edulab/protocol';
import { C } from '@edulab/protocol';
import type {
  NepoExpr,
  NepoMethodDecl,
  NepoProgram,
  NepoSourceMeta,
  NepoStmt,
} from '../ast/nodes.js';
import { supportsNode } from './codegens/index.js';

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
export const SENSOR_COMPONENT_TYPES: Record<string, string[]> = {
  ULTRASONIC: ['ULTRASONIC'],
  COLOR: ['COLOR', 'COLOUR', 'HTCOLOUR', 'OPTICAL'],
  TOUCH: ['TOUCH', 'BUMPER'],
  GYRO: ['GYRO', 'ACCELEROMETER', 'IMU'],
  COMPASS: ['COMPASS', 'IMU'],
  INFRARED: ['INFRARED', 'IRSEEKER', 'LINE'],
  LIGHT: ['LIGHT', 'COLOR', 'COLOUR'],
  SOUND: ['SOUND', 'MICROPHONE'],
  ENCODER: ['ENCODER', 'MOTOR', 'DIFFERENTIALDRIVE'],
  KEYS: ['KEYS', 'KEY', 'BUTTON'],
  TEMPERATURE: ['TEMPERATURE', 'TEMP'],
  ODOMETRY: ['ODOMETRY', 'OMNIDRIVE'],
  OPTICAL: ['OPTICAL', 'COLOR'],
  LED: ['LED', 'RGBLED'],
};

/** Names of the configured components that can serve as port for the sensor type. */
export function getSensorPortNames(config: ConfigurationModel, sensorType: string): string[] {
  const accepted = SENSOR_COMPONENT_TYPES[sensorType] ?? [sensorType];
  const names = Object.values(config.components)
    .filter((c) => accepted.includes(c.componentType.toUpperCase()))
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
  if (
    comps.some((c) =>
      ['DIFFERENTIALDRIVE', 'CALLIBOT', 'CALLIBOT2', 'JOYCAR', 'MBOT'].includes(
        c.componentType.toUpperCase(),
      ),
    )
  ) {
    return true;
  }
  const motors = comps.filter((c) =>
    ['MOTOR', 'ENCODER', 'MOTOR_BIG', 'MOTOR_MIDDLE'].includes(c.componentType.toUpperCase()),
  );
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
  acceptedTypes: string[],
  manifest?: RobotPluginManifest,
): boolean {
  if (manifest?.configurationStyle === 'fixed') {
    return true;
  }
  const comps = Object.values(config.components);
  const upperAccepted = acceptedTypes.map((t) => t.toUpperCase());

  if (port === C.ANY && upperAccepted.includes('KEYS')) {
    return getSensorPortNames(config, 'KEYS').includes(C.ANY);
  }
  if (port && port !== 'NO_PORT' && port !== '') {
    const byName =
      config.components[port] ?? comps.find((c) => c.name === port || c.connections.PORT === port);
    if (byName && upperAccepted.includes(byName.componentType.toUpperCase())) {
      return true;
    }
    // Check if a composite chassis (like Calli:bot 2) provides this component
    if (
      comps.some((c) =>
        ['CALLIBOT', 'CALLIBOT2', 'DIFFERENTIALDRIVE'].includes(c.componentType.toUpperCase()),
      ) &&
      upperAccepted.some((t) =>
        ['MOTOR', 'RGBLED', 'LED', 'ULTRASONIC', 'INFRARED', 'LINE'].includes(t),
      )
    ) {
      return true;
    }
    return false;
  }

  return comps.some((c) => upperAccepted.includes(c.componentType.toUpperCase()));
}

const DRIVE_MOTOR_SLOTS: ReadonlySet<string> = new Set(['MOTOR_L', 'MOTOR_R']);

/** Errors of the configuration itself, regardless of the program; they have no block ID. */
export function validateConfiguration(config: ConfigurationModel): ValidationDiagnostic[] {
  const diagnostics: ValidationDiagnostic[] = [];
  const pinToComponentNames = new Map<string, string[]>();
  for (const comp of Object.values(config.components)) {
    for (const [pinKey, pinVal] of Object.entries(comp.connections)) {
      // Drive slots name the ports of configured motors instead of taking a port themselves.
      if (!pinVal || DRIVE_MOTOR_SLOTS.has(pinKey)) continue;
      const existing = pinToComponentNames.get(pinVal) ?? [];
      existing.push(comp.name);
      pinToComponentNames.set(pinVal, existing);
    }
  }
  for (const [pin, names] of pinToComponentNames.entries()) {
    if (names.length > 1) {
      diagnostics.push({
        severity: 'error',
        code: 'DUPLICATE_PIN',
        messageI18nKey: 'VALIDATION_DUPLICATE_PIN',
        messageParams: { pin, components: names.join(', ') },
      });
    }
  }
  return diagnostics;
}

/** Validates the program against the configuration and robot, without changing it. */
export function validateProgramAgainstConfiguration(
  program: NepoProgram,
  config: ConfigurationModel,
  manifest?: RobotPluginManifest,
): ValidationResult {
  const diagnostics: ValidationDiagnostic[] = [];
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
      if (!supportsNode(manifest.targetLanguage, node, manifest.id)) {
        diagnostics.push({
          severity: 'error',
          code: 'UNSUPPORTED_ON_ROBOT',
          messageI18nKey: 'VALIDATION_UNSUPPORTED_ON_ROBOT',
          messageParams: { robot: manifest.displayName },
          blockId: node.meta.blockId,
        });
      }
      if (checkSimulation && !supportsNode('simulation', node, manifest.id)) {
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

  diagnostics.push(...validateConfiguration(config));

  // Parameters are only in scope in the body of their function.
  const parameterOwners = new Map<string, string>();
  for (const m of program.methods) {
    for (const p of m.parameters) parameterOwners.set(p.name, m.name);
  }
  for (const v of program.globalVariables) parameterOwners.delete(v.name);
  let currentMethod: NepoMethodDecl | undefined;

  function checkVariableScope(name: string, blockId: string): void {
    const owner = parameterOwners.get(name);
    if (owner === undefined || currentMethod?.parameters.some((p) => p.name === name)) return;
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
          !findComponentForPortOrType(
            config,
            expr.pin,
            ['DIGITALIN', 'ANALOGIN', 'PIN', 'SENSOR'],
            manifest,
          )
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

        const accepted = SENSOR_COMPONENT_TYPES[expr.sensorType] ?? [expr.sensorType];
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
        stmt.statements.forEach(visitStmt);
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
        visitExpr(stmt.delta);
        break;
      case 'TextAppendStmt':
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
        const accepted = stmt.isServo
          ? ['SERVO', 'SERVOMOTOR', 'MOTOR']
          : ['MOTOR', 'ENCODER', 'SERVOMOTOR', 'SERVO', 'CALLIBOT', 'DIFFERENTIALDRIVE'];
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
        const upperRequired = rule.componentTypes.map((t) => t.toUpperCase());
        const matchingCount = comps.filter((c) => {
          const ct = c.componentType.toUpperCase();
          if (upperRequired.includes(ct)) {
            return true;
          }
          // Composite Calli:bot 2 chassis provides MOTOR, RGBLED, ULTRASONIC, INFRARED
          if (
            (ct === 'CALLIBOT' || ct === 'CALLIBOT2') &&
            upperRequired.some((r) =>
              ['MOTOR', 'RGBLED', 'LED', 'ULTRASONIC', 'INFRARED'].includes(r),
            )
          ) {
            return true;
          }
          return false;
        }).length;
        return matchingCount >= rule.minCount;
      }
    }
  });
}
