import { useStrengthEstimator } from '@/hooks/useStrengthEstimator';
import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { StrengthMeter } from '@/components/common/strength-meter';
import { useClipboard } from '@/hooks/useClipboard';
import {
  FROM_WORDS_MAX_BASE,
  estimateStrength,
  generateFromWords,
  generatePassphrase,
  generatePassword,
  passphraseStrength,
} from '@/lib/crypto';

const GROUPS = [
  ['A–Z', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'],
  ['a–z', 'abcdefghijklmnopqrstuvwxyz'],
  ['0–9', '0123456789'],
  ['# $ % & @ ^ ~', '#$%&@^~'],
  ['{ [ ( | ) ] }', '{[(|)]}'],
  ['. , : ;', '.,:;'],
  ['Quotes', '\'"`'],
  ['/ \\ _ -', '/\\_-'],
  ['< * + ! ? =', '<*+!?='],
  ['Emoji', '😀🚀🌈🔒⭐🍀🎈🐬'],
] as const;

export function GeneratorPanel({ onUse }: { onUse?: (value: string) => void }) {
  useStrengthEstimator();
  const id = useId();
  const [mode, setMode] = useState('password');
  const [length, setLength] = useState(20);
  const [count, setCount] = useState(8);
  const [separator, setSeparator] = useState('-');
  const [groups, setGroups] = useState<number[]>([0, 1, 2, 3]);
  const [avoid, setAvoid] = useState(false);
  const [base, setBase] = useState('');
  const [extra, setExtra] = useState(12);
  const [swap, setSwap] = useState(false);
  const [wordsStrength, setWordsStrength] = useState<ReturnType<typeof generateFromWords>['strength']>();
  const [value, setValue] = useState(() =>
    generatePassword({
      length: 20,
      uppercase: true,
      lowercase: true,
      digits: true,
      symbols: true,
      avoidAmbiguous: false,
    }),
  );
  const copy = useClipboard();
  const generate = (
    kind = mode,
    size = length,
    words = count,
    sep = separator,
    selected = groups,
    ambiguous = avoid,
  ) => {
    if (kind === 'words') return generateWords(base, extra, swap, ambiguous);
    setValue(
      kind === 'passphrase'
        ? generatePassphrase(words, sep)
        : generatePassword({
            length: size,
            lowercase: true,
            uppercase: true,
            digits: true,
            symbols: true,
            avoidAmbiguous: ambiguous,
            characterGroups: selected.map((i) => GROUPS[i]![1]),
          }),
    );
  };
  const generateWords = (text: string, add: number, swapLetters: boolean, ambiguous: boolean) => {
    if (!text.trim()) {
      setValue('');
      setWordsStrength(undefined);
      return;
    }
    const result = generateFromWords(text, {
      extra: add,
      swapLetters,
      avoidAmbiguous: ambiguous,
    });
    setValue(result.value);
    setWordsStrength(result.strength);
  };
  const strength =
    mode === 'passphrase'
      ? passphraseStrength(count)
      : mode === 'words'
        ? wordsStrength
        : estimateStrength(value);
  return (
    <div className="grid gap-4">
      <Tabs
        value={mode}
        onValueChange={(next) => {
          setMode(next);
          generate(next);
        }}
      >
        <TabsList>
          <TabsTrigger value="password">Password</TabsTrigger>
          <TabsTrigger value="passphrase">Passphrase</TabsTrigger>
          <TabsTrigger value="words">My words</TabsTrigger>
        </TabsList>
      </Tabs>
      <output
        aria-label="Generated password"
        className="break-all rounded-lg border bg-muted/40 p-3 font-mono"
      >
        {value || <span className="font-sans text-muted-foreground">Type your words below to start.</span>}
      </output>
      {strength && <StrengthMeter strength={strength} />}
      {mode === 'words' ? (
        <>
          <label htmlFor={`${id}-base`} className="text-sm font-medium">
            Start with something you'll remember
          </label>
          <Input
            id={`${id}-base`}
            className="font-mono"
            placeholder="e.g. Kishore-cxo"
            autoComplete="off"
            spellCheck={false}
            maxLength={FROM_WORDS_MAX_BASE}
            value={base}
            aria-describedby={`${id}-base-hint`}
            onChange={(e) => {
              setBase(e.target.value);
              generateWords(e.target.value, extra, swap, avoid);
            }}
          />
          <p id={`${id}-base-hint`} className="text-xs text-muted-foreground">
            Vaultessa adds random characters so it's hard to guess. Names and words are easy to guess on their
            own, so the strength shown counts only the random part.
          </p>
          <label htmlFor={`${id}-extra`} className="text-sm font-medium">
            Random characters added: {extra}
          </label>
          <input
            id={`${id}-extra`}
            className="w-full accent-primary"
            type="range"
            min={8}
            max={32}
            value={extra}
            onChange={(e) => {
              const n = Number(e.target.value);
              setExtra(n);
              generateWords(base, n, swap, avoid);
            }}
          />
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={swap}
              onChange={(e) => {
                setSwap(e.target.checked);
                generateWords(base, extra, e.target.checked, avoid);
              }}
            />{' '}
            Swap some letters for symbols (a → @, s → $)
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={avoid}
              onChange={(e) => {
                setAvoid(e.target.checked);
                generateWords(base, extra, swap, e.target.checked);
              }}
            />{' '}
            Avoid look-alike characters
          </label>
        </>
      ) : mode === 'password' ? (
        <>
          <label htmlFor={`${id}-length`} className="text-sm font-medium">
            Length: {length} characters
          </label>
          <div className="flex items-center gap-3">
            <input
              id={`${id}-length`}
              className="w-full accent-primary"
              type="range"
              min={12}
              max={128}
              value={length}
              onChange={(e) => {
                const n = Number(e.target.value);
                setLength(n);
                generate(mode, n);
              }}
            />
            <Input
              aria-label="Password length"
              type="number"
              className="w-24"
              min={12}
              max={128}
              value={length}
              onChange={(e) => {
                const n = Math.min(128, Math.max(12, Number(e.target.value) || 12));
                setLength(n);
                generate(mode, n);
              }}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            {GROUPS.map(([label], i) => (
              <Button
                key={label}
                type="button"
                size="sm"
                variant={groups.includes(i) ? 'default' : 'outline'}
                aria-pressed={groups.includes(i)}
                onClick={() => {
                  const next = groups.includes(i) ? groups.filter((n) => n !== i) : [...groups, i];
                  if (!next.length) return;
                  setGroups(next);
                  generate(mode, length, count, separator, next);
                }}
              >
                {label}
              </Button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={avoid}
              onChange={(e) => {
                setAvoid(e.target.checked);
                generate(mode, length, count, separator, groups, e.target.checked);
              }}
            />{' '}
            Avoid look-alike characters
          </label>
          {groups.includes(9) && (
            <p className="text-xs text-muted-foreground">Some websites do not accept emoji in passwords.</p>
          )}
        </>
      ) : (
        <>
          <label className="grid gap-2 text-sm">
            Words: {count}
            <input
              className="accent-primary"
              type="range"
              min={6}
              max={16}
              value={count}
              onChange={(e) => {
                const n = Number(e.target.value);
                setCount(n);
                generate(mode, length, n);
              }}
            />
          </label>
          <label className="grid gap-2 text-sm">
            Separator
            <Select
              value={separator}
              onValueChange={(value) => {
                setSeparator(value);
                generate(mode, length, count, value);
              }}
            >
              <SelectTrigger className="w-full" aria-label="Separator">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {['-', ' ', '.', '_'].map((s) => (
                  <SelectItem key={s} value={s}>
                    {s === ' ' ? 'Space' : s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <p className="text-xs text-muted-foreground">
            Uses a local dictionary and secure randomness. Eight or more words are recommended.
          </p>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={!value} onClick={() => generate()}>
          Regenerate
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={!value}
          onClick={() => void copy(value, 'Password')}
        >
          Copy
        </Button>
        {onUse && (
          <Button type="button" disabled={!value} onClick={() => onUse(value)}>
            Use this password
          </Button>
        )}
      </div>
    </div>
  );
}
