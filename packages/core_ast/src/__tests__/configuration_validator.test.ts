import * as fs from 'node:fs';
import { t } from '@edulab/i18n';
import { ALL_ROBOT_PLATFORMS } from '@edulab/platforms';
import type {
  ConfigComponentInstance,
  ConfigurationModel,
  RobotPluginManifest,
} from '@edulab/protocol';
import {
  canAddComponent,
  componentTypeDef,
  connectorOptions,
  isRobotId,
  suggestComponent,
} from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import { migrateLegacyXml, validateConfiguration } from '../index.js';

function manifestOf(id: string): RobotPluginManifest {
  const manifest = ALL_ROBOT_PLATFORMS.find((m) => m.id === id);
  if (!manifest) throw new Error(`No manifest ${id}`);
  return manifest;
}

function presetOf(manifest: RobotPluginManifest): ConfigurationModel {
  const preset = manifest.presetConfigurations.find((p) => p.isDefault);
  if (!preset) throw new Error(`No default preset for ${manifest.id}`);
  return preset.configuration;
}

function component(
  name: string,
  componentType: string,
  connections: Record<string, string>,
): ConfigComponentInstance {
  return { id: name, name, componentType, isBuiltin: false, connections, properties: {} };
}

function withComponents(
  config: ConfigurationModel,
  ...components: ConfigComponentInstance[]
): ConfigurationModel {
  const added = Object.fromEntries(components.map((c) => [c.name, c]));
  return { ...config, components: { ...config.components, ...added } };
}

function codes(config: ConfigurationModel, manifest: RobotPluginManifest): string[] {
  return validateConfiguration(config, manifest).map((d) => d.code);
}

describe('configuration validation', () => {
  const ev3 = manifestOf('ev3dev');
  const spike = manifestOf('spike');

  it('accepts every preset of every robot', () => {
    for (const manifest of ALL_ROBOT_PLATFORMS) {
      for (const preset of manifest.presetConfigurations) {
        expect(
          validateConfiguration(preset.configuration, manifest),
          `${manifest.id}/${preset.id}`,
        ).toEqual([]);
      }
    }
  });

  it('accepts components only on connectors of the right kind', () => {
    const preset = presetOf(ev3);
    expect(codes(withComponents(preset, component('A', 'MOTOR', { PORT: 'A' })), ev3)).toEqual([]);
    expect(codes(withComponents(preset, component('M', 'MOTOR', { PORT: '1' })), ev3)).toContain(
      'CONNECTOR_WRONG',
    );
    expect(codes(withComponents(preset, component('T', 'TOUCH', { PORT: 'A' })), ev3)).toContain(
      'CONNECTOR_WRONG',
    );
  });

  it('accepts sound and compass sensors on the sensor ports of the EV3', () => {
    const preset = presetOf(ev3);
    const { '1': _touch, ...others } = preset.components;
    const freed: ConfigurationModel = { ...preset, components: others };
    for (const type of ['SOUND', 'COMPASS']) {
      expect(codes(withComponents(freed, component('1', type, { PORT: '1' })), ev3)).toEqual([]);
      expect(codes(withComponents(freed, component('1', type, { PORT: 'A' })), ev3)).toContain(
        'CONNECTOR_WRONG',
      );
    }
  });

  it('accepts every component type on every port of universal ports', () => {
    const empty: ConfigurationModel = { robot: 'spike', components: {} };
    for (const type of ['MOTOR', 'COLOR', 'ULTRASONIC', 'TOUCH']) {
      for (const port of ['A', 'B', 'C', 'D', 'E', 'F']) {
        expect(codes(withComponents(empty, component('X', type, { PORT: port })), spike)).toEqual(
          [],
        );
      }
    }
  });

  it('reports connectors taken twice, naming both components', () => {
    const config = withComponents(presetOf(spike), component('E', 'COLOR', { PORT: 'C' }));
    const overlaps = validateConfiguration(config, spike).filter(
      (d) => d.code === 'OVERLAPPING_PORTS',
    );
    expect(overlaps.map((d) => d.componentNames)).toEqual([['C', 'E']]);
  });

  it('checks that a drive names the ports of configured motors', () => {
    const preset = presetOf(spike);
    const drive = (left: string, right: string) =>
      withComponents(
        preset,
        component('_D', 'DIFFERENTIALDRIVE', { MOTOR_L: left, MOTOR_R: right }),
      );
    expect(codes(drive('A', 'B'), spike)).toEqual([]);
    expect(codes(drive('A', 'E'), spike)).toEqual(['REFERENCE_MISSING']);
    expect(codes(drive('A', 'A'), spike)).toEqual(['OVERLAPPING_PORTS']);
    expect(
      codes(
        withComponents(
          preset,
          component('_E', 'DIFFERENTIALDRIVE', { MOTOR_L: 'A', MOTOR_R: 'B' }),
        ),
        spike,
      ),
    ).toEqual(['TOO_MANY_COMPONENTS']);
  });

  it('reports unknown types, unknown connectors, and missing connections', () => {
    const preset = presetOf(ev3);
    expect(codes(withComponents(preset, component('L', 'LED', { PORT: 'A' })), ev3)).toEqual([
      'UNKNOWN_COMPONENT',
    ]);
    expect(codes(withComponents(preset, component('5', 'TOUCH', { PORT: '5' })), ev3)).toEqual([
      'MISSING_PIN',
    ]);
    expect(codes(withComponents(preset, component('T', 'TOUCH', {})), ev3)).toEqual([
      'MISSING_CONNECTION',
    ]);
  });

  it('keeps components it reports', () => {
    const config = withComponents(presetOf(ev3), component('M', 'MOTOR', { PORT: '1' }));
    validateConfiguration(config, ev3);
    expect(config.components.M?.connections).toEqual({ PORT: '1' });
  });
});

describe('connection helpers', () => {
  const ev3 = manifestOf('ev3dev');
  const spike = manifestOf('spike');

  it('suggests free connectors of the right kind, named after the connector', () => {
    const hardware = ev3.hardware;
    if (!hardware) throw new Error('EV3 has a hardware catalogue');
    const preset = presetOf(ev3);
    const motor = suggestComponent(hardware, 'MOTOR', preset);
    expect(motor?.connections).toEqual({ PORT: 'A' });
    expect(motor?.name).toBe('A');
    // All four sensor ports are taken in the preset.
    expect(suggestComponent(hardware, 'TOUCH', preset)).toBeUndefined();
  });

  it('prefers the default connector and falls back to a free one', () => {
    const hardware = spike.hardware;
    if (!hardware) throw new Error('Spike has a hardware catalogue');
    const empty: ConfigurationModel = { robot: 'spike', components: {} };
    expect(suggestComponent(hardware, 'COLOR', empty)?.connections).toEqual({ PORT: 'C' });
    expect(suggestComponent(hardware, 'COLOR', presetOf(spike))?.connections).toEqual({
      PORT: 'E',
    });
  });

  it('offers connectors with the components that use them', () => {
    const hardware = ev3.hardware;
    const slot = hardware && componentTypeDef(hardware, 'TOUCH')?.slots[0];
    if (!hardware || !slot) throw new Error('EV3 touch sensors have a port');
    const options = connectorOptions(hardware, slot, presetOf(ev3), '1');
    expect(options.map((o) => [o.connector.id, o.takenBy])).toEqual([
      ['1', undefined],
      ['2', '2'],
      ['3', '3'],
      ['4', '4'],
    ]);
  });

  it('offers a drive only the ports of configured motors, and only once', () => {
    const hardware = spike.hardware;
    const drive = hardware && componentTypeDef(hardware, 'DIFFERENTIALDRIVE');
    const slot = drive?.slots[0];
    if (!hardware || !drive || !slot) throw new Error('Spike has a drive');
    const options = connectorOptions(hardware, slot, presetOf(spike));
    expect(options.map((o) => o.connector.id)).toEqual(['A', 'B']);
    expect(canAddComponent(drive, presetOf(spike))).toBe(false);
  });

  it('names every component type, slot, and connector in English', () => {
    for (const manifest of ALL_ROBOT_PLATFORMS) {
      for (const def of manifest.hardware?.componentTypes ?? []) {
        expect(t(`COMPONENT_${def.type}`), manifest.id).not.toBe(`COMPONENT_${def.type}`);
        for (const slot of def.slots) {
          expect(t(`CONNECTION_${slot.key}`), manifest.id).not.toBe(`CONNECTION_${slot.key}`);
        }
      }
    }
  });

  it('translates every message key of every manifest into English', () => {
    for (const manifest of ALL_ROBOT_PLATFORMS) {
      const keys = [
        ...manifest.transports.map((transport) => transport.labelI18nKey),
        ...manifest.customCategories.map((category) => category.nameI18nKey),
        ...manifest.presetConfigurations.flatMap((preset) => [
          preset.nameI18nKey,
          preset.descriptionI18nKey,
        ]),
        ...(manifest.hardware?.connectors ?? []).map((connector) => connector.labelI18nKey),
      ];
      for (const key of keys) {
        if (key !== undefined) expect(t(key), manifest.id).not.toBe(key);
      }
    }
  });
});

describe('legacy configurations', () => {
  const fixtures = new URL('./fixtures/legacy_configurations/', import.meta.url);
  const fixture = (robot: string): string =>
    fs.readFileSync(new URL(`${robot}.xml`, fixtures), 'utf8');

  it('migrates the legacy default configuration of every robot without errors', () => {
    const robots = fs.readdirSync(fixtures).map((file) => file.replace(/\.xml$/, ''));
    expect(robots.length).toBeGreaterThan(15);
    for (const robot of robots) {
      const manifest = manifestOf(robot);
      if (!isRobotId(robot)) throw new Error(`No robot ${robot}`);
      const { configuration } = migrateLegacyXml(fixture(robot), robot);
      expect(validateConfiguration(configuration, manifest), robot).toEqual([]);
    }
  });

  it('migrates the legacy SPIKE default with the catalogue', () => {
    const spike = manifestOf('spike');
    const { configuration } = migrateLegacyXml(fixture('spike'), 'spike');
    const { components } = configuration;
    expect(components.MA?.connections).toEqual({ PORT: 'A' });
    expect(components.F?.componentType).toBe('COLOR');
    expect(components.L?.connections).toEqual({ PORT: 'LEFT' });
    expect(components._D?.connections).toEqual({ MOTOR_L: 'A', MOTOR_R: 'B' });
    expect(components._D?.properties).toEqual({
      BRICK_WHEEL_DIAMETER: '5.6',
      BRICK_TRACK_WIDTH: '11.5',
    });
    expect(validateConfiguration(configuration, spike)).toEqual([]);
  });

  it('gives legacy EV3 motors all their settings and reads other power consumers', () => {
    const ev3 = manifestOf('ev3dev');
    const xml = fixture('ev3dev')
      .replace(
        '<value name="MB">',
        '<value name="MA"><block type="robBrick_motor_middle" id="m"></block></value>' +
          '<value name="MD"><block type="robBrick_actor" id="o"></block></value>' +
          '<value name="MB">',
      )
      .replace('<field name="MOTOR_REVERSE">OFF</field>', '<field name="MOTOR_REVERSE">ON</field>');
    const { configuration } = migrateLegacyXml(xml, 'ev3dev');
    const { components } = configuration;
    expect(components.A?.properties).toEqual({
      MOTOR_TYPE: 'MEDIUM',
      MOTOR_REGULATION: 'TRUE',
      MOTOR_REVERSE: 'OFF',
      MOTOR_DRIVE: 'NONE',
    });
    expect(components.D?.componentType).toBe('MOTOR');
    expect(components.D?.properties.MOTOR_TYPE).toBe('OTHER');
    expect(components.B?.properties).toEqual({
      MOTOR_TYPE: 'LARGE',
      MOTOR_REGULATION: 'TRUE',
      MOTOR_REVERSE: 'ON',
      MOTOR_DRIVE: 'RIGHT',
    });
    expect(validateConfiguration(configuration, ev3)).toEqual([]);
  });

  it('reports component settings the robot does not offer', () => {
    const ev3 = manifestOf('ev3dev');
    const config = structuredClone(presetOf(ev3));
    const motor = config.components.B;
    if (!motor) throw new Error('No motor B');
    motor.properties.MOTOR_TYPE = 'HUGE';
    expect(validateConfiguration(config, ev3)).toMatchObject([
      {
        code: 'PROPERTY_INVALID',
        componentNames: ['B'],
        messageParams: { component: 'B', value: 'HUGE' },
      },
    ]);
  });

  it('suggests new components with the default settings of their type', () => {
    const ev3 = manifestOf('ev3dev');
    const hardware = ev3.hardware;
    if (!hardware) throw new Error('No catalogue');
    expect(suggestComponent(hardware, 'MOTOR', presetOf(ev3))?.properties).toEqual({
      MOTOR_TYPE: 'LARGE',
      MOTOR_REGULATION: 'TRUE',
      MOTOR_REVERSE: 'OFF',
      MOTOR_DRIVE: 'NONE',
    });
  });

  it('keeps and reports legacy components of unknown types', () => {
    const ev3 = manifestOf('ev3dev');
    // The NXT light sensor.
    const xml = fixture('ev3dev').replace('robBrick_touch', 'robBrick_light');
    const { configuration } = migrateLegacyXml(xml, 'ev3dev');
    expect(configuration.components['1']?.componentType).toBe('LIGHT');
    expect(configuration.components['1']?.connections).toEqual({ PORT: '1' });
    expect(codes(configuration, ev3)).toEqual(['UNKNOWN_COMPONENT']);
  });

  it('migrates the HiTechnic sensors of the EV3', () => {
    const ev3 = manifestOf('ev3dev');
    const xml = fixture('ev3dev')
      .replace('robBrick_touch', 'robBrick_HiTechnic_colour')
      .replace('robBrick_gyro', 'robBrick_irseeker');
    const { components } = migrateLegacyXml(xml, 'ev3dev').configuration;
    expect(components['1']?.componentType).toBe('HT_COLOR');
    expect(components['2']?.componentType).toBe('IRSEEKER');
    expect(validateConfiguration(migrateLegacyXml(xml, 'ev3dev').configuration, ev3)).toEqual([]);
  });

  it('migrates the legacy EV3 default with the catalogue', () => {
    const ev3 = manifestOf('ev3dev');
    const { configuration } = migrateLegacyXml(fixture('ev3dev'), 'ev3dev');
    const { components } = configuration;
    const configured = Object.values(components).filter((c) => !c.isBuiltin);
    expect(configured.map((c) => c.name).sort()).toEqual(['1', '2', '3', '4', 'B', 'C']);
    // The brick's own parts, which legacy configurations leave out.
    expect(components._B?.componentType).toBe('SPEAKER');
    expect(components.ENTER?.componentType).toBe('KEYS');
    expect(components['3']?.componentType).toBe('COLOR');
    expect(components.B?.connections).toEqual({ PORT: 'B' });
    expect(components.B?.properties.MOTOR_DRIVE).toBe('RIGHT');
    expect(components.B?.properties.MOTOR_TYPE).toBe('LARGE');
    expect(validateConfiguration(configuration, ev3)).toEqual([]);
  });

  it('keeps the size of legacy EV3 motors', () => {
    const xml = fixture('ev3dev').replace('robBrick_motor_big', 'robBrick_motor_middle');
    const { components } = migrateLegacyXml(xml, 'ev3dev').configuration;
    const types = Object.values(components)
      .filter((c) => c.componentType === 'MOTOR')
      .map((c) => c.properties.MOTOR_TYPE)
      .sort();
    expect(types).toEqual(['LARGE', 'MEDIUM']);
  });
});

describe('connectors with the same ID', () => {
  it('resolve to the connector that fits the slot', () => {
    const calliope = manifestOf('calliope2017');
    const preset = presetOf(calliope);
    const motor = component('MA', 'MOTOR', { PORT: 'A' });
    // Button A and motor port A are different connectors.
    expect(codes(withComponents(preset, motor), calliope)).toEqual([]);
    const legacy = migrateLegacyXml(
      `<block_set xmlns="http://de.fhg.iais.roberta.blockly" robottype="calliope" xmlversion="3.1">
  <instance x="0" y="0">
    <block id="u" type="robConf_ultrasonic"><field name="NAME">U</field><field name="PIN1">1</field></block>
  </instance>
</block_set>`,
      'calliope2017',
    ).configuration;
    // Legacy XML stored A1 as 1 for this sensor.
    expect(legacy.components.U?.connections).toEqual({ PORT: '5' });
  });

  it('reports the timer conflict of the Uno', () => {
    const uno = manifestOf('uno');
    const config = withComponents(
      { robot: 'uno', components: {} },
      component('B', 'BUZZER', { PORT: '5' }),
      component('S', 'SERVO', { PORT: '8' }),
      component('I', 'INFRARED', { PORT: '11' }),
    );
    expect(codes(config, uno)).toEqual(['CONFLICTING_COMPONENTS']);
    expect(codes(config, manifestOf('mega'))).toEqual([]);
  });
});
