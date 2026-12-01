import type { BlocklyBlockState, BlocklyWorkspaceState } from '@edulab/core-ast';
import {
  filterToolboxPlacements,
  generateTargetSourceCode,
  parseBlocklyWorkspaceToAst,
  validateProgramAgainstConfiguration,
} from '@edulab/core-ast';
import { ALL_ROBOT_PLATFORMS } from '@edulab/platforms';
import type { RobotPluginManifest, Tier } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';

const defaultConfiguration = (manifest: RobotPluginManifest) =>
  manifest.presetConfigurations[0].configuration;

/** The blocks of the image category, with their preset image. */
const imageCategory = (manifest: RobotPluginManifest, tier: Tier = 'beginner') =>
  filterToolboxPlacements(manifest, defaultConfiguration(manifest), tier)
    .filter((p) => p.category === 'IMAGE')
    .map((p) =>
      p.defaultFields ? `${p.blockType} ${String(p.defaultFields['IMAGE'])}` : p.blockType,
    );

/** A program that shows the image block of a placement. */
function showProgram(image: BlocklyBlockState): BlocklyWorkspaceState {
  const show: BlocklyBlockState = {
    type: 'robActions_display_picture_new',
    id: 'show',
    inputs: { VALUE: { block: image } },
  };
  return {
    blocks: {
      languageVersion: 0,
      blocks: [{ type: 'robControls_start', id: 'start', next: { block: show } }],
    },
  };
}

const withLedMatrix = ALL_ROBOT_PLATFORMS.filter((m) => m.robotView?.matrix);
/** The robots whose matrix has the size of the predefined images. */
const withFiveByFive = withLedMatrix.filter(
  (m) => m.robotView?.matrix?.rows === 5 && m.robotView.matrix.columns === 5,
);

describe('image category', () => {
  it('is offered exactly on the robots with an LED matrix', () => {
    const withCategory = ALL_ROBOT_PLATFORMS.filter((m) => imageCategory(m).length > 0);
    expect(withCategory.map((m) => m.id).sort()).toEqual(withLedMatrix.map((m) => m.id).sort());
    expect(withLedMatrix.length).toBeGreaterThan(0);
  });

  it('offers an image to draw and five predefined ones', () => {
    for (const manifest of withFiveByFive) {
      expect(imageCategory(manifest), manifest.id).toEqual([
        'mbedImage_image',
        'mbedImage_get_image HEART',
        'mbedImage_get_image HAPPY',
        'mbedImage_get_image STICKFIGURE',
        'mbedImage_get_image GIRAFFE',
        'mbedImage_get_image UMBRELLA',
      ]);
    }
  });

  it('offers experts to invert and shift images by 1 pixel', () => {
    for (const manifest of withLedMatrix) {
      const blocks = imageCategory(manifest, 'expert');
      expect(blocks.slice(0, 3), manifest.id).toEqual([
        'mbedImage_image',
        'mbedImage_invert',
        'mbedImage_shift',
      ]);
      expect(blocks.filter((b) => !imageCategory(manifest).includes(b))).toEqual([
        'mbedImage_invert',
        'mbedImage_shift',
      ]);
    }
  });

  it('offers only images to draw on matrices of another size than the predefined ones', () => {
    const mbot = withLedMatrix.find((m) => m.id === 'mbot');
    expect(mbot && imageCategory(mbot)).toEqual(['mbedImage_image']);
  });

  it('offers no images if the LED matrix is a module the configuration leaves out', () => {
    const mbot = withLedMatrix.find((m) => m.id === 'mbot');
    if (!mbot) throw new Error('The mBot has no LED matrix');
    const components = Object.fromEntries(
      Object.entries(defaultConfiguration(mbot).components).filter(
        ([, c]) => c.componentType !== 'LEDMATRIX',
      ),
    );
    const config = { ...defaultConfiguration(mbot), components };
    const placements = filterToolboxPlacements(mbot, config, 'expert');
    expect(placements.filter((p) => p.category === 'IMAGE')).toEqual([]);
    const program = parseBlocklyWorkspaceToAst(showProgram({ type: 'mbedImage_image', id: 'i' }));
    expect(
      validateProgramAgainstConfiguration(program, config, mbot).diagnostics.map((d) => [
        d.code,
        d.blockId,
      ]),
    ).toContainEqual(['MISSING_CONFIG_COMPONENT', 'show']);
  });

  it('offers "show image" once with a matrix image and once with a predefined one', () => {
    for (const manifest of withFiveByFive) {
      const showImages = filterToolboxPlacements(
        manifest,
        defaultConfiguration(manifest),
        'beginner',
      ).filter((p) => p.blockType === 'robActions_display_picture_new');
      expect(
        showImages.map((p) => p.defaultInputs),
        manifest.id,
      ).toEqual([
        { VALUE: { block: { type: 'mbedImage_image' } } },
        { VALUE: { block: { type: 'mbedImage_get_image' } } },
      ]);
    }
  });

  it('keeps the plain "show image" block for displays without an LED matrix', () => {
    const mbot2 = ALL_ROBOT_PLATFORMS.find((m) => m.id === 'mbot2');
    expect(mbot2?.robotView?.matrix).toBeUndefined();
    if (!mbot2) return;
    const showImages = filterToolboxPlacements(
      mbot2,
      defaultConfiguration(mbot2),
      'beginner',
    ).filter((p) => p.blockType === 'robActions_display_picture_new');
    expect(showImages.map((p) => p.defaultInputs)).toEqual([undefined]);
  });

  it.each(withLedMatrix.map((m) => [m.id, m]))('shows its images on %s', (_, manifest) => {
    const config = defaultConfiguration(manifest);
    const placements = filterToolboxPlacements(manifest, config, 'beginner').filter(
      (p) => p.category === 'IMAGE',
    );
    for (const placement of placements) {
      const image: BlocklyBlockState = {
        type: placement.blockType,
        id: 'image',
        fields: { P11: '#', ...placement.defaultFields },
      };
      const ast = parseBlocklyWorkspaceToAst(showProgram(image), manifest.id);
      expect(() => generateTargetSourceCode(ast, config, manifest)).not.toThrow();
      const errors = validateProgramAgainstConfiguration(ast, config, manifest).diagnostics.filter(
        (d) => d.severity === 'error',
      );
      expect(errors, placement.blockType).toEqual([]);
    }
  });
});
