/** The C++ code of the NIBO robots BOB3 and ROB3RTA, whose libraries offer a `rob` object. */
import type { CodegenProfile, ConfigurationModel } from '@edulab/protocol';
import { isOfType } from '@edulab/protocol';
import type { NepoExpr } from '../../ast/nodes.js';
import { safePinToken } from './safe_codegen.js';

/** The NIBO robot of the code; robots of the runtime without one are ROB3RTAs. */
type NiboRobot = NonNullable<CodegenProfile['nibo']>;

/** The includes and the robot object at the start of the program. */
export function niboPrefix(robot: NiboRobot | undefined): string[] {
  const [header, type] = robot === 'bob3' ? ['bob3.h', 'Bob3'] : ['robot.h', 'Robot'];
  return [`#include "${header}"`, '#include <stdlib.h>', '#include <math.h>', `${type} rob;`];
}

/**
 * Whether the BOB3 arm of the touch port is touched: the whole arm (`ARM_1`) anywhere, or one of
 * its zones (`ARM_1_TOP`), which `getArm` reports as `ARM_TOP`.
 */
function bob3Arm(port: string): string {
  const match = /^(ARM_\d)(?:_([A-Za-z0-9_]+))?$/.exec(port);
  const arm = match ? match[1] : safePinToken(port, 'ARM_1');
  const zone = match?.[2];
  return zone ? `(rob.getArm(${arm}) == ARM_${zone})` : `(rob.getArm(${arm}) > 0)`;
}

/** The reading of a built-in sensor of the robot, or `undefined` for other sensors. */
export function niboSensor(
  expr: Extract<NepoExpr, { kind: 'SensorExpr' }>,
  robot: NiboRobot | undefined,
): string | undefined {
  switch (expr.sensorType) {
    // The library names the touch pads (`EAR_1`) and the arms (`ARM_1`) as the configuration does.
    case 'TOUCH':
      return robot === 'bob3'
        ? bob3Arm(expr.port)
        : `rob.getTouch(${safePinToken(expr.port, 'EAR_1')})`;
    // The light of its own IR LED that obstacles reflect, or the ambient infrared light.
    case 'INFRARED':
      return expr.mode === 'REFLEXION' ? 'rob.getIRSensor()' : 'rob.getIRLight()';
    case 'TEMPERATURE':
      return 'rob.getTemperature()';
    case 'CODE':
      return 'rob.getID()';
    default:
      return undefined;
  }
}

/**
 * The statement that lights the LED `port`: an RGB LED in `colour`, red without one, or a white
 * LED, which only turns on.
 */
export function niboLedOn(
  config: ConfigurationModel,
  port: string,
  colour: string | undefined,
): string {
  const led =
    (Object.hasOwn(config.components, port) ? config.components[port] : undefined) ??
    Object.values(config.components).find((c) => c.name === port);
  const rgb = !led || isOfType(led, ['RGBLED']);
  return `rob.setLed(${safePinToken(port, 'LED_1')}, ${rgb ? (colour ?? 'RED') : 'ON'});`;
}
