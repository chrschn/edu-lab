/**
 * The helpers with which the Pybricks code of every hub drives a robot with two motors, through
 * `drive_base`, `left_motor` and `right_motor`, `WHEEL_DIAMETER` and `TRACKWIDTH` in mm.
 */
import type { HelperCode } from './hub_hardware.js';

/** Names of the drive helpers. */
export type PybricksDriveHelper =
  | 'circle_circumference'
  | 'get_deg_sec_from_percent'
  | 'deg_sec_to_mm_sec'
  | 'diff_drive'
  | 'drive_straight'
  | 'tank_drive_dist'
  | 'turn_for';

/** The drive helpers, with the hub's conversion of percent of full speed to °/s. */
export function pybricksDriveHelpers(
  getDegSecFromPercent: HelperCode<PybricksDriveHelper>,
): Record<PybricksDriveHelper, HelperCode<PybricksDriveHelper>> {
  return {
    circle_circumference: {
      code: `def circle_circumference(diameter):
    return math.pi * diameter`,
    },
    get_deg_sec_from_percent: getDegSecFromPercent,
    deg_sec_to_mm_sec: {
      uses: ['circle_circumference'],
      code: `def deg_sec_to_mm_sec(deg_sec):
    return (deg_sec / 360) * circle_circumference(WHEEL_DIAMETER)`,
    },
    diff_drive: {
      uses: ['get_deg_sec_from_percent'],
      code: `def diff_drive(left_speed, right_speed, regulated):
    if regulated:
        left_motor.run(get_deg_sec_from_percent(left_speed))
        right_motor.run(get_deg_sec_from_percent(right_speed))
    else:
        left_motor.dc(left_speed)
        right_motor.dc(right_speed)`,
    },
    drive_straight: {
      uses: ['get_deg_sec_from_percent', 'deg_sec_to_mm_sec'],
      // Speeds near 0 would never arrive, so they are raised to 1.5 %.
      code: `def drive_straight(speed, dist):
    if speed == 0 or dist == 0:
        return
    if abs(speed) < 1.5:
        speed = (abs(speed) / speed) * 1.5
    drive_base.settings(straight_speed=abs(deg_sec_to_mm_sec(get_deg_sec_from_percent(speed))))
    drive_base.straight((abs(speed) / speed) * dist * 10)`,
    },
    tank_drive_dist: {
      uses: ['get_deg_sec_from_percent', 'deg_sec_to_mm_sec', 'circle_circumference'],
      code: `def tank_drive_dist(dist, left_speed, right_speed):
    near_zero = 0.5
    # Speeds that cancel out drive no distance.
    if abs(dist) < near_zero or abs(left_speed + right_speed) < near_zero:
        return
    if abs(left_speed - right_speed) < near_zero:
        drive_straight(left_speed, dist)
        return
    sign = abs(dist) / dist
    dist = abs(dist) * 10
    deg_sec_left = get_deg_sec_from_percent(left_speed)
    deg_sec_right = get_deg_sec_from_percent(right_speed)
    speed_left = deg_sec_to_mm_sec(deg_sec_left)
    speed_right = deg_sec_to_mm_sec(deg_sec_right)
    # The faster wheel drives the outer circle.
    if abs(deg_sec_right) > abs(deg_sec_left):
        radius = (TRACKWIDTH / 2.0) * ((speed_left + speed_right) / (speed_right - speed_left))
        left_circle = circle_circumference(radius - TRACKWIDTH / 2)
        right_circle = circle_circumference(radius + TRACKWIDTH / 2)
    else:
        radius = (TRACKWIDTH / 2.0) * ((speed_left + speed_right) / (speed_left - speed_right))
        left_circle = circle_circumference(radius + TRACKWIDTH / 2)
        right_circle = circle_circumference(radius - TRACKWIDTH / 2)
    share = dist / circle_circumference(radius)
    angle_left = share * left_circle / circle_circumference(WHEEL_DIAMETER) * 360
    angle_right = share * right_circle / circle_circumference(WHEEL_DIAMETER) * 360
    left_motor.run_angle(deg_sec_left or 1, sign * abs(angle_left), wait=False)
    right_motor.run_angle(deg_sec_right or 1, sign * abs(angle_right), wait=False)
    while not (left_motor.done() and right_motor.done()):
        wait(10)`,
    },
    turn_for: {
      uses: ['get_deg_sec_from_percent'],
      code: `def turn_for(power, degrees, direction):
    if power == 0 or degrees == 0:
        return
    sign = abs(power) / power
    turn_rate = abs(get_deg_sec_from_percent(power) * WHEEL_DIAMETER / TRACKWIDTH)
    drive_base.settings(turn_rate=max(turn_rate, 5))
    drive_base.turn(sign * degrees * direction)`,
    },
  };
}
