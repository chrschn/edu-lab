/** What the built-in sensors of a stationary board sense, set by hand in the simulation. */
import type { ComponentType, ConfigurationModel, RobotPluginManifest } from '@edulab/protocol';
import { C, isComponentType, isOfType } from '@edulab/protocol';
import type { SimHardwareState } from '../vm/interpreter.js';
import { setSensorValues } from '../vm/interpreter.js';
import { configurationDrives } from './drive_train.js';
import type { SimRobotInstance } from './sim_scene.js';

/** One pin of the board: the voltage on it and whether a finger touches it. */
export interface SimPinInput {
  /** 0 to 1023. */
  analog: number;
  /** 0 or 1. */
  digital: number;
  touched: boolean;
}

/** Readings of the board's built-in sensors, which the robot view controls. */
export interface SimBoardInputs {
  /** 0 to 359. */
  compassDeg: number;
  /** 0 to 100. */
  lightPercent: number;
  temperatureC: number;
  /** 0 to 100. */
  soundPercent: number;
  /** IR light on the infrared sensor, reflected or from around, 0 to 1023 as the ADC reads it. */
  infraredValue: number;
  /** By pin port, e.g. `0` or `LOGO`. */
  pins: Record<string, SimPinInput>;
}

/** Start values: 20 °C, everything else at 0. */
export function defaultBoardInputs(): SimBoardInputs {
  return {
    compassDeg: 0,
    lightPercent: 0,
    temperatureC: 20,
    soundPercent: 0,
    infraredValue: 0,
    pins: {},
  };
}

const UNTOUCHED_PIN: SimPinInput = { analog: 0, digital: 0, touched: false };

/** The input of pin `port`, untouched and at 0 V until set. */
export function pinInput(inputs: SimBoardInputs, port: string): SimPinInput {
  return inputs.pins[port] ?? UNTOUCHED_PIN;
}

/** A deep copy of `inputs`, to carry them over to a new scene. */
export function copyBoardInputs(inputs: SimBoardInputs): SimBoardInputs {
  return {
    ...inputs,
    pins: Object.fromEntries(Object.entries(inputs.pins).map(([port, pin]) => [port, { ...pin }])),
  };
}

/** Writes the board's sensor readings, under both legacy and current mode names. */
export function writeBoardSensors(
  state: SimHardwareState,
  inputs: SimBoardInputs,
  pinPorts: Iterable<string>,
): void {
  setSensorValues(state, 'NO_PORT', C.COMPASS, {
    angle: inputs.compassDeg,
    value: inputs.compassDeg,
  });
  setSensorValues(state, 'NO_PORT', C.LIGHT, {
    value: inputs.lightPercent,
    light: inputs.lightPercent,
    ambientlight: inputs.lightPercent,
  });
  setSensorValues(state, 'NO_PORT', C.TEMPERATURE, { value: inputs.temperatureC });
  setSensorValues(state, 'NO_PORT', C.SOUND, {
    value: inputs.soundPercent,
    sound: inputs.soundPercent,
    volume: inputs.soundPercent,
  });
  // The robot can't tell reflected light from light around it, so both modes read the same.
  setSensorValues(state, 'NO_PORT', C.INFRARED, {
    value: inputs.infraredValue,
    reflexion: inputs.infraredValue,
    ambientlight: inputs.infraredValue,
  });
  for (const port of pinPorts) {
    const pin = pinInput(inputs, port);
    setSensorValues(state, port, C.PIN, {
      analog: pin.analog,
      digital: pin.digital,
      pressed: pin.touched,
    });
    setSensorValues(state, port, 'pintouch', { pressed: pin.touched, value: pin.touched });
    setSensorValues(state, port, C.TOUCH, { pressed: pin.touched, value: pin.touched });
  }
}

/** Whether the simulation shows `robot` as a stationary board, rather than in the scene. */
export function simulatesBoard(robot: SimRobotInstance): boolean {
  return showsBoard(robot.manifest, robot.configuration);
}

/** Whether a robot of `manifest` in `configuration` is simulated as a stationary board. */
export function showsBoard(
  manifest: RobotPluginManifest,
  configuration: ConfigurationModel,
): boolean {
  return manifest.boardSimulation === true && !configurationDrives(manifest, configuration);
}

/** Component types of the pins that a program reads, by the legacy names. */
const PIN_SENSOR_TYPES: readonly ComponentType[] = ['DIGITALOUT', 'ANALOGOUT'];

/** Whether pin sensors of `type` read an analog voltage. */
export function readsAnalogPin(type: ComponentType): boolean {
  return type === 'ANALOGOUT';
}

/** The pin sensors in `configuration`: their names, which programs read them by, and types. */
export function boardPinSensors(
  configuration: ConfigurationModel,
): Array<{ name: string; type: ComponentType }> {
  return Object.values(configuration.components)
    .filter((comp) => isOfType(comp, PIN_SENSOR_TYPES))
    .flatMap((comp) =>
      isComponentType(comp.componentType) ? [{ name: comp.name, type: comp.componentType }] : [],
    );
}

/** Ports of the touchable pins of the robot view and of the configured pin sensors. */
export function boardPinPorts(robot: SimRobotInstance): string[] {
  const touchable = (robot.manifest.robotView?.pins ?? []).map((pin) => pin.port);
  return [
    ...new Set([...touchable, ...boardPinSensors(robot.configuration).map((pin) => pin.name)]),
  ];
}
