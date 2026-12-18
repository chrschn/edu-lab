import { z } from 'zod';
import { ConfigurationModelSchema, ExtensionIdSchema } from './manifest.js';
import { NeuralNetworkSchema } from './neural_network.js';

/** A rectangle in the simulation scene, in cm. */
export const SharedSimRectSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite().positive(),
  height: z.number().finite().positive(),
});
export type SharedSimRect = z.infer<typeof SharedSimRectSchema>;

const MAX_WORKSPACE_JSON_DEPTH = 128;
const MAX_WORKSPACE_CHAIN_LENGTH = 2_000;
const MAX_WORKSPACE_NODES = 20_000;

/**
 * Iteratively checks that a Blockly workspace JSON object has bounded nesting depth, sequential
 * `.next.block` chain length, and node count without overflowing the JS call stack.
 */
export function isBoundedWorkspaceJson(root: Record<string, unknown>): boolean {
  const stack: Array<{ value: unknown; depth: number; chain: number }> = [
    { value: root, depth: 0, chain: 0 },
  ];
  let visited = 0;
  while (stack.length > 0) {
    const frame = stack.pop();
    if (!frame) break;
    const { value, depth, chain } = frame;
    if (depth > MAX_WORKSPACE_JSON_DEPTH || chain > MAX_WORKSPACE_CHAIN_LENGTH) return false;
    if (typeof value !== 'object' || value === null) continue;
    if (++visited > MAX_WORKSPACE_NODES) return false;
    if (Array.isArray(value)) {
      for (const item of value) {
        stack.push({ value: item, depth: depth + 1, chain: 0 });
      }
      continue;
    }
    for (const [key, child] of Object.entries(value)) {
      if (
        key === 'next' &&
        typeof child === 'object' &&
        child !== null &&
        !Array.isArray(child) &&
        'block' in child
      ) {
        if (++visited > MAX_WORKSPACE_NODES) return false;
        for (const [nextKey, nextVal] of Object.entries(child as Record<string, unknown>)) {
          if (nextKey === 'block') {
            stack.push({ value: nextVal, depth, chain: chain + 1 });
          } else {
            stack.push({ value: nextVal, depth: depth + 1, chain: 0 });
          }
        }
      } else {
        stack.push({ value: child, depth: depth + 1, chain: 0 });
      }
    }
  }
  return true;
}

export const WorkspaceJsonSchema = z
  .record(z.string().max(128), z.unknown())
  .refine(isBoundedWorkspaceJson, 'Workspace JSON exceeds nesting or size limits');

/** The start of a simulation: its background by ID, and robot pose and obstacles if changed. */
export const SharedSimLayoutSchema = z.object({
  background: z.string().min(1).max(64).optional(),
  robotPose: z
    .object({ x: z.number().finite(), y: z.number().finite(), thetaRad: z.number().finite() })
    .optional(),
  obstacles: z.array(SharedSimRectSchema).max(32).optional(),
});
export type SharedSimLayout = z.infer<typeof SharedSimLayoutSchema>;

/** A program shared by link: robot, configuration, extensions, simulation and blocks. */
export const SharedProgramSchema = z.object({
  v: z.literal(1),
  robot: z.string().min(1).max(64),
  preset: z.string().min(1).max(64).optional(),
  /** The full configuration, only if it differs from the preset. */
  configuration: ConfigurationModelSchema.optional(),
  /** Extensions active besides the robot's built-in ones. */
  extensions: z.array(ExtensionIdSchema).max(16).optional(),
  /** The neural network, only while the robot's `nn` extension is active. */
  neuralNetwork: NeuralNetworkSchema.optional(),
  sim: SharedSimLayoutSchema.optional(),
  /** The Blockly workspace state, without block IDs. */
  program: WorkspaceJsonSchema,
});
export type SharedProgram = z.infer<typeof SharedProgramSchema>;

/**
 * A program as stored in a version: a shared program without its simulation start, in canonical
 * form (no block IDs, no workspace positions), so equal programs have equal content.
 */
export const ProgramDocumentSchema = SharedProgramSchema.omit({ sim: true });
export type ProgramDocument = z.infer<typeof ProgramDocumentSchema>;
