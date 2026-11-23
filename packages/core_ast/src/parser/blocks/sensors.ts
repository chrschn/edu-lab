import type { NepoExpr, NepoStmt } from '../../ast/nodes.js';
import type { BlockParser, ExprField } from '../block_state.js';
import { getFieldString } from '../block_state.js';

/** Parsers of the sensors blocks that are values. */
export const SENSORS_EXPRESSIONS: ReadonlyArray<BlockParser<NepoExpr>> = [
  {
    types: ['robSensors_rssi_getSample'],
    parse: (_block, meta) => {
      return { kind: 'RadioRssiExpr', meta };
    },
  },
  {
    types: ['robSensors_get_outputneuron_val'],
    parse: (block, meta) => {
      return {
        kind: 'NnGetOutputNeuronExpr',
        meta,
        neuronName: getFieldString(block, 'NAME', 'o1'),
      };
    },
  },
  {
    types: ['robSensors_get_weight'],
    parse: (block, meta) => {
      return {
        kind: 'NnGetWeightExpr',
        meta,
        fromNeuron: getFieldString(block, 'FROM', 'i1'),
        toNeuron: getFieldString(block, 'TO', 'o1'),
      };
    },
  },
  {
    types: ['robSensors_get_bias'],
    parse: (block, meta) => {
      return {
        kind: 'NnGetBiasExpr',
        meta,
        neuronName: getFieldString(block, 'NAME', 'o1'),
      };
    },
  },
];

/** Parsers of the sensors blocks that are statements. */
export const SENSORS_STATEMENTS: ReadonlyArray<BlockParser<NepoStmt>> = [
  // Sensor Resets
  {
    types: [
      'robSensors_encoder_reset',
      'robSensors_gyro_reset',
      'robSensors_timer_reset',
      'robSensors_odometry_reset',
    ],
    parse: (block, meta) => {
      const sensorType = block.type.includes('encoder')
        ? 'ENCODER'
        : block.type.includes('gyro')
          ? 'GYRO'
          : block.type.includes('odometry')
            ? 'ODOMETRY'
            : 'TIMER';
      return {
        kind: 'SensorResetStmt',
        meta,
        sensorType,
        port: getFieldString(block, 'SENSORPORT', '1'),
        slot: getFieldString(block, 'SLOT', '') || undefined,
      };
    },
  },
];

/** The sensor types of the block names and legacy `SENSORTYPE` values that differ from them. */
const SENSOR_TYPES: Readonly<Record<string, string>> = {
  COLOUR: 'COLOR',
  COLOR: 'COLOR',
  ULTRASONIC: 'ULTRASONIC',
  TOUCH: 'TOUCH',
  GYRO: 'GYRO',
  INFRARED: 'INFRARED',
  LIGHT: 'LIGHT',
  COMPASS: 'COMPASS',
  HTCOLOUR: 'HT_COLOR',
  COLOURTCS3472: 'TCS3472',
  IRSEEKER: 'IRSEEKER',
  ENCODER: 'ENCODER',
  KEY: 'KEYS',
  KEYS: 'KEYS',
  TIMER: 'TIMER',
  SOUND: 'SOUND',
  TEMPERATURE: 'TEMPERATURE',
  PIN: 'PIN',
  PINTOUCH: 'PINTOUCH',
  GESTURE: 'GESTURE',
  ODOMETRY: 'ODOMETRY',
  OPTICAL: 'OPTICAL',
};

/** Generic sensor blocks: `robSensors_getSample` and `robSensors_<sensor>_getSample`. */
export const GENERIC_SENSOR_EXPRESSION: BlockParser<NepoExpr> = {
  matches: (type) => /^robSensors_(\w+_)?getSample$/.test(type),
  parse: (block, meta) => {
    if (block.type === 'robSensors_getSample') {
      const sensorTypeAndMode = getFieldString(block, 'SENSORTYPE', 'ULTRASONIC_DISTANCE');
      const [sensorType, ...modeParts] = sensorTypeAndMode.split('_');
      const mode = modeParts.join('_') || getFieldString(block, 'MODE', 'DISTANCE');
      const port = getFieldString(block, 'SENSORPORT', '1');
      const slot = getFieldString(block, 'SLOT', '');
      return {
        kind: 'SensorExpr',
        meta,
        sensorType: SENSOR_TYPES[sensorType.toUpperCase()] ?? sensorType.toUpperCase(),
        mode: mode.toUpperCase(),
        port: port || 'NO_PORT',
        slot: slot || undefined,
      };
    }
    const match = /^robSensors_([a-zA-Z0-9]+)_getSample$/.exec(block.type);
    if (match) {
      const rawSensor = match[1].toUpperCase();
      const sensorType = SENSOR_TYPES[rawSensor] ?? rawSensor;
      const defaultMode = sensorType === 'KEYS' ? 'PRESSED' : 'VALUE';
      const mode = getFieldString(block, 'MODE', defaultMode).toUpperCase();
      // Legacy blocks of built-in sensors, e.g. gestures, have an empty port.
      const port = getFieldString(block, 'SENSORPORT') || 'NO_PORT';
      const slot = getFieldString(block, 'SLOT', '');
      if (sensorType === 'PIN') {
        return {
          kind: 'PinReadExpr',
          meta,
          pin: port,
          mode: (mode as ExprField<'PinReadExpr', 'mode'>) || 'DIGITAL',
        };
      }
      return {
        kind: 'SensorExpr',
        meta,
        sensorType,
        mode,
        port,
        slot: slot || undefined,
      };
    }
    return { kind: 'UnknownExpr', meta };
  },
};
