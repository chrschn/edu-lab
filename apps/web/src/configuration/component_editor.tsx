import { validateConfiguration } from '@edulab/core-ast';
import { t } from '@edulab/i18n';
import type {
  ComponentPropertyDef,
  ComponentTypeDef,
  ConfigComponentInstance,
  ConfigurationModel,
  ConnectionSlot,
  Connector,
  ConnectorOption,
  HardwareCatalogue,
  StandardCategory,
} from '@edulab/protocol';
import {
  canAddComponent,
  componentTypeDef,
  connectorOptions,
  resolveConnector,
  suggestComponent,
} from '@edulab/protocol';
import { useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { useLabStore } from '../store/use_lab_store.js';
import './component_editor.css';

function connectorLabel(connector: Connector, locale: string): string {
  return connector.labelI18nKey ? t(connector.labelI18nKey, undefined, locale) : connector.label;
}

function componentLabel(type: string, locale: string): string {
  const key = `COMPONENT_${type}`;
  const label = t(key, undefined, locale);
  return label === key ? type : label;
}

/** The label of a slot; a single connection is called a pin or a port like its connectors. */
function slotLabel(slot: ConnectionSlot, options: ConnectorOption[], locale: string): string {
  if (slot.key !== 'PORT') return t(`CONNECTION_${slot.key}`, undefined, locale);
  const pins = options.length > 0 && options.every((o) => o.connector.kind === 'pin');
  return t(pins ? 'CONNECTION_PIN' : 'CONNECTION_PORT', undefined, locale);
}

/** How a component is connected, for components whose connections can't be chosen. */
function connectionText(
  comp: ConfigComponentInstance,
  hardware: HardwareCatalogue | undefined,
  locale: string,
): string {
  const entries = Object.entries(comp.connections);
  if (entries.length === 0) return t('CONFIGURATION_ONBOARD', undefined, locale);
  return entries
    .map(([key, id]) => {
      const slot =
        hardware &&
        componentTypeDef(hardware, comp.componentType)?.slots.find((s) => s.key === key);
      const connector = hardware && resolveConnector(hardware, id, slot);
      const label = connector ? connectorLabel(connector, locale) : id;
      return entries.length === 1
        ? label
        : `${t(`CONNECTION_${key}`, undefined, locale)}: ${label}`;
    })
    .join(', ');
}

interface SlotSelectProps {
  slot: ConnectionSlot;
  value: string;
  hardware: HardwareCatalogue;
  configuration: ConfigurationModel;
  componentName?: string;
  onChange: (connectorId: string) => void;
}

/**
 * A choice of connector for one slot. Connectors used elsewhere name their component but stay
 * selectable, so two components can swap ports; the configuration check reports what remains.
 */
function SlotSelect(props: SlotSelectProps): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const { slot, value, hardware, configuration, componentName, onChange } = props;
  const options = connectorOptions(hardware, slot, configuration, componentName);
  // A connector that is wrong for the slot stays visible, so the error can be seen and fixed.
  const known = options.some((o) => o.connector.id === value);
  return (
    <label className="edu-field edu-config-slot">
      {slotLabel(slot, options, locale)}
      <select className="edu-input" value={value} onChange={(e) => onChange(e.target.value)}>
        {!known && <option value={value}>{value || '–'}</option>}
        {options.map(({ connector, takenBy }) => (
          <option key={connector.id} value={connector.id}>
            {takenBy === undefined
              ? connectorLabel(connector, locale)
              : t(
                  'CONFIGURATION_CONNECTOR_TAKEN',
                  { connector: connectorLabel(connector, locale), component: takenBy },
                  locale,
                )}
          </option>
        ))}
      </select>
    </label>
  );
}

interface PropertySelectProps {
  property: ComponentPropertyDef;
  value: string;
  onChange: (value: string) => void;
}

/** A choice of value for one setting of a component, e.g. the size of a motor. */
function PropertySelect({ property, value, onChange }: PropertySelectProps): ReactElement {
  const locale = useLabStore((s) => s.locale);
  // A value the robot doesn't offer stays visible, so the error can be seen and fixed.
  const known = property.options.some((option) => option.value === value);
  return (
    <label className="edu-field edu-config-slot">
      {t(property.labelI18nKey, undefined, locale)}
      <select className="edu-input" value={value} onChange={(e) => onChange(e.target.value)}>
        {!known && <option value={value}>{value}</option>}
        {property.options.map((option) => (
          <option key={option.value} value={option.value}>
            {t(option.labelI18nKey, undefined, locale)}
          </option>
        ))}
      </select>
    </label>
  );
}

const GROUP_ORDER: Array<StandardCategory | undefined> = ['ACTION', 'SENSORS', undefined];

/** Types users can add, grouped by toolbox category. */
function addableGroups(
  hardware: HardwareCatalogue,
): Array<[StandardCategory | undefined, ComponentTypeDef[]]> {
  const addable = hardware.componentTypes.filter((def) => !def.builtin);
  return GROUP_ORDER.map((group): [StandardCategory | undefined, ComponentTypeDef[]] => [
    group,
    addable.filter((def) => def.group === group),
  ]).filter(([, defs]) => defs.length > 0);
}

interface Draft {
  type: string;
  name?: string;
  connections: Record<string, string>;
}

/** Adds a component of a chosen type, suggesting a name and free connectors. */
function AddComponentBar({ hardware }: { hardware: HardwareCatalogue }): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const configuration = useLabStore((s) => s.configuration);
  const addConfigComponent = useLabStore((s) => s.addConfigComponent);
  const groups = useMemo(() => addableGroups(hardware), [hardware]);
  const firstType = groups[0]?.[1][0]?.type ?? '';
  const [draft, setDraft] = useState<Draft>({ type: firstType, connections: {} });
  // A robot change leaves a type the new robot doesn't have.
  const type = componentTypeDef(hardware, draft.type) ? draft.type : firstType;
  const def = componentTypeDef(hardware, type);
  const suggestion = useMemo(
    () => suggestComponent(hardware, type, configuration),
    [hardware, type, configuration],
  );
  const name = (draft.name ?? suggestion?.name ?? '').trim();
  const nameTaken = Object.values(configuration.components).some((c) => c.name === name);
  const canAdd = def !== undefined && canAddComponent(def, configuration);

  const add = (): void => {
    if (!suggestion || !name || nameTaken) return;
    addConfigComponent({
      ...suggestion,
      name,
      connections: { ...suggestion.connections, ...draft.connections },
    });
    setDraft({ type, connections: {} });
  };

  return (
    <div className="edu-config-add-bar">
      <label className="edu-field">
        {t('CONFIGURATION_COMPONENT', undefined, locale)}
        <select
          className="edu-input"
          value={type}
          onChange={(e) => setDraft({ type: e.target.value, connections: {} })}
        >
          {groups.map(([group, defs]) => (
            <optgroup
              key={group ?? 'other'}
              label={group ? t(`TOOLBOX_${group}`, undefined, locale) : ''}
            >
              {defs.map((d) => (
                <option key={d.type} value={d.type} disabled={!canAddComponent(d, configuration)}>
                  {componentLabel(d.type, locale)}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <label className="edu-field">
        {t('CONFIGURATION_NAME', undefined, locale)}
        <input
          type="text"
          className="edu-input edu-config-name"
          value={draft.name ?? suggestion?.name ?? ''}
          onChange={(e) => setDraft({ ...draft, type, name: e.target.value })}
        />
      </label>
      {suggestion &&
        def?.slots
          .filter((slot) => !slot.hidden)
          .map((slot) => (
            <SlotSelect
              key={slot.key}
              slot={slot}
              value={draft.connections[slot.key] ?? suggestion.connections[slot.key] ?? ''}
              hardware={hardware}
              configuration={configuration}
              onChange={(id) =>
                setDraft({ ...draft, type, connections: { ...draft.connections, [slot.key]: id } })
              }
            />
          ))}
      <button
        type="button"
        className="edu-tier-btn active"
        disabled={!canAdd || !suggestion || !name || nameTaken}
        onClick={add}
      >
        {t('CONFIGURATION_ADD', undefined, locale)}
      </button>
      {canAdd && !suggestion && (
        <span className="edu-meta-text">
          {t('CONFIGURATION_NO_FREE_CONNECTOR', undefined, locale)}
        </span>
      )}
      {nameTaken && (
        <span className="edu-meta-text">{t('CONFIGURATION_NAME_TAKEN', { name }, locale)}</span>
      )}
    </div>
  );
}

/** The configured components with their connections and errors; external ones can be edited. */
export function ComponentEditor(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const manifest = useLabStore((s) => s.manifest);
  const configuration = useLabStore((s) => s.configuration);
  const removeConfigComponent = useLabStore((s) => s.removeConfigComponent);
  const setComponentConnection = useLabStore((s) => s.setComponentConnection);
  const setComponentProperty = useLabStore((s) => s.setComponentProperty);
  const { hardware } = manifest;
  const errors = useMemo(
    () => validateConfiguration(configuration, manifest),
    [configuration, manifest],
  );
  const editable = hardware !== undefined && manifest.configurationStyle !== 'fixed';

  return (
    <div className="edu-card">
      <h3 className="edu-card-title">
        {t('CONFIGURATION_COMPONENTS', { robot: manifest.displayName }, locale)}
      </h3>
      {editable && <AddComponentBar key={manifest.id} hardware={hardware} />}
      <table className="edu-table">
        <thead>
          <tr>
            <th>{t('CONFIGURATION_NAME', undefined, locale)}</th>
            <th>{t('CONFIGURATION_COMPONENT', undefined, locale)}</th>
            <th>{t('CONFIGURATION_CONNECTION', undefined, locale)}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {Object.values(configuration.components).map((comp) => {
            const def = hardware && componentTypeDef(hardware, comp.componentType);
            const slots = def?.slots.filter((slot) => !slot.hidden) ?? [];
            const properties = def?.properties ?? [];
            const messages = errors
              .filter((d) => d.componentNames?.includes(comp.name))
              .map((d) => t(d.messageI18nKey, d.messageParams, locale));
            return (
              <tr key={comp.name} className={messages.length > 0 ? 'edu-config-row-error' : ''}>
                <td>
                  <strong>{comp.name}</strong>
                </td>
                <td>{componentLabel(comp.componentType, locale)}</td>
                <td>
                  {editable && !comp.isBuiltin && slots.length + properties.length > 0 ? (
                    <div className="edu-config-slots">
                      {slots.map((slot) => (
                        <SlotSelect
                          key={slot.key}
                          slot={slot}
                          value={comp.connections[slot.key] ?? ''}
                          hardware={hardware}
                          configuration={configuration}
                          componentName={comp.name}
                          onChange={(id) => setComponentConnection(comp.name, slot.key, id)}
                        />
                      ))}
                      {properties.map((property) => (
                        <PropertySelect
                          key={property.key}
                          property={property}
                          value={String(comp.properties[property.key] ?? property.default)}
                          onChange={(value) => setComponentProperty(comp.name, property.key, value)}
                        />
                      ))}
                    </div>
                  ) : (
                    connectionText(comp, hardware, locale)
                  )}
                  {messages.map((message) => (
                    <div key={message} className="edu-config-error">
                      {message}
                    </div>
                  ))}
                </td>
                <td>
                  {!comp.isBuiltin && (
                    <button
                      type="button"
                      className="edu-btn-danger"
                      onClick={() => removeConfigComponent(comp.name)}
                    >
                      {t('CONFIGURATION_REMOVE', undefined, locale)}
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
