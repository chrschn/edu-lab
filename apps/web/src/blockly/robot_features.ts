/** The current robot's manifest, for blocks whose fields depend on it. */
import { supportedColours } from '@edulab/core-ast';
import type {
  CodegenFeature,
  Connector,
  RobotPluginManifest,
  RobotViewMatrix,
} from '@edulab/protocol';

let robotSource: () => RobotPluginManifest | undefined = () => undefined;

/** Sets where blocks read the manifest of the current robot from. */
export function setBlocklyRobotSource(source: () => RobotPluginManifest | undefined): void {
  robotSource = source;
}

/** The manifest of the current robot. */
export function currentRobot(): RobotPluginManifest | undefined {
  return robotSource();
}

/** Whether the current robot's code generation has the feature. */
export function hasCodegenFeature(feature: CodegenFeature): boolean {
  return robotSource()?.codegen.features?.includes(feature) ?? false;
}

/** The current robot's LED matrix, if its robot view has one. */
export function robotMatrix(): RobotViewMatrix | undefined {
  return robotSource()?.robotView?.matrix;
}

/** The only colours the current robot's programs can use, or `undefined` if it takes any. */
export function robotColours(): readonly string[] | undefined {
  const manifest = robotSource();
  return manifest && supportedColours(manifest);
}

/** The connectors of the current robot, e.g. its ports and pins. */
export function robotConnectors(): readonly Connector[] {
  return robotSource()?.hardware?.connectors ?? [];
}
