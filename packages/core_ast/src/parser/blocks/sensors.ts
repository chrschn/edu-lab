import type { NepoExpr, NepoStmt } from '../../ast/nodes.js';
import type { BlockParser } from '../block_state.js';
import { getEnumField, getFieldString } from '../block_state.js';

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
  IRREMOTE: 'IRREMOTE',
  LIGHT: 'LIGHT',
  COMPASS: 'COMPASS',
  HTCOLOUR: 'HT_COLOR',
  COLOURTCS3472: 'TCS3472',
  IRSEEKER: 'IRSEEKER',
  ENCODER: 'ENCODER',
  KEY: 'KEYS',
  KEYS: 'KEYS',
  // The Calli:bot's bumpers.
  KEYC: 'KEYS',
  TIMER: 'TIMER',
  SOUND: 'SOUND',
  TEMPERATURE: 'TEMPERATURE',
  PIN: 'PIN',
  PINTOUCH: 'PINTOUCH',
  GESTURE: 'GESTURE',
  ODOMETRY: 'ODOMETRY',
  OPTICAL: 'OPTICAL',
};

/** The modes of sensor blocks that have no `MODE` field, where it isn't `VALUE`. */
const DEFAULT_MODES: Readonly<Record<string, string>> = {
  TOUCH: 'PRESSED',
  PINTOUCH: 'PRESSED',
  KEYS: 'PRESSED',
  GYRO: 'ANGLE',
  COMPASS: 'ANGLE',
};

/** Generic sensor blocks: `robSensors_getSample` and `robSensors_<sensor>_getSample`. */
export const GENERIC_SENSOR_EXPRESSION: BlockParser<NepoExpr> = {
  matches: (type) => /^robSensors_(\w+_)?getSample$/.test(type),
  parse: (block, meta, parse) => {
    if (block.type === 'robSensors_getSample') {
      // The block reads the sensor `<sensor>_<mode>` as the sensor's own block does.
      const [sensor, ...mode] = getFieldString(block, 'SENSORTYPE', 'ULTRASONIC_DISTANCE').split(
        '_',
      );
      return parse.expr({
        ...block,
        type: `robSensors_${sensor.toLowerCase()}_getSample`,
        fields: { ...block.fields, ...(mode.length > 0 && { MODE: mode.join('_') }) },
      });
    }
    // Legacy programs name the logo by its configuration's name; `LOGO` is the lab's.
    if (block.type === 'robSensors_logotouch_getSample') {
      return { kind: 'SensorExpr', meta, sensorType: 'TOUCH', mode: 'PRESSED', port: 'LOGO' };
    }
    const match = /^robSensors_([a-zA-Z0-9]+)_getSample$/.exec(block.type);
    if (match) {
      const rawSensor = match[1].toUpperCase();
      const sensorType = Object.hasOwn(SENSOR_TYPES, rawSensor)
        ? SENSOR_TYPES[rawSensor]
        : rawSensor;
      const defaultMode = Object.hasOwn(DEFAULT_MODES, sensorType)
        ? DEFAULT_MODES[sensorType]
        : 'VALUE';
      const mode = getFieldString(block, 'MODE', defaultMode).toUpperCase();
      // Legacy blocks of built-in sensors, e.g. gestures, have an empty port.
      const port = getFieldString(block, 'SENSORPORT') || 'NO_PORT';
      const slot = getFieldString(block, 'SLOT', '');
      // Legacy Arduino programs read their pins as `OUT` sensors.
      if (sensorType === 'PIN' || sensorType === 'OUT') {
        return {
          kind: 'PinReadExpr',
          meta,
          pin: port,
          mode: getEnumField(
            block,
            'MODE',
            ['ANALOG', 'DIGITAL', 'PULSEHIGH', 'PULSELOW'] as const,
            'DIGITAL',
            true,
          ),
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
