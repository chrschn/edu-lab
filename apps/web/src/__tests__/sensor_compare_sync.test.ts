import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { ConfigurationModel } from '@edulab/protocol';
import * as Blockly from 'blockly';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { setBlocklyRobotSource } from '../blockly/robot_features.js';
import { setBlocklyConfigurationSource } from '../blockly/sensor_ports.js';

const presetOf = (robotId: string): ConfigurationModel =>
  getRequiredPlatformManifest(robotId).presetConfigurations[0].configuration;

/** Fires queued Blockly events, including those queued by `onchange` handlers. */
const flushEvents = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
};

describe('robSensors_getSample in a logic_compare', () => {
  beforeAll(() => registerNepoBlocks());
  beforeEach(() => {
    setBlocklyRobotSource(() => getRequiredPlatformManifest('ev3lejosv1'));
    setBlocklyConfigurationSource(() => presetOf('ev3lejosv1'));
  });
  afterEach(() => setBlocklyRobotSource(() => undefined));

  function createWaitFor(right: Blockly.serialization.blocks.State['inputs']) {
    const ws = new Blockly.Workspace();
    Blockly.serialization.blocks.append(
      {
        type: 'logic_compare',
        fields: { OP: 'EQ' },
        inputs: {
          A: { block: { type: 'robSensors_getSample', fields: { SENSORTYPE: 'TOUCH_PRESSED' } } },
          ...right,
        },
      },
      ws,
    );
    const compare = ws.getBlocksByType('logic_compare', false)[0];
    const sensor = ws.getBlocksByType('robSensors_getSample', false)[0];
    return { ws, compare, sensor };
  }

  it('adapts port, comparator, and comparison value to the selected sensor mode', async () => {
    const { compare, sensor } = createWaitFor({
      B: { shadow: { type: 'logic_boolean', fields: { BOOL: 'TRUE' } } },
    });
    await flushEvents();

    sensor.setFieldValue('ULTRASONIC_DISTANCE', 'SENSORTYPE');
    await flushEvents();
    expect(sensor.getFieldValue('SENSORPORT')).toBe('4');
    expect(compare.getFieldValue('OP')).toBe('LT');
    expect(compare.getInputTargetBlock('B')?.type).toBe('math_number');
    expect(compare.getInputTargetBlock('B')?.getFieldValue('NUM')).toBe(30);

    sensor.setFieldValue('COLOUR_COLOUR', 'SENSORTYPE');
    await flushEvents();
    expect(sensor.getFieldValue('SENSORPORT')).toBe('3');
    expect(compare.getFieldValue('OP')).toBe('EQ');
    expect(compare.getInputTargetBlock('B')?.type).toBe('robColour_picker');
  });

  it('reverts the sensor mode and all adjustments in a single undo step', async () => {
    const { ws, compare, sensor } = createWaitFor({
      B: { shadow: { type: 'logic_boolean', fields: { BOOL: 'TRUE' } } },
    });
    await flushEvents();
    ws.clearUndo();

    sensor.setFieldValue('ULTRASONIC_DISTANCE', 'SENSORTYPE');
    await flushEvents();
    ws.undo(false);
    await flushEvents();
    expect(sensor.getFieldValue('SENSORTYPE')).toBe('TOUCH_PRESSED');
    expect(sensor.getFieldValue('SENSORPORT')).toBe('1');
    expect(compare.getFieldValue('OP')).toBe('EQ');
    expect(compare.getInputTargetBlock('B')?.type).toBe('logic_boolean');

    ws.undo(true);
    await flushEvents();
    expect(sensor.getFieldValue('SENSORTYPE')).toBe('ULTRASONIC_DISTANCE');
    expect(sensor.getFieldValue('SENSORPORT')).toBe('4');
    expect(compare.getFieldValue('OP')).toBe('LT');
    expect(compare.getInputTargetBlock('B')?.type).toBe('math_number');
  });

  it('keeps a non-literal right operand', async () => {
    const { ws, compare, sensor } = createWaitFor({
      B: {
        shadow: { type: 'logic_boolean', fields: { BOOL: 'TRUE' } },
        block: { type: 'math_arithmetic', fields: { OP: 'ADD' } },
      },
    });
    await flushEvents();

    sensor.setFieldValue('ULTRASONIC_DISTANCE', 'SENSORTYPE');
    await flushEvents();
    expect(compare.getInputTargetBlock('B')?.type).toBe('math_arithmetic');
    expect(ws.getBlocksByType('math_arithmetic', false)).toHaveLength(1);
  });
});

describe('sensor port dropdown', () => {
  beforeAll(() => registerNepoBlocks());
  beforeEach(() => setBlocklyConfigurationSource(() => presetOf('spikePybricks')));

  const portOptions = (block: Blockly.Block) =>
    (block.getField('SENSORPORT') as Blockly.FieldDropdown).getOptions().map(([, value]) => value);

  it('offers the configured components of the sensor type and defaults to the first one', () => {
    const ws = new Blockly.Workspace();
    const ultrasonic = ws.newBlock('robSensors_ultrasonic_getSample');
    expect(portOptions(ultrasonic)).toEqual(['D']);
    expect(ultrasonic.getFieldValue('SENSORPORT')).toBe('D');
    expect(ws.newBlock('robSensors_touch_getSample').getFieldValue('SENSORPORT')).toBe('F');
  });

  it('keeps a port that is not configured', () => {
    const ws = new Blockly.Workspace();
    Blockly.serialization.blocks.append(
      { type: 'robSensors_ultrasonic_getSample', fields: { SENSORPORT: '4' } },
      ws,
    );
    const block = ws.getBlocksByType('robSensors_ultrasonic_getSample', false)[0];
    expect(block.getFieldValue('SENSORPORT')).toBe('4');
    expect(portOptions(block)).toEqual(['D', '4']);
  });

  it('offers no port if the sensor type is not configured', () => {
    const ws = new Blockly.Workspace();
    expect(ws.newBlock('robSensors_infrared_getSample').getFieldValue('SENSORPORT')).toBe(
      'NO_PORT',
    );
  });
});

describe('actuator port dropdown', () => {
  beforeAll(() => registerNepoBlocks());

  const options = (block: Blockly.Block, field: string) =>
    (block.getField(field) as Blockly.FieldDropdown).getOptions().map(([, value]) => value);

  it('offers the names of the configured motors', () => {
    setBlocklyConfigurationSource(() => presetOf('ev3lejosv1'));
    const ws = new Blockly.Workspace();
    const motor = ws.newBlock('robActions_motor_on');
    expect(options(motor, 'MOTORPORT')).toEqual(['B', 'C']);
    expect(motor.getFieldValue('MOTORPORT')).toBe('B');
    expect(options(ws.newBlock('robActions_motor_stop'), 'MOTORPORT')).toEqual(['B', 'C']);
  });

  it('offers servos to the servo block and pins to the pin block', () => {
    setBlocklyConfigurationSource(() => presetOf('festobionicv2'));
    const ws = new Blockly.Workspace();
    expect(options(ws.newBlock('robActions_servo_on_for_ardu'), 'MOTORPORT')).toEqual([
      'S1',
      'S2',
      'S3',
      'S4',
    ]);
    expect(ws.newBlock('robActions_write_pin').getFieldValue('PIN')).toBe('NO_PORT');
  });
});
