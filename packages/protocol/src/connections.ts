import type {
  ComponentType,
  ComponentTypeDef,
  ConfigComponentInstance,
  ConfigurationModel,
  ConnectionKey,
  ConnectionSlot,
  Connector,
  HardwareCatalogue,
} from './manifest.js';
import { ComponentTypeSchema } from './manifest.js';

/** Whether a stored component type is one that robots can configure. */
export function isComponentType(type: string): type is ComponentType {
  return ComponentTypeSchema.safeParse(type).success;
}

/** Whether the component is of one of the types. */
export function isOfType(comp: ConfigComponentInstance, types: readonly ComponentType[]): boolean {
  return types.some((type) => type === comp.componentType);
}

/** The definition of a component type, if the robot offers it. */
export function componentTypeDef(
  hardware: HardwareCatalogue,
  type: string,
): ComponentTypeDef | undefined {
  return hardware.componentTypes.find((def) => def.type === type);
}

/** The component types that a configured component includes, according to the catalogue. */
export function componentParts(
  hardware: HardwareCatalogue,
  component: ConfigComponentInstance,
): readonly ComponentType[] {
  return componentTypeDef(hardware, component.componentType)?.parts ?? [];
}

/** Whether a connector provides something the slot requires. */
export function connectorFits(slot: ConnectionSlot, connector: Connector): boolean {
  return (slot.requires ?? []).some((capability) => connector.provides.includes(capability));
}

/**
 * The connector an ID names in a slot. Connectors with different capabilities may share an ID,
 * e.g. button A and motor port A, so the one that fits the slot wins.
 */
export function resolveConnector(
  hardware: HardwareCatalogue,
  id: string,
  slot?: ConnectionSlot,
): Connector | undefined {
  const candidates = hardware.connectors.filter((connector) => connector.id === id);
  return (slot && candidates.find((connector) => connectorFits(slot, connector))) ?? candidates[0];
}

/** A connection of a component that takes a connector; `connector` is unset for unknown IDs. */
interface TakenConnection {
  key: ConnectionKey;
  id: string;
  connector?: Connector;
}

/** The connections of a component that take a connector; references take none. */
function takenConnections(
  comp: ConfigComponentInstance,
  hardware: HardwareCatalogue,
): TakenConnection[] {
  const slots = componentTypeDef(hardware, comp.componentType)?.slots ?? [];
  const taken: TakenConnection[] = [];
  // The schema allows only connection keys; `Object.entries` loses their type.
  const connections = Object.entries(comp.connections) as Array<[ConnectionKey, string]>;
  for (const [key, id] of connections) {
    const slot = slots.find((s) => s.key === key);
    if (id === '' || slot?.references) continue;
    taken.push({ key, id, connector: resolveConnector(hardware, id, slot) });
  }
  return taken;
}

/** The names of the components that take each connector (or unknown ID), except shared ones. */
export function occupiedConnectors(
  config: ConfigurationModel,
  hardware: HardwareCatalogue,
): Map<Connector | string, string[]> {
  const occupied = new Map<Connector | string, string[]>();
  for (const comp of Object.values(config.components)) {
    for (const { id, connector } of takenConnections(comp, hardware)) {
      if (connector?.shared) continue;
      const key = connector ?? id;
      occupied.set(key, [...(occupied.get(key) ?? []), comp.name]);
    }
  }
  return occupied;
}

/** The connectors taken by configured components of a type, e.g. the ports of the motors. */
export function connectorsOfType(
  config: ConfigurationModel,
  hardware: HardwareCatalogue,
  type: string,
): Connector[] {
  return Object.values(config.components)
    .filter((comp) => comp.componentType === type)
    .flatMap((comp) => takenConnections(comp, hardware))
    .flatMap(({ connector }) => (connector ? [connector] : []));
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
    const referenced = connectorsOfType(config, hardware, references);
    return hardware.connectors
      .filter((connector) => referenced.includes(connector))
      .map((connector) => ({ connector }));
  }
  const occupied = occupiedConnectors(config, hardware);
  return hardware.connectors
    .filter((connector) => connectorFits(slot, connector))
    .map((connector) => ({
      connector,
      takenBy: occupied.get(connector)?.find((name) => name !== componentName),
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
  const picked = new Set<Connector>();
  for (const slot of def.slots) {
    const free = connectorOptions(hardware, slot, config).filter(
      (option) => !option.takenBy && !picked.has(option.connector),
    );
    const pick = free.find((option) => option.connector.id === slot.default) ?? free[0];
    if (!pick) return undefined;
    connections[slot.key] = pick.connector.id;
    if (!pick.connector.shared) picked.add(pick.connector);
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
    properties: defaultProperties(def),
  };
}

/** The declared properties of a component type, each set to its default. */
export function defaultProperties(def: ComponentTypeDef): Record<string, string> {
  return Object.fromEntries((def.properties ?? []).map((prop) => [prop.key, prop.default]));
}
