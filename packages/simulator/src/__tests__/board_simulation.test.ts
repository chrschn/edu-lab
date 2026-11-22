import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { ConfigurationModel, StackMachineInstruction } from '@edulab/protocol';
import { C } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { SimRobotInstance } from '../index.js';
import { readSensorValue, rgbLedKey, SimulationScene, simulatesBoard } from '../index.js';

/** A Calliope board in `configuration`, by default its standard one, running `ops`. */
function calliope(
  ops: StackMachineInstruction[] = [],
  robotId = 'calliope2017NoBlue',
  configuration?: ConfigurationModel,
): { scene: SimulationScene; robot: SimRobotInstance } {
  const manifest = getRequiredPlatformManifest(robotId);
  const scene = new SimulationScene();
  const robot = scene.addRobot({
    manifest,
    configuration: configuration ?? manifest.presetConfigurations[0].configuration,
    bytecode: { ops: [...ops, { opc: C.STOP }] },
  });
  return { scene, robot };
}

/** What the program reads from `type` in `mode` on `port`. */
function reading(robot: SimRobotInstance, port: string, type: string, mode: string): unknown {
  const { sensors } = robot.interpreter.hardwareState;
  return readSensorValue(sensors[port]?.[type] ?? sensors.NO_PORT?.[type], type, mode);
}

describe('Calliope board simulation', () => {
  it('shows a board, but the Calli:bot drives in the scene', () => {
    expect(simulatesBoard(calliope().robot)).toBe(true);
    const manifest = getRequiredPlatformManifest('calliope2017NoBlue');
    const callibot = manifest.presetConfigurations.find((p) => p.id === 'callibot2');
    expect(callibot).toBeDefined();
    if (!callibot) return;
    expect(simulatesBoard(calliope([], manifest.id, callibot.configuration).robot)).toBe(false);
  });

  it('reads the built-in sensors as set in the robot view', () => {
    const { scene, robot } = calliope();
    expect(reading(robot, 'NO_PORT', C.TEMPERATURE, 'value')).toBe(20);
    scene.setBoardInputs(robot, {
      compassDeg: 90,
      lightPercent: 40,
      temperatureC: -5,
      soundPercent: 70,
    });
    scene.updateRobotSensors(robot);
    expect(reading(robot, 'NO_PORT', C.COMPASS, 'angle')).toBe(90);
    expect(reading(robot, 'NO_PORT', C.LIGHT, 'value')).toBe(40);
    expect(reading(robot, 'NO_PORT', C.LIGHT, 'ambientlight')).toBe(40);
    expect(reading(robot, 'NO_PORT', C.TEMPERATURE, 'value')).toBe(-5);
    expect(reading(robot, 'NO_PORT', C.SOUND, 'value')).toBe(70);
  });

  it('senses touched pins and the V3 logo', () => {
    const { scene, robot } = calliope([], 'calliopev3');
    scene.setPinInput(robot, '1', { touched: true });
    scene.setPinInput(robot, 'LOGO', { touched: true });
    scene.updateRobotSensors(robot);
    expect(reading(robot, '1', 'pintouch', 'pressed')).toBe(true);
    expect(reading(robot, '0', 'pintouch', 'pressed')).toBe(false);
    expect(reading(robot, 'LOGO', C.TOUCH, 'pressed')).toBe(true);
  });

  it('reads configured pin sensors by their names', () => {
    const manifest = getRequiredPlatformManifest('calliope2017NoBlue');
    const standard = manifest.presetConfigurations[0].configuration;
    const configuration: ConfigurationModel = {
      ...standard,
      components: {
        ...standard.components,
        S4: {
          id: 'S4',
          name: 'S4',
          componentType: 'ANALOGOUT',
          isBuiltin: false,
          connections: { PORT: '1' },
          properties: {},
        },
      },
    };
    const { scene, robot } = calliope([], manifest.id, configuration);
    scene.setPinInput(robot, 'S4', { analog: 512 });
    scene.updateRobotSensors(robot);
    expect(reading(robot, 'S4', C.PIN, 'analog')).toBe(512);
  });

  it('names lying display up and down as the Calliope does', () => {
    const { scene, robot } = calliope();
    scene.setHubOrientation(robot, 'back');
    scene.updateRobotSensors(robot);
    expect(reading(robot, 'NO_PORT', C.GESTURE, 'face_down')).toBe(true);
    expect(reading(robot, 'NO_PORT', C.GESTURE, 'face_up')).toBe(false);
  });

  it('lights single LEDs of a multi-LED component, until all are set again', () => {
    const color = (value: string): StackMachineInstruction => ({
      opc: C.EXPR,
      [C.EXPR]: C.COLOR_CONST,
      [C.VALUE]: value,
    });
    const { scene, robot } = calliope(
      [
        color('#ff0000'),
        { opc: C.RGBLED_ON_ACTION, [C.PORT]: '_R' },
        color('#00ff00'),
        { opc: C.RGBLED_ON_ACTION, [C.PORT]: '_R', [C.SLOT]: '1' },
      ],
      'calliopev3',
    );
    scene.step(1 / 60, 100);
    const { leds } = robot.interpreter.hardwareState.actions;
    expect(leds._R.color).toBe('#ff0000');
    expect(leds[rgbLedKey('_R', '1')]?.color).toBe('#00ff00');
  });
});
