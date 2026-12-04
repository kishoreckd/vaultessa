import { describe, expect, it } from 'vitest';
import { MIN_DRAWER_WIDTH, clampDrawerWidth } from '../src/components/common/drawer';

describe('drawer resizing', () => {
  it('keeps the width between the minimum and the allowed maximum', () => {
    expect(clampDrawerWidth(100, 1400)).toBe(MIN_DRAWER_WIDTH);
    expect(clampDrawerWidth(700.4, 1400)).toBe(700);
    expect(clampDrawerWidth(5000, 1400)).toBe(1400);
  });
});
