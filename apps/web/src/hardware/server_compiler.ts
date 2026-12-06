/** Compiles programs on the lab server. */
import type { FlashPayload } from '@edulab/hardware-web';
import { t } from '@edulab/i18n';
import { avrTarget } from '@edulab/platforms';
import type { MessageKey } from '@edulab/i18n';
import { ProjectWorkflowResponseSchema, programFileName } from '@edulab/protocol';
import type { CompileError, CompilerFamily, RobotPluginManifest } from '@edulab/protocol';
import { useLabStore } from '../store/use_lab_store.js';
import { postJson } from './lab_server.js';

/**
 * The compilers that need the server, and whose programs the browser transfers itself; also `avr`
 * for the boards that have a target.
 */
const SERVER_COMPILERS: readonly CompilerFamily[] = ['mbed-calliope', 'mbed-hex-merge'];

/** Why a program isn't compiled, unless the compiler reports errors in it. */
const COMPILE_ERROR_KEYS: Record<Exclude<CompileError, 'FAILED'>, MessageKey> = {
  TOO_LARGE: 'HARDWARE_ERROR_PROGRAM_TOO_LARGE',
  TIMEOUT: 'SERVER_COMPILE_TIMEOUT',
  BUSY: 'SERVER_COMPILE_BUSY',
  UNAVAILABLE: 'SERVER_COMPILE_UNAVAILABLE',
};

/** Whether the robot runs a binary that the lab server compiles. */
export function compilesOnServer(manifest: RobotPluginManifest): boolean {
  if (manifest.compilerFamily === 'avr') return avrTarget(manifest.id) !== undefined;
  return SERVER_COMPILERS.includes(manifest.compilerFamily);
}

/** The compiled program; null if it doesn't compile, which a toast or a dialog reports. */
export async function compileOnServer(sourceCode: string): Promise<FlashPayload | null> {
  const { configuration, locale, manifest, programName, showToast, setCompilerOutput } =
    useLabStore.getState();
  showToast('info', t('SERVER_COMPILING', undefined, locale));
  let body: unknown;
  try {
    const response = await postJson('/api/projectWorkflow', {
      workflow: 'compilenative',
      robot: manifest.id,
      programName: programFileName(programName),
      language: locale,
      configuration,
      sourceCode,
    });
    body = await response.json();
  } catch {
    body = undefined;
  }
  const result = ProjectWorkflowResponseSchema.safeParse(body);
  if (!result.success) {
    showToast('error', t('ROBOT_LINK_SERVER_UNREACHABLE', undefined, locale));
    return null;
  }
  const { rc, compiledCodeBase64, compileError = 'FAILED', compilerOut } = result.data;
  if (rc === 'ok' && compiledCodeBase64) {
    return {
      programName: programFileName(programName),
      compiledBase64: compiledCodeBase64,
      binaryExtension: manifest.binaryExtension,
    };
  }
  if (compileError === 'FAILED') {
    // The dialog replaces the toast that the program is being compiled.
    useLabStore.getState().dismissToast();
    setCompilerOutput(compilerOut ?? result.data.message ?? '');
  } else {
    const params = { brick: manifest.displayName };
    showToast('error', t(COMPILE_ERROR_KEYS[compileError], params, locale));
  }
  return null;
}
