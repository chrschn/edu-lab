import { t } from '@edulab/i18n';
import { useState } from 'react';
import type { ReactElement } from 'react';
import { useLabStore } from '../store/use_lab_store.js';
import './configuration_tab.css';

/** Configuration tab: presets, drive geometry, and the components of the robot. */
export function ConfigurationTab(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const manifest = useLabStore((s) => s.manifest);
  const configuration = useLabStore((s) => s.configuration);
  const savedCloudConfigurations = useLabStore((s) => s.savedCloudConfigurations);
  const selectPresetConfiguration = useLabStore((s) => s.selectPresetConfiguration);
  const updateConfiguration = useLabStore((s) => s.updateConfiguration);
  const addConfigComponent = useLabStore((s) => s.addConfigComponent);
  const removeConfigComponent = useLabStore((s) => s.removeConfigComponent);
  const saveCurrentConfigurationAs = useLabStore((s) => s.saveCurrentConfigurationAs);

  const [newCompType, setNewCompType] = useState('MOTOR');
  const [newCompName, setNewCompName] = useState('M1');
  const [newCompPin, setNewCompPin] = useState('1');
  const [newConfigSaveName, setNewConfigSaveName] = useState('');

  return (
    <div className="edu-config-layout">
      {/* Left Column: Preset Configuration Selector & Cloud Save */}
      <div className="edu-card">
        <h3 className="edu-card-title">Pre-Defined &amp; Saved Configurations</h3>
        <p className="edu-help-text">
          Select a pre-defined hardware setup or save your custom configuration. Removing a sensor
          or motor hides its blocks in the toolbox while keeping existing blocks in your program and
          validating them before execution.
        </p>
        <div className="edu-config-options">
          {manifest.presetConfigurations.map((preset) => (
            <button
              key={preset.id}
              onClick={() => selectPresetConfiguration(preset.id)}
              className={`edu-config-option ${configuration.presetId === preset.id ? 'selected' : ''}`}
            >
              <div className="edu-config-option-title">
                {t(preset.nameI18nKey, undefined, locale)}
                {preset.chassis && <span className="edu-badge">SVG: {preset.chassis.file}</span>}
              </div>
              {preset.descriptionI18nKey && (
                <div className="edu-config-option-desc edu-meta-text">
                  {t(preset.descriptionI18nKey, undefined, locale)}
                </div>
              )}
            </button>
          ))}

          {savedCloudConfigurations.map((saved) => (
            <button
              key={saved.name}
              onClick={() => selectPresetConfiguration(saved.name)}
              className="edu-config-option saved"
            >
              ☁️ {saved.name}
            </button>
          ))}
        </div>

        {/* Differential Drive Geometry (WHEEL_DIAMETER & TRACK_WIDTH) */}
        <h4 className="edu-section-title">Drive Geometry (Kinematics)</h4>
        <div className="edu-config-geometry">
          <label className="edu-field">
            Wheel Diameter (cm)
            <input
              type="number"
              step="0.1"
              className="edu-input"
              value={configuration.wheelDiameterCm ?? 5.6}
              onChange={(e) =>
                updateConfiguration({
                  ...configuration,
                  wheelDiameterCm: Number(e.target.value) || 5.6,
                })
              }
            />
          </label>
          <label className="edu-field">
            Track Width (cm)
            <input
              type="number"
              step="0.5"
              className="edu-input"
              value={configuration.trackWidthCm ?? 15.0}
              onChange={(e) =>
                updateConfiguration({
                  ...configuration,
                  trackWidthCm: Number(e.target.value) || 15.0,
                })
              }
            />
          </label>
        </div>

        {/* Save Named Configuration */}
        <h4 className="edu-section-title">Save Custom Configuration</h4>
        <div className="edu-row edu-config-save-row">
          <input
            type="text"
            className="edu-input"
            placeholder="Configuration name..."
            value={newConfigSaveName}
            onChange={(e) => setNewConfigSaveName(e.target.value)}
          />
          <button
            className="edu-tier-btn active"
            onClick={() => {
              if (newConfigSaveName.trim()) {
                saveCurrentConfigurationAs(newConfigSaveName.trim());
                setNewConfigSaveName('');
              }
            }}
          >
            Save
          </button>
        </div>
      </div>

      {/* Right Column: Configured Components & Dynamic Toolbox Preview */}
      <div className="edu-card">
        <h3 className="edu-card-title">Active Hardware Components ({manifest.displayName})</h3>

        {/* Add Component Control */}
        <div className="edu-config-add-bar">
          <label className="edu-field">
            Component Type
            <select
              className="edu-input"
              value={newCompType}
              onChange={(e) => setNewCompType(e.target.value)}
            >
              <option value="MOTOR">Motor</option>
              <option value="SERVO">Servo Motor</option>
              <option value="DIFFERENTIALDRIVE">Differential Drive</option>
              <option value="ULTRASONIC">Ultrasonic Sensor</option>
              <option value="COLOR">Colour Sensor</option>
              <option value="INFRARED">Infrared / Line Sensor</option>
              <option value="TOUCH">Touch Sensor</option>
              <option value="LED">LED</option>
              <option value="RGBLED">RGB LED</option>
              <option value="BUZZER">Buzzer</option>
            </select>
          </label>
          <label className="edu-field">
            Port / Name
            <input
              type="text"
              className="edu-input"
              value={newCompName}
              onChange={(e) => setNewCompName(e.target.value)}
            />
          </label>
          <label className="edu-field">
            Pin / Port ID
            <input
              type="text"
              className="edu-input"
              value={newCompPin}
              onChange={(e) => setNewCompPin(e.target.value)}
            />
          </label>
          <button
            className="edu-tier-btn active"
            onClick={() => {
              if (!newCompName.trim()) return;
              addConfigComponent({
                id: `custom_${Date.now()}`,
                name: newCompName.trim(),
                componentType: newCompType,
                isBuiltin: false,
                pins: { PORT: newCompPin.trim(), PIN1: newCompPin.trim() },
                properties: {},
              });
            }}
          >
            + Add Component
          </button>
        </div>

        {/* Component Table */}
        <table className="edu-table">
          <thead>
            <tr>
              <th>Name / Port</th>
              <th>Component Type</th>
              <th>Pins / Wiring</th>
              <th>Origin</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {Object.values(configuration.components).map((comp) => (
              <tr key={comp.name}>
                <td>
                  <strong>{comp.name}</strong>
                </td>
                <td>{comp.componentType}</td>
                <td>
                  {Object.entries(comp.pins)
                    .map(([k, v]) => `${k}=${v}`)
                    .join(', ') || 'Onboard'}
                </td>
                <td>{comp.isBuiltin ? 'Built-in Board' : 'External / Removable'}</td>
                <td>
                  {!comp.isBuiltin && (
                    <button
                      className="edu-btn-danger"
                      onClick={() => removeConfigComponent(comp.name)}
                    >
                      Remove
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
