import type { Tier } from '@edulab/protocol';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import * as Blockly from 'blockly';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadLabLocale, setBlocklyLocale } from '../blockly/blockly_locale.js';
import { registerNepoBlocks } from '../blockly/nepo_blocks.js';
import { buildDynamicBlocklyToolbox } from '../blockly/toolbox_builder.js';
import { FUNCTIONS_CATEGORY, functionsFlyout } from '../blockly/procedure_blocks.js';
import { searchToolbox } from '../blockly/toolbox_search.js';
import { addDeclaration, VARIABLES_CATEGORY, variablesFlyout } from '../blockly/variable_blocks.js';

function calliopeToolbox(tier: Tier): Blockly.utils.toolbox.ToolboxInfo {
  const calliope = getRequiredPlatformManifest('calliope2017NoBlue');
  const config = calliope.presetConfigurations[1].configuration;
  return buildDynamicBlocklyToolbox(calliope, config, tier, [], [], 'en');
}

/** The dynamic categories of a workspace, as the toolbox fills them. */
function dynamicContentsOf(ws: Blockly.Workspace) {
  return (custom: string): Blockly.utils.toolbox.FlyoutItemInfoArray => {
    if (custom === VARIABLES_CATEGORY) return variablesFlyout(ws);
    if (custom === FUNCTIONS_CATEGORY) return functionsFlyout(ws);
    return [];
  };
}

/** The results as `# heading` for the headings and the block type for the blocks. */
function summary(results: Blockly.utils.toolbox.FlyoutItemInfoArray): string[] {
  return results.map((item) => {
    if ('text' in item) return `# ${item.text}`;
    return 'type' in item && item.type ? item.type : item.kind;
  });
}

const search = (tier: Tier, query: string) =>
  summary(searchToolbox(calliopeToolbox(tier), query, dynamicContentsOf(new Blockly.Workspace())));

describe('toolbox search', () => {
  beforeAll(async () => {
    await loadLabLocale('en');
    setBlocklyLocale('en');
    registerNepoBlocks();
  });

  it('lists the matching blocks of the tier under their category, in toolbox order', () => {
    expect(search('beginner', 'wait')).toEqual([
      '# Control',
      'robControls_wait_time',
      'robControls_wait_for',
    ]);
    expect(search('expert', 'wait')).toEqual([
      '# Control › Wait',
      'robControls_wait_time',
      'robControls_wait',
      'robControls_wait_for',
    ]);
    expect(search('expert', 'repeat')).toEqual([
      '# Control › Loops',
      'robControls_loopForever',
      'controls_repeat_ext',
      'controls_whileUntil',
      '# Lists',
      'robLists_repeat',
    ]);
  });

  it('ignores case and diacritics and needs every word of the query', () => {
    expect(search('expert', 'RËPEAT')).toEqual(search('expert', 'repeat'));
    expect(search('expert', 'repeat while')).toEqual(['# Control › Loops', 'controls_whileUntil']);
  });

  it('finds nothing for an empty or unmatched query', () => {
    expect(search('expert', '  ')).toEqual([]);
    expect(search('expert', 'zzzz')).toEqual([]);
  });

  it('finds variables and functions by their names', () => {
    const ws = new Blockly.Workspace();
    const start = Blockly.serialization.blocks.append({ type: 'robControls_start' }, ws);
    addDeclaration(start).setFieldValue('zebra', 'VAR');
    Blockly.serialization.blocks
      .append({ type: 'robProcedures_defnoreturn' }, ws)
      .setFieldValue('blinkTwice', 'NAME');

    const find = (query: string) =>
      summary(searchToolbox(calliopeToolbox('expert'), query, dynamicContentsOf(ws)));
    expect(find('zebra')).toEqual(['# Variables', 'variables_set', 'variables_get']);
    expect(find('blink')).toEqual(['# Functions', 'robProcedures_callnoreturn']);
  });
});
