import { getRequiredPlatformManifest } from '@edulab/platforms';
import { C } from '@edulab/protocol';
import { SimulationScene } from '@edulab/simulator';
import { describe, expect, it } from 'vitest';
import { robotViewState } from '../simulation/robot_view_state.js';

/** The first robot of a scene with the standard configuration of `robotId`, run by `ops`. */
function runRobot(robotId: string, ops: Parameters<SimulationScene['restartProgram']>[0]['ops']) {
  const manifest = getRequiredPlatformManifest(robotId);
  const view = manifest.robotView;
  if (!view) throw new Error(`${robotId} has no robot view`);
  const scene = new SimulationScene();
  const robot = scene.addRobot({
    manifest,
    configuration: manifest.presetConfigurations[0].configuration,
    bytecode: { ops },
  });
  scene.step(1 / 60, 0);
  return { robot, view };
}

describe('robotViewState', () => {
  it('shows the EV3 brick light and the text on its display', () => {
    const { robot, view } = runRobot('ev3lejosv1', [
      { opc: C.EXPR, [C.EXPR]: C.STRING_CONST, [C.VALUE]: 'Hallo' },
      { opc: C.SHOW_TEXT_ACTION, [C.MODE]: 'text' },
      { opc: C.LIGHT_ACTION, [C.PORT]: '_L', [C.MODE]: 'on', [C.COLOR]: 'orange' },
    ]);
    const state = robotViewState(robot, view, 0);
    expect(state.lines).toEqual(['Hallo']);
    expect(state.leds).toEqual(['orange']);
    expect(state.matrix).toBeUndefined();
  });

  it('shows a predefined picture on the EV3 display instead of text', () => {
    const num = (value: number) => ({ opc: C.EXPR, [C.EXPR]: C.NUM_CONST, [C.VALUE]: value });
    const { robot, view } = runRobot('ev3dev', [
      { opc: C.EXPR, [C.EXPR]: C.STRING_CONST, [C.VALUE]: 'Hallo' },
      { opc: C.SHOW_TEXT_ACTION, [C.MODE]: 'text' },
      num(10),
      num(20),
      { opc: C.SHOW_PICTURE_ACTION, [C.PICTURE]: 'EYESOPEN' },
    ]);
    const state = robotViewState(robot, view, 0);
    expect(state.lines).toEqual([]);
    expect(state.picture).toEqual({ name: 'EYESOPEN', x: 10, y: 20 });
  });

  it('shows the RGB LED and the matrix of the Calliope mini', () => {
    const { robot, view } = runRobot('calliope2017NoBlue', [
      { opc: C.EXPR, [C.EXPR]: C.COLOR_CONST, [C.VALUE]: '#00ff00' },
      { opc: C.RGBLED_ON_ACTION, [C.PORT]: '_R' },
    ]);
    const state = robotViewState(robot, view, 0);
    expect(state.leds).toEqual(['#00ff00']);
    expect(state.matrix?.flat().every((level) => level === 0)).toBe(true);
    expect(state.lines).toEqual([]);
  });

  it('shows nothing without a robot', () => {
    const view = getRequiredPlatformManifest('edisonv2').robotView;
    expect(view && robotViewState(undefined, view, 0).leds).toEqual([undefined, undefined]);
  });
});
