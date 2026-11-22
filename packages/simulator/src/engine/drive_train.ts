/** The drive train of a simulated robot: its wheel motors and whether it drives at all. */
import type { ConfigurationModel, RobotPluginManifest } from '@edulab/protocol';
import { componentParts } from '@edulab/protocol';
import type { SimDriveTrain } from '../vm/interpreter.js';
import { DEFAULT_DRIVE_TRAIN } from '../vm/interpreter.js';
import type { SimRobotInstance } from './sim_scene.js';

/** Motor shaft speed per percent of motor power, about 1000°/s at full power like an EV3 motor. */
const MOTOR_DEG_PER_SEC_PER_PERCENT = 10;

/** Motor shaft speed in °/s; power is limited to ±100 %. */
export function motorDegPerSec(powerPercent: number): number {
  return Math.max(-100, Math.min(100, powerPercent)) * MOTOR_DEG_PER_SEC_PER_PERCENT;
}

/** Drive train of the configuration: its left and right drive motors and wheel dimensions. */
export function resolveDriveTrain(
  config: ConfigurationModel,
  preset?: ConfigurationModel,
): SimDriveTrain {
  // Dimensions missing in the configuration come from the preset, then from the defaults.
  const driveTrain: SimDriveTrain = {
    ...DEFAULT_DRIVE_TRAIN,
    wheelDiameterCm:
      config.wheelDiameterCm ?? preset?.wheelDiameterCm ?? DEFAULT_DRIVE_TRAIN.wheelDiameterCm,
    trackWidthCm: config.trackWidthCm ?? preset?.trackWidthCm ?? DEFAULT_DRIVE_TRAIN.trackWidthCm,
  };
  for (const comp of Object.values(config.components)) {
    const side = String(comp.properties.MOTOR_DRIVE ?? '').toUpperCase();
    const port = (comp.connections.PORT || comp.name).toLowerCase();
    if (side === 'LEFT') driveTrain.leftPort = port;
    else if (side === 'RIGHT') driveTrain.rightPort = port;
  }
  // A drive component, as on SPIKE, names the ports of its motors.
  const drive = Object.values(config.components).find(
    (comp) => comp.componentType === 'DIFFERENTIALDRIVE',
  );
  const left = drive?.connections.MOTOR_L;
  const right = drive?.connections.MOTOR_R;
  if (left && right) {
    driveTrain.leftPort = left.toLowerCase();
    driveTrain.rightPort = right.toLowerCase();
  }
  return driveTrain;
}

/** Whether `robot` moves on wheels: a stationary board only on a part with a drive, e.g. a Calli:bot. */
export function robotDrives(robot: SimRobotInstance): boolean {
  return configurationDrives(robot.manifest, robot.configuration);
}

/** Whether a robot of `manifest` in `configuration` moves on wheels, see {@link robotDrives}. */
export function configurationDrives(
  manifest: RobotPluginManifest,
  configuration: ConfigurationModel,
): boolean {
  if (manifest.kinematics !== 'stationary') return true;
  const hardware = manifest.hardware;
  return (
    hardware !== undefined &&
    Object.values(configuration.components).some((c) =>
      componentParts(hardware, c).includes('DIFFERENTIALDRIVE'),
    )
  );
}
