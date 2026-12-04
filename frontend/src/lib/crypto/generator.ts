export type GeneratorOptions = {
  length: number;
  lowercase: boolean;
  uppercase: boolean;
  digits: boolean;
  symbols: boolean;
  avoidAmbiguous: boolean;
  characterGroups?: string[];
};

export const DEFAULT_GENERATOR_OPTIONS: GeneratorOptions = {
  length: 20,
  lowercase: true,
  uppercase: true,
  digits: true,
  symbols: true,
  avoidAmbiguous: false,
};

const CHARSETS = {
  lowercase: 'abcdefghijklmnopqrstuvwxyz',
  uppercase: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{};:,.?/~',
} as const;
const AMBIGUOUS = /[Il1O0o|]/g;

/** Uniform random integer in [0, max) using rejection sampling (no modulo bias). */
export function randomInt(max: number): number {
  if (!Number.isInteger(max) || max <= 0 || max > 2 ** 32) throw new RangeError('max out of range');
  const limit = Math.floor(2 ** 32 / max) * max;
  const buffer = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buffer);
    const value = buffer[0]!;
    if (value < limit) return value % max;
  }
}

/** Generates a password containing at least one character from each selected set. */
export function generatePassword(options: GeneratorOptions): string {
  if (!Number.isInteger(options.length) || options.length < 1 || options.length > 1024)
    throw new RangeError('Length must be between 1 and 1024');
  const sets = (
    options.characterGroups ??
    (Object.keys(CHARSETS) as Array<keyof typeof CHARSETS>)
      .filter((name) => options[name])
      .map((name) => CHARSETS[name])
  )
    .map((set) => Array.from(options.avoidAmbiguous ? set.replace(AMBIGUOUS, '') : set))
    .filter((set) => set.length > 0);
  if (sets.length === 0) throw new Error('Select at least one character set');

  const length = Math.max(options.length, sets.length);
  const all = sets.flat();
  const chars = sets.map((set) => set[randomInt(set.length)]!);
  while (chars.length < length) chars.push(all[randomInt(all.length)]!);

  // Fisher–Yates so the guaranteed characters aren't always first.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join('');
}

// Local dictionary; eight words provide more than 56 bits of entropy.
const WORDS =
  `acorn amber anchor apple apron arch arrow atlas autumn badge bamboo basin beach beacon berry birch blossom boat breeze bridge bronze brook cabin cactus candle canyon canvas cedar cherry chestnut circle clay cloud clover coast cobalt coral cotton crane creek crown crystal dawn desert dune eagle earth echo elm ember falcon feather fern field finch flame flint forest fossil fox frost garden gate ginger glacier globe gold granite grape grass grove harbor hazel hill honey horizon island ivory jade jasmine jewel juniper kettle kite lake lantern lark laurel leaf lemon lilac lily linen lotus lunar maple marble meadow melon mint mist moon moss mountain nectar night north oak ocean olive onyx orchid otter owl palm paper peach pearl pebble pepper petal pine planet plum pond poppy quartz raven reed reef river robin rock rose ruby sage sand satin scarlet shell shore silver sky slate snow solar sparrow spring spruce star stone storm stream summit sun sunset swift thyme tiger timber topaz trail tulip valley velvet violet walnut wave west wheat willow wind winter wolf wood wren yellow zenith`.split(
    ' ',
  );

export function generatePassphrase(count = 8, separator = '-'): string {
  if (!Number.isInteger(count) || count < 6 || count > 16) throw new RangeError('Choose 6 to 16 words');
  if (!['-', ' ', '.', '_'].includes(separator)) throw new Error('Unsupported separator');
  return Array.from({ length: count }, () => WORDS[randomInt(WORDS.length)]!).join(separator);
}

function entropyStrength(bits: number) {
  const entropyBits = Math.floor(bits);
  const score = (
    entropyBits < 28 ? 0 : entropyBits < 40 ? 1 : entropyBits < 60 ? 2 : entropyBits < 80 ? 3 : 4
  ) as 0 | 1 | 2 | 3 | 4;
  return {
    entropyBits,
    score,
    label: ['Very weak', 'Weak', 'Fair', 'Strong', 'Very strong'][score]!,
  };
}

export function passphraseStrength(count: number) {
  return entropyStrength(count * Math.log2(WORDS.length));
}

export type FromWordsOptions = {
  /** How many secure random characters to add (8–32). */
  extra: number;
  /** Randomly swap some letters for look-alike symbols (a→@, s→$, …). */
  swapLetters: boolean;
  avoidAmbiguous: boolean;
};

export const FROM_WORDS_MAX_BASE = 64;
const SWAPS: Record<string, string> = {
  a: '@',
  e: '3',
  i: '!',
  o: '0',
  s: '$',
  t: '7',
};
const JOINERS = '-_.!#*';

/**
 * Builds a memorable password from the user's own words plus secure randomness.
 * The words are treated as guessable: strength counts only the random parts.
 */
export function generateFromWords(base: string, options: FromWordsOptions) {
  const words = base.trim();
  if (!words) throw new Error('Type a word or phrase first');
  if (Array.from(words).length > FROM_WORDS_MAX_BASE)
    throw new RangeError(`Use ${FROM_WORDS_MAX_BASE} characters or fewer`);
  if (!Number.isInteger(options.extra) || options.extra < 8 || options.extra > 32)
    throw new RangeError('Add 8 to 32 random characters');

  let bits = 0;
  let start = words;
  if (options.swapLetters) {
    // Each swappable letter flips independently; skip the look-alike digit 0 when asked.
    const swapFor = (ch: string) => {
      const swap = SWAPS[ch.toLowerCase()];
      return swap && !(options.avoidAmbiguous && swap === '0') ? swap : undefined;
    };
    const swappable = Array.from(words).filter(swapFor).length;
    start = Array.from(words)
      .map((ch) => (swapFor(ch) && randomInt(2) ? swapFor(ch)! : ch))
      .join('');
    bits += Math.min(swappable, 16); // well-known substitutions: credit at most 16 bits
  }

  const joiner = JOINERS[randomInt(JOINERS.length)]!;
  bits += Math.log2(JOINERS.length);
  const sets = [CHARSETS.uppercase, CHARSETS.lowercase, CHARSETS.digits, '!@#$%^&*-_=+?'].map((set) =>
    options.avoidAmbiguous ? set.replace(AMBIGUOUS, '') : set,
  );
  const random = generatePassword({
    length: options.extra,
    lowercase: true,
    uppercase: true,
    digits: true,
    symbols: true,
    avoidAmbiguous: false,
    characterGroups: sets,
  });
  // Conservative: ignore the small loss from guaranteeing one character per set.
  bits += options.extra * Math.log2(new Set(sets.join('')).size) - sets.length;

  return {
    value: `${start}${joiner}${random}`,
    strength: entropyStrength(bits),
  };
}
