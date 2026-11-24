/** Dropdowns of the configured components that a block can use. */
import { getSensorPortNames } from '@edulab/core-ast';
import type { Capability, ComponentType, ConfigurationModel } from '@edulab/protocol';
import { C, isOfType } from '@edulab/protocol';
import * as Blockly from 'blockly';
import { robotConnectors } from './robot_features.js';

let configurationSource: () => ConfigurationModel | undefined = () => undefined;

/** Sets the robot configuration that sensor port dropdowns offer their ports from. */
export function setBlocklyConfigurationSource(source: () => ConfigurationModel | undefined): void {
  configurationSource = source;
}

/** The robot configuration that sensor port dropdowns offer their ports from. */
export function currentConfiguration(): ConfigurationModel | undefined {
  return configurationSource();
}

export const NO_PORT = 'NO_PORT';

/** Options of a component port field: a sensor type, or the component types of an actor. */
export interface ComponentPortOptions {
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
  private readonly spec: ComponentPortOptions | undefined;

  constructor(options: ComponentPortOptions) {
    super(function (this: Blockly.FieldDropdown) {
      return (this as FieldComponentPort).portOptions();
    });
    this.spec = options;
  }

  static override fromJson(options: Blockly.FieldDropdownFromJsonConfig & ComponentPortOptions) {
    return new FieldComponentPort({
      sensorType: options.sensorType,
      componentTypes: options.componentTypes,
      requires: options.requires,
    });
  }

  /** Which components the field offers. */
  protected portSpec(): ComponentPortOptions | undefined {
    return this.spec;
  }

  /** Names of the matching configured components, or `NO_PORT` if there is none. */
  configuredPorts(): string[] {
    const spec = this.portSpec();
    const config = configurationSource();
    if (!spec || !config || !this.getSourceBlock()) return [NO_PORT];
    const { componentTypes, sensorType } = spec;
    const names = componentTypes
      ? Object.values(config.components)
          .filter((c) => isOfType(c, componentTypes))
          .map((c) => c.name)
      : sensorType
        ? getSensorPortNames(config, sensorType)
        : [];
    const ports = this.onRequiredConnectors(config, names);
    return ports.length ? ports : [NO_PORT];
  }

  /** The `names` of components on a connector with the required capability, and any of them. */
  private onRequiredConnectors(config: ConfigurationModel, names: string[]): string[] {
    const requires = this.portSpec()?.requires;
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
    return ports.map((p) => [this.portLabel(p), p]);
  }

  protected portLabel(port: string): string {
    if (port === NO_PORT) return Blockly.Msg['CONFIGURATION_NO_PORT'] || port;
    if (port === C.ANY) return Blockly.Msg['SENSOR_KEY_ANY'] || port;
    return port;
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
