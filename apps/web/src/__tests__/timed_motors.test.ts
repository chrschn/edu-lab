import { blockSpecContext, blockSpecs } from '@edulab/blocks';
import { getRequiredPlatformManifest } from '@edulab/platforms';
import type { RobotId } from '@edulab/protocol';
import { describe, expect, it } from 'vitest';

const MOTION_BLOCKS = [
  'robActions_motorDiff_on_for',
  'robActions_motorDiff_turn_for',
  'robActions_motorDiff_curve_for',
  'robActions_motor_on_for',
];

const specs = (robot: RobotId) =>
  blockSpecs(blockSpecContext(getRequiredPlatformManifest(robot), undefined));

describe('motion blocks of robots without wheel encoders', () => {
  it.each<RobotId>(['mbot', 'botnroll', 'thymio', 'joycar'])('ask %s for a time in ms', (robot) => {
    for (const type of MOTION_BLOCKS) {
      const spec = specs(robot).get(type);
      expect(spec?.message, type).toContain('%{BKY_MOTOR_TIME}');
      expect(spec?.fields.map((f) => f.name)).not.toContain('MOTORROTATION');
    }
  });

  it('keep the distance, angle and rotations of other robots', () => {
    for (const type of MOTION_BLOCKS) {
      expect(specs('ev3lejosv1').get(type)?.message, type).not.toContain('%{BKY_MOTOR_TIME}');
    }
  });
});
