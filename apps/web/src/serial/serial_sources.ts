/** Which robots send what their programs print to the serial monitor. */
import type { RobotPluginManifest, TransportKind } from '@edulab/protocol';
import { robotTransport, simulationOnlyTransport } from '../hardware/hardware_runner.js';

/** The transports whose driver passes the program's output on to the lab. */
const OUTPUT_TRANSPORTS: ReadonlySet<TransportKind> = new Set<TransportKind>([
  'webble-pybricks',
  'webserial-pybricks',
  'webserial-repl',
  'webserial-stk500',
  'webusb-daplink',
  'webhid-daplink',
]);

/** Whether the robot's link can't send output, so only the simulation's appears. */
export function robotSendsNoOutput(manifest: RobotPluginManifest): boolean {
  if (simulationOnlyTransport(manifest)) return false;
  const transport = robotTransport(manifest);
  return !transport || !OUTPUT_TRANSPORTS.has(transport.kind);
}
