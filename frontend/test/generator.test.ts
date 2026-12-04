import { loadStrengthEstimator } from '../src/lib/crypto/strength';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  DEFAULT_GENERATOR_OPTIONS,
  estimateStrength,
  generateFromWords,
  generatePassword,
  randomInt,
} from '../src/lib/crypto';
import { safeHref } from '../src/features/vault/vaultTypes';

beforeAll(() => loadStrengthEstimator());

describe('password generator', () => {
  it('respects length and includes every selected character class', () => {
    for (let i = 0; i < 50; i++) {
      const pw = generatePassword({ ...DEFAULT_GENERATOR_OPTIONS, length: 16 });
      expect(pw).toHaveLength(16);
      expect(pw).toMatch(/[a-z]/);
      expect(pw).toMatch(/[A-Z]/);
      expect(pw).toMatch(/\d/);
      expect(pw).toMatch(/[^a-zA-Z0-9]/);
    }
  });

  it('only uses selected sets and can avoid ambiguous characters', () => {
    const pw = generatePassword({
      length: 200,
      lowercase: false,
      uppercase: true,
      digits: true,
      symbols: false,
      avoidAmbiguous: true,
    });
    expect(pw).toMatch(/^[A-Z2-9]+$/);
    expect(pw).not.toMatch(/[IO01]/);
  });

  it('throws when no character set is selected', () => {
    expect(() =>
      generatePassword({
        ...DEFAULT_GENERATOR_OPTIONS,
        lowercase: false,
        uppercase: false,
        digits: false,
        symbols: false,
      }),
    ).toThrow();
  });

  it('randomInt stays in range and covers it', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 2_000; i++) {
      const n = randomInt(10);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(10);
      seen.add(n);
    }
    expect(seen.size).toBe(10);
  });
});

describe('strength estimate', () => {
  it('orders obvious cases', () => {
    expect(estimateStrength('password1').score).toBeLessThanOrEqual(1);
    expect(estimateStrength(generatePassword(DEFAULT_GENERATOR_OPTIONS)).score).toBe(4);
  });
});

describe('safeHref', () => {
  it('allows http(s) and bare hosts, blocks script URLs', () => {
    expect(safeHref('example.com')).toBe('https://example.com/');
    expect(safeHref('http://intranet.local/login')).toBe('http://intranet.local/login');
    expect(safeHref('javascript:alert(1)')).toBeNull();
    expect(safeHref('data:text/html,hi')).toBeNull();
  });
});

describe('generateFromWords', () => {
  it('keeps the words and adds the requested random characters', () => {
    const { value, strength } = generateFromWords('  Kishore-cxo ', {
      extra: 12,
      swapLetters: false,
      avoidAmbiguous: false,
    });
    expect(value.startsWith('Kishore-cxo')).toBe(true);
    expect(value).toHaveLength('Kishore-cxo'.length + 1 + 12);
    expect(strength.entropyBits).toBeGreaterThanOrEqual(70);
  });

  it('produces different results each time', () => {
    const opts = { extra: 12, swapLetters: false, avoidAmbiguous: false };
    expect(generateFromWords('Kishore', opts).value).not.toBe(generateFromWords('Kishore', opts).value);
  });

  it('only swaps letters for known look-alike symbols', () => {
    const { value } = generateFromWords('aaaaaaaaaaaaaaaaaaaa', {
      extra: 8,
      swapLetters: true,
      avoidAmbiguous: false,
    });
    expect(value.slice(0, 20)).toMatch(/^[a@]{20}$/);
  });

  it('avoids look-alike characters when asked', () => {
    for (let i = 0; i < 20; i++) {
      const { value } = generateFromWords('oooo', {
        extra: 32,
        swapLetters: true,
        avoidAmbiguous: true,
      });
      expect(value.slice(0, 4)).toBe('oooo'); // the user's own words are never altered into 0
      expect(value.slice(5)).not.toMatch(/[Il1O0o|]/);
    }
  });

  it('rejects empty words and out-of-range options', () => {
    const opts = { extra: 12, swapLetters: false, avoidAmbiguous: false };
    expect(() => generateFromWords('   ', opts)).toThrow();
    expect(() => generateFromWords('x'.repeat(65), opts)).toThrow(RangeError);
    expect(() => generateFromWords('Kishore', { ...opts, extra: 4 })).toThrow(RangeError);
  });
});
