/** Sends the current program to a physical robot. */
import { blocksRobotRun } from '@edulab/core-ast';
import type { FlashPayload } from '@edulab/hardware-web';
import { t } from '@edulab/i18n';
import type { RobotPluginManifest, TransportDescriptor } from '@edulab/protocol';
import { runError, useLabStore } from '../store/use_lab_store.js';
import { hardwareManager, runOnDirectRobot, stopDirectRobot } from './direct_link.js';
import { robotLinkName, runOnLinkedRobot } from './robot_link.js';

/** How the play button reaches the robot; undefined if it downloads the program. */
export function robotTransport(manifest: RobotPluginManifest): TransportDescriptor | undefined {
  return hardwareManager.pickTransport(manifest.transports);
}

/** Runs the program on the robot, connecting it first if needed, or downloads it. */
export function runProgramOnRobot(): void {
  const {
    configuration,
    diagnostics,
    locale,
    manifest,
    nativeCodeOverride,
    generatedSourceCode,
    showToast,
    setTransportUnsupportedOpen,
  } = useLabStore.getState();

  if (diagnostics.some(blocksRobotRun)) {
    const { message, options } = runError(configuration, manifest, locale, blocksRobotRun);
    showToast('error', message, options);
    return;
  }

  // Code edited by hand in the CODE drawer takes precedence.
  const sourceCode = nativeCodeOverride ?? generatedSourceCode;
  const transport = robotTransport(manifest);
  if (transport?.kind === 'token-daemon') {
    runOverRobotLink(sourceCode);
    return;
  }
  if (transport) {
    void runOnDirectRobot(transport, () => Promise.resolve(sourcePayload(sourceCode)));
    return;
  }
  // The robot has drivers, but none works in this browser: the dialog offers the download.
  if (hardwareManager.unsupportedDriverTransports(manifest.transports).length > 0) {
    setTransportUnsupportedOpen(true);
    return;
  }
  downloadProgram();
}

/** Downloads the program as a file, for the user to copy to the robot. */
export function downloadProgram(): void {
  const { locale, manifest, programName, nativeCodeOverride, generatedSourceCode, showToast } =
    useLabStore.getState();
  hardwareManager.triggerBrowserFileDownload(
    sourcePayload(nativeCodeOverride ?? generatedSourceCode),
  );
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

/** The program's source, to send as it is. */
function sourcePayload(sourceCode: string): FlashPayload {
  const { programName, manifest } = useLabStore.getState();
  return { programName, sourceCode, binaryExtension: manifest.binaryExtension };
}

/** Stops the program on the robot, if its transport supports that. */
export function stopProgramOnRobot(): void {
  const { locale, manifest, robotLink, showToast } = useLabStore.getState();
  if (!robotTransport(manifest)?.supportsInterrupt) return;
  if (robotLink.via === 'direct') {
    void stopDirectRobot();
    return;
  }
  showToast('info', `${manifest.displayName}: ${t('MENU_STOP_ROBOT', undefined, locale)}`);
}
