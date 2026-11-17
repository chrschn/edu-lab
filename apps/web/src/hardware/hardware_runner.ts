/** Sends the current program to a physical robot. */
import { blocksRobotRun } from '@edulab/core-ast';
import { WebHardwareConnectionManager } from '@edulab/hardware-web';
import { t } from '@edulab/i18n';
import { runError, useLabStore } from '../store/use_lab_store.js';
import { hasRobotLink, robotLinkName, runOnLinkedRobot } from './robot_link.js';

/** The connection manager of all robot transports. */
const hardwareManager = new WebHardwareConnectionManager();

/** Runs the program on the robot, connecting it first if needed, or downloads it. */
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

  // Code edited by hand in the CODE drawer takes precedence.
  const sourceCode = nativeCodeOverride ?? generatedSourceCode;
  if (hasRobotLink(manifest.transports[0]?.kind)) {
    runOverRobotLink(sourceCode);
    return;
  }

  hardwareManager.triggerBrowserFileDownload({
    programName,
    sourceCode,
    binaryExtension: manifest.binaryExtension,
  });
  const file = `${programName}.${manifest.binaryExtension}`;
  showToast(
    'success',
    t('ROBOT_PROGRAM_DOWNLOADED', { robot: manifest.displayName, file }, locale),
  );
}

/** Sends the program to the linked robot; without a link, the connect dialog sets one up first. */
function runOverRobotLink(sourceCode: string): void {
  const { robotLink, locale, showToast, setConnectDialogOpen } = useLabStore.getState();
  switch (robotLink.state) {
    case 'none':
    case 'disconnected':
      setConnectDialogOpen(true);
      return;
    case 'waiting':
      return;
    case 'busy':
      showToast('info', t('ROBOT_LINK_BUSY_TOAST', { brick: robotLinkName() }, locale));
      return;
    case 'connected':
      void runOnLinkedRobot(sourceCode);
  }
}

/** Stops the program on the robot, if its transport supports that. */
export function stopProgramOnRobot(): void {
  const { locale, manifest, showToast } = useLabStore.getState();
  if (!manifest.transports[0]?.supportsInterrupt) return;
  showToast('info', `${manifest.displayName}: ${t('MENU_STOP_ROBOT', undefined, locale)}`);
}
