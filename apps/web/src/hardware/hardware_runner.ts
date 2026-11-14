/** Sends the current program to a physical robot. */
import { blocksRobotRun } from '@edulab/core-ast';
import { WebHardwareConnectionManager } from '@edulab/hardware-web';
import { t } from '@edulab/i18n';
import { useLabStore } from '../store/use_lab_store.js';

/** The connection manager of all robot transports. */
export const hardwareManager = new WebHardwareConnectionManager();

/** Sends the program to the robot and reports the outcome in the status toast. */
export function runProgramOnRobot(): void {
  const {
    diagnostics,
    locale,
    manifest,
    programName,
    nativeCodeOverride,
    generatedSourceCode,
    setStatusToast,
  } = useLabStore.getState();

  if (diagnostics.some(blocksRobotRun)) {
    setStatusToast(t('VALIDATION_BANNER_INVALID_PROGRAM', undefined, locale));
    return;
  }

  const primaryTransport = manifest.transports[0];
  hardwareManager.triggerBrowserFileDownload({
    programName,
    // Code edited by hand in the CODE drawer takes precedence.
    sourceCode: nativeCodeOverride ?? generatedSourceCode,
    binaryExtension: manifest.binaryExtension,
  });
  setStatusToast(
    `${manifest.displayName}: ${t(primaryTransport.labelI18nKey, undefined, locale)} (${programName}.${manifest.binaryExtension})`,
  );
}

/** Stops the program on the robot, if its transport supports that. */
export function stopProgramOnRobot(): void {
  const { locale, manifest, setStatusToast } = useLabStore.getState();
  if (!manifest.transports[0]?.supportsInterrupt) return;
  setStatusToast(`${manifest.displayName}: ${t('MENU_STOP_ROBOT', undefined, locale)}`);
}
