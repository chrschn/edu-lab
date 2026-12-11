import * as fs from 'node:fs';
import * as path from 'node:path';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import { describe, expect, it } from 'vitest';
import {
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
  validateProgramAgainstConfiguration,
} from '../index.js';

const manifest = getRequiredPlatformManifest('uno');

const LEGACY_PROGRAMS = path.resolve(import.meta.dirname, 'fixtures/legacy_programs/ardu');

/** Reads the legacy program `file` and migrates it to the Uno. */
function migrate(file: string): ReturnType<typeof migrateLegacyXml> {
  return migrateLegacyXml(fs.readFileSync(path.join(LEGACY_PROGRAMS, file), 'utf8'), manifest.id);
}

describe('the configurations of the legacy Arduino programs', () => {
  it('keeps the pins of every component', () => {
    const components = Object.values(migrate('sensors_1.xml').configuration.components);
    const pins = Object.fromEntries(
      components.map((c) => [c.name, [c.componentType, c.connections]]),
    );
    expect(pins).toMatchObject({
      S_UP: ['DIGITALOUT', { PORT: '1' }],
      P2: ['POTENTIOMETER', { PORT: 'A2' }],
      L3: ['HUMIDITY', { PORT: '2' }],
      R: ['RFID', { RST: '9', SDA: '10' }],
      T: ['KEYS', { PORT: '3' }],
      U: ['ULTRASONIC', { TRIG: '12', ECHO: '6' }],
      T3: ['DROP', { PORT: 'A4' }],
    });
    expect(components.find((c) => c.name === 'S_UP')?.properties.PIN_PULL).toBe('PIN_PULL_UP');
  });

  it('keeps the addresses of the I2C displays', () => {
    const components = Object.values(migrate('action.xml').configuration.components);
    const address = (type: string) => components.find((c) => c.componentType === type)?.properties;
    expect(address('LCDI2C')).toEqual({ ADDRESS: '0x27' });
    expect(address('OLEDSSD1306I2C')).toEqual({ ADDRESS: '0x3D' });
  });
});

describe('the legacy Arduino programs', () => {
  const files = fs.readdirSync(LEGACY_PROGRAMS).filter((file) => file.endsWith('.xml'));
  it.each(files)('validates every block of %s', (file) => {
    const migrated = migrate(file);
    const configuration = { ...migrated.configuration, robot: manifest.id };
    const program = parseBlocklyWorkspaceToAst(migrated.programWorkspace, manifest.id);
    const { diagnostics } = validateProgramAgainstConfiguration(program, configuration, manifest);
    expect(diagnostics).toEqual([]);
  });
});
