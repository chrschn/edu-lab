/** The generic sensor block, which reads any sensor of the robot's configuration. */
import * as Blockly from 'blockly';
import { inGroupOf } from './blockly_events.js';
import { getFieldString } from './blockly_typing.js';
import { currentRobot } from './robot_features.js';
import type { SensorArg, SensorArgName } from './sensor_choices.js';
import {
  defaultSensorChoice,
  findSensorChoice,
  sensorChoiceLabel,
  sensorChoices,
  sensorComparison,
} from './sensor_choices.js';
import type { ComponentPortOptions } from './sensor_ports.js';
import { FieldComponentPort, NO_PORT, currentConfiguration } from './sensor_ports.js';

const ARG_NAMES: readonly SensorArgName[] = ['SENSORPORT', 'SLOT'];

/** Dropdown of the robot's sensors and their modes. */
class FieldSensorType extends Blockly.FieldDropdown {
  constructor() {
    super(function (this: Blockly.FieldDropdown) {
      return (this as FieldSensorType).choiceOptions();
    });
  }

  static override fromJson(_options: Blockly.FieldDropdownFromJsonConfig) {
    return new FieldSensorType();
  }

  private choiceOptions(): Blockly.MenuOption[] {
    const choices = sensorChoices(currentRobot(), currentConfiguration());
    const options = choices.map((c): Blockly.MenuOption => [sensorChoiceLabel(c), c.id]);
    const value = this.getValue();
    // Keep a sensor that is no longer configured, so a configuration change never alters a program.
    if (value && !choices.some((c) => c.id === value)) {
      const choice = findSensorChoice(value, currentRobot());
      options.push([choice ? sensorChoiceLabel(choice) : value, value]);
    }
    return options.length > 0 ? options : [['', '']];
  }

  override setSourceBlock(block: Blockly.Block): void {
    super.setSourceBlock(block);
    const choice = defaultSensorChoice(sensorChoices(currentRobot(), currentConfiguration()));
    if (!choice) return;
    // Deserialization overrides the default afterwards.
    Blockly.Events.disable();
    try {
      this.setValue(choice.id);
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

  protected override doValueUpdate_(newValue: string): void {
    super.doValueUpdate_(newValue);
    for (const field of sensorArgFields(this.getSourceBlock())) field.updateVisibility();
  }
}

/** Dropdown of the ports or slots of the block's sensor, hidden and not saved if it has none. */
class FieldSensorArg extends FieldComponentPort {
  // Unset while the dropdown's constructor already asks for the options.
  private readonly argName: SensorArgName | undefined;

  constructor(argName: SensorArgName) {
    super({});
    this.argName = argName;
  }

  static override fromJson(options: Blockly.FieldDropdownFromJsonConfig & { name?: string }) {
    return new FieldSensorArg(options.name === 'SLOT' ? 'SLOT' : 'SENSORPORT');
  }

  /** The field of the sensor's own block that this one stands for. */
  private sensorArg(): SensorArg | undefined {
    const block = this.getSourceBlock();
    const sensor = block ? getFieldString(block, 'SENSORTYPE') : '';
    if (!sensor || !this.argName) return undefined;
    const choice = findSensorChoice(sensor, currentRobot());
    if (choice) return choice.args[this.argName];
    // Sensors without a block of their own, e.g. of legacy programs, keep their port.
    const name = this.argName;
    return name === 'SENSORPORT'
      ? { type: 'field_component_port', name, sensorType: sensor.split('_')[0] }
      : undefined;
  }

  protected override portSpec(): ComponentPortOptions | undefined {
    return this.sensorArg();
  }

  override configuredPorts(): string[] {
    return this.sensorArg()?.options?.map(([, value]) => value) ?? super.configuredPorts();
  }

  protected override portLabel(port: string): string {
    const option = this.sensorArg()?.options?.find(([, value]) => value === port);
    return option
      ? Blockly.utils.parsing.replaceMessageReferences(option[0])
      : super.portLabel(port);
  }

  override setVisible(visible: boolean): void {
    // Expanding a block shows all its fields, also those the sensor doesn't have.
    super.setVisible(visible && this.sensorArg() !== undefined);
  }

  /** Shows the field if the sensor has it. */
  updateVisibility(): void {
    this.setVisible(this.getParentInput()?.isVisible() ?? true);
    this.markDirty();
  }

  override isSerializable(): boolean {
    return super.isSerializable() && this.sensorArg() !== undefined;
  }

  /** Selects the first port or slot of the sensor, unless it has the current one. */
  resetIfUnavailable(): void {
    const ports = this.configuredPorts();
    if (!ports.includes(this.getValue() ?? NO_PORT)) this.setValue(ports[0]);
  }
}

function sensorArgFields(block: Blockly.Block | null): FieldSensorArg[] {
  return ARG_NAMES.map((name) => block?.getField(name)).filter((f) => f instanceof FieldSensorArg);
}

/** The blocks with a fixed value, which a comparison replaces with one of the sensor's type. */
const COMPARE_LITERAL_TYPES: ReadonlySet<string> = new Set([
  'math_number',
  'logic_boolean',
  'robColour_picker',
  'text',
]);

/** Adapts port, slot and the surrounding `logic_compare` to a changed sensor. */
function syncSensorCompare(this: Blockly.Block, e: Blockly.Events.Abstract): void {
  if (!(e instanceof Blockly.Events.BlockChange) || this.isInFlyout) return;
  if (e.blockId !== this.id || e.element !== 'field' || e.name !== 'SENSORTYPE') return;
  const { op, value } = sensorComparison(getFieldString(this, 'SENSORTYPE'), currentRobot());
  const compare = this.getParent();
  const isCompared = compare?.type === 'logic_compare' && compare.getInputTargetBlock('A') === this;
  const connectionB = isCompared ? compare.getInput('B')?.connection : null;

  // Undo/redo restores everything except shadows, which are not recorded.
  if (!e.recordUndo) {
    connectionB?.setShadowState(value);
    return;
  }

  // Same group as the trigger, so one undo reverts everything.
  inGroupOf(e, () => {
    for (const field of sensorArgFields(this)) field.resetIfUnavailable();
    if (!compare || !connectionB) return;
    compare.setFieldValue(op, 'OP');
    const target = connectionB.targetBlock();
    if (target && !target.isShadow() && COMPARE_LITERAL_TYPES.has(target.type)) {
      target.dispose(false);
    }
    connectionB.setShadowState(value);
  });
}

/** Registers the fields and the extension of the generic sensor block. */
export function registerGenericSensorBlock(): void {
  const fields = { field_sensor_type: FieldSensorType, field_sensor_arg: FieldSensorArg };
  for (const [name, field] of Object.entries(fields)) {
    if (!Blockly.registry.hasItem(Blockly.registry.Type.FIELD, name)) {
      Blockly.fieldRegistry.register(name, field);
    }
  }
  if (!Blockly.Extensions.isRegistered('edu_sensor_compare_sync')) {
    Blockly.Extensions.register('edu_sensor_compare_sync', function (this: Blockly.Block) {
      this.setOnChange(syncSensorCompare);
    });
  }
}
