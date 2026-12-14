import * as fs from 'node:fs';
import * as path from 'node:path';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import { C } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { NepoProgram, NepoStmt } from '../index.js';
import {
  filterToolboxPlacements,
  generateStackMachineBytecode,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
  supportsNode,
  validateProgramAgainstConfiguration,
} from '../index.js';

const manifest = getRequiredPlatformManifest('rob3rta');
const preset = manifest.presetConfigurations[0].configuration;
const LEGACY_PROGRAMS = path.resolve(import.meta.dirname, 'fixtures/legacy_programs/rob3rta');
const FILES = fs.readdirSync(LEGACY_PROGRAMS).filter((file) => file.endsWith('.xml'));

/** The legacy program `file`, migrated and parsed. */
function program(file: string): NepoProgram {
  const xml = fs.readFileSync(path.join(LEGACY_PROGRAMS, file), 'utf8');
  return parseBlocklyWorkspaceToAst(migrateLegacyXml(xml, manifest.id).programWorkspace);
}

interface NodeSummary {
  kind: string;
  port?: string;
  dataType?: string;
  sensorType?: string;
}

/** The kinds, ports and types of the nodes of `program`, in the order of its JSON. */
function nodes(value: unknown): NodeSummary[] {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (typeof value !== 'object' || value === null) return [];
  const own =
    'kind' in value && typeof value.kind === 'string'
      ? [
          {
            kind: value.kind,
            ...('port' in value && typeof value.port === 'string' && { port: value.port }),
            ...('dataType' in value &&
              typeof value.dataType === 'string' && { dataType: value.dataType }),
            ...('sensorType' in value &&
              typeof value.sensorType === 'string' && { sensorType: value.sensorType }),
          },
        ]
      : [];
  return [...own, ...Object.values(value).flatMap(nodes)];
}

describe('legacy ROB3RTA programs', () => {
  it.each(FILES)('%s has only known blocks and validates', (file) => {
    const parsed = program(file);
    expect(nodes(parsed).filter((n) => n.kind.startsWith('Unknown'))).toEqual([]);
    const { diagnostics } = validateProgramAgainstConfiguration(parsed, preset, manifest);
    expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  });

  it('read the touch pads of the ears and wheels as touch sensors', () => {
    const touched = nodes(program('sensor_reads.xml'))
      .filter((n) => n.sensorType === 'TOUCH')
      .map((n) => n.port);
    expect(new Set(touched)).toEqual(
      new Set(['EAR_1', 'EAR_2', 'WHEEL_A', 'WHEEL_B', 'WHEEL_C', 'WHEEL_D']),
    );
  });

  it('light the head and belly LEDs, and remember a number', () => {
    const kinds = nodes(program('action.xml'));
    const ports = (kind: string) =>
      new Set(kinds.filter((n) => n.kind === kind).map((n) => n.port));
    expect(ports('LedOnActionStmt')).toEqual(new Set(['EYE_1', 'EYE_2', 'LED_3', 'LED_4']));
    expect(ports('LedOffActionStmt')).toEqual(new Set(['EYE_1', 'EYE_2', 'LED_3', 'LED_4']));
    expect(kinds.map((n) => n.kind)).toEqual(
      expect.arrayContaining(['RememberStmt', 'RecallExpr']),
    );
  });

  it('switch the belly LEDs on and off without a colour', () => {
    const xml = fs.readFileSync(path.join(LEGACY_PROGRAMS, 'action.xml'), 'utf8');
    const workspace = JSON.stringify(migrateLegacyXml(xml, manifest.id).programWorkspace);
    expect(workspace).not.toContain('actions_led_nibo');
    expect(workspace).toContain('"type":"robActions_led_switch"');
    // Whether each belly LED statement has a colour.
    const coloured = (value: unknown): boolean[] => {
      if (Array.isArray(value)) return value.flatMap(coloured);
      if (typeof value !== 'object' || value === null) return [];
      const own =
        'kind' in value &&
        value.kind === 'LedOnActionStmt' &&
        'port' in value &&
        typeof value.port === 'string' &&
        value.port.startsWith('LED_')
          ? ['color' in value && value.color !== undefined]
          : [];
      return [...own, ...Object.values(value).flatMap(coloured)];
    };
    const belly = coloured(program('action.xml'));
    expect(belly.length).toBeGreaterThan(0);
    expect(belly.every((hasColour) => !hasColour)).toBe(true);
  });

  it('send and receive infrared codes as numbers', () => {
    const ir = nodes(program('colours_message_functions.xml')).filter((n) =>
      n.kind.startsWith('Ir'),
    );
    expect(ir).toContainEqual({ kind: 'IrSendStmt', dataType: 'NUMBER' });
    expect(ir).toContainEqual({ kind: 'IrReceiveExpr', dataType: 'NUMBER' });
  });

  it('remember numbers in the simulation', () => {
    const opcodes = generateStackMachineBytecode(program('action.xml'), preset).ops.map(
      (op) => op.opc,
    );
    expect(opcodes).toContain(C.REMEMBER);
    expect(opcodes).toContain(C.RECALL);
  });

  it('note what the simulation only stands in for', () => {
    const notes = (file: string) =>
      validateProgramAgainstConfiguration(program(file), preset, manifest)
        .diagnostics.filter((d) => d.code === 'ROBOT_ONLY')
        .map((d) => d.messageI18nKey);
    expect(notes('colours_message_functions.xml')).toContain('VALIDATION_ROBOT_ONLY_IR_CODE');
    expect(notes('sensor_reads.xml')).toContain('VALIDATION_ROBOT_ONLY_CODE_PAD');
    expect(notes('action.xml')).toEqual([]);
  });
});

describe('the ROB3RTA toolbox', () => {
  const blocks = (tier: 'beginner' | 'expert') =>
    filterToolboxPlacements(manifest, preset, tier).map((p) => p.blockType);

  it('has the blocks of its LEDs, touch pads and sensors for beginners', () => {
    expect(blocks('beginner')).toEqual(
      expect.arrayContaining([
        'robActions_led_on',
        'robActions_led_off',
        'robActions_led_switch',
        'robSensors_touch_getSample',
        'robSensors_infrared_getSample',
        'robSensors_code_getSample',
        'robSensors_timer_getSample',
      ]),
    );
    // The Calliope's pins and the mBot's text messages are no parts of the ROB3RTA.
    expect(blocks('expert')).not.toContain('robSensors_pintouch_getSample');
    expect(blocks('expert')).not.toContain('robCommunication_ir_sendBlock');
  });

  it('remembers numbers and sends codes for experts', () => {
    expect(blocks('expert')).toEqual(
      expect.arrayContaining([
        'bob3Actions_remember',
        'bob3Actions_recall',
        'bob3Communication_sendBlock',
        'bob3Communication_receiveBlock',
      ]),
    );
    expect(blocks('beginner')).not.toContain('bob3Actions_remember');
  });

  it('has no texts, lists or serial output, which the robot lacks', () => {
    const offered = filterToolboxPlacements(manifest, preset, 'expert');
    expect(offered.filter((p) => p.category === 'TEXT' || p.category === 'LISTS')).toEqual([]);
    expect(offered.map((p) => p.blockType)).not.toContain('robActions_serial_print');
    expect(offered.map((p) => p.blockType)).not.toContain('robControls_forEach');
  });

  it('marks serial output as unsupported on the robot', () => {
    const meta = { blockId: 'b', blockType: 'robActions_serial_print' };
    const print: NepoStmt = {
      kind: 'SerialWriteActionStmt',
      meta,
      value: { kind: 'StringConst', meta, value: 'Hallo' },
    };
    expect(supportsNode(manifest.targetLanguage, print, manifest.codegen)).toBe(false);
  });
});
