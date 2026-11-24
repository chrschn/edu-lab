/** Registers the NEPO blocks and the blocks of MakeCode extensions with Blockly. */
import { registerFieldColour } from '@blockly/field-colour';
import type { LoadedPxtExtension } from '@edulab/extensions-pxt';
import { ALL_ROBOT_PLATFORMS } from '@edulab/platforms';
import type { StandardCategory } from '@edulab/protocol';
import { StandardCategorySchema } from '@edulab/protocol';
import * as Blockly from 'blockly';
import { STANDARD_CATEGORY_COLORS } from './category_colours.js';
import { registerProcedureBlocks } from './procedure_blocks.js';
import { FieldListType, iconButton, registerVariableBlocks } from './variable_blocks.js';
import { registerToolboxCategories } from './toolbox_category.js';
import { registerTypeChecks } from './type_checks.js';
import { registerTypeHintRenderer } from './type_hint_renderer.js';
import { getBlockDefinition, keepFlowStatementsEnabled } from './blockly_typing.js';
import { ACTION_BLOCKS } from './blocks/action_blocks.js';
import { playFileBlock, SOUND_BLOCKS } from './blocks/sound_blocks.js';
import { SENSOR_BLOCKS } from './blocks/sensor_blocks.js';
import { CONTROL_BLOCKS } from './blocks/control_blocks.js';
import { VALUE_BLOCKS, colourPickerBlock } from './blocks/value_blocks.js';
import { LIST_BLOCKS } from './blocks/list_blocks.js';
import { NN_BLOCKS } from './blocks/nn_blocks.js';
import {
  DEFAULT_IMAGE_MATRIX,
  FEATURE_BLOCKS,
  FEATURE_VARIANTS,
  matrixImageBlock,
} from './blocks/feature_blocks.js';
import { registerConditionBranches } from './condition_branches.js';
import { registerImageEditing } from './image_editing.js';
import { FieldPixel } from './image_pixel_field.js';
import { DEFAULT_LIST_ITEMS, addListItemShadow, syncListItemShadows } from './list_item_shadows.js';
import { registerListGetMode } from './list_get_mode.js';
import { registerListIndexInputs } from './list_index_inputs.js';
import { FieldPredefinedImage } from './predefined_image_field.js';
import { FieldImageAction, FieldImageBrush, FieldImageToolbarGap } from './image_toolbar.js';
import type { NepoBlockJson } from './blocks/nepo_block_json.js';
import { registerGenericSensorBlock } from './generic_sensor_block.js';
import { FieldComponentPort } from './sensor_ports.js';
import { currentRobot, hasCodegenFeature, robotColours, robotMatrix } from './robot_features.js';

let blocksRegistered = false;

/** Gives Blockly's built-in blocks the colour of their standard category in the manifests. */
function recolourBuiltinBlocks(builtinDefs: ReadonlyMap<string, unknown>): void {
  const categories = new Map<string, StandardCategory>();
  for (const manifest of ALL_ROBOT_PLATFORMS) {
    for (const { blockType, category } of manifest.programmingBlocks) {
      const standard = StandardCategorySchema.safeParse(category);
      if (!standard.success || Blockly.Blocks[blockType] !== builtinDefs.get(blockType)) continue;
      const previous = categories.get(blockType);
      if (previous && previous !== standard.data) {
        console.warn(
          `Block '${blockType}' is placed in both ${previous} and ${standard.data}; using ${previous}.`,
        );
        continue;
      }
      categories.set(blockType, standard.data);
    }
  }
  for (const [type, category] of categories) {
    const def = getBlockDefinition(type);
    if (!def) continue;
    const init = def.init;
    def.init = function (this: Blockly.Block) {
      init?.call(this);
      this.setColour(STANDARD_CATEGORY_COLORS[category]);
    };
  }
}

/** Registers all NEPO blocks. */
export function registerNepoBlocks(): void {
  if (blocksRegistered) return;
  blocksRegistered = true;
  registerFieldColour();
  if (!Blockly.registry.hasItem(Blockly.registry.Type.FIELD, 'field_component_port')) {
    Blockly.fieldRegistry.register('field_component_port', FieldComponentPort);
  }
  if (!Blockly.registry.hasItem(Blockly.registry.Type.FIELD, 'field_list_type')) {
    Blockly.fieldRegistry.register('field_list_type', FieldListType);
  }
  if (!Blockly.registry.hasItem(Blockly.registry.Type.FIELD, 'field_pixel')) {
    Blockly.fieldRegistry.register('field_pixel', FieldPixel);
  }
  const imageToolbarFields = {
    field_image_brush: FieldImageBrush,
    field_image_action: FieldImageAction,
    field_image_toolbar_gap: FieldImageToolbarGap,
    field_predefined_image: FieldPredefinedImage,
  };
  for (const [name, field] of Object.entries(imageToolbarFields)) {
    if (!Blockly.registry.hasItem(Blockly.registry.Type.FIELD, name)) {
      Blockly.fieldRegistry.register(name, field);
    }
  }
  registerGenericSensorBlock();
  registerImageEditing();
  registerConditionBranches();
  registerListGetMode();
  registerListIndexInputs();
  const builtinDefs = new Map(Object.entries(Blockly.Blocks));
  registerVariableBlocks();
  registerProcedureBlocks();
  keepFlowStatementsEnabled();
  registerTypeChecks();
  registerTypeHintRenderer();
  registerToolboxCategories();

  /**
   * The toolbox order and tier come from the manifests' placements, not from here,
   * see `ALL_STANDARD_BLOCKS` in `packages/platforms/src/common_blocks.ts`.
   */
  const defs: NepoBlockJson[] = [
    ...ACTION_BLOCKS,
    ...SOUND_BLOCKS,
    ...SENSOR_BLOCKS,
    ...CONTROL_BLOCKS,
    ...VALUE_BLOCKS,
    ...LIST_BLOCKS,
    ...NN_BLOCKS,
    ...FEATURE_BLOCKS,
  ];

  if (!Blockly.Extensions.isRegistered('edu_motor_stop_mode')) {
    // Only robots that can let a motor float offer the choice between floating and braking.
    Blockly.Extensions.register('edu_motor_stop_mode', function (this: Blockly.Block) {
      if (!hasCodegenFeature('motor-stop-mode')) return;
      const label = Blockly.utils.parsing.replaceMessageReferences;
      const mode = new Blockly.FieldDropdown([
        [label('%{BKY_MOTOR_FLOAT}'), 'FLOAT'],
        [label('%{BKY_MOTOR_BRAKE}'), 'NONFLOAT'],
      ]);
      this.inputList[0]?.appendField(mode, 'MODE');
    });
  }

  if (!Blockly.Extensions.isRegistered('edu_motor_pair')) {
    // A new block runs the first two configured motors, not the first one twice.
    Blockly.Extensions.register('edu_motor_pair', function (this: Blockly.Block) {
      const second = this.getField('B');
      if (!(second instanceof FieldComponentPort)) return;
      const ports = second.configuredPorts();
      if (ports.length < 2) return;
      Blockly.Events.disable();
      try {
        second.setValue(ports[1]);
      } finally {
        Blockly.Events.enable();
      }
    });
  }

  if (!Blockly.Extensions.isRegistered('edu_list_item_shadows')) {
    Blockly.Extensions.register('edu_list_item_shadows', function (this: Blockly.Block) {
      this.setOnChange(syncListItemShadows);
    });
  }

  if (!Blockly.Extensions.isRegistered('edu_list_items')) {
    // A list has as many item inputs `ADD<i>` as its item count; the +/− buttons change it.
    Blockly.Extensions.registerMutator(
      'edu_list_items',
      LIST_ITEMS_MIXIN,
      function (this: Blockly.Block) {
        this.inputList[0]
          ?.appendField(
            iconButton('minus', Blockly.Msg['LISTS_REMOVE_ITEM'] || '-', (block) =>
              setListItemCount(block, listItemCount(block) - 1),
            ),
          )
          .appendField(
            iconButton('plus', Blockly.Msg['LISTS_ADD_ITEM'] || '+', (block) => {
              const count = listItemCount(block);
              setListItemCount(block, count + 1);
              addListItemShadow(block, `ADD${count}`);
            }),
          );
        setListItemCount(this, DEFAULT_LIST_ITEMS);
      },
    );
  }

  // The colour picker offers only the colours the current robot's programs can use.
  Blockly.Blocks['robColour_picker'] ??= {
    init: function (this: Blockly.Block) {
      this.jsonInit(colourPickerBlock(robotColours()));
    },
  };

  // The sounds to choose from are those of the current robot.
  Blockly.Blocks['robActions_play_file'] ??= {
    init: function (this: Blockly.Block) {
      this.jsonInit(playFileBlock(currentRobot()?.codegen.runtime));
    },
  };

  // The matrix image has as many pixels as the current robot's matrix.
  Blockly.Blocks['mbedImage_image'] ??= {
    init: function (this: Blockly.Block) {
      this.jsonInit(matrixImageBlock(robotMatrix() ?? DEFAULT_IMAGE_MATRIX));
    },
  };

  for (const def of defs) {
    if (Blockly.Blocks[def.type]) continue;
    const variants = FEATURE_VARIANTS.filter((variant) => variant.block.type === def.type);
    if (variants.length === 0) {
      Blockly.common.defineBlocksWithJsonArray([def]);
      continue;
    }
    // Robots with a feature get its variant of the block, with the fields the feature adds.
    Blockly.Blocks[def.type] = {
      init: function (this: Blockly.Block) {
        const variant = variants.find((v) => hasCodegenFeature(v.feature));
        this.jsonInit(variant?.block ?? def);
      },
    };
  }
  recolourBuiltinBlocks(builtinDefs);
}

function listItemCount(block: Blockly.Block): number {
  let count = 0;
  while (block.getInput(`ADD${count}`)) count++;
  return count;
}

/** Adds or removes item inputs at the end; the blocks of removed inputs are kept, unplugged. */
function setListItemCount(block: Blockly.Block, count: number): void {
  let current = listItemCount(block);
  for (; current < count; current++) block.appendValueInput(`ADD${current}`);
  for (; current > Math.max(0, count); current--) {
    const connection = block.getInput(`ADD${current - 1}`)?.connection;
    // Unplugging a shadow would orphan it on the workspace, so it's disposed instead.
    connection?.setShadowState(null);
    connection?.targetBlock()?.unplug();
    block.removeInput(`ADD${current - 1}`);
  }
}

/** The item count of a list block, as `extraState` and in legacy XML (`items`). */
const LIST_ITEMS_MIXIN = {
  saveExtraState(this: Blockly.Block): { itemCount: number } {
    return { itemCount: listItemCount(this) };
  },
  loadExtraState(this: Blockly.Block, state: { itemCount?: number | string }): void {
    const count = Number(state.itemCount);
    setListItemCount(this, Number.isFinite(count) ? count : DEFAULT_LIST_ITEMS);
  },
};

/** Registers the blocks of a loaded MakeCode extension. */
export function registerMakeCodeExtensionBlocksInBlockly(ext: LoadedPxtExtension): void {
  for (const b of ext.blocks) {
    if (Blockly.Blocks[b.blockType]) continue;

    // Convert MakeCode `%param` placeholders into Blockly `%1`, `%2` args0
    const args0: unknown[] = [];
    let idx = 1;
    const message0 = b.blockFormat.replace(/%([A-Za-z0-9_]+)/g, (_, pName: string) => {
      const param = b.parameters.find((p) => p.name === pName);
      const token = `%${idx++}`;
      if (param?.paramType === 'enum' && param.enumName && b.enumOptions[param.enumName]) {
        args0.push({
          type: 'field_dropdown',
          name: pName,
          options: b.enumOptions[param.enumName],
        });
      } else {
        args0.push({
          type: 'field_input',
          name: pName,
          text: String(param?.defaultValue ?? '0'),
        });
      }
      return token;
    });

    Blockly.common.defineBlocksWithJsonArray([
      {
        type: b.blockType,
        message0,
        args0,
        ...(b.isReporter
          ? { output: b.returnType === 'BOOLEAN' ? 'Boolean' : 'Number' }
          : { previousStatement: null, nextStatement: null }),
        colour: b.colour,
      },
    ]);
  }
}
