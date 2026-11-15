/** The NEPO block definitions and the toolbox builder. */
import { registerFieldColour } from '@blockly/field-colour';
import { filterToolboxPlacements, getSensorPortNames } from '@edulab/core-ast';
import type { LoadedPxtExtension } from '@edulab/extensions-pxt';
import { isPxtExtensionAvailable } from '@edulab/extensions-pxt';
import { t } from '@edulab/i18n';
import { ALL_ROBOT_PLATFORMS } from '@edulab/platforms';
import type {
  BlockPlacement,
  ComponentType,
  ConfigurationModel,
  RobotPluginManifest,
  StandardCategory,
} from '@edulab/protocol';
import { C, StandardCategorySchema, isOfType } from '@edulab/protocol';
import * as Blockly from 'blockly';
import { STANDARD_CATEGORY_COLORS } from './category_colours.js';
import {
  FUNCTIONS_CATEGORY,
  registerProcedureBlocks,
  setFunctionToolboxBlocks,
} from './procedure_blocks.js';
import { registerVariableBlocks, VARIABLES_CATEGORY } from './variable_blocks.js';
import { registerToolboxCategories, toolboxCategoryId } from './toolbox_category.js';
import { categoryIcon, subcategoryIcon } from './toolbox_icons.js';
import { getBlockDefinition, getFieldString, toolboxCategory } from './blockly_typing.js';

let blocksRegistered = false;

let configurationSource: () => ConfigurationModel | undefined = () => undefined;

/** Sets the robot configuration that sensor port dropdowns offer their ports from. */
export function setBlocklyConfigurationSource(source: () => ConfigurationModel | undefined): void {
  configurationSource = source;
}

const NO_PORT = 'NO_PORT';

/** Options of a component port field: a sensor type, or the component types of an actor. */
interface ComponentPortOptions {
  sensorType?: string;
  componentTypes?: readonly ComponentType[];
}

/** A dropdown argument of the configured components of the types, e.g. the motors. */
function componentPortArg(name: string, componentTypes: readonly ComponentType[]) {
  return { type: 'field_component_port', name, componentTypes };
}

/** Dropdown of the names of the configured components that a block can use. */
class FieldComponentPort extends Blockly.FieldDropdown {
  // Unset while the dropdown's constructor already asks for the options.
  private readonly portSpec: ComponentPortOptions | undefined;

  constructor(options: ComponentPortOptions) {
    super(function (this: Blockly.FieldDropdown) {
      return (this as FieldComponentPort).portOptions();
    });
    this.portSpec = options;
  }

  static override fromJson(options: Blockly.FieldDropdownFromJsonConfig & ComponentPortOptions) {
    return new FieldComponentPort({
      sensorType: options.sensorType,
      componentTypes: options.componentTypes,
    });
  }

  /** Names of the matching configured components, or `NO_PORT` if there is none. */
  configuredPorts(): string[] {
    const block = this.getSourceBlock();
    const config = configurationSource();
    const componentTypes = this.portSpec?.componentTypes;
    if (!block || !config) return [NO_PORT];
    if (componentTypes) {
      const names = Object.values(config.components)
        .filter((c) => isOfType(c, componentTypes))
        .map((c) => c.name);
      return names.length ? names : [NO_PORT];
    }
    // `robSensors_getSample` selects the sensor type with its `SENSORTYPE` field.
    const sensorType =
      this.portSpec?.sensorType ?? getFieldString(block, 'SENSORTYPE').split('_')[0];
    const ports = sensorType ? getSensorPortNames(config, sensorType) : [];
    return ports.length ? ports : [NO_PORT];
  }

  private portOptions(): Blockly.MenuOption[] {
    const ports = this.configuredPorts();
    const value = this.getValue();
    // Keep a port that is no longer configured, so a configuration change never alters a program.
    if (value && !ports.includes(value)) ports.push(value);
    const label = (p: string) =>
      p === NO_PORT
        ? Blockly.Msg['CONFIGURATION_NO_PORT'] || p
        : p === C.ANY
          ? Blockly.Msg['SENSOR_KEY_ANY'] || p
          : p;
    return ports.map((p) => [label(p), p]);
  }

  override setSourceBlock(block: Blockly.Block): void {
    super.setSourceBlock(block);
    // Default to the first configured port; deserialization overrides it afterwards.
    Blockly.Events.disable();
    try {
      this.setValue(this.configuredPorts()[0]);
    } finally {
      Blockly.Events.enable();
    }
  }

  override getOptions(): Blockly.MenuOption[] {
    // Never cached: options depend on the configuration and the current value.
    return super.getOptions(false);
  }

  protected override doClassValidation_(newValue?: string): string | null {
    return newValue || null;
  }
}

/** Comparator and comparison value per `robSensors_getSample` sensor mode. */
const SENSOR_COMPARE_DEFAULTS: Record<
  string,
  { op: string; value: Blockly.serialization.blocks.State }
> = {
  TOUCH_PRESSED: { op: 'EQ', value: { type: 'logic_boolean', fields: { BOOL: 'TRUE' } } },
  ULTRASONIC_DISTANCE: { op: 'LT', value: { type: 'math_number', fields: { NUM: 30 } } },
  COLOR_COLOUR: { op: 'EQ', value: { type: 'robColour_picker', fields: { COLOUR: '#b30006' } } },
  LIGHT_LIGHT: { op: 'LT', value: { type: 'math_number', fields: { NUM: 50 } } },
};

const COMPARE_LITERAL_TYPES = new Set(['math_number', 'logic_boolean', 'robColour_picker', 'text']);

/** Adapts port and surrounding `logic_compare` to a changed sensor mode. */
function syncSensorCompare(this: Blockly.Block, e: Blockly.Events.Abstract): void {
  if (e.type !== Blockly.Events.BLOCK_CHANGE || this.isInFlyout) return;
  const change = e as Blockly.Events.BlockChange;
  if (change.blockId !== this.id || change.element !== 'field' || change.name !== 'SENSORTYPE')
    return;
  const defaults = SENSOR_COMPARE_DEFAULTS[getFieldString(this, 'SENSORTYPE')];
  if (!defaults) return;
  const compare = this.getParent();
  const isCompared = compare?.type === 'logic_compare' && compare.getInputTargetBlock('A') === this;
  const connectionB = isCompared ? compare.getInput('B')?.connection : null;

  // Undo/redo restores everything except shadows, which are not recorded.
  if (!change.recordUndo) {
    connectionB?.setShadowState(defaults.value);
    return;
  }

  const previousGroup = Blockly.Events.getGroup();
  // Same group as the trigger, so one undo reverts everything.
  change.group ||= Blockly.utils.idGenerator.genUid();
  Blockly.Events.setGroup(change.group);
  try {
    const portField = this.getField('SENSORPORT') as FieldComponentPort;
    portField.setValue(portField.configuredPorts()[0]);
    if (!compare || !connectionB) return;
    compare.setFieldValue(defaults.op, 'OP');
    const target = connectionB.targetBlock();
    if (target && !target.isShadow() && COMPARE_LITERAL_TYPES.has(target.type)) {
      target.dispose(false);
    }
    connectionB.setShadowState(defaults.value);
  } finally {
    Blockly.Events.setGroup(previousGroup);
  }
}

/** Gives Blockly's built-in blocks the colour of their standard category in the manifests. */
function recolourBuiltinBlocks(builtinDefs: ReadonlyMap<string, unknown>): void {
  const categories = new Map<string, StandardCategory>();
  for (const manifest of ALL_ROBOT_PLATFORMS) {
    for (const { blockType, category } of manifest.programmingBlocks) {
      const standard = StandardCategorySchema.safeParse(category);
      if (!standard.success || Blockly.Blocks[blockType] !== builtinDefs.get(blockType)) continue;
      const previous = categories.get(blockType);
      if (previous && previous !== standard.data) {
        console.warn(
          `Block '${blockType}' is placed in both ${previous} and ${standard.data}; using ${previous}.`,
        );
        continue;
      }
      categories.set(blockType, standard.data);
    }
  }
  for (const [type, category] of categories) {
    const def = getBlockDefinition(type);
    if (!def) continue;
    const init = def.init;
    def.init = function (this: Blockly.Block) {
      init?.call(this);
      this.setColour(STANDARD_CATEGORY_COLORS[category]);
    };
  }
}

/** Registers all NEPO blocks. */
export function registerNepoBlocks(): void {
  if (blocksRegistered) return;
  blocksRegistered = true;
  registerFieldColour();
  if (!Blockly.registry.hasItem(Blockly.registry.Type.FIELD, 'field_component_port')) {
    Blockly.fieldRegistry.register('field_component_port', FieldComponentPort);
  }
  const builtinDefs = new Map(Object.entries(Blockly.Blocks));
  registerVariableBlocks();
  registerProcedureBlocks();
  registerToolboxCategories();

  // The toolbox order comes from `categoryOrder` and the manifests' placements, not from here.
  const defs: Array<{
    type: string;
    message0: string;
    args0?: unknown[];
    previousStatement?: null;
    nextStatement?: null;
    output?: string | null;
    colour: string;
    tooltip?: string;
    extensions?: string[];
  }> = [
    // ACTION > DRIVE blocks
    {
      type: 'robActions_motorDiff_on_for',
      message0: '%{BKY_MOTOR_DRIVE} %1 %{BKY_MOTOR_SPEED} %2 %{BKY_MOTOR_DISTANCE} %3',
      args0: [
        {
          type: 'field_dropdown',
          name: 'DIRECTION',
          options: [
            ['%{BKY_MOTOR_FOREWARD}', 'FOREWARD'],
            ['%{BKY_MOTOR_BACKWARD}', 'BACKWARD'],
          ],
        },
        { type: 'input_value', name: 'POWER', check: 'Number' },
        { type: 'input_value', name: 'DISTANCE', check: 'Number' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
    {
      type: 'robActions_motorDiff_on',
      message0: '%{BKY_MOTOR_DRIVE} %1 %{BKY_MOTOR_SPEED} %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'DIRECTION',
          options: [
            ['%{BKY_MOTOR_FOREWARD}', 'FOREWARD'],
            ['%{BKY_MOTOR_BACKWARD}', 'BACKWARD'],
          ],
        },
        { type: 'input_value', name: 'POWER', check: 'Number' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
    {
      type: 'robActions_motorDiff_stop',
      message0: '%{BKY_MOTOR_STOP}',
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
    {
      type: 'robActions_motorDiff_turn_for',
      message0: '%{BKY_MOTOR_TURN} %1 %{BKY_MOTOR_SPEED} %2 %{BKY_MOTOR_DEGREE} %3',
      args0: [
        {
          type: 'field_dropdown',
          name: 'DIRECTION',
          options: [
            ['%{BKY_MOTOR_RIGHT}', 'RIGHT'],
            ['%{BKY_MOTOR_LEFT}', 'LEFT'],
          ],
        },
        { type: 'input_value', name: 'POWER', check: 'Number' },
        { type: 'input_value', name: 'DEGREE', check: 'Number' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
    {
      type: 'robActions_motorDiff_turn',
      message0: '%{BKY_MOTOR_TURN} %1 %{BKY_MOTOR_SPEED} %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'DIRECTION',
          options: [
            ['%{BKY_MOTOR_RIGHT}', 'RIGHT'],
            ['%{BKY_MOTOR_LEFT}', 'LEFT'],
          ],
        },
        { type: 'input_value', name: 'POWER', check: 'Number' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
    {
      type: 'robActions_motorDiff_curve_for',
      message0:
        '%{BKY_MOTOR_STEER} %1 %{BKY_MOTOR_SPEED} %{BKY_MOTOR_LEFT} %2 %{BKY_MOTOR_SPEED} %{BKY_MOTOR_RIGHT} %3 %{BKY_MOTOR_DISTANCE} %4',
      args0: [
        {
          type: 'field_dropdown',
          name: 'DIRECTION',
          options: [
            ['%{BKY_MOTOR_FOREWARD}', 'FOREWARD'],
            ['%{BKY_MOTOR_BACKWARD}', 'BACKWARD'],
          ],
        },
        { type: 'input_value', name: 'POWER_LEFT', check: 'Number' },
        { type: 'input_value', name: 'POWER_RIGHT', check: 'Number' },
        { type: 'input_value', name: 'DISTANCE', check: 'Number' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
    {
      type: 'robActions_motorDiff_curve',
      message0:
        '%{BKY_MOTOR_STEER} %1 %{BKY_MOTOR_SPEED} %{BKY_MOTOR_LEFT} %2 %{BKY_MOTOR_SPEED} %{BKY_MOTOR_RIGHT} %3',
      args0: [
        {
          type: 'field_dropdown',
          name: 'DIRECTION',
          options: [
            ['%{BKY_MOTOR_FOREWARD}', 'FOREWARD'],
            ['%{BKY_MOTOR_BACKWARD}', 'BACKWARD'],
          ],
        },
        { type: 'input_value', name: 'POWER_LEFT', check: 'Number' },
        { type: 'input_value', name: 'POWER_RIGHT', check: 'Number' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
    // ACTION > MOVE blocks
    {
      type: 'robActions_motor_on',
      message0: '%{BKY_ACTION_MOTOR} %1 %{BKY_ON} %{BKY_MOTOR_SPEED} %2',
      args0: [
        componentPortArg('MOTORPORT', ['MOTOR', 'ENCODER', 'SERVO']),
        { type: 'input_value', name: 'POWER', check: 'Number' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
    {
      type: 'robActions_motor_on_for',
      message0: '%{BKY_ACTION_MOTOR} %1 %{BKY_ON} %{BKY_MOTOR_SPEED} %2 %{BKY_FOR} %3 %4',
      args0: [
        componentPortArg('MOTORPORT', ['MOTOR', 'ENCODER', 'SERVO']),
        { type: 'input_value', name: 'POWER', check: 'Number' },
        {
          type: 'field_dropdown',
          name: 'MOTORROTATION',
          options: [
            ['%{BKY_MOTOR_ROTATION}', 'ROTATIONS'],
            ['%{BKY_MOTOR_DEGREE}', 'DEGREE'],
          ],
        },
        { type: 'input_value', name: 'VALUE', check: 'Number' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
    {
      type: 'robActions_motor_stop',
      message0: '%{BKY_MOTOR_STOP} %{BKY_ACTION_MOTOR} %1',
      args0: [componentPortArg('MOTORPORT', ['MOTOR', 'ENCODER'])],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
    {
      type: 'robActions_servo_on_for_ardu',
      message0: '%{BKY_SET} %{BKY_ACTION_SERVO} %1 %{BKY_TO} ° %2',
      args0: [
        componentPortArg('MOTORPORT', ['SERVO']),
        { type: 'input_value', name: 'POWER', check: 'Number' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
    // ACTION > DISPLAY blocks
    {
      type: 'robActions_display_text',
      message0: '%{BKY_DISPLAY_SHOW} %1 %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'TYPE',
          options: [
            ['%{BKY_DISPLAY_TEXT}', 'TEXT'],
            ['%{BKY_DISPLAY_CHARACTER}', 'CHARACTER'],
          ],
        },
        { type: 'input_value', name: 'OUT' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
    {
      type: 'robActions_display_picture_new',
      message0: '%{BKY_DISPLAY_SHOW} %{BKY_DISPLAY_IMAGE} %1',
      args0: [{ type: 'input_value', name: 'VALUE' }],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
    {
      type: 'robActions_display_clear',
      message0: '%{BKY_DISPLAY_CLEAR}',
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
    {
      type: 'robActions_serial_print',
      message0: '%{BKY_ACTION_SERIAL_PRINT} %1',
      args0: [{ type: 'input_value', name: 'OUT' }],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
    // ACTION > LIGHTS blocks
    {
      type: 'robActions_led_on',
      message0: '%{BKY_LED_ON} %1 %{BKY_BRICKLIGHT_COLOR} %2',
      args0: [
        { type: 'field_component_port', name: 'ACTORPORT', sensorType: 'LED' },
        { type: 'input_value', name: 'COLOR' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
    {
      type: 'robActions_led_off',
      message0: '%{BKY_LED_OFF} %1',
      args0: [{ type: 'field_component_port', name: 'ACTORPORT', sensorType: 'LED' }],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
    {
      type: 'robActions_brickLight_on',
      message0: '%{BKY_TURN_BRICKLIGHT} %{BKY_BRICKLIGHT_COLOR} %1 %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'COLOUR',
          options: [
            ['%{BKY_BRICKLIGHT_GREEN}', 'GREEN'],
            ['%{BKY_BRICKLIGHT_ORANGE}', 'ORANGE'],
            ['%{BKY_BRICKLIGHT_RED}', 'RED'],
          ],
        },
        {
          type: 'field_dropdown',
          name: 'MODE',
          options: [
            ['%{BKY_BRICKLIGHT_ON}', 'ON'],
            ['%{BKY_BRICKLIGHT_FLASH}', 'FLASH'],
            ['%{BKY_BRICKLIGHT_DOUBLE_FLASH}', 'DOUBLE_FLASH'],
          ],
        },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
      tooltip: '%{BKY_BRICKLIGHT_ON_TOOLTIP}',
    },
    {
      type: 'robActions_brickLight_off',
      message0: '%{BKY_TURN_BRICKLIGHT} %1',
      args0: [
        {
          type: 'field_dropdown',
          name: 'MODE',
          options: [
            ['%{BKY_OFF}', 'OFF'],
            ['%{BKY_RESET}', 'RESET'],
          ],
        },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
      tooltip: '%{BKY_BRICKLIGHT_OFF_TOOLTIP}',
    },
    // ACTION > SOUND blocks
    {
      type: 'robActions_play_tone',
      message0: '%{BKY_PLAY} %{BKY_PLAY_FREQUENZ} %1 %{BKY_PLAY_DURATION} %2',
      args0: [
        { type: 'input_value', name: 'FREQUENCE', check: 'Number' },
        { type: 'input_value', name: 'DURATION', check: 'Number' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
    {
      type: 'robActions_play_note',
      message0: '%{BKY_PLAY} %1 %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'DURATION',
          options: [
            ['%{BKY_PLAY_WHOLE} (1000 ms)', '1000'],
            ['%{BKY_PLAY_HALF} (500 ms)', '500'],
            ['%{BKY_PLAY_QUARTER} (250 ms)', '250'],
          ],
        },
        {
          type: 'field_dropdown',
          name: 'FREQUENCE',
          options: [
            ['C4 (261Hz)', '261.626'],
            ['D4 (293Hz)', '293.665'],
            ['E4 (329Hz)', '329.628'],
            ['G4 (392Hz)', '391.995'],
            ['A4 (440Hz)', '440'],
          ],
        },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
    // ACTION > PIN blocks
    {
      type: 'robActions_write_pin',
      message0: '%{BKY_PIN_WRITE} %1 %{BKY_SENSOR_PIN} %2 %3',
      args0: [
        {
          type: 'field_dropdown',
          name: 'VALUETYPE',
          options: [
            ['%{BKY_MODE_DIGITAL}', 'DIGITAL'],
            ['%{BKY_MODE_ANALOG}', 'ANALOG'],
          ],
        },
        componentPortArg('PIN', ['DIGITALIN', 'ANALOGIN']),
        { type: 'input_value', name: 'VALUE', check: 'Number' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.ACTION,
    },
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
      message0: '%{BKY_SENSOR_IS} %{BKY_SENSOR_TOUCH} %1 %{BKY_SENSOR_IS_PRESSED}',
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
      message0: '%{BKY_SENSOR_IS} %{BKY_SENSOR_KEY} %1 %{BKY_SENSOR_IS_PRESSED}',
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
      type: 'robSensors_temperature_getSample',
      message0: '%{BKY_SENSOR_GET} %{BKY_MODE_TEMPERATURE} °C %{BKY_SENSOR_TEMPERATURE} %1',
      args0: [{ type: 'field_component_port', name: 'SENSORPORT', sensorType: 'TEMPERATURE' }],
      output: 'Number',
      colour: STANDARD_CATEGORY_COLORS.SENSORS,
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
      type: 'robSensors_getSample',
      message0: '%{BKY_SENSOR_GET} %1 %2',
      args0: [
        {
          type: 'field_dropdown',
          name: 'SENSORTYPE',
          options: [
            ['%{BKY_SENSOR_TOUCH} %{BKY_MODE_PRESSED}', 'TOUCH_PRESSED'],
            ['%{BKY_SENSOR_ULTRASONIC} %{BKY_MODE_DISTANCE}', 'ULTRASONIC_DISTANCE'],
            ['%{BKY_SENSOR_COLOUR} %{BKY_MODE_COLOUR}', 'COLOR_COLOUR'],
            ['%{BKY_SENSOR_LIGHT} %{BKY_MODE_LIGHT}', 'LIGHT_LIGHT'],
          ],
        },
        { type: 'field_component_port', name: 'SENSORPORT' },
      ],
      output: null,
      colour: STANDARD_CATEGORY_COLORS.SENSORS,
      extensions: ['edu_sensor_compare_sync'],
    },
    // CONTROL > DECISIONS blocks
    {
      type: 'robControls_if',
      message0: '%{BKY_CONTROLS_IF_MSG_IF} %1 %{BKY_CONTROLS_IF_MSG_THEN} %2',
      args0: [
        { type: 'input_value', name: 'IF0', check: 'Boolean' },
        { type: 'input_statement', name: 'DO0' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.CONTROL,
    },
    {
      type: 'robControls_ifElse',
      message0:
        '%{BKY_CONTROLS_IF_MSG_IF} %1 %{BKY_CONTROLS_IF_MSG_THEN} %2 %{BKY_CONTROLS_IF_MSG_ELSE} %3',
      args0: [
        { type: 'input_value', name: 'IF0', check: 'Boolean' },
        { type: 'input_statement', name: 'DO0' },
        { type: 'input_statement', name: 'ELSE' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.CONTROL,
    },
    // CONTROL > LOOPS blocks
    {
      type: 'robControls_loopForever',
      message0: '%{BKY_LOOP_FOREVER} %1 %2',
      args0: [{ type: 'input_dummy' }, { type: 'input_statement', name: 'DO' }],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.CONTROL,
    },
    {
      type: 'robControls_for',
      message0: '%{BKY_CONTROLS_FOR_TITLE} %{BKY_CONTROLS_REPEAT_INPUT_DO} %5',
      args0: [
        { type: 'field_input', name: 'VAR', text: 'i' },
        { type: 'input_value', name: 'FROM', check: 'Number' },
        { type: 'input_value', name: 'TO', check: 'Number' },
        { type: 'input_value', name: 'BY', check: 'Number' },
        { type: 'input_statement', name: 'DO' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.CONTROL,
    },
    {
      type: 'robControls_forEach',
      message0: '%{BKY_CONTROLS_FOREACH_TYPED_TITLE} %{BKY_CONTROLS_REPEAT_INPUT_DO} %4',
      args0: [
        {
          type: 'field_dropdown',
          name: 'TYPE',
          options: [
            ['%{BKY_VARIABLES_TYPE_NUMBER}', 'NUMBER'],
            ['%{BKY_VARIABLES_TYPE_STRING}', 'STRING'],
            ['%{BKY_VARIABLES_TYPE_BOOLEAN}', 'BOOLEAN'],
          ],
        },
        { type: 'field_input', name: 'VAR', text: 'item' },
        { type: 'input_value', name: 'LIST' },
        { type: 'input_statement', name: 'DO' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.CONTROL,
    },
    // CONTROL > WAIT blocks
    {
      type: 'robControls_wait_time',
      message0: '%{BKY_WAIT} %1',
      args0: [{ type: 'input_value', name: 'WAIT', check: 'Number' }],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.CONTROL,
    },
    {
      type: 'robControls_wait',
      message0: '%{BKY_WAIT_UNTIL} %1 %{BKY_CONTROLS_REPEAT_INPUT_DO} %2',
      args0: [
        { type: 'input_value', name: 'WAIT0', check: 'Boolean' },
        { type: 'input_statement', name: 'DO0' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.CONTROL,
    },
    {
      type: 'robControls_wait_for',
      message0: '%{BKY_WAIT_UNTIL} %1',
      args0: [{ type: 'input_value', name: 'WAIT0', check: 'Boolean' }],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.CONTROL,
    },
    // TEXT blocks
    {
      type: 'robText_join',
      message0: '%{BKY_TEXT_JOIN_TITLE_CREATEWITH} %1 %2',
      args0: [
        { type: 'input_value', name: 'ADD0' },
        { type: 'input_value', name: 'ADD1' },
      ],
      output: 'String',
      colour: STANDARD_CATEGORY_COLORS.TEXT,
    },
    {
      type: 'robText_append',
      message0: '%{BKY_TEXT_APPEND_TITLE}',
      args0: [
        { type: 'field_input', name: 'VAR', text: 'item' },
        { type: 'input_value', name: 'TEXT' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.TEXT,
    },
    // LISTS blocks
    {
      type: 'robLists_create_with',
      message0: '%{BKY_LISTS_CREATE_TITLE} %1 %2 %3',
      args0: [
        {
          type: 'field_dropdown',
          name: 'LIST_TYPE',
          options: [
            ['%{BKY_VARIABLES_TYPE_NUMBER}', 'NUMBER'],
            ['%{BKY_VARIABLES_TYPE_STRING}', 'STRING'],
            ['%{BKY_VARIABLES_TYPE_BOOLEAN}', 'BOOLEAN'],
          ],
        },
        { type: 'input_value', name: 'ADD0' },
        { type: 'input_value', name: 'ADD1' },
      ],
      output: 'Array',
      colour: STANDARD_CATEGORY_COLORS.LISTS,
    },
    {
      type: 'robLists_repeat',
      message0: '%{BKY_LISTS_REPEAT_TITLE}',
      args0: [
        { type: 'input_value', name: 'ITEM' },
        { type: 'input_value', name: 'NUM', check: 'Number' },
      ],
      output: 'Array',
      colour: STANDARD_CATEGORY_COLORS.LISTS,
    },
    {
      type: 'robLists_length',
      message0: '%{BKY_LISTS_LENGTH_TITLE}',
      args0: [{ type: 'input_value', name: 'VALUE', check: 'Array' }],
      output: 'Number',
      colour: STANDARD_CATEGORY_COLORS.LISTS,
    },
    {
      type: 'robLists_isEmpty',
      message0: '%{BKY_LISTS_ISEMPTY_TITLE}',
      args0: [{ type: 'input_value', name: 'VALUE', check: 'Array' }],
      output: 'Boolean',
      colour: STANDARD_CATEGORY_COLORS.LISTS,
    },
    {
      type: 'robLists_indexOf',
      message0: '%{BKY_LISTS_INDEX_OF_INPUT_IN_LIST} %1 %2 %3',
      args0: [
        { type: 'input_value', name: 'VALUE', check: 'Array' },
        {
          type: 'field_dropdown',
          name: 'END',
          options: [
            ['%{BKY_LISTS_INDEX_OF_FIRST}', 'FIRST'],
            ['%{BKY_LISTS_INDEX_OF_LAST}', 'LAST'],
          ],
        },
        { type: 'input_value', name: 'FIND' },
      ],
      output: 'Number',
      colour: STANDARD_CATEGORY_COLORS.LISTS,
    },
    {
      type: 'robLists_getIndex',
      message0: '%{BKY_LISTS_GET_INDEX_INPUT_IN_LIST} %1 %2 %3 %4',
      args0: [
        { type: 'input_value', name: 'VALUE', check: 'Array' },
        {
          type: 'field_dropdown',
          name: 'MODE',
          options: [
            ['%{BKY_LISTS_GET_INDEX_GET}', 'GET'],
            ['%{BKY_LISTS_GET_INDEX_GET_REMOVE}', 'GET_REMOVE'],
          ],
        },
        {
          type: 'field_dropdown',
          name: 'WHERE',
          options: [
            ['%{BKY_LISTS_GET_INDEX_FROM_START}', 'FROM_START'],
            ['%{BKY_LISTS_GET_INDEX_FIRST}', 'FIRST'],
            ['%{BKY_LISTS_GET_INDEX_LAST}', 'LAST'],
          ],
        },
        { type: 'input_value', name: 'AT', check: 'Number' },
      ],
      output: null,
      colour: STANDARD_CATEGORY_COLORS.LISTS,
    },
    {
      type: 'robLists_setIndex',
      message0:
        '%{BKY_LISTS_SET_INDEX_INPUT_IN_LIST} %1 %2 %3 %4 %{BKY_LISTS_SET_INDEX_INPUT_TO} %5',
      args0: [
        { type: 'input_value', name: 'LIST', check: 'Array' },
        {
          type: 'field_dropdown',
          name: 'MODE',
          options: [
            ['%{BKY_LISTS_SET_INDEX_SET}', 'SET'],
            ['%{BKY_LISTS_SET_INDEX_INSERT}', 'INSERT'],
          ],
        },
        {
          type: 'field_dropdown',
          name: 'WHERE',
          options: [
            ['%{BKY_LISTS_GET_INDEX_FROM_START}', 'FROM_START'],
            ['%{BKY_LISTS_GET_INDEX_FIRST}', 'FIRST'],
            ['%{BKY_LISTS_GET_INDEX_LAST}', 'LAST'],
          ],
        },
        { type: 'input_value', name: 'AT', check: 'Number' },
        { type: 'input_value', name: 'TO' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.LISTS,
    },
    // COLOUR blocks
    {
      type: 'robColour_picker',
      message0: '%1',
      args0: [{ type: 'field_colour', name: 'COLOUR', colour: '#ff0000' }],
      output: 'Colour',
      colour: STANDARD_CATEGORY_COLORS.COLOUR,
    },
    {
      type: 'robColour_rgb',
      message0:
        '%{BKY_COLOUR_RGB_TITLE} %{BKY_COLOUR_RGB_RED} %1 %{BKY_COLOUR_RGB_GREEN} %2 %{BKY_COLOUR_RGB_BLUE} %3',
      args0: [
        { type: 'input_value', name: 'RED', check: 'Number' },
        { type: 'input_value', name: 'GREEN', check: 'Number' },
        { type: 'input_value', name: 'BLUE', check: 'Number' },
      ],
      output: 'Colour',
      colour: STANDARD_CATEGORY_COLORS.COLOUR,
    },
    // Neural Network (xNN) blocks
    {
      type: 'robActions_nnstep',
      message0: '%{BKY_NN_STEP}',
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.NN,
    },
    {
      type: 'robActions_set_inputneuron_val',
      message0: '%{BKY_NN_SET_INPUT_NEURON_VALUE} %1 %2',
      args0: [
        { type: 'field_input', name: 'NAME', text: 'i1' },
        { type: 'input_value', name: 'VALUE', check: 'Number' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.NN,
    },
    {
      type: 'robSensors_get_outputneuron_val',
      message0: '%{BKY_NN_GET_OUTPUT_NEURON_VALUE} %1',
      args0: [{ type: 'field_input', name: 'NAME', text: 'o1' }],
      output: 'Number',
      colour: STANDARD_CATEGORY_COLORS.NN,
    },
    {
      type: 'robActions_set_weight',
      message0: '%{BKY_NN_SET_WEIGHT} %1 %{BKY_NN_TARGET} %2 %3',
      args0: [
        { type: 'field_input', name: 'FROM', text: 'i1' },
        { type: 'field_input', name: 'TO', text: 'o1' },
        { type: 'input_value', name: 'VALUE', check: 'Number' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.NN,
    },
    {
      type: 'robActions_set_bias',
      message0: '%{BKY_NN_SET_BIAS} %1 %2',
      args0: [
        { type: 'field_input', name: 'NAME', text: 'o1' },
        { type: 'input_value', name: 'VALUE', check: 'Number' },
      ],
      previousStatement: null,
      nextStatement: null,
      colour: STANDARD_CATEGORY_COLORS.NN,
    },
    {
      type: 'robSensors_get_weight',
      message0: '%{BKY_NN_GET_WEIGHT} %1 %{BKY_NN_TARGET} %2',
      args0: [
        { type: 'field_input', name: 'FROM', text: 'i1' },
        { type: 'field_input', name: 'TO', text: 'o1' },
      ],
      output: 'Number',
      colour: STANDARD_CATEGORY_COLORS.NN,
    },
    {
      type: 'robSensors_get_bias',
      message0: '%{BKY_NN_GET_BIAS} %1',
      args0: [{ type: 'field_input', name: 'NAME', text: 'o1' }],
      output: 'Number',
      colour: STANDARD_CATEGORY_COLORS.NN,
    },
  ];

  if (!Blockly.Extensions.isRegistered('edu_sensor_compare_sync')) {
    Blockly.Extensions.register('edu_sensor_compare_sync', function (this: Blockly.Block) {
      this.setOnChange(syncSensorCompare);
    });
  }

  for (const def of defs) {
    if (!Blockly.Blocks[def.type]) {
      Blockly.common.defineBlocksWithJsonArray([def]);
    }
  }
  recolourBuiltinBlocks(builtinDefs);
}

/** Registers the blocks of a loaded MakeCode extension. */
export function registerMakeCodeExtensionBlocksInBlockly(ext: LoadedPxtExtension): void {
  for (const b of ext.blocks) {
    if (Blockly.Blocks[b.blockType]) continue;

    // Convert MakeCode `%param` placeholders into Blockly `%1`, `%2` args0
    const args0: unknown[] = [];
    let idx = 1;
    const message0 = b.blockFormat.replace(/%([A-Za-z0-9_]+)/g, (_, pName: string) => {
      const param = b.parameters.find((p) => p.name === pName);
      const token = `%${idx++}`;
      if (param?.paramType === 'enum' && param.enumName && b.enumOptions[param.enumName]) {
        args0.push({
          type: 'field_dropdown',
          name: pName,
          options: b.enumOptions[param.enumName],
        });
      } else {
        args0.push({
          type: 'field_input',
          name: pName,
          text: String(param?.defaultValue ?? '0'),
        });
      }
      return token;
    });

    Blockly.common.defineBlocksWithJsonArray([
      {
        type: b.blockType,
        message0,
        args0,
        ...(b.isReporter
          ? { output: b.returnType === 'BOOLEAN' ? 'Boolean' : 'Number' }
          : { previousStatement: null, nextStatement: null }),
        colour: b.colour,
      },
    ]);
  }
}

/** `value` with every string that is a whole message reference (`%{BKY_KEY}`) translated. */
function translateMessageReferences(value: unknown, locale: string): unknown {
  if (typeof value === 'string') {
    const key = /^%\{BKY_(\w+)\}$/.exec(value)?.[1];
    return key ? t(key, undefined, locale) : value;
  }
  if (Array.isArray(value)) return value.map((v) => translateMessageReferences(v, locale));
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, translateMessageReferences(v, locale)]),
    );
  }
  return value;
}

/** Toolbox entry for a placement, including its defaults in the UI language. */
function toolboxBlock(p: BlockPlacement, locale: string): Blockly.utils.toolbox.BlockInfo {
  return {
    kind: 'block',
    type: p.blockType,
    ...(p.defaultFields && {
      fields: translateMessageReferences(p.defaultFields, locale) as Record<string, unknown>,
    }),
    ...(p.defaultInputs && {
      inputs: translateMessageReferences(
        p.defaultInputs,
        locale,
      ) as Blockly.utils.toolbox.BlockInfo['inputs'],
    }),
  };
}

/** The toolbox for the robot, its configuration, the tier, and the active extensions. */
export function buildDynamicBlocklyToolbox(
  manifest: RobotPluginManifest,
  config: ConfigurationModel,
  tier: 'beginner' | 'expert',
  activeExtensions: string[],
  loadedPxtExtensions: LoadedPxtExtension[],
  locale: string,
): Blockly.utils.toolbox.ToolboxInfo {
  const pxtExtensions = loadedPxtExtensions.filter((ext) => isPxtExtensionAvailable(ext, manifest));
  const filteredPlacements: BlockPlacement[] = [
    ...filterToolboxPlacements(manifest, config, tier, activeExtensions),
    ...pxtExtensions.flatMap((ext) => ext.blocks.map((b) => b.placement)),
  ];

  const categoryOrder: string[] = [
    'ACTION',
    'SENSORS',
    'CONTROL',
    'LOGIC',
    'MATH',
    'TEXT',
    'LISTS',
    'COLOUR',
    'VARIABLES',
    'FUNCTIONS',
    'MESSAGES',
    'NETWORK',
    'PIN',
    'NN',
    ...manifest.customCategories.map((c) => c.id),
    ...pxtExtensions.flatMap((e) => e.customCategories.map((c) => c.id)),
  ];

  const customColorMap = new Map<string, { colour: string; nameKey: string }>();
  for (const c of manifest.customCategories) {
    customColorMap.set(c.id, { colour: c.colour, nameKey: c.nameI18nKey });
  }
  for (const ext of pxtExtensions) {
    for (const c of ext.customCategories) {
      customColorMap.set(c.id, { colour: c.colour, nameKey: c.nameI18nKey });
    }
  }

  const contents: Blockly.utils.toolbox.ToolboxItemInfo[] = [];

  for (const catId of Array.from(new Set(categoryOrder))) {
    const inCat = filteredPlacements.filter((p) => p.category === catId);
    if (inCat.length === 0) continue;

    const colour =
      STANDARD_CATEGORY_COLORS[catId as StandardCategory] ??
      customColorMap.get(catId)?.colour ??
      '#33B8CA';
    const nameKey = customColorMap.get(catId)?.nameKey ?? `TOOLBOX_${catId}`;
    const name = t(nameKey, undefined, locale);
    const eduIcon = categoryIcon(catId);
    const toolboxitemid = toolboxCategoryId(catId);

    if (catId === 'VARIABLES') {
      // Its blocks depend on the declared variables, so they are generated when it is opened.
      contents.push(
        toolboxCategory({ name, colour, eduIcon, toolboxitemid, custom: VARIABLES_CATEGORY }),
      );
    } else if (catId === 'FUNCTIONS') {
      // Generated when opened as well, with a call per defined function below these blocks.
      setFunctionToolboxBlocks(inCat.map((b) => toolboxBlock(b, locale)));
      contents.push(
        toolboxCategory({ name, colour, eduIcon, toolboxitemid, custom: FUNCTIONS_CATEGORY }),
      );
    } else if (tier === 'expert' && inCat.some((p) => Boolean(p.subcategory))) {
      // The expert tier groups blocks by their `subcategory`.
      const bySub = new Map<string, BlockPlacement[]>();
      const topLevel: BlockPlacement[] = [];

      for (const p of inCat) {
        if (p.subcategory) {
          const list = bySub.get(p.subcategory) ?? [];
          list.push(p);
          bySub.set(p.subcategory, list);
        } else {
          topLevel.push(p);
        }
      }

      const subContents: Blockly.utils.toolbox.ToolboxItemInfo[] = [];
      for (const [subName, subBlocks] of bySub.entries()) {
        subContents.push(
          toolboxCategory({
            name: t(`SUBCATEGORY_${subName.toUpperCase()}`, undefined, locale),
            colour,
            eduIcon: subcategoryIcon(subName, catId),
            toolboxitemid: toolboxCategoryId(catId, subName),
            contents: subBlocks.map((b) => toolboxBlock(b, locale)),
          }),
        );
      }
      for (const b of topLevel) {
        subContents.push(toolboxBlock(b, locale));
      }

      contents.push(
        toolboxCategory({ name, colour, eduIcon, toolboxitemid, contents: subContents }),
      );
    } else {
      contents.push(
        toolboxCategory({
          name,
          colour,
          eduIcon,
          toolboxitemid,
          contents: inCat.map((b) => toolboxBlock(b, locale)),
        }),
      );
    }
  }

  return {
    kind: 'categoryToolbox',
    contents,
  };
}
