import type { ComponentType, ConfigurationModel } from '@edulab/protocol';
import { isOfType } from '@edulab/protocol';
import { forEachNode } from '../../ast/children.js';
import type { NepoExpr, NepoNodeKind, NepoProgram, NepoStmt } from '../../ast/nodes.js';

/** The add-on modules of the Calliope mini that the runtimes set up before the program. */
export type CalliopeAddon = 'fourDigitDisplay' | 'ledBar' | 'humidity' | 'colour' | 'motionKit';

/** The add-on sensors, by the sensor type of their blocks. */
const ADDON_SENSORS: Readonly<Partial<Record<string, CalliopeAddon>>> = {
  HUMIDITY: 'humidity',
  TCS3472: 'colour',
};

/** The add-on statements, by their kind. */
const ADDON_STATEMENTS: Readonly<Partial<Record<NepoNodeKind, CalliopeAddon>>> = {
  FourDigitDisplayShowActionStmt: 'fourDigitDisplay',
  FourDigitDisplayClearActionStmt: 'fourDigitDisplay',
  LedBarSetActionStmt: 'ledBar',
  MotionKitActionStmt: 'motionKit',
};

/** The sensor types of the add-on sensors, which only the Calliope runtimes read. */
export const ADDON_SENSOR_TYPES: readonly string[] = ['HUMIDITY', 'MOISTURE', 'TCS3472'];

function addonOf(node: NepoExpr | NepoStmt): CalliopeAddon | undefined {
  return node.kind === 'SensorExpr' ? ADDON_SENSORS[node.sensorType] : ADDON_STATEMENTS[node.kind];
}

/** The add-on modules that the program uses. */
export function usedCalliopeAddons(program: NepoProgram): ReadonlySet<CalliopeAddon> {
  const used = new Set<CalliopeAddon>();
  forEachNode(program, (node) => {
    const addon = addonOf(node);
    if (addon) used.add(addon);
  });
  return used;
}

/** Components that use the Grove sockets or the I2C bus, which the Motion Kit takes. */
const MOTION_KIT_CONFLICTS: readonly ComponentType[] = [
  'CALLIBOT',
  'LEDBAR',
  'FOURDIGITDISPLAY',
  'ULTRASONIC',
  'HUMIDITY',
  'TCS3472',
];

/** Servos and pin components conflict only on the Motion Kit's pins P1, P2, A0, A1, C16 and C17. */
const MOTION_KIT_PIN_TYPES: readonly ComponentType[] = ['SERVO', 'DIGITALIN', 'ANALOGIN'];
const MOTION_KIT_PINS: readonly string[] = ['1', '2', '4', '5', 'C16', 'C17'];

/** The name of a configured component that uses the Motion Kit's pins, if one does. */
export function motionKitPinConflict(config: ConfigurationModel): string | undefined {
  return Object.values(config.components).find(
    (c) =>
      isOfType(c, MOTION_KIT_CONFLICTS) ||
      (isOfType(c, MOTION_KIT_PIN_TYPES) && MOTION_KIT_PINS.includes(c.connections.PORT ?? '')),
  )?.name;
}

const TCS3472_GAINS: ReadonlySet<string> = new Set(['1X', '4X', '16X', '60X']);
const TCS3472_TIMES: ReadonlySet<string> = new Set([
  '2_4MS',
  '24MS',
  '50MS',
  '101MS',
  '154MS',
  '700MS',
]);

/** The gain and integration time of the configured TCS3472, as `[gain, time]`. */
export function tcs3472Settings(config: ConfigurationModel): [string, string] {
  const sensor = Object.values(config.components).find((c) => isOfType(c, ['TCS3472']));
  const rawGain = String(sensor?.properties.GAIN ?? '1X');
  const rawTime = String(sensor?.properties.I_TIME ?? '2_4MS');
  return [
    TCS3472_GAINS.has(rawGain) ? rawGain : '1X',
    TCS3472_TIMES.has(rawTime) ? rawTime : '2_4MS',
  ];
}
