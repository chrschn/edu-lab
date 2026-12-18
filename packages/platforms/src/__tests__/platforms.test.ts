import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  CapabilitySchema,
  CODEGEN_RUNTIME_LANGUAGES,
  ComponentTypeSchema,
  ConnectionKeySchema,
  isComponentType,
  ROBOT_IDS,
  RobotPluginManifestSchema,
  StandardCategorySchema,
} from '@edulab/protocol';
import { PlatformAvailabilityConfigSchema } from '@edulab/protocol';
import { EN_MESSAGES } from '@edulab/i18n';
import { afterEach, describe, expect, it } from 'vitest';
import { measureChassisSvg } from '../../scripts/svg_geometry.js';
import { validateAllPlatformSvgAssets, validateRobotViews } from '../../scripts/validate_svg.js';
import {
  ALL_ROBOT_PLATFORMS,
  AVR_TARGETS,
  avrTarget,
  COLOUR_PALETTES,
  EV3_PICTURES,
  getDefaultPlatformId,
  getLoadablePlatforms,
  getPlatformManifest,
  getPlatformVisibility,
  getPresetConfiguration,
  getRequiredPlatformManifest,
  getVisiblePlatforms,
  MOBILE_DIFF_DRIVE_SVG_IDS,
  paletteColourNames,
  resetPlatformAvailability,
  setPlatformAvailability,
  SIM_BACKGROUNDS,
  simBackgroundsFor,
} from '../index.js';

describe('@edulab/platforms', () => {
  it('gives each preset component every declared property, with an offered value', () => {
    const problems: string[] = [];
    for (const manifest of ALL_ROBOT_PLATFORMS) {
      for (const preset of manifest.presetConfigurations) {
        for (const comp of Object.values(preset.configuration.components)) {
          const def = manifest.hardware?.componentTypes.find((d) => d.type === comp.componentType);
          for (const prop of def?.properties ?? []) {
            const value = comp.properties[prop.key];
            if (!prop.options.some((option) => option.value === value)) {
              problems.push(`${manifest.id}/${preset.id}/${comp.name}: ${prop.key}=${value}`);
            }
          }
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('labels component properties and their values with existing messages', () => {
    const keys = ALL_ROBOT_PLATFORMS.flatMap((m) =>
      (m.hardware?.componentTypes ?? []).flatMap((def) =>
        (def.properties ?? []).flatMap((prop) => [
          prop.labelI18nKey,
          ...prop.options.map((option) => option.labelI18nKey),
        ]),
      ),
    );
    expect(keys.length).toBeGreaterThan(0);
    expect(keys.filter((key) => !(key in EN_MESSAGES))).toEqual([]);
  });

  it('has exactly one manifest per robot ID', () => {
    expect(ALL_ROBOT_PLATFORMS.map((m) => m.id).sort()).toEqual([...ROBOT_IDS].sort());
  });

  it('generates code for each robot with a runtime of its target language', () => {
    for (const manifest of ALL_ROBOT_PLATFORMS) {
      expect(CODEGEN_RUNTIME_LANGUAGES[manifest.codegen.runtime], manifest.id).toBe(
        manifest.targetLanguage,
      );
    }
  });

  it('only builds in supported extensions', () => {
    for (const manifest of ALL_ROBOT_PLATFORMS) {
      for (const ext of manifest.builtinExtensions ?? []) {
        expect(manifest.supportedExtensions, manifest.id).toContain(ext);
      }
    }
  });

  it('registers a manifest per robot ID and validates every manifest against Zod schema', () => {
    expect(ALL_ROBOT_PLATFORMS).toHaveLength(ROBOT_IDS.length);
    const ids = new Set<string>();
    for (const manifest of ALL_ROBOT_PLATFORMS) {
      const parsed = RobotPluginManifestSchema.safeParse(manifest);
      expect(parsed.success, `Manifest ${manifest.id} failed validation`).toBe(true);
      ids.add(manifest.id);
    }
    // Verify retired platforms are absent
    expect(ids.has('nao')).toBe(false);
    expect(ids.has('sensebox')).toBe(false);
    expect(ids.has('nxt')).toBe(false);
    expect(ids.has('ev3c4ev3')).toBe(false);

    // Verify key retained & new platforms
    expect(ids.has('calliope2016')).toBe(true);
    expect(ids.has('calliope2017')).toBe(true);
    expect(ids.has('calliope2017NoBlue')).toBe(true);
    expect(ids.has('calliopev3')).toBe(true);
    expect(ids.has('bob3')).toBe(true);
    expect(ids.has('rob3rta')).toBe(true);
    expect(ids.has('festobionic')).toBe(true);
    expect(ids.has('festobionicflower')).toBe(true);
    expect(ids.has('festobionicv2')).toBe(true);
  });

  it('supports Calli:bot 2 preset configuration with custom chassis SVG on Calliope revisions', () => {
    const preset = getPresetConfiguration('calliope2017NoBlue', 'Callibot2');
    expect(preset.id).toBe('callibot2');
    expect(preset.chassis?.file).toBe('callibot2.svg');
    expect(preset.configuration.components.CALLIBOT?.componentType).toBe('CALLIBOT');
  });

  it('validates all SVG anchor IDs against chassis SVG assets', () => {
    const assetsDir = path.resolve(__dirname, '../../assets');
    const res = validateAllPlatformSvgAssets(assetsDir);
    expect(res.errors).toEqual([]);
    expect(res.valid).toBe(true);
  });

  it('measures the real size, wheel pivot, outline, and sensor positions of a chassis SVG', () => {
    const svg = (
      size: string,
    ) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 200" ${size}>
      <g id="robot-chassis">
        <!-- <rect id="wheel-left"/> -->
        <rect x="10" y="20" width="80" height="160"/>
        <g transform="translate(0 50)">
          <rect id="wheel-left" x="0" y="0" width="10" height="20"/>
          <rect id="wheel-right" x="90" y="0" width="10" height="20"/>
        </g>
        <circle id="sensor-touch-front" cx="50" cy="10" r="10"/>
      </g>
    </svg>`;
    // Pivot at (50, 60) in SVG units, 0.1 cm per unit
    expect(
      measureChassisSvg(svg('width="10cm" height="20cm"'), MOBILE_DIFF_DRIVE_SVG_IDS),
    ).toMatchObject({
      widthCm: 10,
      lengthCm: 20,
      pivotXCm: 5,
      pivotYCm: 6,
      // Center of the bumper, 5 cm ahead of the pivot; absent candidates are left out
      sensors: { 'sensor-touch-front': { forward: 5, right: 0 } },
    });
    // A touch sensor's outline is its drawn shape: a circle of 1 cm radius around its center
    const bumper =
      measureChassisSvg(svg('width="10cm" height="20cm"'), MOBILE_DIFF_DRIVE_SVG_IDS).sensors[
        'sensor-touch-front'
      ]?.outline ?? [];
    expect(Math.max(...bumper.map(([f]) => f))).toBeCloseTo(6, 1);
    expect(Math.min(...bumper.map(([f]) => f))).toBeCloseTo(4, 1);
    expect(Math.max(...bumper.map(([, r]) => r))).toBeCloseTo(1, 1);

    const outline = (hiddenIds: string[]) => {
      const g = measureChassisSvg(
        svg('width="10cm" height="20cm"'),
        MOBILE_DIFF_DRIVE_SVG_IDS,
        hiddenIds,
      );
      return {
        front: Math.max(...g.outline.map(([f]) => f)),
        right: Math.max(...g.outline.map(([, r]) => r)),
      };
    };
    // Exact up to the outline simplification tolerance
    expect(outline([]).front).toBeCloseTo(6, 1);
    expect(outline([]).right).toBeCloseTo(5, 1);
    expect(outline(['sensor-touch-front']).front).toBeCloseTo(4, 1);

    expect(() =>
      measureChassisSvg(svg('width="100" height="200"'), MOBILE_DIFF_DRIVE_SVG_IDS),
    ).toThrow(/in cm/);
    expect(() =>
      measureChassisSvg(svg('width="10cm" height="10cm"'), MOBILE_DIFF_DRIVE_SVG_IDS),
    ).toThrow(/aspect ratio/);
  });

  it('takes the heading of ultrasonic sensors from their rotation in the chassis SVG', () => {
    const svg = (ultrasonic: string) => `<svg xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 100 200" width="10cm" height="20cm">
      <g id="robot-chassis">
        <rect x="10" y="20" width="80" height="160"/>
        <rect id="wheel-left" x="0" y="50" width="10" height="20"/>
        <rect id="wheel-right" x="90" y="50" width="10" height="20"/>
        ${ultrasonic}
      </g>
    </svg>`;
    // Pivot at (50, 60) in SVG units, 0.1 cm per unit
    const g = measureChassisSvg(
      svg(`<g transform="translate(20 20)">
          <g id="sensor-ultrasonic-left" transform="rotate(-30)">
            <rect x="-5" y="-2" width="10" height="4"/>
          </g>
        </g>
        <g id="sensor-ultrasonic-rear" transform="translate(50 190) rotate(180)"/>
        <g id="sensor-ultrasonic-center" transform="matrix(2 0 0 2 50 10)"/>`),
      MOBILE_DIFF_DRIVE_SVG_IDS,
    );
    expect(g.sensors['sensor-ultrasonic-left']).toEqual({
      forward: 4,
      right: -3,
      headingRad: -0.5236,
    });
    expect(g.sensors['sensor-ultrasonic-rear']).toEqual({
      forward: -13,
      right: 0,
      headingRad: 3.1416,
    });
    expect(g.sensors['sensor-ultrasonic-center']?.headingRad).toBe(0);

    // Without a rotation, the direction an ultrasonic sensor faces is undefined
    expect(() =>
      measureChassisSvg(
        svg('<g id="sensor-ultrasonic-center" transform="translate(50 10)"/>'),
        MOBILE_DIFF_DRIVE_SVG_IDS,
      ),
    ).toThrow(/sensor-ultrasonic-center.*rotate\(0\)/);
  });

  it('pre-fills mandatory block inputs with the legacy lab toolbox defaults', () => {
    const ev3 = getRequiredPlatformManifest('ev3dev');
    const defaultsOf = (blockType: string) =>
      ev3.programmingBlocks.find((p) => p.blockType === blockType)?.defaultInputs;
    const shadowNum = (value: number) => ({
      shadow: { type: 'math_number', fields: { NUM: value } },
    });

    expect(defaultsOf('robActions_motorDiff_on_for')).toEqual({
      POWER: shadowNum(30),
      DISTANCE: shadowNum(20),
    });
    expect(defaultsOf('robActions_motorDiff_turn_for')).toEqual({
      POWER: shadowNum(30),
      DEGREE: shadowNum(20),
    });
    expect(defaultsOf('robActions_play_tone')).toEqual({
      FREQUENCE: shadowNum(300),
      DURATION: shadowNum(100),
    });
    expect(defaultsOf('robControls_wait_time')).toEqual({ WAIT: shadowNum(500) });
  });

  it('offers the legacy colour palette of each robot family as preset colour pickers', () => {
    const paletteOf = (robotId: string) =>
      getRequiredPlatformManifest(robotId)
        .programmingBlocks.filter((p) => p.blockType === 'robColour_picker')
        .map((p) => p.defaultFields?.COLOUR);

    expect(paletteOf('calliope2017NoBlue')).toEqual(COLOUR_PALETTES.standard);
    expect(paletteOf('ev3dev')).toEqual(COLOUR_PALETTES.ev3);
    expect(paletteOf('bob3')).toEqual(COLOUR_PALETTES.bob3);
    expect(paletteOf('spike')).toEqual(COLOUR_PALETTES.spike);
    expect(paletteOf('rcj')).toEqual(COLOUR_PALETTES.rcj);
    expect(paletteOf('wedo')).toEqual(COLOUR_PALETTES.wedo);
    expect(paletteOf('joycar')).toEqual(COLOUR_PALETTES.bright);
  });

  it('names every colour of each robot palette', () => {
    const unnamed = ALL_ROBOT_PLATFORMS.filter((manifest) => {
      const palette = manifest.programmingBlocks
        .filter((p) => p.blockType === 'robColour_picker')
        .map((p) => String(p.defaultFields?.COLOUR));
      return palette.length > 0 && !paletteColourNames(palette);
    }).map((manifest) => manifest.id);
    expect(unnamed).toEqual([]);
  });

  it('pre-fills colour inputs only with colours of the robot palette', () => {
    const problems: string[] = [];
    for (const manifest of ALL_ROBOT_PLATFORMS) {
      const palette = new Set(
        manifest.programmingBlocks
          .filter((p) => p.blockType === 'robColour_picker')
          .map((p) => p.defaultFields?.COLOUR),
      );
      if (palette.size <= 1) continue;
      for (const p of manifest.programmingBlocks) {
        for (const [, colour] of JSON.stringify(p.defaultInputs ?? {}).matchAll(
          /"COLOUR":"(#[0-9a-fA-F]{6})"/g,
        )) {
          if (!palette.has(colour)) problems.push(`${manifest.id}: ${p.blockType} ${colour}`);
        }
      }
    }
    expect(problems).toEqual([]);
    const ledColour = getRequiredPlatformManifest('spike').programmingBlocks.find(
      (p) => p.blockType === 'robActions_led_on',
    )?.defaultInputs?.COLOR;
    expect(ledColour).toEqual({
      shadow: { type: 'robColour_picker', fields: { COLOUR: '#fa010c' } },
    });
  });

  it('offers the simulation backgrounds of each robot', () => {
    const backgroundIds = (robotId: string) =>
      simBackgroundsFor(getRequiredPlatformManifest(robotId)).map((b) => b.id);
    expect(backgroundIds('ev3dev')).toEqual([
      'simple',
      'draw',
      'roberta',
      'rescue',
      'blank',
      'math',
      'simple_small',
    ]);
    expect(backgroundIds('movePybricks')).toEqual([
      'simple_small',
      'simple',
      'draw',
      'roberta',
      'rescue',
      'blank',
      'math',
    ]);
    expect(backgroundIds('edisonv3')).toEqual(['simple_edison', 'draw', 'rescue', 'math']);
    expect(backgroundIds('robotino')).toEqual(['square', 'maze']);
    for (const [id, background] of Object.entries(SIM_BACKGROUNDS)) {
      expect(background.id).toBe(id);
    }
  });
});

const ROBOT_VIEWS_DIR = path.resolve(__dirname, '../../assets/robot_views');

describe('validateRobotViews', () => {
  it('accepts the robot views', () => {
    expect(validateRobotViews(ROBOT_VIEWS_DIR)).toEqual([]);
  });

  it('reports a matrix with a wrong number of LEDs and missing elements', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'robot-views-'));
    try {
      fs.cpSync(ROBOT_VIEWS_DIR, dir, { recursive: true });
      const spike = path.join(dir, 'spike.svg');
      fs.writeFileSync(
        spike,
        fs
          .readFileSync(spike, 'utf8')
          .replace(/<rect x="65" y="55"[^>]*\/>/, '')
          .replace('id="left"', 'id="leftButton"'),
      );
      expect(validateRobotViews(dir)).toEqual([
        'spikePybricks: robot view spike.svg: missing element id="left"',
        'spikePybricks: robot view spike.svg: matrix group "matrix" has 24 element children, expected 5 × 5 = 25',
      ]);

      fs.writeFileSync(
        spike,
        fs
          .readFileSync(spike, 'utf8')
          .replace('</svg>', '<script>alert(1)</script><rect onload="x()"/></svg>'),
      );
      expect(validateRobotViews(dir)).toEqual(
        expect.arrayContaining([
          'spikePybricks: robot view spike.svg: disallowed <script> element',
          'spikePybricks: robot view spike.svg: disallowed event handler attribute "onload"',
        ]),
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('platform availability', () => {
  afterEach(() => {
    resetPlatformAvailability();
  });

  it('makes every platform visible by default', () => {
    expect(getVisiblePlatforms()).toHaveLength(ALL_ROBOT_PLATFORMS.length);
  });

  it('ships a repository configuration with eleven visible platforms and none disabled', () => {
    const file = path.resolve(import.meta.dirname, '../../../../config/platforms.json');
    const config = PlatformAvailabilityConfigSchema.parse(
      JSON.parse(fs.readFileSync(file, 'utf-8')),
    );
    setPlatformAvailability(config);
    expect(
      getVisiblePlatforms()
        .map((p) => p.id)
        .sort(),
    ).toEqual(
      [
        'bob3',
        'calliope2017NoBlue',
        'ev3dev',
        'ev3pybricks',
        'mbot',
        'movePybricks',
        'nano',
        'rob3rta',
        'spike',
        'spikePybricks',
        'uno',
      ].sort(),
    );
    expect(getLoadablePlatforms()).toHaveLength(ALL_ROBOT_PLATFORMS.length);
    expect(getDefaultPlatformId()).toBe('calliope2017NoBlue');
  });

  it('keeps hidden platforms loadable and treats disabled ones as unknown', () => {
    setPlatformAvailability({
      defaultVisibility: 'visible',
      platforms: { microbit: 'hidden', mbot: 'disabled' },
    });
    expect(getPlatformVisibility('microbit')).toBe('hidden');
    expect(getPlatformManifest('microbit')?.id).toBe('microbit');
    expect(getPlatformManifest('mbot')).toBeUndefined();
    expect(() => getRequiredPlatformManifest('mbot')).toThrow();
    expect(getVisiblePlatforms().map((p) => p.id)).not.toContain('microbit');
  });

  it('defaults to the first loadable platform when none is visible', () => {
    setPlatformAvailability({ defaultVisibility: 'disabled', platforms: { wedo: 'hidden' } });
    expect(getDefaultPlatformId()).toBe('wedo');
  });

  it('rejects a configuration that disables every platform', () => {
    expect(() =>
      setPlatformAvailability({ defaultVisibility: 'disabled', platforms: {} }),
    ).toThrow();
  });

  it('rejects unknown platform IDs in the configuration', () => {
    const parsed = PlatformAvailabilityConfigSchema.safeParse({
      defaultVisibility: 'hidden',
      platforms: { notARobot: 'visible' },
    });
    expect(parsed.success).toBe(false);
  });
});

describe('programming blocks', () => {
  it('belong to standard categories or the custom categories of their robot', () => {
    for (const manifest of ALL_ROBOT_PLATFORMS) {
      const custom = new Set(manifest.customCategories.map((c) => c.id));
      for (const placement of manifest.programmingBlocks) {
        const { category } = placement;
        const known = StandardCategorySchema.safeParse(category).success || custom.has(category);
        expect(known, `${manifest.id}: ${placement.blockType} in ${category}`).toBe(true);
      }
    }
  });
});

describe('hardware catalogues', () => {
  it('describe the hardware of every robot whose configuration can be edited', () => {
    for (const manifest of ALL_ROBOT_PLATFORMS) {
      expect(manifest.hardware !== undefined, manifest.id).toBe(
        manifest.configurationStyle !== 'fixed',
      );
    }
  });

  it('give connectors with the same ID different capabilities', () => {
    for (const manifest of ALL_ROBOT_PLATFORMS) {
      const byId = new Map<string, string[]>();
      for (const connector of manifest.hardware?.connectors ?? []) {
        const provided = byId.get(connector.id) ?? [];
        for (const capability of connector.provides) {
          expect(provided, `${manifest.id}: ${connector.id} ${capability}`).not.toContain(
            capability,
          );
        }
        byId.set(connector.id, [...provided, ...connector.provides]);
      }
    }
  });

  it('default slots to connectors that fit them', () => {
    for (const manifest of ALL_ROBOT_PLATFORMS) {
      const connectors = manifest.hardware?.connectors ?? [];
      for (const def of manifest.hardware?.componentTypes ?? []) {
        for (const slot of def.slots) {
          if (slot.default === undefined || slot.references) continue;
          const fits = connectors.some(
            (c) =>
              c.id === slot.default && (slot.requires ?? []).some((r) => c.provides.includes(r)),
          );
          expect(fits, `${manifest.id}: ${def.type}.${slot.key}`).toBe(true);
        }
      }
    }
  });

  it('use every component type, capability, and connection key', () => {
    const defs = ALL_ROBOT_PLATFORMS.flatMap((m) => m.hardware?.componentTypes ?? []);
    const slots = defs.flatMap((def) => def.slots);
    const provided = new Set(
      ALL_ROBOT_PLATFORMS.flatMap((m) => m.hardware?.connectors ?? []).flatMap((c) => c.provides),
    );
    const required = new Set(slots.flatMap((slot) => slot.requires ?? []));
    const types = new Set(defs.map((def) => def.type));
    const keys = new Set(slots.map((slot) => slot.key));
    for (const type of ComponentTypeSchema.options) expect(types, type).toContain(type);
    for (const capability of CapabilitySchema.options) {
      expect(provided, capability).toContain(capability);
      expect(required, capability).toContain(capability);
    }
    for (const key of ConnectionKeySchema.options) expect(keys, key).toContain(key);
  });

  it('give the built-in components of fixed robots known types', () => {
    for (const manifest of ALL_ROBOT_PLATFORMS.filter((m) => m.configurationStyle === 'fixed')) {
      for (const preset of manifest.presetConfigurations) {
        for (const comp of Object.values(preset.configuration.components)) {
          expect(isComponentType(comp.componentType), `${manifest.id}: ${comp.name}`).toBe(true);
        }
      }
    }
  });

  it('map each legacy block type to one component type', () => {
    for (const manifest of ALL_ROBOT_PLATFORMS) {
      const legacy = (manifest.hardware?.componentTypes ?? []).flatMap(
        (def) => def.legacyBlockTypes ?? [],
      );
      expect(new Set(legacy).size, manifest.id).toBe(legacy.length);
    }
  });
});

describe('EV3 pictures', () => {
  it('are drawn on the display of the robot view as runs of pixels inside 178 x 128', () => {
    const pictures = getRequiredPlatformManifest('ev3dev').robotView?.display?.pictures ?? {};
    expect(Object.keys(pictures)).toEqual([...EV3_PICTURES]);
    const runs = [...(pictures.EYESOPEN ?? '').matchAll(/M(\d+) (\d+)h(\d+)/g)].map((m) =>
      m.slice(1).map(Number),
    );
    expect(runs.length).toBeGreaterThan(100);
    for (const [x = 0, y = 0, width = 0] of runs) {
      expect(width).toBeGreaterThan(0);
      expect(x + width).toBeLessThanOrEqual(178);
      expect(y).toBeLessThan(128);
    }
    expect(pictures.EYESOPEN).not.toBe(pictures.TACHO);
  });
});

describe('AVR targets', () => {
  it('belong to robots of the avr compiler family', () => {
    for (const robot of Object.keys(AVR_TARGETS)) {
      expect(getRequiredPlatformManifest(robot).compilerFamily).toBe('avr');
    }
  });

  it('are found by robot', () => {
    expect(avrTarget('mbot')?.mcu).toBe('atmega328p');
    expect(avrTarget('uno')?.sdk).toBe('arduino_uno');
    expect(avrTarget('nano')).toMatchObject({ sdk: 'arduino_nano' });
    expect(avrTarget('nano')?.defines).toContain('ARDUINO_AVR_NANO');
    expect(avrTarget('rob3rta')).toMatchObject({ mcu: 'atmega328pb', fCpu: 8_000_000 });
    expect(avrTarget('mega')).toBeUndefined();
    expect(avrTarget('toString')).toBeUndefined();
  });
});

describe('Arduino pins', () => {
  it('give the Nano analog-only A6 and A7', () => {
    const connectors = getRequiredPlatformManifest('nano').hardware?.connectors ?? [];
    expect(connectors.find((c) => c.id === 'A5')?.provides).toEqual(['digital', 'analog']);
    expect(connectors.find((c) => c.id === 'A6')?.provides).toEqual(['analog']);
    expect(connectors.find((c) => c.id === 'A7')?.provides).toEqual(['analog']);
  });
});

describe('timed motors', () => {
  it('give the motion blocks of exactly the robots with the feature a default time', () => {
    for (const manifest of ALL_ROBOT_PLATFORMS) {
      const timed = manifest.codegen.features?.includes('timed-motors') ?? false;
      const drive = manifest.programmingBlocks.find(
        (p) => p.blockType === 'robActions_motorDiff_on_for',
      );
      if (!drive) continue;
      expect(drive.defaultInputs?.DISTANCE, manifest.id).toEqual({
        shadow: { type: 'math_number', fields: { NUM: timed ? 500 : 20 } },
      });
    }
  });
});

describe('platform photos', () => {
  afterEach(() => {
    resetPlatformAvailability();
  });

  it('exist only for the platforms that the repository configuration shows', () => {
    const file = path.resolve(import.meta.dirname, '../../../../config/platforms.json');
    setPlatformAvailability(
      PlatformAvailabilityConfigSchema.parse(JSON.parse(fs.readFileSync(file, 'utf-8'))),
    );
    const dir = path.resolve(import.meta.dirname, '../../assets/platform_photos');
    const photos = fs
      .readdirSync(dir)
      .filter((name) => name.endsWith('.jpg'))
      .map((name) => name.slice(0, -'.jpg'.length));
    expect(photos.sort()).toEqual(
      getVisiblePlatforms()
        .map((p) => p.id)
        .sort(),
    );
  });
});
