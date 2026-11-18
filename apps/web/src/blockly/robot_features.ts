/** The code generation features of the current robot, for blocks whose fields depend on them. */
import type { CodegenFeature, CodegenProfile } from '@edulab/protocol';

let codegenSource: () => CodegenProfile | undefined = () => undefined;

/** Sets where blocks read the code generation profile of the current robot from. */
export function setBlocklyCodegenSource(source: () => CodegenProfile | undefined): void {
  codegenSource = source;
}

/** Whether the current robot's code generation has the feature. */
export function hasCodegenFeature(feature: CodegenFeature): boolean {
  return codegenSource()?.features?.includes(feature) ?? false;
}
