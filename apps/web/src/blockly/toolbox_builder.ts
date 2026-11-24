/** Builds the toolbox of a robot from its manifest, configuration and extensions. */
import { filterToolboxPlacements } from '@edulab/core-ast';
import type { LoadedPxtExtension } from '@edulab/extensions-pxt';
import { isPxtExtensionAvailable } from '@edulab/extensions-pxt';
import { t } from '@edulab/i18n';
import { StandardCategorySchema } from '@edulab/protocol';
import type {
  BlockPlacement,
  ConfigurationModel,
  RobotPluginManifest,
  StandardCategory,
  Tier,
} from '@edulab/protocol';
import type * as Blockly from 'blockly';
import { STANDARD_CATEGORY_COLORS } from './category_colours.js';
import { FUNCTIONS_CATEGORY, setFunctionToolboxBlocks } from './procedure_blocks.js';
import { VARIABLES_CATEGORY } from './variable_blocks.js';
import { toolboxCategoryId } from './toolbox_category.js';
import { sensorCondition } from './sensor_choices.js';
import { categoryIcon, subcategoryIcon } from './toolbox_icons.js';
import { toolboxCategory } from './blockly_typing.js';

/** `value` with every string that is a whole message reference (`%{BKY_KEY}`) translated. */
function translateMessageReferences(value: unknown, locale: string): unknown {
  if (typeof value === 'string') {
    const key = /^%\{BKY_(\w+)\}$/.exec(value)?.[1];
    return key ? t(key, undefined, locale) : value;
  }
  if (Array.isArray(value)) return value.map((v) => translateMessageReferences(v, locale));
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, translateMessageReferences(v, locale)]),
    );
  }
  return value;
}

/** Toolbox entry for a placement, including its defaults in the UI language. */
function toolboxBlock(p: BlockPlacement, locale: string): Blockly.utils.toolbox.BlockInfo {
  return {
    kind: 'block',
    type: p.blockType,
    ...(p.defaultFields && {
      fields: translateMessageReferences(p.defaultFields, locale) as Record<string, unknown>,
    }),
    ...(p.defaultInputs && {
      inputs: translateMessageReferences(
        p.defaultInputs,
        locale,
      ) as Blockly.utils.toolbox.BlockInfo['inputs'],
    }),
  };
}

/** The placement of the wait block with a condition on a sensor, or any other placement as it is. */
function withSensorCondition(
  p: BlockPlacement,
  manifest: RobotPluginManifest,
  config: ConfigurationModel,
): BlockPlacement {
  if (p.blockType !== 'robControls_wait_for') return p;
  const condition = sensorCondition(manifest, config);
  return condition ? { ...p, defaultInputs: { WAIT0: { block: condition } } } : p;
}

/** The toolbox for the robot, its configuration, the tier, and the active extensions. */
export function buildDynamicBlocklyToolbox(
  manifest: RobotPluginManifest,
  config: ConfigurationModel,
  tier: Tier,
  activeExtensions: string[],
  loadedPxtExtensions: LoadedPxtExtension[],
  locale: string,
): Blockly.utils.toolbox.ToolboxInfo {
  const pxtExtensions = loadedPxtExtensions.filter((ext) => isPxtExtensionAvailable(ext, manifest));
  const filteredPlacements: BlockPlacement[] = [
    ...filterToolboxPlacements(manifest, config, tier, activeExtensions).map((p) =>
      withSensorCondition(p, manifest, config),
    ),
    ...pxtExtensions.flatMap((ext) => ext.blocks.map((b) => b.placement)),
  ];

  // The standard categories in the order of their enum, then the custom ones.
  const categoryOrder: string[] = [
    ...StandardCategorySchema.options,
    ...manifest.customCategories.map((c) => c.id),
    ...pxtExtensions.flatMap((e) => e.customCategories.map((c) => c.id)),
  ];

  const customColorMap = new Map<string, { colour: string; nameKey: string }>();
  for (const c of manifest.customCategories) {
    customColorMap.set(c.id, { colour: c.colour, nameKey: c.nameI18nKey });
  }
  for (const ext of pxtExtensions) {
    for (const c of ext.customCategories) {
      customColorMap.set(c.id, { colour: c.colour, nameKey: c.nameI18nKey });
    }
  }

  const contents: Blockly.utils.toolbox.ToolboxItemInfo[] = [];

  for (const catId of Array.from(new Set(categoryOrder))) {
    const inCat = filteredPlacements.filter((p) => p.category === catId);
    if (inCat.length === 0) continue;

    const colour =
      STANDARD_CATEGORY_COLORS[catId as StandardCategory] ??
      customColorMap.get(catId)?.colour ??
      '#33B8CA';
    const nameKey = customColorMap.get(catId)?.nameKey ?? `TOOLBOX_${catId}`;
    const name = t(nameKey, undefined, locale);
    const eduIcon = categoryIcon(catId);
    const toolboxitemid = toolboxCategoryId(catId);

    if (catId === 'VARIABLES') {
      // Its blocks depend on the declared variables, so they are generated when it is opened.
      contents.push(
        toolboxCategory({ name, colour, eduIcon, toolboxitemid, custom: VARIABLES_CATEGORY }),
      );
    } else if (catId === 'FUNCTIONS') {
      // Generated when opened as well, with a call per defined function below these blocks.
      setFunctionToolboxBlocks(inCat.map((b) => toolboxBlock(b, locale)));
      contents.push(
        toolboxCategory({ name, colour, eduIcon, toolboxitemid, custom: FUNCTIONS_CATEGORY }),
      );
    } else if (tier === 'expert' && inCat.some((p) => Boolean(p.subcategory))) {
      // The expert tier groups blocks by their `subcategory`.
      const bySub = new Map<string, BlockPlacement[]>();
      const topLevel: BlockPlacement[] = [];

      for (const p of inCat) {
        if (p.subcategory) {
          const list = bySub.get(p.subcategory) ?? [];
          list.push(p);
          bySub.set(p.subcategory, list);
        } else {
          topLevel.push(p);
        }
      }

      const subContents: Blockly.utils.toolbox.ToolboxItemInfo[] = [];
      for (const [subName, subBlocks] of bySub.entries()) {
        subContents.push(
          toolboxCategory({
            name: t(`SUBCATEGORY_${subName.toUpperCase()}`, undefined, locale),
            colour,
            eduIcon: subcategoryIcon(subName, catId),
            toolboxitemid: toolboxCategoryId(catId, subName),
            contents: subBlocks.map((b) => toolboxBlock(b, locale)),
          }),
        );
      }
      for (const b of topLevel) {
        subContents.push(toolboxBlock(b, locale));
      }

      contents.push(
        toolboxCategory({ name, colour, eduIcon, toolboxitemid, contents: subContents }),
      );
    } else {
      contents.push(
        toolboxCategory({
          name,
          colour,
          eduIcon,
          toolboxitemid,
          contents: inCat.map((b) => toolboxBlock(b, locale)),
        }),
      );
    }
  }

  return {
    kind: 'categoryToolbox',
    contents,
  };
}
