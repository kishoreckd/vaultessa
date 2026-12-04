import { describe, expect, it } from 'vitest';
import {
  timingError,
  timingFor,
  toLocalInputValue,
  type LinkTimingValue,
} from '../src/features/shares/hooks';

const now = new Date('2026-12-04T10:00:00').getTime();
const base: LinkTimingValue = { mode: 'period', duration: '7d', viewLimit: 'unlimited' };
const DAY = 86_400_000;

describe('share link timing', () => {
  it('uses presets, including the 90-day maximum', () => {
    expect(timingFor(base, now).expiresAt.getTime()).toBe(now + 7 * DAY);
    const max = timingFor({ ...base, duration: '90d' }, now).expiresAt.getTime();
    expect(max).toBeLessThanOrEqual(now + 90 * DAY);
    expect(max).toBeGreaterThan(now + 89.9 * DAY);
  });

  it('accepts a custom date and time', () => {
    const custom = { ...base, duration: 'custom' as const, customExpiry: '2026-12-20T18:30' };
    expect(timingError(custom, now)).toBeNull();
    expect(timingFor(custom, now).expiresAt).toEqual(new Date('2026-12-20T18:30'));
  });

  it('rejects missing, past and too-distant custom expiries', () => {
    const custom = { ...base, duration: 'custom' as const };
    expect(timingError({ ...custom, customExpiry: '' }, now)).toMatch(/choose the date/i);
    expect(timingError({ ...custom, customExpiry: '2026-12-01T09:00' }, now)).toMatch(/from now/i);
    const tooFar = toLocalInputValue(new Date(now + 91 * DAY));
    expect(timingError({ ...custom, customExpiry: tooFar }, now)).toMatch(/90 days/);
    expect(() => timingFor({ ...custom, customExpiry: tooFar }, now)).toThrow();
  });

  it('one-time links still allow a single view', () => {
    expect(timingFor({ ...base, mode: 'once' }, now).maxViews).toBe(1);
  });
});
