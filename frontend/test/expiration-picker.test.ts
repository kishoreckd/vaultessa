import { describe, expect, it } from 'vitest';
import { expirationIsoForDate } from '../src/components/common/expiration-picker';

describe('expiration picker', () => {
  it('stores the expiration at the end of the selected local day', () => {
    const selected = new Date(2026, 10, 16, 9, 30);
    const stored = new Date(expirationIsoForDate(selected));
    expect(stored.getFullYear()).toBe(2026);
    expect(stored.getMonth()).toBe(10);
    expect(stored.getDate()).toBe(16);
    expect(stored.getHours()).toBe(23);
    expect(stored.getMinutes()).toBe(59);
    expect(stored.getSeconds()).toBe(59);
  });
});
