import * as fs from 'node:fs';
import * as path from 'node:path';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import { describe, expect, it } from 'vitest';
import type { NepoProgram } from '../index.js';
import {
  filterToolboxPlacements,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
  validateProgramAgainstConfiguration,
} from '../index.js';

const manifest = getRequiredPlatformManifest('bob3');
const preset = manifest.presetConfigurations[0].configuration;
const LEGACY_PROGRAMS = path.resolve(import.meta.dirname, 'fixtures/legacy_programs/bob3');
const FILES = fs.readdirSync(LEGACY_PROGRAMS).filter((file) => file.endsWith('.xml'));

/** The legacy program `file`, migrated and parsed. */
function program(file: string): NepoProgram {
  const xml = fs.readFileSync(path.join(LEGACY_PROGRAMS, file), 'utf8');
  return parseBlocklyWorkspaceToAst(migrateLegacyXml(xml, manifest.id).programWorkspace);
}

/** The kinds of the nodes of `value`, with their port if they have one, e.g. `SensorExpr ARM_1`. */
function nodes(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (typeof value !== 'object' || value === null) return [];
  const own =
    'kind' in value && typeof value.kind === 'string'
      ? [
          'port' in value && typeof value.port === 'string'
            ? `${value.kind} ${value.port}`
            : value.kind,
        ]
      : [];
  return [...own, ...Object.values(value).flatMap(nodes)];
}

describe('legacy BOB3 programs', () => {
  it.each(FILES)('%s has only known blocks and validates', (file) => {
    const parsed = program(file);
    expect(nodes(parsed).filter((node) => node.startsWith('Unknown'))).toEqual([]);
    const { diagnostics } = validateProgramAgainstConfiguration(parsed, preset, manifest);
    expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  });

  it('read the arms anywhere and by zone', () => {
    const arms = nodes(program('sensor_reads.xml')).filter((node) => node.includes('ARM_'));
    expect(new Set(arms)).toEqual(
      new Set(
        ['ARM_1', 'ARM_2'].flatMap((arm) =>
          ['', '_TOP', '_MIDDLE', '_BOTTOM'].map((zone) => `SensorExpr ${arm}${zone}`),
        ),
      ),
    );
  });

  it('switch the white belly LEDs', () => {
    const leds = nodes(program('action.xml')).filter((node) => /LED_[34]/.test(node));
    expect(new Set(leds)).toEqual(
      new Set([
        'LedOnActionStmt LED_3',
        'LedOffActionStmt LED_3',
        'LedOnActionStmt LED_4',
        'LedOffActionStmt LED_4',
      ]),
    );
  });
});

describe('the BOB3 toolbox', () => {
  it('offers the belly LEDs as white LEDs and nothing of texts or lists', () => {
    const blocks = filterToolboxPlacements(manifest, preset, 'expert').map((p) => p.blockType);
    expect(blocks).toContain('robActions_led_switch');
    expect(blocks).not.toContain('robActions_serial_print');
    expect(
      blocks.filter((block) => block.startsWith('lists_') || block.startsWith('text_')),
    ).toEqual([]);
  });
});
