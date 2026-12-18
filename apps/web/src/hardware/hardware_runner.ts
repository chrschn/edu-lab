/** Sends the current program to a physical robot. */
import { blocksRobotRun } from '@edulab/core-ast';
import type { FlashPayload } from '@edulab/hardware-web';
import { t } from '@edulab/i18n';
import { programFileName } from '@edulab/protocol';
import type { RobotPluginManifest, TransportDescriptor } from '@edulab/protocol';
import { recordVersion } from '../api/cloud_programs.js';
import { revealDiagnostics, runError, useLabStore } from '../store/use_lab_store.js';
import { hardwareManager, runOnDirectRobot, stopDirectRobot } from './direct_link.js';
import { compileMpy, toBase64 } from './mpy_compiler.js';
import { robotLinkName, runOnLinkedRobot } from './robot_link.js';
import { compileOnServer, compilesOnServer } from './server_compiler.js';

/** How the play button reaches the robot; undefined if it downloads the program. */
export function robotTransport(manifest: RobotPluginManifest): TransportDescriptor | undefined {
  return hardwareManager.pickTransport(manifest.transports);
}

/** The transport of a robot that runs only in the simulation, if it is one. */
export function simulationOnlyTransport(
  manifest: RobotPluginManifest,
): TransportDescriptor | undefined {
  return manifest.transports.every((transport) => transport.kind === 'sim-only')
    ? manifest.transports[0]
    : undefined;
}

/** Reports any configuration/block errors that prevent running or downloading the program. */
function reportBlockingRobotDiagnostics(): boolean {
  const { configuration, diagnostics, locale, manifest, showToast } = useLabStore.getState();
  if (!diagnostics.some(blocksRobotRun)) return false;
  const { message, options } = runError(
    configuration,
    manifest,
    locale,
    blocksRobotRun,
    diagnostics,
  );
  showToast('error', message, options);
  useLabStore.setState({ diagnosticsReveal: revealDiagnostics(diagnostics, blocksRobotRun) });
  return true;
}

/** Runs the program on the robot, connecting it first if needed, or downloads it. */
export function runProgramOnRobot(): void {
  const { manifest, nativeCodeOverride, generatedSourceCode, setTransportProblem } =
    useLabStore.getState();

  // The dialog explains it and offers robots to convert the program to.
  if (simulationOnlyTransport(manifest)) {
    setTransportProblem('SIMULATION_ONLY');
    return;
  }
  if (reportBlockingRobotDiagnostics()) return;

  recordVersion('run_robot');
  // Code edited by hand in the CODE drawer takes precedence.
  const sourceCode = nativeCodeOverride ?? generatedSourceCode;
  const transport = robotTransport(manifest);
  if (transport?.kind === 'token-daemon') {
    runOverRobotLink(sourceCode);
    return;
  }
  if (transport) {
    void runOnDirectRobot(transport, () => programPayload(sourceCode));
    return;
  }
  // The robot has drivers, but none works in this browser: the dialog offers the download.
  if (hardwareManager.unsupportedDriverTransports(manifest.transports).length > 0) {
    setTransportProblem('NO_BROWSER_API');
    return;
  }
  downloadProgram();
}

/** Downloads the program as a file, for the user to copy to the robot. */
export function downloadProgram(): void {
  if (reportBlockingRobotDiagnostics()) return;
  const { manifest, nativeCodeOverride, generatedSourceCode } = useLabStore.getState();
  const sourceCode = nativeCodeOverride ?? generatedSourceCode;
  // Only compiled programs wait for the compiler.
  if (compilesInBrowser(manifest) || compilesOnServer(manifest)) {
    void programPayload(sourceCode).then((payload) => payload && saveProgramFile(payload));
  } else {
    saveProgramFile(sourcePayload(sourceCode));
  }
}

function saveProgramFile(payload: FlashPayload): void {
  const { locale, manifest, showToast } = useLabStore.getState();
  hardwareManager.triggerBrowserFileDownload(payload);
  const file = `${payload.programName}.${payload.binaryExtension}`;
  showToast(
    'success',
    t('ROBOT_PROGRAM_DOWNLOADED', { robot: manifest.displayName, file }, locale),
  );
}

/** Whether the robot runs bytecode that the browser compiles. */
function compilesInBrowser(manifest: RobotPluginManifest): boolean {
  return manifest.compilerFamily === 'python-mpy';
}

/** The program as the robot runs it; null if it doesn't compile, which is reported. */
async function programPayload(sourceCode: string): Promise<FlashPayload | null> {
  const { manifest, programName } = useLabStore.getState();
  if (compilesOnServer(manifest)) return compileOnServer(sourceCode);
  if (!compilesInBrowser(manifest)) return sourcePayload(sourceCode);
  const { mpy, errors } = await compileMpy(sourceCode);
  if (!mpy) {
    const { locale, showToast } = useLabStore.getState();
    showToast('error', t('MPY_COMPILE_FAILED', { error: errors.join('\n') }, locale));
    return null;
  }
  return {
    programName: programFileName(programName),
    compiledBase64: toBase64(mpy),
    binaryExtension: 'mpy',
  };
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
  return {
    programName: programFileName(programName),
    sourceCode,
    binaryExtension: manifest.binaryExtension,
  };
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
