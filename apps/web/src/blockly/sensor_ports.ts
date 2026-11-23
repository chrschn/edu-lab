/** Component port dropdowns, and sensor blocks that follow their sensor mode. */
import { getSensorPortNames } from '@edulab/core-ast';
import type { Capability, ComponentType, ConfigurationModel } from '@edulab/protocol';
import { C, isOfType } from '@edulab/protocol';
import * as Blockly from 'blockly';
import { getFieldString } from './blockly_typing.js';
import { robotConnectors } from './robot_features.js';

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
  /** Offers only the components on a connector with this capability, e.g. the board's buttons. */
  requires?: Capability;
}

/** A dropdown argument of the configured components of the types, e.g. the motors. */
export function componentPortArg(name: string, componentTypes: readonly ComponentType[]) {
  return { type: 'field_component_port', name, componentTypes };
}

/** Dropdown of the names of the configured components that a block can use. */
export class FieldComponentPort extends Blockly.FieldDropdown {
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
      requires: options.requires,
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
      const ports = this.onRequiredConnectors(config, names);
      return ports.length ? ports : [NO_PORT];
    }
    // `robSensors_getSample` selects the sensor type with its `SENSORTYPE` field.
    const sensorType =
      this.portSpec?.sensorType ?? getFieldString(block, 'SENSORTYPE').split('_')[0];
    const ports = this.onRequiredConnectors(
      config,
      sensorType ? getSensorPortNames(config, sensorType) : [],
    );
    return ports.length ? ports : [NO_PORT];
  }

  /** The `names` of components on a connector with the required capability, and any of them. */
  private onRequiredConnectors(config: ConfigurationModel, names: string[]): string[] {
    const requires = this.portSpec?.requires;
    const connectors = robotConnectors();
    if (!requires || connectors.length === 0) return names;
    const provides = (name: string) => {
      const port = Object.values(config.components).find((c) => c.name === name)?.connections.PORT;
      return connectors.some((c) => c.id === port && c.provides.includes(requires));
    };
    const kept = names.filter(provides);
    // "Any" stands for the kept components only if there are several.
    return names.includes(C.ANY) && kept.length > 1 ? [...kept, C.ANY] : kept;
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
export function syncSensorCompare(this: Blockly.Block, e: Blockly.Events.Abstract): void {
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
