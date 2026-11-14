import { t } from '@edulab/i18n';
import type { ExtensionId, RobotId } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import { isPxtExtensionAvailable, loadMakeCodeExtensionFromFiles } from '../index.js';

describe('@edulab/extensions-pxt', () => {
  it('parses pxt.json + edulab.json (with metadata inheritance), TypeScript //% block annotations, subcategories, enums, and _locales', () => {
    const ext = loadMakeCodeExtensionFromFiles({
      'pxt.json': JSON.stringify({
        name: 'pxt-callibot',
        version: '2.1.0',
        description: 'Knotech Calli:bot 2 MakeCode Extension',
        license: 'MIT',
        files: ['main.ts'],
      }),
      'edulab.json': JSON.stringify({
        supportedRobots: ['calliope2017NoBlue', 'calliopev3'],
        configComponent: {
          blockType: 'robConf_callibot2',
          componentType: 'CALLIBOT',
          pins: [],
        },
      }),
      'main.ts': `
export enum C2Motor {
    //% block="left"
    Left = 0,
    //% block="right"
    Right = 1,
    //% block="both"
    Both = 2
}

//% color="#008060" icon="\\uf1b9" block="Calli:bot 2"
namespace callibot2 {
    //% blockId=c2_motor block="set motor %motor at speed %speed %"
    //% subcategory="Drive"
    //% speed.min=-100 speed.max=100 speed.defl=50
    export function motor(motor: C2Motor, speed: number): void {
    }

    //% blockId=c2_distance block="ultrasonic distance (cm)"
    //% advanced=true
    export function readDistance(): number {
        return 0;
    }
}
`,
      '_locales/de/pxt-callibot-strings.json': JSON.stringify({
        'callibot2.motor|block': 'setze Motor %motor mit Tempo %speed %',
      }),
    });

    // Inherited from pxt.json when omitted in edulab.json
    expect(ext.version).toBe('2.1.0');
    expect(ext.license).toBe('MIT');
    expect(ext.description).toBe('Knotech Calli:bot 2 MakeCode Extension');

    // Custom category defined from namespace
    expect(ext.customCategories).toHaveLength(1);
    expect(ext.customCategories[0].id).toBe('CALLIBOT2');
    expect(ext.customCategories[0].colour).toBe('#008060');

    // Blocks parsed with single-level subcategory & tier
    expect(ext.blocks).toHaveLength(2);
    const motorBlock = ext.blocks[0];
    expect(motorBlock.blockType).toBe('pxt_c2_motor');
    expect(motorBlock.placement.category).toBe('CALLIBOT2');
    expect(motorBlock.placement.subcategory).toBe('Drive');
    expect(motorBlock.placement.tier).toBe('beginner');
    expect(motorBlock.parameters).toHaveLength(2);
    expect(motorBlock.parameters[0].paramType).toBe('enum');
    expect(motorBlock.enumOptions.C2Motor).toEqual([
      ['left', 'Left'],
      ['right', 'Right'],
      ['both', 'Both'],
    ]);

    const distBlock = ext.blocks[1];
    expect(distBlock.blockType).toBe('pxt_c2_distance');
    expect(distBlock.isReporter).toBe(true);
    expect(distBlock.placement.tier).toBe('expert');

    // Localized German string registered in @edulab/i18n
    expect(t('PXT_PXT-CALLIBOT_callibot2_motor_block', undefined, 'de')).toBe(
      'setze Motor %motor mit Tempo %speed %',
    );
  });

  it('makes extensions available for the supported robots that support MakeCode extensions', () => {
    const robot = (id: RobotId, supportedExtensions: ExtensionId[]) => ({
      id,
      supportedExtensions,
    });
    const onlyCalliope = { supportedRobots: ['calliopev3' as const] };
    expect(isPxtExtensionAvailable(onlyCalliope, robot('calliopev3', ['pxt']))).toBe(true);
    expect(isPxtExtensionAvailable(onlyCalliope, robot('microbit', ['pxt']))).toBe(false);
    expect(isPxtExtensionAvailable({}, robot('microbit', ['pxt']))).toBe(true);
    expect(isPxtExtensionAvailable({}, robot('ev3lejosv1', ['nn']))).toBe(false);
  });
});
