import { getRequiredPlatformManifest } from '@edulab/platforms';
import { NN_MAX_HIDDEN_LAYERS, NN_MAX_LAYER_SIZE } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';
import type { BlocklyWorkspaceState } from '../index.js';
import {
  dslContext,
  migrateLegacyXml,
  parseBlocklyWorkspaceToAst,
  printDslProgram,
} from '../index.js';
import {
  conditionBranchBlocks,
  listItemBlocks,
  MAX_BLOCK_ITEMS,
  MAX_CONDITION_BRANCHES,
} from '../parser/block_state.js';

describe('CRIT-01: bounded dynamic counts in AST, DSL and legacy XML parsers', () => {
  it('clamps listItemBlocks on huge extraState.itemCount and out-of-range ADD keys', () => {
    const byExtraState = listItemBlocks({
      type: 'robLists_create_with',
      id: 'b1',
      extraState: { itemCount: 50_000_000 },
    });
    expect(byExtraState).toHaveLength(MAX_BLOCK_ITEMS);

    const byKey = listItemBlocks({
      type: 'robLists_create_with',
      id: 'b2',
      inputs: {
        ADD0: { block: { type: 'math_number', id: 'n0', fields: { NUM: 1 } } },
        ADD50000000: { block: { type: 'math_number', id: 'n1', fields: { NUM: 2 } } },
      },
    });
    expect(byKey).toHaveLength(1);

    const negative = listItemBlocks({
      type: 'robLists_create_with',
      id: 'b3',
      extraState: { itemCount: -5 },
    });
    expect(negative).toHaveLength(0);
  });

  it('clamps conditionBranchBlocks on huge elseIfCount/waitCount and out-of-range keys', () => {
    const byExtraState = conditionBranchBlocks(
      {
        type: 'robControls_if',
        id: 'if1',
        extraState: { elseIfCount: 50_000_000 },
      },
      'IF',
      'elseIfCount',
    );
    expect(byExtraState).toHaveLength(MAX_CONDITION_BRANCHES);

    const byKey = conditionBranchBlocks(
      {
        type: 'robControls_wait',
        id: 'w1',
        inputs: {
          WAIT50000000: { block: { type: 'logic_boolean', id: 'l1', fields: { BOOL: 'TRUE' } } },
        },
      },
      'WAIT',
      'waitCount',
    );
    expect(byKey).toHaveLength(1);
  });

  it('bounds AST parsing and DSL printing for huge list item counts', () => {
    const workspace: BlocklyWorkspaceState = {
      blocks: {
        languageVersion: 0,
        blocks: [
          {
            type: 'robControls_start',
            id: 'start',
            next: {
              block: {
                type: 'robActions_display_text',
                id: 'disp',
                inputs: {
                  OUT: {
                    block: {
                      type: 'robText_join',
                      id: 'join',
                      extraState: { itemCount: 50_000_000 },
                    },
                  },
                },
              },
            },
          },
        ],
      },
    };
    const ast = parseBlocklyWorkspaceToAst(workspace, 'calliope2017NoBlue');
    expect(ast.mainStatements).toHaveLength(1);

    const manifest = getRequiredPlatformManifest('calliope2017NoBlue');
    const printed = printDslProgram(workspace, dslContext(manifest));
    expect(printed.text.length).toBeGreaterThan(0);
  });

  it('bounds neural network shape and layer sizes in legacy XML migration', () => {
    const hugeShape = Array.from({ length: 20 }, () => 50_000_000);
    const xml = `<block_set xmlns="http://de.fhg.iais.roberta.blockly" robottype="ev3" xmlversion="3.1">
      <instance x="0" y="0">
        <block type="robControls_start" id="s1">
          <data>${JSON.stringify({ networkShape: hugeShape, inputs: Array(50).fill('x'), outputs: Array(50).fill('y') })}</data>
        </block>
      </instance>
    </block_set>`;
    const migrated = migrateLegacyXml(xml, 'ev3dev');
    expect(migrated.neuralNetwork).toBeDefined();
    expect(migrated.neuralNetwork?.hiddenNeurons).toHaveLength(NN_MAX_HIDDEN_LAYERS);
    expect(migrated.neuralNetwork?.hiddenNeurons[0]).toHaveLength(NN_MAX_LAYER_SIZE);
    expect(migrated.neuralNetwork?.inputs).toHaveLength(NN_MAX_LAYER_SIZE);
    expect(migrated.neuralNetwork?.outputs).toHaveLength(NN_MAX_LAYER_SIZE);
  });
});
