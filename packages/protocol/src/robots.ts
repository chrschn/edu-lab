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
  'xNN',
  'ev3dev',
  'ev3pybricks',
  'spike',
  'spikePybricks',
  'movePybricks',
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

/** The robot ID that equals `id` ignoring case, e.g. from a link typed by hand. */
export function toRobotId(id: string): RobotId | undefined {
  const lower = id.toLowerCase();
  return ROBOT_IDS.find((robot) => robot.toLowerCase() === lower);
}
