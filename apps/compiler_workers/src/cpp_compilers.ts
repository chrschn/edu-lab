/** The C++ compilers, which the API runs itself or leaves to a compiler worker. */
import { avrTarget, getRequiredPlatformManifest } from '@edulab/platforms';
import type { CompileResult, RobotId } from '@edulab/protocol';
import { compileAvrCpp } from './avr_cpp.js';
import { compileCalliopeCpp } from './calliope_cpp.js';

/** Whether the robot's C++ programs are compiled to a binary; the other robots get a stand-in. */
export function compilesCpp(robot: RobotId): boolean {
  const family = getRequiredPlatformManifest(robot).compilerFamily;
  return family === 'mbed-calliope' || (family === 'avr' && avrTarget(robot) !== undefined);
}

/** Compiles the C++ program for the robot, which `compilesCpp`. */
export function compileCpp(
  robot: RobotId,
  sourceCode: string,
  signal?: AbortSignal,
): Promise<CompileResult> {
  return getRequiredPlatformManifest(robot).compilerFamily === 'avr'
    ? compileAvrCpp(robot, sourceCode, signal)
    : compileCalliopeCpp(robot, sourceCode, signal);
}
