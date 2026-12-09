import { getRequiredPlatformManifest } from '@edulab/platforms';
import { C, INTERNAL_VARIABLE_PREFIX } from '@edulab/protocol';
import type { StackMachineInstruction } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import { collectSimValues, SimulationScene } from '../index.js';

const num = (value: number): StackMachineInstruction => ({
  opc: C.EXPR,
  [C.EXPR]: C.NUM_CONST,
  [C.VALUE]: value,
});

/** An EV3 with its standard configuration in a new scene, running `ops` to their end. */
function runEv3ToEnd(ops: StackMachineInstruction[]) {
  const manifest = getRequiredPlatformManifest('ev3lejosv1');
  const scene = new SimulationScene();
  const robot = scene.addRobot({
    manifest,
    configuration: manifest.presetConfigurations[0].configuration,
    bytecode: { ops },
  });
  let frames = 0;
  for (; frames < 6000 && !scene.isProgramFinished(); frames++) {
    scene.step(1 / 60, frames * 17);
  }
  return { scene, robot, frames };
}

describe('collectSimValues', () => {
  it('lists the configured sensors in configuration order, read as the program reads them', () => {
    const { scene, robot } = runEv3ToEnd([
      num(30),
      num(90),
      { opc: C.TURN_ACTION, [C.TURN_DIRECTION]: C.RIGHT, [C.SPEED_ONLY]: false },
      { opc: C.GYRO_SENSOR_RESET, [C.PORT]: '2' },
      num(30),
      num(30),
      { opc: C.TURN_ACTION, [C.TURN_DIRECTION]: C.RIGHT, [C.SPEED_ONLY]: false },
      { opc: C.STOP },
    ]);
    const values = collectSimValues(scene, robot);

    expect(values.sensors.map((s) => [s.port, s.sensorType])).toEqual([
      ['1', C.TOUCH],
      ['2', C.GYRO],
      ['3', C.COLOR],
      ['4', C.ULTRASONIC],
      ['B', C.ENCODER_SENSOR_SAMPLE],
      ['C', C.ENCODER_SENSOR_SAMPLE],
      ...['ENTER', 'UP', 'DOWN', 'LEFT', 'RIGHT', 'ESCAPE'].map((port) => [port, C.KEYS]),
    ]);
    const modes = (type: string) =>
      values.sensors.find((s) => s.sensorType === type)?.modes.map((m) => [m.mode, m.unit]);
    expect(values.sensors.find((s) => s.sensorType === C.GYRO)?.modes).toEqual([
      { mode: 'angle', value: 30, unit: '°' },
    ]);
    expect(modes(C.TOUCH)).toEqual([['pressed', undefined]]);
    expect(modes(C.ULTRASONIC)).toEqual([['distance', 'cm']]);
    expect(modes(C.COLOR)).toEqual([
      ['colour', 'colour'],
      ['light', '%'],
    ]);
    expect(modes(C.ENCODER_SENSOR_SAMPLE)).toEqual([['degree', '°']]);
  });

  it("shows an EV3 infrared sensor's distance in %, up to 100", () => {
    const manifest = getRequiredPlatformManifest('ev3pybricks');
    const { configuration } = manifest.presetConfigurations[0];
    const components = Object.fromEntries(
      Object.entries(configuration.components).map(([key, comp]) => [
        key,
        comp.componentType === 'ULTRASONIC' ? { ...comp, componentType: 'INFRARED' } : comp,
      ]),
    );
    const scene = new SimulationScene();
    const robot = scene.addRobot({
      manifest,
      configuration: { ...configuration, components },
      bytecode: { ops: [{ opc: C.STOP }] },
    });
    scene.step(1 / 60, 17);

    const infrared = collectSimValues(scene, robot).sensors.find(
      (s) => s.sensorType === C.INFRARED,
    );
    expect(infrared?.modes.map((m) => [m.mode, m.unit])).toEqual([['distance', '%']]);
    const distance = Number(infrared?.modes[0].value);
    expect(distance).toBeGreaterThan(0);
    expect(distance).toBeLessThanOrEqual(100);
  });

  it('reads the buttons of the IR remote on its channel only', () => {
    const manifest = getRequiredPlatformManifest('ev3pybricks');
    const { configuration } = manifest.presetConfigurations[0];
    const components = Object.fromEntries(
      Object.entries(configuration.components).map(([key, comp]) => [
        key,
        comp.componentType === 'ULTRASONIC' ? { ...comp, componentType: 'INFRARED' } : comp,
      ]),
    );
    const scene = new SimulationScene();
    const robot = scene.addRobot({
      manifest,
      configuration: { ...configuration, components },
      bytecode: { ops: [{ opc: C.STOP }] },
    });
    const read = (button: string, channel: string) => {
      const sensor = robot.interpreter.hardwareState.sensors['4']?.[C.IRREMOTE];
      return sensor?.values[`${button}_${channel}`];
    };
    expect(read('left_up', '2')).toBe(false);

    scene.setIrRemote(robot, { channel: 2 });
    scene.setIrRemote(robot, { button: 'left_up', pressed: true });
    expect(read('left_up', '2')).toBe(true);
    expect(read('left_up', '1')).toBe(false);
    expect(read('right_up', '2')).toBe(false);

    scene.setIrRemote(robot, { button: 'left_up', pressed: false });
    expect(read('left_up', '2')).toBe(false);
  });

  it('shows the pose, program time, timers, and variables of a driving robot', () => {
    const { scene, robot, frames } = runEv3ToEnd([
      num(30),
      num(20),
      { opc: C.DRIVE_ACTION, [C.DRIVE_DIRECTION]: C.FOREWARD, [C.SPEED_ONLY]: false },
      num(7),
      { opc: C.VAR_DECLARATION, [C.NAME]: 'answer' },
      num(0),
      { opc: C.VAR_DECLARATION, [C.NAME]: `${INTERNAL_VARIABLE_PREFIX}rep_9` },
      { opc: C.STOP },
    ]);
    const values = collectSimValues(scene, robot);

    expect(values.pose).toEqual({ xCm: robot.pose.x, yCm: robot.pose.y, thetaDeg: 0 });
    expect(values.programSeconds).toBeCloseTo(frames / 60, 5);
    expect(values.timers).toHaveLength(1);
    expect(values.timers[0].name).toBe('1');
    expect(values.variables).toEqual([{ name: 'answer', value: 7 }]);
    expect(values.neurons).toEqual([]);

    // Timers and program time stand still once the program has ended.
    scene.step(1 / 60, frames * 17 + 5000);
    const later = collectSimValues(scene, robot);
    expect(later.timers).toEqual(values.timers);
    expect(later.programSeconds).toBe(values.programSeconds);
  });

  it('shows no pose for a board that does not drive', () => {
    const manifest = getRequiredPlatformManifest('calliope2017NoBlue');
    const preset = manifest.presetConfigurations.find((p) => p.id === 'standard');
    const scene = new SimulationScene();
    const robot = scene.addRobot({
      manifest,
      configuration: preset?.configuration ?? manifest.presetConfigurations[0].configuration,
      bytecode: { ops: [{ opc: C.STOP }] },
    });
    expect(collectSimValues(scene, robot).pose).toBeUndefined();
  });
});
