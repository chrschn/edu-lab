import type { RobotPluginManifest } from '@edulab/protocol';
import { ARDUINO_PLATFORMS } from './arduino.js';
import { BOB3_PLATFORMS } from './bob3.js';
import { BOTNROLL_PLATFORMS } from './botnroll.js';
import { CALLIOPE_PLATFORMS } from './calliope.js';
import { EDISON_PLATFORMS } from './edison.js';
import { EV3_PLATFORMS } from './ev3.js';
import { FESTO_PLATFORMS } from './festo.js';
import { MBOT_PLATFORMS } from './mbot.js';
import { MBOT2_PLATFORMS } from './mbot2.js';
import { MICROBIT_PLATFORMS } from './microbit.js';
import { MOVE_PLATFORMS } from './move.js';
import { ROBOTINO_PLATFORMS } from './robotino.js';
import { SPIKE_PLATFORMS } from './spike.js';
import { THYMIO_PLATFORMS } from './thymio.js';
import { TXT4_PLATFORMS } from './txt4.js';
import { WEDO_PLATFORMS } from './wedo.js';

/** All active robot platforms, in the order of the robot selector. */
export const ALL_ROBOT_PLATFORMS: RobotPluginManifest[] = [
  ...CALLIOPE_PLATFORMS,
  ...EV3_PLATFORMS,
  ...MICROBIT_PLATFORMS,
  ...ARDUINO_PLATFORMS,
  ...MBOT_PLATFORMS,
  ...BOTNROLL_PLATFORMS,
  ...BOB3_PLATFORMS,
  ...FESTO_PLATFORMS,
  ...SPIKE_PLATFORMS,
  ...MOVE_PLATFORMS,
  ...MBOT2_PLATFORMS,
  ...EDISON_PLATFORMS,
  ...TXT4_PLATFORMS,
  ...ROBOTINO_PLATFORMS,
  ...THYMIO_PLATFORMS,
  ...WEDO_PLATFORMS,
];
