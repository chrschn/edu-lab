import type { ConfigurationModel } from '@edulab/protocol';
import { C } from '@edulab/protocol';
import { forEachNode } from '../../ast/children.js';
import type { NepoExpr, NepoProgram, NepoStmt } from '../../ast/nodes.js';

/** The kinds of the Calli:bot's parts. */
export type CallibotPart = 'motor' | 'ultrasonic' | 'infrared' | 'rgbled' | 'led' | 'key' | 'servo';

/** The Calli:bot's parts, by their connectors in the Calliope catalogue. */
const CALLIBOT_PARTS = {
  MOTOR_L: 'motor',
  MOTOR_R: 'motor',
  U: 'ultrasonic',
  IR_L: 'infrared',
  IR_R: 'infrared',
  RGBLED_LF: 'rgbled',
  RGBLED_RF: 'rgbled',
  RGBLED_LR: 'rgbled',
  RGBLED_RR: 'rgbled',
  LED_L: 'led',
  LED_R: 'led',
  KEY_FL: 'key',
  KEY_FR: 'key',
  SERVO_S1: 'servo',
  SERVO_S2: 'servo',
} as const satisfies Record<string, CallibotPart>;
export type CallibotConnector = keyof typeof CALLIBOT_PARTS;

/** The Calli:bot connectors of a part kind, e.g. `'MOTOR_L' | 'MOTOR_R'` of `motor`. */
export type CallibotConnectorOf<P extends CallibotPart> = {
  [K in CallibotConnector]: (typeof CALLIBOT_PARTS)[K] extends P ? K : never;
}[CallibotConnector];

function isCallibotConnector(id: string | undefined): id is CallibotConnector {
  return id !== undefined && Object.hasOwn(CALLIBOT_PARTS, id);
}

/** The connector of the configured component `name`, by its key or its name. */
export function componentConnector(config: ConfigurationModel, name: string): string | undefined {
  const direct = Object.hasOwn(config.components, name) ? config.components[name] : undefined;
  return (direct ?? Object.values(config.components).find((c) => c.name === name))?.connections
    .PORT;
}

/** The Calli:bot connector that the configured component `name` is on, if it is on one. */
export function callibotConnector(
  config: ConfigurationModel,
  name: string,
): CallibotConnector | undefined {
  const connector = componentConnector(config, name);
  return isCallibotConnector(connector) ? connector : undefined;
}

/** The connector of the component `name` if it is a Calli:bot part of the kind `part`. */
export function callibotPart<P extends CallibotPart>(
  config: ConfigurationModel,
  name: string,
  part: P,
): CallibotConnectorOf<P> | undefined {
  const connector = callibotConnector(config, name);
  return connector !== undefined && isPartOf(connector, part) ? connector : undefined;
}

function isPartOf<P extends CallibotPart>(
  connector: CallibotConnector,
  part: P,
): connector is CallibotConnectorOf<P> {
  return CALLIBOT_PARTS[connector] === part;
}

/** The names of the configured motors that are the Calli:bot's. */
export function callibotMotors(config: ConfigurationModel): string[] {
  return Object.values(config.components)
    .filter((c) => c.componentType === 'MOTOR' && callibotConnector(config, c.name))
    .map((c) => c.name);
}

/** The components a node uses by name. */
function nodePorts(node: NepoExpr | NepoStmt, config: ConfigurationModel): string[] {
  switch (node.kind) {
    // Any key includes the bumpers.
    case 'SensorExpr':
      return node.sensorType === 'KEYS' && node.port === C.ANY
        ? Object.values(config.components)
            .filter((c) => c.componentType === 'KEYS')
            .map((c) => c.name)
        : [node.port];
    case 'MotorOnActionStmt':
    case 'MotorStopActionStmt':
    case 'LedOnActionStmt':
    case 'LedOffActionStmt':
      return [node.port];
    case 'MotorPairOnActionStmt':
      return [node.portA, node.portB];
    case 'MotorPairStopActionStmt':
      return callibotMotors(config);
    default:
      return [];
  }
}

/** Whether the program uses a part of the Calli:bot, which must then be set up and stopped. */
export function usesCallibot(program: NepoProgram, config: ConfigurationModel): boolean {
  let uses = false;
  forEachNode(program, (node) => {
    if (nodePorts(node, config).some((port) => callibotConnector(config, port))) uses = true;
  });
  return uses;
}
