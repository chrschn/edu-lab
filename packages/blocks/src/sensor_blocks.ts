import { STANDARD_CATEGORY_COLORS } from './category_colours.js';
import type { NepoBlockJson } from './nepo_block_json.js';

/** Blockly JSON definitions of the blocks for sensors. */
export const SENSOR_BLOCKS: NepoBlockJson[] = [
  // SENSORS blocks
  {
    type: 'robSensors_ultrasonic_getSample',
    message0: '%{BKY_SENSOR_GET} %1 %{BKY_SENSOR_ULTRASONIC} %2',
    args0: [
      {
        type: 'field_dropdown',
        name: 'MODE',
        options: [
          ['%{BKY_MODE_DISTANCE} cm', 'DISTANCE'],
          ['%{BKY_MODE_PRESENCE}', 'PRESENCE'],
        ],
      },
      { type: 'field_component_port', name: 'SENSORPORT', sensorType: 'ULTRASONIC' },
    ],
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
  },
  {
    type: 'robSensors_colour_getSample',
    message0: '%{BKY_SENSOR_GET} %1 %{BKY_SENSOR_COLOUR} %2',
    args0: [
      {
        type: 'field_dropdown',
        name: 'MODE',
        options: [
          ['%{BKY_MODE_COLOUR}', 'COLOUR'],
          ['%{BKY_MODE_LIGHT} %', 'LIGHT'],
        ],
      },
      { type: 'field_component_port', name: 'SENSORPORT', sensorType: 'COLOR' },
    ],
    output: null,
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
  },
  {
    type: 'robSensors_touch_getSample',
    message0: '%{BKY_SENSOR_TOUCH} %1 %{BKY_SENSOR_IS_PRESSED}',
    args0: [{ type: 'field_component_port', name: 'SENSORPORT', sensorType: 'TOUCH' }],
    output: 'Boolean',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
  },
  {
    type: 'robSensors_infrared_getSample',
    message0: '%{BKY_SENSOR_GET} %1 %{BKY_SENSOR_INFRARED} %2',
    args0: [
      {
        type: 'field_dropdown',
        name: 'MODE',
        options: [
          ['%{BKY_MODE_LINE}', 'LINE'],
          ['%{BKY_MODE_DISTANCE}', 'DISTANCE'],
        ],
      },
      { type: 'field_component_port', name: 'SENSORPORT', sensorType: 'INFRARED' },
    ],
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
  },
  {
    type: 'robSensors_light_getSample',
    message0: '%{BKY_SENSOR_GET} %{BKY_MODE_LIGHT} % %{BKY_SENSOR_LIGHT} %1',
    args0: [{ type: 'field_component_port', name: 'SENSORPORT', sensorType: 'LIGHT' }],
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
  },
  {
    type: 'robSensors_key_getSample',
    message0: '%{BKY_SENSOR_KEY} %1 %{BKY_SENSOR_IS_PRESSED}',
    args0: [{ type: 'field_component_port', name: 'SENSORPORT', sensorType: 'KEYS' }],
    output: 'Boolean',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
  },
  {
    type: 'robSensors_gyro_getSample',
    message0: '%{BKY_SENSOR_GET} %1 %{BKY_SENSOR_GYRO} %2',
    args0: [
      {
        type: 'field_dropdown',
        name: 'MODE',
        options: [
          ['%{BKY_MODE_ANGLE} °', 'ANGLE'],
          ['%{BKY_MODE_RATE} °/s', 'RATE'],
        ],
      },
      { type: 'field_component_port', name: 'SENSORPORT', sensorType: 'GYRO' },
    ],
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
  },
  {
    type: 'robSensors_compass_getSample',
    message0: '%{BKY_SENSOR_GET} %{BKY_MODE_ANGLE} ° %{BKY_SENSOR_COMPASS} %1',
    args0: [{ type: 'field_component_port', name: 'SENSORPORT', sensorType: 'COMPASS' }],
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
  },
  {
    type: 'robSensors_htcolour_getSample',
    message0: '%{BKY_SENSOR_GET} %1 %{BKY_SENSOR_HTCOLOUR} %2',
    args0: [
      {
        type: 'field_dropdown',
        name: 'MODE',
        options: [
          ['%{BKY_MODE_COLOUR}', 'COLOUR'],
          ['%{BKY_MODE_LIGHT} %', 'LIGHT'],
          ['%{BKY_MODE_AMBIENTLIGHT} %', 'AMBIENTLIGHT'],
          ['%{BKY_MODE_RGB}', 'RGB'],
        ],
      },
      { type: 'field_component_port', name: 'SENSORPORT', sensorType: 'HT_COLOR' },
    ],
    output: null,
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
  },
  {
    type: 'robSensors_irseeker_getSample',
    message0: '%{BKY_SENSOR_GET} %1 ° %{BKY_SENSOR_IRSEEKER} %2',
    args0: [
      {
        type: 'field_dropdown',
        name: 'MODE',
        options: [
          ['%{BKY_MODE_MODULATED}', 'MODULATED'],
          ['%{BKY_MODE_UNMODULATED}', 'UNMODULATED'],
        ],
      },
      { type: 'field_component_port', name: 'SENSORPORT', sensorType: 'IRSEEKER' },
    ],
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
    tooltip: '%{BKY_SENSOR_IRSEEKER_GETSAMPLE_TOOLTIP}',
  },
  {
    type: 'robSensors_temperature_getSample',
    message0: '%{BKY_SENSOR_GET} %{BKY_MODE_TEMPERATURE} °C %{BKY_SENSOR_TEMPERATURE} %1',
    args0: [{ type: 'field_component_port', name: 'SENSORPORT', sensorType: 'TEMPERATURE' }],
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
  },
  {
    type: 'robSensors_rssi_getSample',
    message0: '%{BKY_SENSOR_GET} %{BKY_MODE_VALUE} %{BKY_SENSOR_RSSI}',
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
    tooltip: '%{BKY_SENSOR_RSSI_GETSAMPLE_TOOLTIP}',
  },
  // The number of the code pad of BOB3 and ROB3RTA.
  {
    type: 'robSensors_code_getSample',
    message0: '%{BKY_SENSOR_GET} %{BKY_MODE_VALUE} %{BKY_SENSOR_CODE}',
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
    tooltip: '%{BKY_SENSOR_CODE_GETSAMPLE_TOOLTIP}',
  },
  // The board's accelerometer, without a port, as in legacy programs.
  {
    type: 'robSensors_accelerometer_getSample',
    message0: '%{BKY_SENSOR_GET} %{BKY_MODE_VALUE} milli-g %{BKY_SENSOR_ACCELEROMETER} %1',
    args0: [
      {
        type: 'field_dropdown',
        name: 'SLOT',
        options: [
          ['x', 'X'],
          ['y', 'Y'],
          ['z', 'Z'],
          ['%{BKY_SENSOR_ACCELEROMETER_STRENGTH}', 'STRENGTH'],
        ],
      },
    ],
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
    tooltip: '%{BKY_SENSOR_ACCELEROMETER_GETSAMPLE_TOOLTIP}',
  },
  {
    type: 'robSensors_humidity_getSample',
    message0: '%{BKY_SENSOR_GET} %1 %{BKY_SENSOR_HUMIDITY} %2',
    args0: [
      {
        type: 'field_dropdown',
        name: 'MODE',
        options: [
          ['%{BKY_MODE_HUMIDITY} %', 'HUMIDITY'],
          ['%{BKY_MODE_TEMPERATURE} °C', 'TEMPERATURE'],
        ],
      },
      { type: 'field_component_port', name: 'SENSORPORT', sensorType: 'HUMIDITY' },
    ],
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
    tooltip: '%{BKY_SENSOR_HUMIDITY_GETSAMPLE_TOOLTIP}',
  },
  {
    type: 'robSensors_moisture_getSample',
    message0: '%{BKY_SENSOR_GET} %{BKY_MODE_VALUE} % %{BKY_SENSOR_MOISTURE} %1',
    args0: [{ type: 'field_component_port', name: 'SENSORPORT', sensorType: 'MOISTURE' }],
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
    tooltip: '%{BKY_SENSOR_MOISTURE_GETSAMPLE_TOOLTIP}',
  },
  {
    type: 'robSensors_colourtcs3472_getSample',
    message0: '%{BKY_SENSOR_GET} %1 %{BKY_SENSOR_COLOURTCS3472} %2',
    args0: [
      {
        type: 'field_dropdown',
        name: 'MODE',
        options: [
          ['%{BKY_MODE_COLOUR}', 'COLOUR'],
          ['%{BKY_MODE_LIGHT} %', 'LIGHT'],
          ['%{BKY_MODE_RGB}', 'RGB'],
        ],
      },
      { type: 'field_component_port', name: 'SENSORPORT', sensorType: 'TCS3472' },
    ],
    output: null,
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
    tooltip: '%{BKY_SENSOR_COLOURTCS3472_GETSAMPLE_TOOLTIP}',
  },
  {
    type: 'robSensors_sound_getSample',
    message0: '%{BKY_SENSOR_GET} %{BKY_MODE_SOUND} % %{BKY_SENSOR_SOUND} %1',
    args0: [{ type: 'field_component_port', name: 'SENSORPORT', sensorType: 'SOUND' }],
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
  },
  {
    type: 'robSensors_encoder_getSample',
    message0: '%{BKY_SENSOR_GET} %1 %{BKY_SENSOR_ENCODER} %2',
    args0: [
      {
        type: 'field_dropdown',
        name: 'MODE',
        options: [
          ['%{BKY_MODE_DEGREE}', 'DEGREE'],
          ['%{BKY_MODE_ROTATION}', 'ROTATIONS'],
        ],
      },
      { type: 'field_component_port', name: 'SENSORPORT', sensorType: 'ENCODER' },
    ],
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
  },
  {
    type: 'robSensors_timer_getSample',
    message0: '%{BKY_SENSOR_GET} %{BKY_MODE_VALUE} ms %{BKY_SENSOR_TIMER} %1',
    args0: [
      {
        type: 'field_dropdown',
        name: 'SENSORPORT',
        options: [
          ['1', '1'],
          ['2', '2'],
        ],
      },
    ],
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
  },
  {
    type: 'robSensors_timer_reset',
    message0: '%{BKY_SENSOR_RESET} %{BKY_SENSOR_TIMER} %1 %{BKY_SENSOR_RESET_II}',
    args0: [
      {
        type: 'field_dropdown',
        name: 'SENSORPORT',
        options: [
          ['1', '1'],
          ['2', '2'],
        ],
      },
    ],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
  },
  {
    type: 'robSensors_encoder_reset',
    message0: '%{BKY_SENSOR_RESET} %{BKY_SENSOR_ENCODER} %1 %{BKY_SENSOR_RESET_II}',
    args0: [{ type: 'field_component_port', name: 'SENSORPORT', sensorType: 'ENCODER' }],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
  },
  {
    type: 'robSensors_gyro_reset',
    message0: '%{BKY_SENSOR_RESET} %{BKY_SENSOR_GYRO} %1 %{BKY_SENSOR_RESET_II}',
    args0: [{ type: 'field_component_port', name: 'SENSORPORT', sensorType: 'GYRO' }],
    previousStatement: null,
    nextStatement: null,
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
  },
  // Parts wired to an Arduino board's pins
  {
    type: 'robSensors_drop_getSample',
    message0: '%{BKY_SENSOR_GET} %{BKY_MODE_VALUE} % %{BKY_SENSOR_DROP} %1',
    args0: [{ type: 'field_component_port', name: 'SENSORPORT', sensorType: 'DROP' }],
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
  },
  {
    type: 'robSensors_motion_getSample',
    message0: '%{BKY_SENSOR_GET} %{BKY_MODE_PRESENCE} %{BKY_SENSOR_MOTION} %1',
    args0: [{ type: 'field_component_port', name: 'SENSORPORT', sensorType: 'MOTION' }],
    output: 'Boolean',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
  },
  {
    type: 'robSensors_pulse_getSample',
    message0: '%{BKY_SENSOR_GET} %{BKY_MODE_VALUE} %{BKY_SENSOR_PULSE} %1',
    args0: [{ type: 'field_component_port', name: 'SENSORPORT', sensorType: 'PULSE' }],
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
  },
  {
    type: 'robSensors_potentiometer_getSample',
    message0: '%{BKY_SENSOR_GET} %{BKY_MODE_VALUE} V %{BKY_SENSOR_POTENTIOMETER} %1',
    args0: [{ type: 'field_component_port', name: 'SENSORPORT', sensorType: 'POTENTIOMETER' }],
    output: 'Number',
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
  },
  {
    type: 'robSensors_rfid_getSample',
    message0: '%{BKY_SENSOR_GET} %1 %{BKY_SENSOR_RFID} %2',
    args0: [
      {
        type: 'field_dropdown',
        name: 'MODE',
        options: [
          ['%{BKY_MODE_IDONE}', 'IDONE'],
          ['%{BKY_MODE_PRESENCE}', 'PRESENCE'],
        ],
      },
      { type: 'field_component_port', name: 'SENSORPORT', sensorType: 'RFID' },
    ],
    output: null,
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
  },
  {
    type: 'robSensors_getSample',
    message0: '%{BKY_SENSOR_GET} %1 %2 %3',
    args0: [
      { type: 'field_sensor_type', name: 'SENSORTYPE' },
      { type: 'field_sensor_arg', name: 'SENSORPORT' },
      { type: 'field_sensor_arg', name: 'SLOT' },
    ],
    output: null,
    colour: STANDARD_CATEGORY_COLORS.SENSORS,
    extensions: ['edu_sensor_compare_sync'],
  },
];
