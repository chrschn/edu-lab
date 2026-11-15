import type {
  Capability,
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

/** Built-in buttons, each on its onboard element. */
export function onboardKeysType(legacyBlockTypes?: string[]): ComponentTypeDef {
  return {
    type: 'KEYS',
    builtin: true,
    legacyBlockTypes,
    slots: [{ key: 'PORT', requires: ['key'], hidden: true, legacyKeys: ['PIN1'] }],
  };
}

/** The touch-sensitive logo of the micro:bit V2 and Calliope V3. */
export const LOGO_TOUCH_TYPE: ComponentTypeDef = {
  type: 'TOUCH',
  builtin: true,
  legacyBlockTypes: ['robConf_logotouch'],
  slots: [{ key: 'PORT', requires: ['key'], hidden: true, default: 'LOGO' }],
};
