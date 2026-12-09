import {
  parseBlocklyWorkspaceToAst,
  parseExprBlock,
  validateProgramAgainstConfiguration,
} from '@edulab/core-ast';
import { ALL_ROBOT_PLATFORMS, getRequiredPlatformManifest } from '@edulab/platforms';
import type { ConfigurationModel, RobotId, RobotPluginManifest } from '@edulab/protocol';
import * as Blockly from 'blockly';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadLabLocale, setBlocklyLocale } from '../blockly/blockly_locale.js';
import { saveBlockState, saveWorkspaceState } from '../blockly/blockly_typing.js';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { setBlocklyRobotSource } from '../blockly/robot_features.js';
import {
  findSensorChoice,
  sensorChoiceLabel,
  sensorChoices,
  sensorCondition,
} from '../blockly/sensor_choices.js';
import { setBlocklyConfigurationSource } from '../blockly/sensor_ports.js';
import { buildDynamicBlocklyToolbox } from '../blockly/toolbox_builder.js';

interface Setup {
  manifest: RobotPluginManifest;
  config: ConfigurationModel;
}

/** Makes the robot in the configuration of the preset the current one of the blocks. */
function use(manifest: RobotPluginManifest, presetId?: string): Setup {
  const presets = manifest.presetConfigurations;
  const preset = presets.find((p) => (presetId ? p.id === presetId : p.isDefault)) ?? presets[0];
  const config = preset.configuration;
  setBlocklyRobotSource(() => manifest);
  setBlocklyConfigurationSource(() => config);
  return { manifest, config };
}

const useRobot = (id: RobotId, presetId?: string) => use(getRequiredPlatformManifest(id), presetId);

const ids = ({ manifest, config }: Setup) => sensorChoices(manifest, config).map((c) => c.id);

const dropdown = (block: Blockly.Block, name: string) => block.getField(name);

const options = (block: Blockly.Block, name: string) => {
  const field = block.getField(name);
  return field instanceof Blockly.FieldDropdown ? field.getOptions().map(([, v]) => v) : [];
};

/** Fires queued Blockly events, including those queued by `onchange` handlers. */
async function flushEvents(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** A wait block with the condition on a sensor, in a program. */
function waitProgram({ manifest, config }: Setup) {
  const ws = new Blockly.Workspace();
  const condition = sensorCondition(manifest, config);
  if (!condition) throw new Error(`no sensor on ${manifest.id}`);
  Blockly.serialization.blocks.append(
    {
      type: 'robControls_start',
      next: { block: { type: 'robControls_wait_for', inputs: { WAIT0: { block: condition } } } },
    },
    ws,
  );
  const compare = ws.getBlocksByType('logic_compare', false)[0];
  const sensor = ws.getBlocksByType('robSensors_getSample', false)[0];
  return { ws, compare, sensor };
}

beforeAll(async () => {
  await loadLabLocale('en');
  setBlocklyLocale('en');
  registerNepoBlocks();
});

afterEach(() => {
  setBlocklyRobotSource(() => undefined);
  setBlocklyConfigurationSource(() => undefined);
});

describe('the sensors of the generic sensor block', () => {
  it('are the built-in ones of the Calliope', () => {
    const offered = ids(useRobot('calliope2017NoBlue'));
    expect(offered).toEqual(
      expect.arrayContaining([
        'KEY_PRESSED',
        'LIGHT_VALUE',
        'GYRO_ANGLE',
        'GESTURE_SHAKE',
        'PINTOUCH_PRESSED',
        'RSSI_VALUE',
        'TIMER_VALUE',
      ]),
    );
    expect(offered).not.toContain('TOUCH_PRESSED');
    expect(offered).not.toContain('ULTRASONIC_DISTANCE');
  });

  it('follow the configuration and the platform', () => {
    expect(ids(useRobot('calliope2017NoBlue', 'callibot2'))).toEqual(
      expect.arrayContaining(['ULTRASONIC_DISTANCE', 'INFRARED_LINE', 'KEYC_PRESSED']),
    );
    expect(ids(useRobot('calliopev3'))).toContain('LOGOTOUCH_PRESSED');
    expect(ids(useRobot('calliope2017'))).not.toContain('RSSI_VALUE');
    expect(ids(useRobot('ev3dev'))).toEqual(
      expect.arrayContaining(['TOUCH_PRESSED', 'COLOUR_COLOUR', 'ULTRASONIC_DISTANCE']),
    );
    expect(ids(useRobot('spikePybricks'))).toContain('TOUCH_FORCE');

    const { manifest, config } = useRobot('ev3dev');
    const { 4: _ultrasonic, ...components } = config.components;
    expect(ids({ manifest, config: { ...config, components } })).not.toContain(
      'ULTRASONIC_DISTANCE',
    );
  });

  it('are labelled by sensor and mode', () => {
    const { manifest } = useRobot('calliope2017NoBlue');
    const label = (id: string, robot: RobotPluginManifest) => {
      const choice = findSensorChoice(id, robot);
      return choice && sensorChoiceLabel(choice);
    };
    expect(label('KEY_PRESSED', manifest)).toBe('button pressed');
    expect(label('LIGHT_VALUE', manifest)).toBe('value % light sensor');
    expect(label('GESTURE_UP', manifest)).toBe('gesture upright active');
    expect(label('ULTRASONIC_DISTANCE', manifest)).toBe('distance cm ultrasonic sensor');
    // The remote's channel is a dropdown after the label, as a port is.
    const ev3 = useRobot('ev3pybricks').manifest;
    expect(label('IRREMOTE_LEFT_UP', ev3)).toBe('remote top left infrared sensor pressed');
    expect(findSensorChoice('IRREMOTE_BEACON', ev3)?.args.SLOT?.options?.[0]).toEqual([
      '%{BKY_SENSOR_IRREMOTE_CHANNEL} 1',
      '1',
    ]);
  });
});

describe.each(ALL_ROBOT_PLATFORMS.map((manifest) => ({ id: manifest.id, manifest })))(
  'the wait condition of $id',
  ({ manifest }) => {
    it.each(manifest.presetConfigurations.map((p) => p.id))(
      'fits every sensor of the preset %s',
      async (presetId) => {
        const setup = use(manifest, presetId);
        const { ws, sensor } = waitProgram(setup);
        for (const id of ids(setup)) {
          sensor.setFieldValue(id, 'SENSORTYPE');
          await flushEvents();
          expect(sensor.getFieldValue('SENSORTYPE')).toBe(id);
          const ast = parseBlocklyWorkspaceToAst(saveWorkspaceState(ws), manifest.id);
          const { diagnostics } = validateProgramAgainstConfiguration(ast, setup.config, manifest);
          const errors = diagnostics.filter(
            (d) => d.blockId && d.severity === 'error' && d.code !== 'UNSUPPORTED_ON_ROBOT',
          );
          expect(errors, id).toEqual([]);
        }
      },
    );

    it('is in the toolbox', () => {
      const { config } = use(manifest);
      const toolbox = JSON.stringify(
        buildDynamicBlocklyToolbox(manifest, config, 'beginner', [], [], 'en'),
      );
      expect(toolbox).toContain(JSON.stringify(sensorCondition(manifest, config)));
    });
  },
);

describe('the generic sensor block', () => {
  it('waits for a button of the Calliope and a touch sensor of the EV3', () => {
    const calliope = waitProgram(useRobot('calliope2017NoBlue'));
    expect(calliope.sensor.getFieldValue('SENSORTYPE')).toBe('KEY_PRESSED');
    expect(calliope.sensor.getFieldValue('SENSORPORT')).toBe('A');
    expect(calliope.compare.getInputTargetBlock('B')?.type).toBe('logic_boolean');
    const ev3 = waitProgram(useRobot('ev3dev'));
    expect(ev3.sensor.getFieldValue('SENSORTYPE')).toBe('TOUCH_PRESSED');
    expect(ev3.sensor.getFieldValue('SENSORPORT')).toBe('1');
  });

  it('shows and saves only the port and slot of its sensor', () => {
    useRobot('calliope2017NoBlue');
    const block = new Blockly.Workspace().newBlock('robSensors_getSample');
    const shown = () => ['SENSORPORT', 'SLOT'].filter((n) => dropdown(block, n)?.isVisible());
    expect(shown()).toEqual(['SENSORPORT']);
    expect(options(block, 'SENSORPORT')).toEqual(['A', 'B', 'ANY']);

    block.setFieldValue('LIGHT_VALUE', 'SENSORTYPE');
    expect(shown()).toEqual([]);
    expect(saveBlockState(block, false).fields).toEqual({ SENSORTYPE: 'LIGHT_VALUE' });

    block.setFieldValue('ACCELEROMETER_VALUE', 'SENSORTYPE');
    expect(shown()).toEqual(['SLOT']);
    // As expanding a collapsed block does.
    dropdown(block, 'SENSORPORT')?.setVisible(true);
    expect(shown()).toEqual(['SLOT']);
  });

  it('adapts the comparison, the port and the slot to the sensor', async () => {
    const { compare, sensor } = waitProgram(useRobot('calliope2017NoBlue'));
    await flushEvents();
    sensor.setFieldValue('GYRO_ANGLE', 'SENSORTYPE');
    await flushEvents();
    expect(sensor.getFieldValue('SLOT')).toBe('X');
    expect(compare.getFieldValue('OP')).toBe('GT');
    expect(compare.getInputTargetBlock('B')?.getFieldValue('NUM')).toBe(90);
    sensor.setFieldValue('GESTURE_SHAKE', 'SENSORTYPE');
    await flushEvents();
    expect(compare.getFieldValue('OP')).toBe('EQ');
    expect(compare.getInputTargetBlock('B')?.type).toBe('logic_boolean');
  });

  it("compares colours with one of the robot's palette", async () => {
    const { compare, sensor } = waitProgram(useRobot('spikePybricks'));
    await flushEvents();
    sensor.setFieldValue('COLOUR_COLOUR', 'SENSORTYPE');
    await flushEvents();
    expect(compare.getInputTargetBlock('B')?.getFieldValue('COLOUR')).toBe('#fa010c');
  });

  it.each([
    ['KEY_PRESSED', 'robSensors_key_getSample', { SENSORPORT: 'A' }],
    ['LIGHT_VALUE', 'robSensors_light_getSample', {}],
    ['GYRO_ANGLE', 'robSensors_gyro_getSample', { SLOT: 'Y' }],
    ['LOGOTOUCH_PRESSED', 'robSensors_logotouch_getSample', {}],
    ['RSSI_VALUE', 'robSensors_rssi_getSample', {}],
    ['TIMER_VALUE', 'robSensors_timer_getSample', { SENSORPORT: '2' }],
    ['COMPASS_ANGLE', 'robSensors_compass_getSample', {}],
  ])('reads %s as the block %s does', (id, type, fields) => {
    useRobot('calliopev3');
    const block = Blockly.serialization.blocks.append(
      { type: 'robSensors_getSample', fields: { ...fields, SENSORTYPE: id } },
      new Blockly.Workspace(),
    );
    const state = saveBlockState(block, false);
    const { kind, meta: _meta, ...expr } = parseExprBlock({ type, id: block.id, fields });
    expect(parseExprBlock(state)).toMatchObject({ kind, ...expr });
  });

  it('keeps a sensor and port that are not configured, whatever the order of the fields', () => {
    useRobot('calliope2017NoBlue');
    const block = Blockly.serialization.blocks.append(
      {
        type: 'robSensors_getSample',
        fields: { SENSORPORT: '7', SENSORTYPE: 'ULTRASONIC_DISTANCE' },
      },
      new Blockly.Workspace(),
    );
    expect(saveBlockState(block, false).fields).toEqual({
      SENSORTYPE: 'ULTRASONIC_DISTANCE',
      SENSORPORT: '7',
    });
    expect(options(block, 'SENSORTYPE')).toContain('ULTRASONIC_DISTANCE');
    expect(options(block, 'SENSORPORT')).toEqual(['NO_PORT', '7']);
  });
});
