import type {
  CodegenProfile,
  ConfigurationModel,
  RobotPluginManifest,
  TargetLanguage,
} from '@edulab/protocol';
import type { NepoExpr, NepoNodeKind, NepoProgram, NepoStmt } from '../../ast/nodes.js';
import {
  generateStackMachineBytecode,
  STACK_MACHINE_UNSUPPORTED_KINDS,
  stackMachineSupports,
} from '../stack_machine_visitor.js';
import type { CodegenOptions } from './codegen_options.js';
import { ASEBA_UNSUPPORTED_KINDS, asebaSupports, generateAsebaSource } from './aseba_visitor.js';
import { CPP_UNSUPPORTED_KINDS, cppSupports, generateCppSource } from './cpp_visitor.js';
import { generateJavaSource, JAVA_UNSUPPORTED_KINDS, javaSupports } from './java_visitor.js';
import { pythonSupports } from './python_robots.js';
import { generatePythonSource, PYTHON_UNSUPPORTED_KINDS } from './python_visitor.js';

/** Node kinds each generator does not support yet; `json` targets run the simulation bytecode. */
const UNSUPPORTED_KINDS: Record<TargetLanguage | 'simulation', ReadonlySet<NepoNodeKind>> = {
  python: new Set(PYTHON_UNSUPPORTED_KINDS),
  cpp: new Set(CPP_UNSUPPORTED_KINDS),
  java: new Set(JAVA_UNSUPPORTED_KINDS),
  aseba: new Set(ASEBA_UNSUPPORTED_KINDS),
  json: new Set(STACK_MACHINE_UNSUPPORTED_KINDS),
  simulation: new Set(STACK_MACHINE_UNSUPPORTED_KINDS),
};

/** Per-robot support of nodes, for target languages where it differs between robots. */
const ROBOT_SUPPORT: Partial<
  Record<TargetLanguage, (node: NepoExpr | NepoStmt, codegen: CodegenProfile) => boolean>
> = {
  python: pythonSupports,
  cpp: cppSupports,
  java: javaSupports,
  aseba: asebaSupports,
};

/** Whether the generator of `target`, or the simulation, can translate the node for the robot. */
export function supportsNode(
  target: TargetLanguage | 'simulation',
  node: NepoExpr | NepoStmt,
  codegen: CodegenProfile,
): boolean {
  if (UNSUPPORTED_KINDS[target].has(node.kind)) return false;
  if (target === 'simulation' || target === 'json') return stackMachineSupports(node);
  return ROBOT_SUPPORT[target]?.(node, codegen) ?? true;
}

/** Generates the source code of the program in the robot's target language. */
export function generateTargetSourceCode(
  program: NepoProgram,
  config: ConfigurationModel,
  manifest: Pick<RobotPluginManifest, 'targetLanguage' | 'codegen'>,
  options: CodegenOptions = {},
): string {
  switch (manifest.targetLanguage) {
    case 'python':
      return generatePythonSource(program, config, manifest.codegen, options);
    case 'cpp':
      return generateCppSource(program, config, manifest.codegen);
    case 'java':
      return generateJavaSource(program, config, manifest.codegen, options);
    case 'aseba':
      return generateAsebaSource(program, config);
    case 'json':
      return JSON.stringify(generateStackMachineBytecode(program, config), null, 2);
  }
}

export { generatePythonSource, generateCppSource, generateJavaSource, generateAsebaSource };
export type { CodegenOptions } from './codegen_options.js';
