import { describe, expect, it } from 'vitest';
import { BlockPlacementSchema, C, CategoryIdSchema, STANDARD_CATEGORY_COLORS } from '../index.js';

describe('@edulab/protocol', () => {
  it('validates standard and custom extension categories and single-level subcategory placements', () => {
    expect(CategoryIdSchema.parse('ACTION')).toBe('ACTION');
    expect(CategoryIdSchema.parse('CALLIBOT2')).toBe('CALLIBOT2');

    const placement = BlockPlacementSchema.parse({
      blockType: 'robActions_motorDiff_on_for',
      tier: 'expert',
      category: 'ACTION',
      subcategory: 'DRIVE',
      availabilityRule: { kind: 'always' },
    });
    expect(placement.subcategory).toBe('DRIVE');
    expect(STANDARD_CATEGORY_COLORS.ACTION).toBe('#F29400');
    expect(C.DRIVE_ACTION).toBe('DriveAction');
  });
});
