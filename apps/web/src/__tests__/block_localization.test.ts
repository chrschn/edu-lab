import { SUPPORTED_LOCALES } from '@edulab/i18n';
import { ALL_ROBOT_PLATFORMS } from '@edulab/platforms';
import * as Blockly from 'blockly';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadLabLocale, setBlocklyLocale } from '../blockly/blockly_locale.js';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { addDeclaration, validateName } from '../blockly/variable_blocks.js';
import { getFieldString } from '../blockly/blockly_typing.js';
import { useLabStore } from '../store/use_lab_store.js';

/** Every block type offered by a robot. */
const BLOCK_TYPES = [
  ...new Set(ALL_ROBOT_PLATFORMS.flatMap((m) => m.programmingBlocks.map((p) => p.blockType))),
];

/** The labels, dropdown options, and tooltip of a block. */
function blockTexts(block: Blockly.Block): string[] {
  const texts = [Blockly.Tooltip.getTooltipOfObject(block)];
  for (const field of block.inputList.flatMap((input) => input.fieldRow)) {
    texts.push(field.getText());
    if (field instanceof Blockly.FieldDropdown) {
      for (const [label] of field.getOptions(false)) {
        if (typeof label === 'string') texts.push(label);
      }
    }
  }
  return texts;
}

function createBlock(type: string): Blockly.Block {
  return Blockly.serialization.blocks.append({ type }, new Blockly.Workspace());
}

describe('block localization', () => {
  beforeAll(() => registerNepoBlocks());
  afterAll(() => setBlocklyLocale('en'));

  it('defines every block that a robot offers', () => {
    expect(BLOCK_TYPES.filter((type) => !Blockly.Blocks[type])).toEqual([]);
  });

  it.each(SUPPORTED_LOCALES.map((l) => l.code))(
    'resolves every message reference of every block in %s',
    async (locale) => {
      await loadLabLocale(locale);
      setBlocklyLocale(locale);
      for (const type of BLOCK_TYPES.filter((t) => Blockly.Blocks[t])) {
        const unresolved = blockTexts(createBlock(type)).filter((text) => text.includes('BKY_'));
        expect(unresolved, type).toEqual([]);
      }
    },
  );

  it('creates blocks with the texts of the current language', async () => {
    await loadLabLocale('de');
    const label = (type: string, index = 0) =>
      createBlock(type).inputList[0].fieldRow[index].getText();
    setBlocklyLocale('de');
    expect(label('robActions_motorDiff_on')).toBe('Fahre');
    // After the + field.
    expect(label('robControls_start', 1)).toBe('Start');
    setBlocklyLocale('en');
    expect(label('robActions_motorDiff_on')).toBe('drive');
  });

  it('names new global variables in the current language', async () => {
    await loadLabLocale('de');
    setBlocklyLocale('de');
    const start = createBlock('robControls_start');
    const names = [addDeclaration(start), addDeclaration(start)].map((b) =>
      getFieldString(b, 'VAR'),
    );
    expect(names).toEqual(['Element', 'Element2']);
    setBlocklyLocale('en');
  });

  it('labels the + and − fields of variables in the current language', async () => {
    await loadLabLocale('de');
    setBlocklyLocale('de');
    const start = createBlock('robControls_start');
    const declaration = addDeclaration(start);
    // Their text is also the tooltip, rendered as SVG <title> (not in a headless workspace).
    const firstField = (b: Blockly.Block) => b.inputList[0].fieldRow[0];
    expect(firstField(start).getText()).toBe('Variable hinzufügen');
    expect(firstField(declaration).getText()).toBe('Variable entfernen');
    setBlocklyLocale('en');
  });

  it.each(SUPPORTED_LOCALES.map((l) => l.code))(
    'has a valid name for new global variables in %s',
    async (locale) => {
      await loadLabLocale(locale);
      setBlocklyLocale(locale);
      const name = Blockly.Msg['VARIABLES_DEFAULT_NAME'];
      expect(validateName(name)).toBe(name);
      setBlocklyLocale('en');
    },
  );

  it('switches the lab language once it is loaded, the last request winning', async () => {
    const { setLocale } = useLabStore.getState();
    const toGerman = setLocale('de');
    const backToEnglish = setLocale('en');
    await Promise.all([toGerman, backToEnglish]);
    expect(useLabStore.getState().locale).toBe('en');
    await setLocale('de');
    expect(useLabStore.getState().locale).toBe('de');
    await setLocale('en');
  });

  it('generates code that speaks in the lab language', async () => {
    const { setRobotPlatform, updateWorkspaceState, setLocale } = useLabStore.getState();
    setRobotPlatform('ev3dev');
    updateWorkspaceState({
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'robControls_start',
            id: 'start',
            next: { block: { type: 'robActions_sayText', id: 'say' } },
          },
        ],
      },
    });
    expect(useLabStore.getState().generatedSourceCode).toContain('hal.setLanguage("en")');
    await setLocale('de');
    expect(useLabStore.getState().generatedSourceCode).toContain('hal.setLanguage("de")');
    await setLocale('en');
  });
});
