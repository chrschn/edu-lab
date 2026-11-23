import type {
  Capability,
  ComponentPropertyDef,
  ComponentType,
  ComponentTypeDef,
  Connector,
  StandardCategory,
} from '@edulab/protocol';

/** Connectors of one kind with the same capabilities, e.g. the sensor ports 1 to 4. */
export function connectors(
  ids: readonly string[],
  label: (id: string) => string,
  kind: Connector['kind'],
  provides: Capability[],
  legacyId?: (id: string) => string,
): Connector[] {
  return ids.map((id) => ({
    id,
    label: label(id),
    kind,
    provides,
    legacyIds: legacyId && [legacyId(id)],
  }));
}

interface SingleConnectorOptions {
  default?: string;
  legacyBlockTypes?: string[];
  legacyKeys?: string[];
  properties?: ComponentPropertyDef[];
}

/** A component type that takes one connector, stored as `PORT`. */
export function singleConnectorType(
  type: ComponentType,
  group: StandardCategory,
  requires: Capability[],
  options: SingleConnectorOptions = {},
): ComponentTypeDef {
  return {
    type,
    group,
    legacyBlockTypes: options.legacyBlockTypes,
    slots: [{ key: 'PORT', requires, default: options.default, legacyKeys: options.legacyKeys }],
    properties: options.properties,
  };
}

/** A component type that is part of the robot and has no connections to choose. */
export function builtinType(type: ComponentType, legacyBlockTypes?: string[]): ComponentTypeDef {
  return { type, builtin: true, legacyBlockTypes, slots: [] };
}

/** Onboard elements such as buttons, as `[id, label, label key]`. */
export function onboardConnectors(
  elements: ReadonlyArray<readonly [string, string, string]>,
  provides: Capability[],
): Connector[] {
  return elements.map(([id, label, labelI18nKey]) => ({
    id,
    label,
    labelI18nKey,
    kind: 'onboard',
    provides,
  }));
}

/** Buttons A and B of micro:bit-like boards. */
export const AB_BUTTONS: ReadonlyArray<readonly [string, string, string]> = [
  ['A', 'Button A', 'CONNECTOR_KEY_A'],
  ['B', 'Button B', 'CONNECTOR_KEY_B'],
];

/** The touch-sensitive logo of the micro:bit V2 and Calliope V3, as an onboard connector. */
export const LOGO_CONNECTOR: readonly [string, string, string] = ['LOGO', 'Logo', 'CONNECTOR_LOGO'];

/** Built-in buttons, each on its onboard element, or on another one that provides `requires`. */
export function onboardKeysType(
  legacyBlockTypes?: string[],
  requires: Capability[] = ['key'],
): ComponentTypeDef {
  return {
    type: 'KEYS',
    builtin: true,
    legacyBlockTypes,
    slots: [{ key: 'PORT', requires, hidden: true, legacyKeys: ['PIN1'] }],
  };
}

/** The touch-sensitive logo of the micro:bit V2 and Calliope V3. */
export const LOGO_TOUCH_TYPE: ComponentTypeDef = {
  type: 'TOUCH',
  builtin: true,
  legacyBlockTypes: ['robConf_logotouch'],
  slots: [{ key: 'PORT', requires: ['key'], hidden: true, default: 'LOGO' }],
};

/** Edge connector pins as `[id, label]`, and the ones with analog capabilities. */
export function pinConnectors(
  pins: ReadonlyArray<readonly [string, string]>,
  analog: readonly string[],
): Connector[] {
  return pins.map(([id, label]) => ({
    id,
    label,
    kind: 'pin',
    provides: analog.includes(id) ? ['digital', 'analog'] : ['digital'],
  }));
}

/** Components on edge connector pins; legacy DIGITALIN and ANALOGIN write, the others read. */
export function pinComponentTypes(): ComponentTypeDef[] {
  const pinType = (type: ComponentType, group: 'ACTION' | 'SENSORS', requires: Capability) =>
    singleConnectorType(type, group, [requires], {
      legacyBlockTypes: [`robConf_${type.toLowerCase()}`],
      legacyKeys: ['PIN1'],
    });
  return [
    pinType('DIGITALIN', 'ACTION', 'digital'),
    pinType('ANALOGIN', 'ACTION', 'analog'),
    pinType('DIGITALOUT', 'SENSORS', 'digital'),
    pinType('ANALOGOUT', 'SENSORS', 'analog'),
  ];
}
