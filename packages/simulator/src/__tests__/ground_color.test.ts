import { getRequiredPlatformManifest, SIM_BACKGROUNDS } from '@edulab/platforms';
import { C } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { GroundRgbSampler } from '../index.js';
import {
  hexToRgb,
  lightPercent,
  rgbToHsv,
  senseColor,
  paletteColor,
  paletteColorNames,
  sensedColorValue,
  SimulationScene,
} from '../index.js';

describe('ground color sensing', () => {
  it('recognizes colors', () => {
    expect(rgbToHsv([255, 0, 0])).toEqual([0, 100, 100]);
    expect(senseColor([0, 0, 0])).toBe('BLACK');
    expect(senseColor([255, 255, 255])).toBe('WHITE');
    expect(senseColor([255, 0, 0])).toBe('RED');
    expect(senseColor([0, 0, 255])).toBe('BLUE');
    expect(senseColor([255, 255, 0])).toBe('YELLOW');
    expect(senseColor([0, 153, 68])).toBe('GREEN');
    expect(senseColor([83, 33, 21])).toBe('BROWN');
    expect(senseColor([128, 128, 128])).toBe('NONE');
    expect(lightPercent([255, 255, 255])).toBeCloseTo(100, 5);
    expect(hexToRgb('#0057a6')).toEqual([0, 0x57, 0xa6]);
    expect(hexToRgb('#fff')).toEqual([255, 255, 255]);
    expect(hexToRgb('red')).toBeUndefined();
  });

  it("reports the matching color of the robot's colour palette", () => {
    const ev3 = ['#585858', '#000000', '#0057a6', '#00642e', '#f7d117', '#b30006', '#ffffff'];
    expect(sensedColorValue('RED', ev3)).toBe('#b30006');
    expect(sensedColorValue('BLUE', ev3)).toBe('#0057a6');
    expect(sensedColorValue('GREEN', ev3)).toBe('#00642e');
    expect(sensedColorValue('NONE', ev3)).toBe('#585858');
    // Not in the palette: the default value
    expect(sensedColorValue('BROWN', ev3)).toBe('#532115');
    expect(paletteColor('RED', ev3)).toBe('#b30006');
    expect(paletteColor('BROWN', ev3)).toBeUndefined();
  });

  it('feeds color and line sensors from the background sampler', () => {
    const manifest = getRequiredPlatformManifest('ev3lejosv1');
    const scene = new SimulationScene(SIM_BACKGROUNDS.simple);
    // Black left of x = 80 cm, red right of it
    const sampler: GroundRgbSampler = (x) => (x < 80 ? [0, 0, 0] : [250, 0, 10]);
    scene.groundSampler = sampler;
    const robot = scene.addRobot({
      manifest,
      configuration: manifest.presetConfigurations[0].configuration,
      bytecode: { ops: [{ opc: C.STOP }] },
    });
    const colorMount = robot.activeSensorMounts.find((m) => m.componentType === 'COLOR');
    expect(colorMount).toBeDefined();
    if (!colorMount) return;
    const color = () => robot.interpreter.hardwareState.sensors[colorMount.port]?.color?.values;

    expect(color()).toMatchObject({ colour: '#000000', light: 0, rgb: [0, 0, 0] });
    const fill = () => robot.sensorFills[colorMount.svgElementId];
    expect(fill()).toBe('#000000');
    expect(robot.interpreter.hardwareState.sensors[colorMount.port]?.infrared?.values.line).toBe(1);

    expect(scene.placeRobot(robot, 120, robot.pose.y)).toBe(true);
    expect(color()).toMatchObject({ colour: '#b30006', rgb: [250, 0, 10] });
    expect(fill()).toBe('#b30006');

    // No color recognized: the sensor is filled grey
    scene.groundSampler = () => [255, 128, 0];
    scene.updateRobotSensors(robot);
    expect(fill()).toBe('#808080');

    // Without an image the floor is white.
    scene.groundSampler = undefined;
    scene.updateRobotSensors(robot);
    expect(color()).toMatchObject({ colour: '#ffffff', light: 100 });
  });

  it('feeds the HiTechnic colour sensor like the colour sensor, on its mount', () => {
    const manifest = getRequiredPlatformManifest('ev3dev');
    const configuration = structuredClone(manifest.presetConfigurations[0].configuration);
    const colour = Object.values(configuration.components).find(
      (comp) => comp.componentType === 'COLOR',
    );
    if (!colour) throw new Error('No colour sensor');
    colour.componentType = 'HT_COLOR';
    const scene = new SimulationScene(SIM_BACKGROUNDS.simple);
    scene.groundSampler = () => [250, 0, 10];
    const robot = scene.addRobot({ manifest, configuration, bytecode: { ops: [{ opc: C.STOP }] } });
    const mount = robot.activeSensorMounts.find((m) => m.componentType === 'HT_COLOR');
    expect(mount?.svgElementId).toBe('sensor-color-center');
    if (!mount) return;
    const { sensors } = robot.interpreter.hardwareState;
    expect(sensors[mount.port]?.[C.HT_COLOR]?.values).toMatchObject({
      colour: '#b30006',
      rgb: [250, 0, 10],
      ambientlight: 0,
    });
    expect(sensors[mount.port]?.[C.COLOR]).toBeUndefined();
    expect(robot.sensorFills[mount.svgElementId]).toBe('#b30006');
  });

  it('names the palette colours a color sensor tells apart, by lowercase hex value', () => {
    // The EV3 yellow (#f7d117) is too pale for a color sensor to see it as yellow.
    expect(
      paletteColorNames([
        '#585858',
        '#000000',
        '#0057A6',
        '#00642e',
        '#F7D117',
        '#b30006',
        '#ffffff',
        '#532115',
      ]),
    ).toEqual({
      '#000000': 'BLACK',
      '#0057a6': 'BLUE',
      '#00642e': 'GREEN',
      '#b30006': 'RED',
      '#ffffff': 'WHITE',
      '#532115': 'BROWN',
    });
  });
});
