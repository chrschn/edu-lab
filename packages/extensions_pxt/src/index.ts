import { registerTranslations } from '@edulab/i18n';
import type {
  BlockPlacement,
  CustomCategoryDef,
  RobotId,
  RobotPluginManifest,
} from '@edulab/protocol';
import {
  BlockAvailabilityRuleSchema,
  CategoryIdSchema,
  ComponentTypeSchema,
  ROBOT_IDS,
} from '@edulab/protocol';
import { z } from 'zod';

/** The `pxt.json` of a MakeCode package. */
const PxtManifestSchema = z.object({
  name: z.string().min(1),
  version: z.string().optional(),
  description: z.string().optional(),
  license: z.string().optional(),
  files: z.array(z.string()).default([]),
  dependencies: z.record(z.string(), z.string()).default({}),
});
export type PxtManifest = z.infer<typeof PxtManifestSchema>;

/** The lab's `edulab.json` in the root of a MakeCode extension. */
const ExtensionOverlaySchema = z.object({
  id: z.string().min(1).optional(),
  version: z.string().optional(),
  description: z.string().optional(),
  license: z.string().optional(),
  supportedRobots: z.array(z.enum(ROBOT_IDS)).optional(),
  defaultCategory: CategoryIdSchema.optional(),
  defaultTier: z.enum(['beginner', 'expert']).default('beginner'),
  configComponent: z
    .object({
      blockType: z.string().min(1),
      componentType: ComponentTypeSchema,
      pins: z.array(z.string()).default([]),
    })
    .optional(),
  blockOverrides: z
    .record(
      z.string(),
      z.object({
        tier: z.enum(['beginner', 'expert']).optional(),
        category: CategoryIdSchema.optional(),
        subcategory: z.string().optional(),
        availabilityRule: BlockAvailabilityRuleSchema.optional(),
        cppTemplate: z.string().optional(),
        pythonTemplate: z.string().optional(),
      }),
    )
    .default({}),
});
export type ExtensionOverlay = z.infer<typeof ExtensionOverlaySchema>;

export interface ExtractedPxtParameter {
  name: string;
  paramType: 'number' | 'string' | 'boolean' | 'enum';
  enumName?: string;
  defaultValue?: string | number | boolean;
}

export interface ExtractedPxtBlockDef {
  blockType: string;
  symbol: string;
  blockFormat: string;
  isReporter: boolean;
  returnType?: 'NUMBER' | 'STRING' | 'BOOLEAN';
  colour: string;
  parameters: ExtractedPxtParameter[];
  enumOptions: Record<string, Array<[string, string]>>;
  placement: BlockPlacement;
  cppTemplate: string;
  pythonTemplate: string;
}

export interface LoadedPxtExtension {
  id: string;
  name: string;
  version: string;
  description: string;
  license: string;
  supportedRobots?: RobotId[];
  customCategories: CustomCategoryDef[];
  blocks: ExtractedPxtBlockDef[];
  cppFiles: Record<string, string>;
  pythonFiles: Record<string, string>;
}

/** Whether the extension's blocks are available for the robot. */
export function isPxtExtensionAvailable(
  ext: Pick<LoadedPxtExtension, 'supportedRobots'>,
  manifest: Pick<RobotPluginManifest, 'id' | 'supportedExtensions'>,
): boolean {
  return (
    manifest.supportedExtensions.includes('pxt') &&
    (ext.supportedRobots?.includes(manifest.id) ?? true)
  );
}

function parsePercentAttributes(commentLines: string[]): Record<string, string> {
  const attrs = Object.create(null) as Record<string, string>;
  const joined = commentLines.map((l) => l.replace(/^\s*\/\/%\s*/, '')).join(' ');
  const tokenRegex = /([a-zA-Z0-9_.]+)(?:\s*=\s*(?:"([^"]*)"|([^\s]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRegex.exec(joined)) !== null) {
    const key = match[1];
    const val = match[2] !== undefined ? match[2] : match[3] !== undefined ? match[3] : 'true';
    attrs[key] = val;
  }
  return attrs;
}

function parseEnumsFromTs(tsSource: string): Record<string, Array<[string, string]>> {
  const enums = Object.create(null) as Record<string, Array<[string, string]>>;
  const enumRegex = /(?:\bexport\s+)?enum\s+([A-Za-z0-9_]+)\s*\{([^}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = enumRegex.exec(tsSource)) !== null) {
    const enumName = match[1];
    const body = match[2];
    const options: Array<[string, string]> = [];
    const lines = body.split('\n');
    let pendingLabel: string | undefined;

    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('//%')) {
        const attrs = parsePercentAttributes([trimmed]);
        if (attrs.block) {
          pendingLabel = attrs.block;
        }
        continue;
      }
      const memberMatch = /^([A-Za-z0-9_]+)\s*(?:=\s*([^,]+))?,?/.exec(trimmed);
      if (memberMatch) {
        const key = memberMatch[1];
        options.push([pendingLabel || key, key]);
        pendingLabel = undefined;
      }
    }
    if (options.length > 0) {
      enums[enumName] = options;
    }
  }
  return enums;
}

/** Scans `.ts` source linearly for `//%` comment blocks preceding declarations. */
function scanAnnotatedDeclarations(source: string): Array<{
  comments: string[];
  line: string;
}> {
  const results: Array<{ comments: string[]; line: string }> = [];
  let comments: string[] = [];
  for (const rawLine of source.split('\n')) {
    const line = rawLine.trim();
    if (line.startsWith('//%')) {
      comments.push(line);
      continue;
    }
    if (line === '') continue;
    if (comments.length > 0) {
      results.push({ comments, line });
      comments = [];
    }
  }
  return results;
}

/** Loads a MakeCode extension from its repository files, by path. */
export function loadMakeCodeExtensionFromFiles(files: Record<string, string>): LoadedPxtExtension {
  const rawPxtJson = files['pxt.json'];
  if (!rawPxtJson) {
    throw new Error('MakeCode extension is missing required "pxt.json" file.');
  }
  const rawOverlayJson = files['edulab.json'];
  if (!rawOverlayJson) {
    throw new Error('MakeCode extension is missing required "edulab.json" metadata file.');
  }

  const pxt = PxtManifestSchema.parse(JSON.parse(rawPxtJson));
  const overlay = ExtensionOverlaySchema.parse(JSON.parse(rawOverlayJson));

  const extensionId = overlay.id ?? pxt.name;
  // Missing in `edulab.json`, they come from `pxt.json`.
  const version = overlay.version ?? pxt.version ?? '0.0.0';
  const description = overlay.description ?? pxt.description ?? '';
  const license = overlay.license ?? pxt.license ?? 'MIT';

  // Parse `_locales/<lang>/*-strings.json` and register with `@edulab/i18n`
  for (const [filePath, content] of Object.entries(files)) {
    const localeMatch = /^_locales\/([a-zA-Z-]+)\/.*strings\.json$/i.exec(filePath);
    if (localeMatch) {
      try {
        const locale = localeMatch[1].toLowerCase();
        const rawStrings = JSON.parse(content) as Record<string, string>;
        const mapped: Record<string, string> = {};
        for (const [k, v] of Object.entries(rawStrings)) {
          const cleanKey = `PXT_${extensionId.toUpperCase()}_${k.replace(/[^A-Za-z0-9_]/g, '_')}`;
          mapped[cleanKey] = v;
        }
        registerTranslations(locale, mapped);
      } catch {
        // Ignore malformed locale file
      }
    }
  }

  const customCategories: CustomCategoryDef[] = [];
  const blocks: ExtractedPxtBlockDef[] = [];
  const cppFiles = Object.create(null) as Record<string, string>;
  const pythonFiles = Object.create(null) as Record<string, string>;

  for (const [filePath, content] of Object.entries(files)) {
    if (filePath.endsWith('.cpp') || filePath.endsWith('.h')) {
      cppFiles[filePath] = content;
    } else if (filePath.endsWith('.py')) {
      pythonFiles[filePath] = content;
    }
  }

  // Extract enums and `//%` annotated namespaces & functions from all `.ts` files
  const allEnums = Object.create(null) as Record<string, Array<[string, string]>>;
  for (const [filePath, content] of Object.entries(files)) {
    if (filePath.endsWith('.ts') && !filePath.endsWith('.d.ts')) {
      Object.assign(allEnums, parseEnumsFromTs(content));
    }
  }

  for (const [filePath, content] of Object.entries(files)) {
    if (!filePath.endsWith('.ts') || filePath.endsWith('.d.ts')) {
      continue;
    }

    // Check for namespace header `//% color="..." block="..."`
    let namespaceName = extensionId;
    let namespaceColor = '#179C7D';
    let namespaceCategory = overlay.defaultCategory ?? extensionId.toUpperCase();

    const decls = scanAnnotatedDeclarations(content);
    for (const { comments, line } of decls) {
      const nsMatch = /^namespace\s+([A-Za-z0-9_]+)/.exec(line);
      if (!nsMatch) continue;
      const nsAttrs = parsePercentAttributes(comments);
      namespaceName = nsMatch[1];
      if (nsAttrs.color) {
        namespaceColor = nsAttrs.color;
      }
      if (!overlay.defaultCategory) {
        namespaceCategory = namespaceName.toUpperCase();
        const catI18nKey = `TOOLBOX_EXT_${namespaceCategory}`;
        registerTranslations('en', { [catI18nKey]: nsAttrs.block || namespaceName });
        if (!customCategories.some((c) => c.id === namespaceCategory)) {
          customCategories.push({
            id: namespaceCategory,
            nameI18nKey: catI18nKey,
            colour: namespaceColor,
            icon: nsAttrs.icon,
            order: 90,
          });
        }
      }
    }

    // Parse annotated functions (`//% blockId=... block="..." ... \n export function foo(...)`)
    for (const { comments, line } of decls) {
      const fnMatch =
        /^export\s+function\s+([A-Za-z0-9_]+)\s*\(([^)]*)\)\s*(?::\s*([A-Za-z0-9_]+))?/.exec(line);
      if (!fnMatch) continue;
      const fnAttrs = parsePercentAttributes(comments);
      if (!fnAttrs.block) {
        continue;
      }

      const fnName = fnMatch[1];
      const rawParams = fnMatch[2].trim();
      const rawReturnType = fnMatch[3]?.trim();
      const rawBlockId = fnAttrs.blockId || `${namespaceName}_${fnName}`;
      const blockType = rawBlockId.startsWith('pxt_') ? rawBlockId : `pxt_${rawBlockId}`;

      const parameters: ExtractedPxtParameter[] = [];
      if (rawParams.length > 0) {
        for (const part of rawParams.split(',')) {
          const pMatch =
            /^\s*([A-Za-z0-9_]+)\s*(?:\?:\s*|\s*:\s*)([A-Za-z0-9_]+)(?:\s*=\s*(.+))?$/.exec(
              part.trim(),
            );
          if (pMatch) {
            const pName = pMatch[1];
            const pTypeRaw = pMatch[2];
            const deflFromComment = fnAttrs[`${pName}.defl`];
            const deflRaw = deflFromComment ?? pMatch[3]?.trim();

            const isEnum = Boolean(allEnums[pTypeRaw]);
            const paramType: ExtractedPxtParameter['paramType'] = isEnum
              ? 'enum'
              : pTypeRaw === 'string'
                ? 'string'
                : pTypeRaw === 'boolean'
                  ? 'boolean'
                  : 'number';

            parameters.push({
              name: pName,
              paramType,
              enumName: isEnum ? pTypeRaw : undefined,
              defaultValue: deflRaw,
            });
          }
        }
      }

      const override = overlay.blockOverrides[rawBlockId] ?? overlay.blockOverrides[fnName] ?? {};
      const availabilityRule =
        override.availabilityRule ??
        (overlay.configComponent
          ? {
              kind: 'requiresComponent' as const,
              componentTypes: [overlay.configComponent.componentType],
              minCount: 1,
            }
          : { kind: 'always' as const });

      const placement: BlockPlacement = {
        blockType,
        tier: override.tier ?? (fnAttrs.advanced === 'true' ? 'expert' : overlay.defaultTier),
        category: override.category ?? namespaceCategory,
        subcategory: override.subcategory ?? fnAttrs.subcategory,
        availabilityRule,
      };

      const isReporter = Boolean(rawReturnType) && rawReturnType !== 'void';
      const returnType =
        rawReturnType === 'string'
          ? 'STRING'
          : rawReturnType === 'boolean'
            ? 'BOOLEAN'
            : isReporter
              ? 'NUMBER'
              : undefined;

      const argPlaceholders = parameters.map((p) => `\${${p.name}}`).join(', ');
      const cppTemplate = override.cppTemplate ?? `${namespaceName}::${fnName}(${argPlaceholders})`;
      const pythonTemplate =
        override.pythonTemplate ?? `${namespaceName}.${fnName}(${argPlaceholders})`;

      blocks.push({
        blockType,
        symbol: `${namespaceName}.${fnName}`,
        blockFormat: fnAttrs.block,
        isReporter,
        returnType,
        colour: namespaceColor,
        parameters,
        enumOptions: allEnums,
        placement,
        cppTemplate,
        pythonTemplate,
      });
    }
  }

  return {
    id: extensionId,
    name: pxt.name,
    version,
    description,
    license,
    supportedRobots: overlay.supportedRobots,
    customCategories,
    blocks,
    cppFiles,
    pythonFiles,
  };
}
