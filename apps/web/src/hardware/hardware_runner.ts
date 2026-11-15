/** Sends the current program to a physical robot. */
import { blocksRobotRun } from '@edulab/core-ast';
import { WebHardwareConnectionManager } from '@edulab/hardware-web';
import { t } from '@edulab/i18n';
import { runError, useLabStore } from '../store/use_lab_store.js';

/** The connection manager of all robot transports. */
export const hardwareManager = new WebHardwareConnectionManager();

/** Downloads the program for the robot and reports the outcome in a toast. */
export function runProgramOnRobot(): void {
  const {
    configuration,
    diagnostics,
    locale,
    manifest,
    programName,
    nativeCodeOverride,
    generatedSourceCode,
    showToast,
  } = useLabStore.getState();

  if (diagnostics.some(blocksRobotRun)) {
    const { message, options } = runError(configuration, manifest, locale, blocksRobotRun);
    showToast('error', message, options);
    return;
  }

  hardwareManager.triggerBrowserFileDownload({
    programName,
    // Code edited by hand in the CODE drawer takes precedence.
    sourceCode: nativeCodeOverride ?? generatedSourceCode,
    binaryExtension: manifest.binaryExtension,
  });
  const file = `${programName}.${manifest.binaryExtension}`;
  showToast(
    'success',
    t('ROBOT_PROGRAM_DOWNLOADED', { robot: manifest.displayName, file }, locale),
  );
}

/** Stops the program on the robot, if its transport supports that. */
export function stopProgramOnRobot(): void {
  const { locale, manifest, showToast } = useLabStore.getState();
  if (!manifest.transports[0]?.supportsInterrupt) return;
  showToast('info', `${manifest.displayName}: ${t('MENU_STOP_ROBOT', undefined, locale)}`);
}
