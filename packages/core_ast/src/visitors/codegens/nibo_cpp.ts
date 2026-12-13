/** The C++ code of the NIBO robots BOB3 and ROB3RTA, whose library offers a `Robot` object. */
import type { CodegenProfile, ConfigurationModel } from '@edulab/protocol';
import { isOfType } from '@edulab/protocol';
import type { NepoExpr } from '../../ast/nodes.js';

/** The NIBO robot of the code; robots of the runtime without one are ROB3RTAs. */
type NiboRobot = NonNullable<CodegenProfile['nibo']>;

/** The includes and the robot object at the start of the program. */
export function niboPrefix(robot: NiboRobot | undefined): string[] {
  if (robot === 'bob3') return ['#include "bob3.h"', 'Bob3 rob;'];
  return ['#include "robot.h"', '#include <stdlib.h>', '#include <math.h>', 'Robot rob;'];
}

/** The reading of a built-in sensor of the robot, or `undefined` for other sensors. */
export function niboSensor(
  expr: Extract<NepoExpr, { kind: 'SensorExpr' }>,
  robot: NiboRobot | undefined,
): string | undefined {
  switch (expr.sensorType) {
    // The library names the touch pads (`EAR_1`) and the arms (`ARM_1`) as the configuration does.
    case 'TOUCH':
      return robot === 'bob3' ? `(rob.getArm(${expr.port}) > 0)` : `rob.getTouch(${expr.port})`;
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
    config.components[port] ?? Object.values(config.components).find((c) => c.name === port);
  const rgb = !led || isOfType(led, ['RGBLED']);
  return `rob.setLed(${port}, ${rgb ? (colour ?? 'RED') : 'ON'});`;
}
