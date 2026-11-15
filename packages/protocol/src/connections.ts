import type {
  ComponentTypeDef,
  ConfigComponentInstance,
  ConfigurationModel,
  ConnectionSlot,
  Connector,
  HardwareCatalogue,
} from './manifest.js';

/** The definition of a component type, if the robot offers it. */
export function componentTypeDef(
  hardware: HardwareCatalogue,
  type: string,
): ComponentTypeDef | undefined {
  return hardware.componentTypes.find((def) => def.type === type);
}

export function findConnector(hardware: HardwareCatalogue, id: string): Connector | undefined {
  return hardware.connectors.find((connector) => connector.id === id);
}

/** Whether a connector provides something the slot requires. */
export function connectorFits(slot: ConnectionSlot, connector: Connector): boolean {
  return (slot.requires ?? []).some((capability) => connector.provides.includes(capability));
}

/** The connectors a component takes, as `[slot key, connector ID]`; references take none. */
export function takenConnections(
  comp: ConfigComponentInstance,
  hardware: HardwareCatalogue,
): Array<[string, string]> {
  const slots = componentTypeDef(hardware, comp.componentType)?.slots ?? [];
  return Object.entries(comp.connections).filter(
    ([key, id]) => id !== '' && !slots.find((slot) => slot.key === key)?.references,
  );
}

/** The names of the components that take each connector, except shared connectors. */
export function occupiedConnectors(
  config: ConfigurationModel,
  hardware: HardwareCatalogue,
): Map<string, string[]> {
  const occupied = new Map<string, string[]>();
  for (const comp of Object.values(config.components)) {
    for (const [, id] of takenConnections(comp, hardware)) {
      if (findConnector(hardware, id)?.shared) continue;
      occupied.set(id, [...(occupied.get(id) ?? []), comp.name]);
    }
  }
  return occupied;
}

/** The connectors taken by configured components of a type, e.g. the ports of the motors. */
export function connectorsOfType(
  config: ConfigurationModel,
  hardware: HardwareCatalogue,
  type: string,
): string[] {
  return Object.values(config.components)
    .filter((comp) => comp.componentType === type)
    .flatMap((comp) => takenConnections(comp, hardware).map(([, id]) => id));
}

/** A connector a slot can use; `takenBy` names another component that uses it. */
export interface ConnectorOption {
  connector: Connector;
  takenBy?: string;
}

/** The connectors that a slot of the named component (or a new one) can use. */
export function connectorOptions(
  hardware: HardwareCatalogue,
  slot: ConnectionSlot,
  config: ConfigurationModel,
  componentName?: string,
): ConnectorOption[] {
  const { references } = slot;
  if (references) {
    const ids = connectorsOfType(config, hardware, references);
    return hardware.connectors
      .filter((connector) => ids.includes(connector.id))
      .map((connector) => ({ connector }));
  }
  const occupied = occupiedConnectors(config, hardware);
  return hardware.connectors
    .filter((connector) => connectorFits(slot, connector))
    .map((connector) => ({
      connector,
      takenBy: occupied.get(connector.id)?.find((name) => name !== componentName),
    }));
}

/** Whether another component of the type may be added. */
export function canAddComponent(def: ComponentTypeDef, config: ConfigurationModel): boolean {
  const count = Object.values(config.components).filter(
    (comp) => comp.componentType === def.type,
  ).length;
  return def.maxCount === undefined || count < def.maxCount;
}

/** A new component of the type on free connectors, or undefined if a slot has none left. */
export function suggestComponent(
  hardware: HardwareCatalogue,
  type: string,
  config: ConfigurationModel,
): ConfigComponentInstance | undefined {
  const def = componentTypeDef(hardware, type);
  if (!def) return undefined;
  const connections: Record<string, string> = {};
  // Slots of the new component must not share a connector with each other either.
  const picked = new Set<string>();
  for (const slot of def.slots) {
    const free = connectorOptions(hardware, slot, config).filter(
      (option) => !option.takenBy && !picked.has(option.connector.id),
    );
    const pick = free.find((option) => option.connector.id === slot.default) ?? free[0];
    if (!pick) return undefined;
    connections[slot.key] = pick.connector.id;
    if (!pick.connector.shared) picked.add(pick.connector.id);
  }
  const names = new Set(Object.values(config.components).map((comp) => comp.name));
  for (const key of Object.keys(config.components)) names.add(key);
  // Components on one connector are named after it, as in the presets, unless taken.
  const connectorIds = Object.values(connections);
  let name = connectorIds.length === 1 ? connectorIds[0] : undefined;
  for (let n = 1; name === undefined || names.has(name); n++) {
    name = `${type.charAt(0)}${n}`;
  }
  const ids = new Set(Object.values(config.components).map((comp) => comp.id));
  let id = `${type.toLowerCase()}_${name}`;
  for (let n = 2; ids.has(id); n++) id = `${type.toLowerCase()}_${name}_${n}`;
  return {
    id,
    name,
    componentType: type,
    isBuiltin: false,
    connections,
    properties: {},
  };
}
