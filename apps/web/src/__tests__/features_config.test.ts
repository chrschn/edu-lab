import * as fs from 'node:fs';
import * as path from 'node:path';
import { FeaturesConfigSchema } from '@edulab/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { DRAWER_PANELS } from '../components/panels.js';
import { setFeaturesConfig } from '../features_config.js';
import { useLabStore } from '../store/use_lab_store.js';

describe('features config', () => {
  afterEach(() => {
    setFeaturesConfig({ extensionsDrawer: true });
    useLabStore.setState({ activeDrawer: null });
  });

  it('defaults extensionsDrawer to true and rejects unknown keys', () => {
    expect(FeaturesConfigSchema.parse({})).toEqual({ extensionsDrawer: true });
    expect(FeaturesConfigSchema.safeParse({ unknownFlag: true }).success).toBe(false);
  });

  it('parses the repository config/features.json', () => {
    const file = path.resolve(import.meta.dirname, '../../../../config/features.json');
    const parsed = FeaturesConfigSchema.parse(JSON.parse(fs.readFileSync(file, 'utf-8')));
    expect(parsed).toEqual({ extensionsDrawer: true });
  });

  it('hides and blocks the Extensions drawer when disabled', () => {
    setFeaturesConfig({ extensionsDrawer: false });
    expect(DRAWER_PANELS.pxt.isAvailable?.(useLabStore.getState())).toBe(false);

    useLabStore.getState().setActiveDrawer('pxt');
    expect(useLabStore.getState().activeDrawer).toBeNull();
  });

  it('shows and allows the Extensions drawer when enabled', () => {
    setFeaturesConfig({ extensionsDrawer: true });
    expect(DRAWER_PANELS.pxt.isAvailable?.(useLabStore.getState())).toBe(true);

    useLabStore.getState().setActiveDrawer('pxt');
    expect(useLabStore.getState().activeDrawer).toBe('pxt');
  });
});
