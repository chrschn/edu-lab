import { COLOUR_PALETTES, getRequiredPlatformManifest, SIM_BACKGROUNDS } from '@edulab/platforms';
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
    expect(senseColor([51, 184, 202])).toBe('CYAN');
    expect(lightPercent([255, 255, 255])).toBeCloseTo(100, 5);
    expect(hexToRgb('#0057a6')).toEqual([0, 0x57, 0xa6]);
    expect(hexToRgb('#fff')).toEqual([255, 255, 255]);
    expect(hexToRgb('red')).toBeUndefined();
  });

  it("reports the matching color of the robot's colour palette", () => {
    const ev3 = COLOUR_PALETTES.ev3;
    expect(sensedColorValue('RED', ev3)).toBe('#b30006');
    expect(sensedColorValue('BLUE', ev3)).toBe('#0057a6');
    expect(sensedColorValue('GREEN', ev3)).toBe('#00642e');
    expect(sensedColorValue('NONE', ev3)).toBe('#585858');
    expect(paletteColor('RED', ev3)).toBe('#b30006');
    // A colour the EV3 doesn't know reads as no colour
    expect(paletteColor('CYAN', ev3)).toBeUndefined();
    expect(sensedColorValue('CYAN', ev3)).toBe('#585858');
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
    // The EV3's infrared sensor measures distance, it sees no lines.
    expect(
      robot.interpreter.hardwareState.sensors[colorMount.port]?.infrared?.values,
    ).not.toHaveProperty('line');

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

  it('names the colours of a named palette as the robot does, by lowercase hex value', () => {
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
      '#585858': 'NONE',
      '#000000': 'BLACK',
      '#0057a6': 'BLUE',
      '#00642e': 'GREEN',
      '#f7d117': 'YELLOW',
      '#b30006': 'RED',
      '#ffffff': 'WHITE',
      '#532115': 'BROWN',
    });
  });

  it('reads the colours of a named palette by their names, though they look different', () => {
    const ev3 = COLOUR_PALETTES.ev3;
    const spike = COLOUR_PALETTES.spike;
    // The pale EV3 yellow and the yellowish SPIKE "no colour"
    expect(sensedColorValue('YELLOW', ev3)).toBe('#f7d117');
    expect(sensedColorValue('NONE', spike)).toBe('#ebc300');
    expect(sensedColorValue('YELLOW', spike)).toBe('#f7f700');
    // A colour missing from the palette reads as the robot's "no colour".
    expect(sensedColorValue('BROWN', spike)).toBe('#ebc300');
    // RoboCupJunior floors have a cyan of their own.
    expect(sensedColorValue('CYAN', COLOUR_PALETTES.rcj)).toBe('#33b8ca');
    expect(sensedColorValue('YELLOW', COLOUR_PALETTES.rcj)).toBe('#f7f700');
  });

  it('reads default values with a palette of no robot', () => {
    expect(paletteColorNames(['#cc0000', '#33cc00'])).toEqual({});
    expect(sensedColorValue('RED', ['#cc0000'])).toBe('#fa010c');
  });
});
