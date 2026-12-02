import { describe, expect, it } from 'vitest';
import { opensWithoutRobot } from '../share/share_params.js';

describe('landing page URL', () => {
  it('opens without a robot when the URL names no robot or shared program', () => {
    expect(opensWithoutRobot('', '')).toBe(true);
    expect(opensWithoutRobot('?lang=de&tier=expert', '#other=1')).toBe(true);
  });

  it('opens the robot of loadSystem or of a shared program', () => {
    expect(opensWithoutRobot('?loadSystem=mbot', '')).toBe(false);
    expect(opensWithoutRobot('', '#share=abc')).toBe(false);
  });
});
