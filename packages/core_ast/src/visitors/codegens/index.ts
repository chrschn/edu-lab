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
  stackMachineRobotOnly,
} from '../stack_machine_visitor.js';
import type { CodegenOptions } from './codegen_options.js';
import { ASEBA_UNSUPPORTED_KINDS, asebaSupports, generateAsebaSource } from './aseba_visitor.js';
import { CPP_UNSUPPORTED_KINDS, cppSupports, generateCppSource } from './cpp_visitor.js';
import { generateJavaSource, JAVA_UNSUPPORTED_KINDS, javaSupports } from './java_visitor.js';
import { pythonColours, pythonSupports } from './python_robots.js';
import { EV3_COLOURS } from './colour_names.js';
import { generatePythonSource, PYTHON_UNSUPPORTED_KINDS } from './python_visitor.js';

/** Node kinds each generator does not support yet; `json` targets run the simulation bytecode. */
const UNSUPPORTED_KINDS: Record<TargetLanguage, ReadonlySet<NepoNodeKind>> = {
  python: new Set(PYTHON_UNSUPPORTED_KINDS),
  cpp: new Set(CPP_UNSUPPORTED_KINDS),
  java: new Set(JAVA_UNSUPPORTED_KINDS),
  aseba: new Set(ASEBA_UNSUPPORTED_KINDS),
  json: new Set(STACK_MACHINE_UNSUPPORTED_KINDS),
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

/** The colours each generator can name per robot, by upper-case hex; others take any colour. */
const ROBOT_COLOURS: Partial<
  Record<TargetLanguage, (codegen: CodegenProfile) => Readonly<Record<string, string>> | undefined>
> = {
  python: pythonColours,
  // The Java generator only targets the EV3.
  java: () => EV3_COLOURS,
};

/** The only colours, as upper-case hex, that the robot's programs can use, or `undefined` for any. */
export function supportedColours(
  manifest: Pick<RobotPluginManifest, 'targetLanguage' | 'codegen'>,
): readonly string[] | undefined {
  const colours = ROBOT_COLOURS[manifest.targetLanguage]?.(manifest.codegen);
  return colours && Object.keys(colours);
}

/** Whether the generator of `target` can translate the node for the robot. */
export function supportsNode(
  target: TargetLanguage,
  node: NepoExpr | NepoStmt,
  codegen: CodegenProfile,
): boolean {
  if (UNSUPPORTED_KINDS[target].has(node.kind)) return false;
  // Robots that run the bytecode themselves must not run the simulation's stand-ins.
  if (target === 'json') return stackMachineRobotOnly(node) === undefined;
  return ROBOT_SUPPORT[target]?.(node, codegen) ?? true;
}

/** Generates the source code of the program in the robot's target language. */
export function generateTargetSourceCode(
  program: NepoProgram,
  config: ConfigurationModel,
  manifest: Pick<RobotPluginManifest, 'targetLanguage' | 'codegen' | 'robotView'>,
  options: CodegenOptions = {},
): string {
  const withMatrix = { matrix: manifest.robotView?.matrix, ...options };
  switch (manifest.targetLanguage) {
    case 'python':
      return generatePythonSource(program, config, manifest.codegen, withMatrix);
    case 'cpp':
      return generateCppSource(program, config, manifest.codegen, withMatrix);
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
