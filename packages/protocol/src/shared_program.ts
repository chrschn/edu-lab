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

/** The start of a simulation: its background by ID, and robot pose and obstacles if changed. */
export const SharedSimLayoutSchema = z.object({
  background: z.string().min(1).optional(),
  robotPose: z
    .object({ x: z.number().finite(), y: z.number().finite(), thetaRad: z.number().finite() })
    .optional(),
  obstacles: z.array(SharedSimRectSchema).max(32).optional(),
});
export type SharedSimLayout = z.infer<typeof SharedSimLayoutSchema>;

/** A program shared by link: robot, configuration, extensions, simulation and blocks. */
export const SharedProgramSchema = z.object({
  v: z.literal(1),
  robot: z.string().min(1),
  preset: z.string().min(1).optional(),
  /** The full configuration, only if it differs from the preset. */
  configuration: ConfigurationModelSchema.optional(),
  /** Extensions active besides the robot's built-in ones. */
  extensions: z.array(ExtensionIdSchema).optional(),
  /** The neural network, only while the robot's `nn` extension is active. */
  neuralNetwork: NeuralNetworkSchema.optional(),
  sim: SharedSimLayoutSchema.optional(),
  /** The Blockly workspace state, without block IDs. */
  program: z.record(z.string(), z.unknown()),
});
export type SharedProgram = z.infer<typeof SharedProgramSchema>;

/**
 * A program as stored in a version: a shared program without its simulation start, in canonical
 * form (no block IDs, no workspace positions), so equal programs have equal content.
 */
export const ProgramDocumentSchema = SharedProgramSchema.omit({ sim: true });
export type ProgramDocument = z.infer<typeof ProgramDocumentSchema>;
