import { neuronNames } from '@edulab/core-ast';
import type { ComponentType } from '@edulab/protocol';
import { C, INTERNAL_VARIABLE_PREFIX, isComponentType } from '@edulab/protocol';
import type { SensorValue, SimSensorType } from '../vm/interpreter.js';
import { readSensorValue } from '../vm/interpreter.js';
import { paletteColorNames } from './ground_color.js';
import type { SimRobotInstance, SimulationScene } from './sim_scene.js';
import { robotDrives } from './drive_train.js';

/** Unit in which a value is shown; `colour` values are hex colors shown as a swatch. */
export type SimValueUnit = 'cm' | '%' | '°' | 's' | 'colour';

/** Sensor modes whose readings are shown, as the lowercase keys of the sensor's values. */
export type SimSensorMode =
  | 'distance'
  | 'colour'
  | 'light'
  | 'line'
  | 'line_1'
  | 'line_2'
  | 'pressed'
  | 'angle'
  | 'x'
  | 'y'
  | 'theta'
  | 'degree'
  | 'force'
  | 'value'
  | 'analog'
  | 'digital';

/** One reading of a sensor. */
export interface SimSensorModeValue {
  mode: SimSensorMode;
  value: SensorValue;
  unit?: SimValueUnit;
}

/** The readings of one configured sensor, as the program reads them. */
export interface SimSensorReadout {
  /** Port of the sensor as configured, e.g. `S1` or `ORT_3`. */
  port: string;
  sensorType: SimSensorType;
  modes: SimSensorModeValue[];
}

/** Values the simulation shows of one robot. */
export interface SimValues {
  programSeconds: number;
  pose?: { xCm: number; yCm: number; thetaDeg: number };
  timers: Array<{ name: string; seconds: number }>;
  sensors: SimSensorReadout[];
  variables: Array<{ name: string; value: unknown }>;
  neurons: Array<{ name: string; value: number }>;
  colourNames: Readonly<Record<string, string>>;
}

/** Shown modes of each sensor type, with their units. */
const SENSOR_MODES: Readonly<Record<SimSensorType, ReadonlyArray<[SimSensorMode, SimValueUnit?]>>> =
  {
    [C.ULTRASONIC]: [['distance', 'cm']],
    [C.COLOR]: [
      ['colour', 'colour'],
      ['light', '%'],
    ],
    [C.HT_COLOR]: [
      ['colour', 'colour'],
      ['light', '%'],
    ],
    [C.INFRARED]: [['line'], ['light', '%']],
    [C.IRREMOTE]: [],
    [C.TOUCH]: [['pressed'], ['force', '%']],
    [C.KEYS]: [['pressed']],
    [C.GYRO]: [['angle', '°']],
    [C.COMPASS]: [['angle', '°']],
    [C.ODOMETRY]: [
      ['x', 'cm'],
      ['y', 'cm'],
      ['theta', '°'],
    ],
    [C.ENCODER_SENSOR_SAMPLE]: [['degree', '°']],
    [C.GESTURE]: [],
    [C.LIGHT]: [['value', '%']],
    [C.TEMPERATURE]: [['value', '°']],
    [C.SOUND]: [['value', '%']],
    [C.PIN]: [['analog'], ['digital']],
    pintouch: [['pressed']],
  };

/** Shown modes of an infrared sensor that measures distance and seeks beacons, like the EV3's. */
const IR_BEACON_MODES: ReadonlyArray<[SimSensorMode, SimValueUnit]> = [['distance', '%']];

/** Shown modes of a line follower with a left (slot 1) and a right (slot 2) side. */
const LINE_SIDE_MODES: ReadonlyArray<[SimSensorMode]> = [['line_1'], ['line_2']];

/** Simulated sensor type of a configured component type, if the scene simulates it. */
const SENSOR_TYPE_OF_COMPONENT: Readonly<Partial<Record<ComponentType, SimSensorType>>> = {
  ULTRASONIC: C.ULTRASONIC,
  COLOR: C.COLOR,
  HT_COLOR: C.HT_COLOR,
  INFRARED: C.INFRARED,
  TOUCH: C.TOUCH,
  GYRO: C.GYRO,
  COMPASS: C.COMPASS,
  ODOMETRY: C.ODOMETRY,
  MOTOR: C.ENCODER_SENSOR_SAMPLE,
  KEYS: C.KEYS,
  LIGHT: C.LIGHT,
  TEMPERATURE: C.TEMPERATURE,
  SOUND: C.SOUND,
  DIGITALOUT: C.PIN,
  ANALOGOUT: C.PIN,
};

/** Readings of the configured sensors of `robot` the scene simulates, in configuration order. */
function sensorReadouts(robot: SimRobotInstance): SimSensorReadout[] {
  const { sensors } = robot.interpreter.hardwareState;
  const readouts: SimSensorReadout[] = [];
  for (const comp of Object.values(robot.configuration.components)) {
    const type = comp.componentType;
    const sensorType = isComponentType(type) ? SENSOR_TYPE_OF_COMPONENT[type] : undefined;
    if (!sensorType) continue;
    // Programs read pins by the name of their sensor, the others by the port.
    const port = sensorType === C.PIN ? comp.name : comp.connections.PORT || comp.name;
    // Robot-wide sensors like the gyro are kept without a port.
    const sensor = sensors[port]?.[sensorType] ?? sensors.NO_PORT?.[sensorType];
    if (!sensor) continue;
    // A two-sided line follower is read by side only, a beacon seeker by its distance.
    const modes =
      sensorType !== C.INFRARED
        ? SENSOR_MODES[sensorType]
        : 'line_1' in sensor.values
          ? LINE_SIDE_MODES
          : 'presence' in sensor.values
            ? IR_BEACON_MODES
            : SENSOR_MODES[sensorType];
    readouts.push({
      port,
      sensorType,
      modes: modes
        .filter(([mode]) => mode in sensor.values)
        .map(([mode, unit]) => ({ mode, value: readSensorValue(sensor, sensorType, mode), unit })),
    });
  }
  return readouts;
}

/** The simulation values of `robot` in `scene`. */
export function collectSimValues(scene: SimulationScene, robot: SimRobotInstance): SimValues {
  const { interpreter } = robot;
  const { timers, neuralNetwork } = interpreter.hardwareState;
  const lastFrameMs = interpreter.getLastFrameMs();
  const thetaDeg = ((((robot.pose.thetaRad * 180) / Math.PI) % 360) + 360) % 360;
  return {
    programSeconds: scene.programSeconds,
    pose: robotDrives(robot) ? { xCm: robot.pose.x, yCm: robot.pose.y, thetaDeg } : undefined,
    timers: Object.entries(timers).map(([name, startMs]) => ({
      name,
      seconds: lastFrameMs === undefined ? 0 : Math.max(0, lastFrameMs - startMs) / 1000,
    })),
    sensors: sensorReadouts(robot),
    variables: [...interpreter.getVariables()]
      .filter(([name]) => !name.startsWith(INTERNAL_VARIABLE_PREFIX))
      .map(([name, value]) => ({ name, value })),
    neurons: neuralNetwork.network
      ? neuronNames(neuralNetwork.network).map((name) => ({
          name,
          value: neuralNetwork.values.get(name) ?? 0,
        }))
      : [],
    colourNames: paletteColorNames(robot.colourPalette),
  };
}
