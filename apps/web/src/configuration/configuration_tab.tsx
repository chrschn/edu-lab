import { t } from '@edulab/i18n';
import { canOwnGroups } from '@edulab/protocol';
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { apiErrorKey } from '../api/api_client.js';
import { loadCloudConfigurations, saveConfigurationAs } from '../api/cloud_configurations.js';
import { ShareDialog } from '../account/program_dialogs.js';
import { Icon } from '../icons/icon.js';
import { useLabStore } from '../store/use_lab_store.js';
import { ComponentEditor } from './component_editor.js';
import './configuration_tab.css';

/** Configuration tab: presets, drive geometry, and the components of the robot. */
export function ConfigurationTab(): ReactElement {
  const locale = useLabStore((s) => s.locale);
  const manifest = useLabStore((s) => s.manifest);
  const configuration = useLabStore((s) => s.configuration);
  const savedConfigurations = useLabStore((s) => s.savedConfigurations);
  const selectPresetConfiguration = useLabStore((s) => s.selectPresetConfiguration);
  const updateConfiguration = useLabStore((s) => s.updateConfiguration);
  const robotId = useLabStore((s) => s.robotId);
  const userId = useLabStore((s) => s.sessionUser?.id);
  // Only those who may own groups have groups to offer configurations to.
  const canShare = useLabStore((s) => s.sessionUser !== null && canOwnGroups(s.sessionUser));
  const [sharing, setSharing] = useState<string | null>(null);

  // A logged-in user's saved configurations are those in the cloud.
  useEffect(() => {
    if (userId) void loadCloudConfigurations().catch(() => undefined);
  }, [robotId, userId]);

  const save = (name: string) => {
    saveConfigurationAs(name)
      .then(() => setNewConfigSaveName(''))
      .catch((err: unknown) =>
        useLabStore.getState().showToast('error', t(apiErrorKey(err), undefined, locale)),
      );
  };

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

          {savedConfigurations.map((saved) => (
            <div key={saved.id ?? saved.name} className="edu-config-saved">
              <button
                onClick={() => selectPresetConfiguration(saved.name)}
                className="edu-config-option saved"
              >
                <div className="edu-config-option-title">{saved.name}</div>
                {saved.groupName && (
                  <div className="edu-config-option-desc edu-meta-text">
                    {t('PROGRAM_FROM_TEACHER', undefined, locale)} · {saved.groupName}
                  </div>
                )}
              </button>
              {canShare && saved.id && !saved.groupName && (
                <button
                  type="button"
                  className="edu-icon-btn"
                  title={t('SHARE_GROUP_TITLE', undefined, locale)}
                  aria-label={t('SHARE_GROUP_TITLE', undefined, locale)}
                  onClick={() => setSharing(saved.id ?? null)}
                >
                  <Icon name="group" />
                </button>
              )}
            </div>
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
              if (newConfigSaveName.trim()) save(newConfigSaveName.trim());
            }}
          >
            Save
          </button>
        </div>
      </div>

      <ComponentEditor />
      {sharing &&
        createPortal(
          <ShareDialog kind="configurations" itemId={sharing} onClose={() => setSharing(null)} />,
          document.body,
        )}
    </div>
  );
}
