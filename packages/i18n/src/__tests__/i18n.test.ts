import { describe, expect, it } from 'vitest';
import {
  applyToBlocklyMsg,
  findSupportedLocale,
  loadLocale,
  registerTranslations,
  t,
} from '../index.js';

describe('@edulab/i18n', () => {
  it('maps language tags to supported locales', () => {
    expect(findSupportedLocale('de')).toBe('de');
    expect(findSupportedLocale('DE')).toBe('de');
    expect(findSupportedLocale('de-CH')).toBe('de');
    expect(findSupportedLocale('en_GB')).toBe('en');
    expect(findSupportedLocale('xx')).toBeUndefined();
    expect(findSupportedLocale('')).toBeUndefined();
  });

  it('falls back to English until a locale is loaded, keeping registered translations', async () => {
    registerTranslations('de', { CUSTOM_GREETING: 'Hallo' });
    expect(t('TOOLBOX_ACTION', undefined, 'de')).toBe('Action');
    await loadLocale('de');
    expect(t('TOOLBOX_ACTION', undefined, 'de')).toBe('Aktion');
    expect(t('CUSTOM_GREETING', undefined, 'de')).toBe('Hallo');
  });

  it('resolves English and German translations with interpolation and populates Blockly.Msg', async () => {
    await loadLocale('de');
    expect(t('TOOLBOX_ACTION', undefined, 'en')).toBe('Action');
    expect(t('TOOLBOX_ACTION', undefined, 'de')).toBe('Aktion');

    const diag = t(
      'VALIDATION_MISSING_COMPONENT',
      { componentType: 'ULTRASONIC', port: '4' },
      'en',
    );
    expect(diag).toContain('ULTRASONIC');
    expect(diag).toContain('"4"');

    // Parameters that are message references are shown translated.
    const types = {
      expected: '%{BKY_VARIABLES_TYPE_NUMBER}',
      actual: '%{BKY_VARIABLES_TYPE_STRING}',
    };
    expect(t('VALIDATION_TYPE_MISMATCH', types, 'de')).toBe(
      'Hier wird der Typ „Zahl“ erwartet, nicht „Zeichenkette“.',
    );

    registerTranslations('fr', { CUSTOM_GREETING: 'Bonjour {{name}}' });
    expect(t('CUSTOM_GREETING', { name: 'Robo' }, 'fr')).toBe('Bonjour Robo');

    const mockBlocklyMsg: Record<string, string> = {};
    applyToBlocklyMsg('de', mockBlocklyMsg);
    expect(mockBlocklyMsg.SENSOR_ULTRASONIC).toBe('Ultraschallsensor');
  });
});
