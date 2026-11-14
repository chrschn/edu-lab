/** IDs of all active robot platforms. Every manifest `id` must be listed here. */
export const ROBOT_IDS = [
  'calliope2017NoBlue',
  'calliope2017',
  'calliope2016',
  'calliopev3',
  'microbit',
  'microbitv2',
  'joycar',
  'uno',
  'nano',
  'mega',
  'nano33ble',
  'mbot',
  'botnroll',
  'bob3',
  'rob3rta',
  'festobionic',
  'festobionicflower',
  'festobionicv2',
  'ev3lejosv1',
  'xNN',
  'ev3dev',
  'spike',
  'spikePybricks',
  'rcj',
  'mbot2',
  'edisonv2',
  'edisonv3',
  'txt4',
  'robotino',
  'thymio',
  'wedo',
] as const;

export type RobotId = (typeof ROBOT_IDS)[number];

export const DEFAULT_ROBOT_ID: RobotId = 'calliope2017NoBlue';

const ROBOT_ID_SET: ReadonlySet<string> = new Set(ROBOT_IDS);

/** Whether the ID names an active robot, unlike retired ones in imported programs. */
export function isRobotId(id: unknown): id is RobotId {
  return typeof id === 'string' && ROBOT_ID_SET.has(id);
}

/** Calliope robots programmed in C++ via the Calliope mbed runtime. */
export const CALLIOPE_CPP_ROBOTS = [
  'calliope2016',
  'calliope2017',
  'calliope2017NoBlue',
] as const satisfies readonly RobotId[];

/** micro:bit-compatible robots programmed in MicroPython. */
export const MBED_PYTHON_ROBOTS = [
  'microbit',
  'microbitv2',
  'calliopev3',
  'joycar',
] as const satisfies readonly RobotId[];

export const EDISON_ROBOTS = ['edisonv2', 'edisonv3'] as const satisfies readonly RobotId[];

/** Whether the robot is one of the group, narrowing its type. */
export function isRobotIn<const G extends readonly RobotId[]>(
  group: G,
  robot: string,
): robot is G[number] {
  return (group as readonly string[]).includes(robot);
}
