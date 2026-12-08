import type { BlocklyBlockState, BlocklyWorkspaceState } from '@edulab/core-ast';
import {
  filterToolboxPlacements,
  generateTargetSourceCode,
  getSensorPortNames,
  parseBlocklyWorkspaceToAst,
  validateProgramAgainstConfiguration,
} from '@edulab/core-ast';
import { ALL_ROBOT_PLATFORMS, getRequiredPlatformManifest } from '@edulab/platforms';
import type { RobotId } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';

/** Buttons each robot with buttons offers, and the code that reads its first button. */
const BUTTONS: Partial<Record<RobotId, { ports: string[]; code: string; any?: string }>> = {
  calliope2017NoBlue: { ports: ['A', 'B', 'ANY'], code: '_uBit.buttonA.isPressed()' },
  calliope2017: { ports: ['A', 'B', 'ANY'], code: '_uBit.buttonA.isPressed()' },
  calliope2016: { ports: ['A', 'B', 'ANY'], code: '_uBit.buttonA.isPressed()' },
  calliopev3: { ports: ['A', 'B', 'ANY'], code: 'button_a.is_pressed()' },
  microbit: { ports: ['A', 'B', 'ANY'], code: 'button_a.is_pressed()' },
  microbitv2: { ports: ['A', 'B', 'ANY'], code: 'button_a.is_pressed()' },
  joycar: { ports: ['A', 'B', 'ANY'], code: 'button_a.is_pressed()' },
  ev3lejosv1: {
    ports: ['ENTER', 'UP', 'DOWN', 'LEFT', 'RIGHT', 'ESCAPE', 'ANY'],
    code: 'hal.isPressed(BrickKey.ENTER)',
    any: 'hal.isPressed(BrickKey.ANY)',
  },
  xNN: {
    ports: ['ENTER', 'UP', 'DOWN', 'LEFT', 'RIGHT', 'ESCAPE', 'ANY'],
    code: 'hal.isPressed(BrickKey.ENTER)',
    any: 'hal.isPressed(BrickKey.ANY)',
  },
  ev3dev: {
    ports: ['ENTER', 'UP', 'DOWN', 'LEFT', 'RIGHT', 'ESCAPE', 'ANY'],
    code: "hal.isKeyPressed('enter')",
    any: "hal.isKeyPressed('any')",
  },
  ev3pybricks: {
    ports: ['ENTER', 'UP', 'DOWN', 'LEFT', 'RIGHT', 'ESCAPE', 'ANY'],
    code: '(Button.CENTER in ev3.buttons.pressed())',
    any: '(len(ev3.buttons.pressed()) > 0)',
  },
  spikePybricks: { ports: ['L', 'R', 'ANY'], code: '(Button.LEFT in hub.buttons.pressed())' },
  spike: { ports: ['L', 'R', 'ANY'], code: '(button.pressed(button.LEFT) > 0)' },
  rcj: { ports: ['LEFT', 'RIGHT', 'ANY'], code: '' },
  mbot2: {
    ports: ['A', 'B', 'UP', 'DOWN', 'LEFT', 'RIGHT', 'CENTER', 'ANY'],
    code: 'cyberpi.controller.is_press("a")',
  },
  edisonv2: {
    ports: ['PLAY', 'REC', 'ANY'],
    code: '(Ed.ReadKeypad() == Ed.KEYPAD_TRIANGLE)',
    any: '(Ed.ReadKeypad() != Ed.KEYPAD_NONE)',
  },
  edisonv3: {
    ports: ['PLAY', 'REC', 'ANY'],
    code: '(Ed.ReadKeypad() == Ed.KEYPAD_TRIANGLE)',
    any: '(Ed.ReadKeypad() != Ed.KEYPAD_NONE)',
  },
  txt4: { ports: ['LEFT', 'RIGHT', 'ANY'], code: 'display.get_attr("buttonLeft.pressed")' },
  botnroll: {
    ports: ['LEFT', 'ENTER', 'RIGHT', 'ANY'],
    code: 'bnr.buttonIsPressed(1)',
    any: 'bnr.buttonIsPressed(123)',
  },
  mbot: { ports: ['BUTTON'], code: '(analogRead(A7) < 512)' },
  thymio: {
    ports: [
      'BUTTON_FORWARD',
      'BUTTON_BACKWARD',
      'BUTTON_LEFT',
      'BUTTON_RIGHT',
      'BUTTON_CENTER',
      'ANY',
    ],
    code: '(button.forward == 1)',
  },
};

/** A program that uses whether the button `port` is pressed. */
function buttonProgram(robot: RobotId, port: string): BlocklyWorkspaceState {
  const key: BlocklyBlockState = {
    type: 'robSensors_key_getSample',
    id: 'key',
    fields: { SENSORPORT: port },
  };
  // The Thymio generator doesn't translate variables yet, so it plays the value as a tone.
  const statement: BlocklyBlockState =
    robot === 'thymio'
      ? {
          type: 'robActions_play_tone',
          id: 'use',
          inputs: {
            FREQUENCE: { block: key },
            DURATION: { block: { type: 'math_number', id: 'd', fields: { NUM: 100 } } },
          },
        }
      : {
          type: 'variables_set',
          id: 'use',
          fields: { VAR: 'pressed' },
          inputs: { VALUE: { block: key } },
        };
  return {
    blocks: {
      languageVersion: 0,
      blocks: [{ type: 'robControls_start', id: 'start', next: { block: statement } }],
    },
  };
}

const defaultConfiguration = (robot: RobotId) =>
  getRequiredPlatformManifest(robot).presetConfigurations[0].configuration;

describe('button blocks', () => {
  it('are offered exactly on the robots with built-in buttons', () => {
    const withBlock = ALL_ROBOT_PLATFORMS.filter((m) =>
      filterToolboxPlacements(m, defaultConfiguration(m.id), 'expert').some(
        (p) => p.blockType === 'robSensors_key_getSample',
      ),
    ).map((m) => m.id);
    expect(withBlock.sort()).toEqual(Object.keys(BUTTONS).sort());
  });

  it.each(Object.entries(BUTTONS))('offer the buttons of %s, and any of several', (robot, b) => {
    expect(getSensorPortNames(defaultConfiguration(robot as RobotId), 'KEYS')).toEqual(b.ports);
  });

  it.each(Object.entries(BUTTONS).filter(([, b]) => b.code))(
    'read the buttons of %s in its target code',
    (robot, b) => {
      const manifest = getRequiredPlatformManifest(robot);
      const config = defaultConfiguration(manifest.id);
      for (const port of [b.ports[0], 'ANY']) {
        if (!b.ports.includes(port)) continue;
        const ast = parseBlocklyWorkspaceToAst(buttonProgram(manifest.id, port), manifest.id);
        const code = generateTargetSourceCode(ast, config, manifest);
        const expected = port === 'ANY' ? (b.any ?? b.code) : b.code;
        expect(code, port).toContain(expected);
        const errors = validateProgramAgainstConfiguration(
          ast,
          config,
          manifest,
        ).diagnostics.filter(
          // Thymio plays the Boolean as a tone (see `buttonProgram`), a known type mismatch.
          (d) => d.blockId === 'key' && !(robot === 'thymio' && d.code === 'TYPE_MISMATCH'),
        );
        expect(errors, port).toEqual([]);
      }
    },
  );
});
