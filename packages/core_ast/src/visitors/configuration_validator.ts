import type { MessageKey } from '@edulab/i18n';
import type {
  ConfigComponentInstance,
  ConfigurationModel,
  HardwareCatalogue,
  RobotPluginManifest,
  ValidationCode,
} from '@edulab/protocol';
import {
  componentTypeDef,
  connectorFits,
  connectorsOfType,
  occupiedConnectors,
  resolveConnector,
} from '@edulab/protocol';
import type { KeyedDiagnostic } from './keyed_diagnostic.js';

/** Slots that name the ports of configured motors on robots without a hardware catalogue. */
const DRIVE_MOTOR_SLOTS: ReadonlySet<string> = new Set(['MOTOR_L', 'MOTOR_R']);

function configError(
  code: ValidationCode,
  messageI18nKey: MessageKey,
  componentNames: string[],
  messageParams: Record<string, string>,
): KeyedDiagnostic {
  return { severity: 'error', code, messageI18nKey, messageParams, componentNames };
}

function overlapError(connector: string, names: string[]): KeyedDiagnostic {
  const unique = [...new Set(names)];
  return configError('OVERLAPPING_PORTS', 'CONFIGURATION_ERROR_OVERLAPPING_PORTS', unique, {
    connector,
    components: unique.join(', '),
  });
}

/** Errors of one component's connections against the robot's catalogue. */
function validateComponent(
  comp: ConfigComponentInstance,
  config: ConfigurationModel,
  hardware: HardwareCatalogue,
): KeyedDiagnostic[] {
  const def = componentTypeDef(hardware, comp.componentType);
  const component = comp.name;
  if (!def) {
    return [
      configError('UNKNOWN_COMPONENT', 'CONFIGURATION_ERROR_UNKNOWN_COMPONENT', [component], {
        component,
        type: comp.componentType,
      }),
    ];
  }
  const diagnostics: KeyedDiagnostic[] = [];
  const referenced = new Set<string>();
  for (const slot of def.slots) {
    const id = comp.connections[slot.key];
    const params = { component, slot: slot.key, connector: id ?? '' };
    if (!id) {
      diagnostics.push(
        configError(
          'MISSING_CONNECTION',
          'CONFIGURATION_ERROR_MISSING_CONNECTION',
          [component],
          params,
        ),
      );
      continue;
    }
    if (slot.references) {
      const targets = connectorsOfType(config, hardware, slot.references);
      if (!targets.some((connector) => connector.id === id)) {
        diagnostics.push(
          configError('REFERENCE_MISSING', 'CONFIGURATION_ERROR_REFERENCE_MISSING', [component], {
            ...params,
            type: slot.references,
          }),
        );
      }
      // Two references of one component must not name the same connector, e.g. both drive motors.
      if (referenced.has(id)) diagnostics.push(overlapError(id, [component]));
      referenced.add(id);
      continue;
    }
    const connector = resolveConnector(hardware, id, slot);
    if (!connector) {
      diagnostics.push(
        configError('MISSING_PIN', 'CONFIGURATION_ERROR_MISSING_PIN', [component], params),
      );
    } else if (!connectorFits(slot, connector)) {
      diagnostics.push(
        configError('CONNECTOR_WRONG', 'CONFIGURATION_ERROR_CONNECTOR_WRONG', [component], {
          ...params,
          connector: connector.label,
        }),
      );
    }
  }
  return diagnostics;
}

/** Connectors taken twice on robots without a hardware catalogue. */
function validateWithoutCatalogue(config: ConfigurationModel): KeyedDiagnostic[] {
  const occupied = new Map<string, string[]>();
  for (const comp of Object.values(config.components)) {
    for (const [key, id] of Object.entries(comp.connections)) {
      if (!id || DRIVE_MOTOR_SLOTS.has(key)) continue;
      occupied.set(id, [...(occupied.get(id) ?? []), comp.name]);
    }
  }
  return [...occupied]
    .filter(([, names]) => names.length > 1)
    .map(([id, names]) => overlapError(id, names));
}

/** Errors of the configuration itself, regardless of the program; they have no block ID. */
export function validateConfiguration(
  config: ConfigurationModel,
  manifest?: RobotPluginManifest,
): KeyedDiagnostic[] {
  const hardware = manifest?.hardware;
  if (!hardware) return validateWithoutCatalogue(config);

  const components = Object.values(config.components);
  const diagnostics = components.flatMap((comp) => validateComponent(comp, config, hardware));
  for (const [connector, names] of occupiedConnectors(config, hardware)) {
    if (names.length > 1) {
      const label = typeof connector === 'string' ? connector : connector.label;
      diagnostics.push(overlapError(label, names));
    }
  }
  for (const def of hardware.componentTypes) {
    const names = components.filter((c) => c.componentType === def.type).map((c) => c.name);
    if (def.maxCount !== undefined && names.length > def.maxCount) {
      diagnostics.push(
        configError('TOO_MANY_COMPONENTS', 'CONFIGURATION_ERROR_TOO_MANY_COMPONENTS', names, {
          count: String(def.maxCount),
          components: names.join(', '),
        }),
      );
    }
  }
  for (const types of hardware.conflicts ?? []) {
    const groups = types.map((type) => components.filter((c) => c.componentType === type));
    if (groups.every((group) => group.length > 0)) {
      const names = groups.flat().map((c) => c.name);
      diagnostics.push(
        configError('CONFLICTING_COMPONENTS', 'CONFIGURATION_ERROR_CONFLICTING_COMPONENTS', names, {
          components: names.join(', '),
        }),
      );
    }
  }
  return diagnostics;
}
