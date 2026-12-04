import { useId, useState } from 'react';
import { CircleAlert, Lock, LockOpen, Plus, Trash2 } from 'lucide-react';
import { IconAction } from '@/components/common/icon-action';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { MAX_CUSTOM_FIELDS, MAX_CUSTOM_LABEL, MAX_CUSTOM_VALUE, type CustomField } from './vaultTypes';

/** Error message for a custom field row, or null. Keys are `custom-<index>`. */
export function customFieldErrors(fields: CustomField[] = []): Record<string, string | null> {
  const seen = new Set<string>();
  return Object.fromEntries(
    fields.map((f, i) => {
      const label = f.label.trim();
      let error: string | null = null;
      if (f.value && !label) error = 'Give this field a name.';
      else if (label && seen.has(label.toLowerCase()))
        error = 'Use a different name — this one is already used.';
      else if (f.value.length > MAX_CUSTOM_VALUE)
        error = `Keep the value under ${MAX_CUSTOM_VALUE.toLocaleString()} characters.`;
      if (label) seen.add(label.toLowerCase());
      return [`custom-${i}`, error];
    }),
  );
}

/** Extra name/value pairs on any item. Hidden values are masked like passwords. */
export function CustomFieldsEditor({
  fields,
  errors,
  onChange,
}: {
  fields: CustomField[];
  errors: Record<string, string | undefined>;
  onChange: (fields: CustomField[], changedIndex?: number) => void;
}) {
  const id = useId();
  // Index of a row just added with the button; its name input takes focus when it mounts.
  const [added, setAdded] = useState<number | null>(null);
  const patch = (i: number, next: Partial<CustomField>) =>
    onChange(
      fields.map((f, n) => (n === i ? { ...f, ...next } : f)),
      i,
    );

  return (
    <fieldset className="grid gap-3">
      <legend className="mb-1 text-sm font-medium">Custom fields</legend>
      {fields.length === 0 && (
        <p className="text-xs text-muted-foreground">
          Add anything else you need, like an account ID, region or security answer. Use the lock to hide a
          value like a password.
        </p>
      )}
      {fields.map((field, i) => {
        const error = errors[`custom-${i}`];
        const errorId = `${id}-${i}-error`;
        return (
          <div key={i} className="grid gap-1.5 rounded-lg border p-3">
            <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] sm:items-center">
              <Input
                aria-label={`Field ${i + 1} name`}
                placeholder="Field name"
                autoFocus={i === added}
                maxLength={MAX_CUSTOM_LABEL}
                autoComplete="off"
                spellCheck={false}
                value={field.label}
                aria-invalid={!!error}
                aria-describedby={error ? errorId : undefined}
                onChange={(e) => patch(i, { label: e.target.value })}
              />
              <Input
                aria-label={`${field.label.trim() || `Field ${i + 1}`} value`}
                placeholder="Value"
                type={field.hidden ? 'password' : 'text'}
                autoComplete={field.hidden ? 'new-password' : 'off'}
                spellCheck={false}
                className={cn(field.hidden && 'font-mono')}
                value={field.value}
                aria-invalid={!!error}
                aria-describedby={error ? errorId : undefined}
                onChange={(e) => patch(i, { value: e.target.value })}
              />
              <div className="flex gap-1 justify-self-end">
                <IconAction
                  label={
                    field.hidden
                      ? 'Hidden like a password. Click to show as plain text'
                      : 'Hide like a password'
                  }
                  aria-pressed={!!field.hidden}
                  variant={field.hidden ? 'secondary' : 'ghost'}
                  onClick={() => patch(i, { hidden: !field.hidden })}
                >
                  {field.hidden ? <Lock /> : <LockOpen />}
                </IconAction>
                <IconAction
                  label={`Remove ${field.label.trim() || `field ${i + 1}`}`}
                  onClick={() => onChange(fields.filter((_, n) => n !== i))}
                >
                  <Trash2 />
                </IconAction>
              </div>
            </div>
            {error && (
              <p id={errorId} className="flex items-start gap-1.5 text-xs font-medium text-destructive">
                <CircleAlert className="mt-px size-3.5 shrink-0" />
                {error}
              </p>
            )}
          </div>
        );
      })}
      <Button
        type="button"
        variant="outline"
        className="justify-self-start"
        disabled={fields.length >= MAX_CUSTOM_FIELDS}
        onClick={() => {
          setAdded(fields.length);
          onChange([...fields, { label: '', value: '' }]);
        }}
      >
        <Plus /> Add field
      </Button>
      {fields.length >= MAX_CUSTOM_FIELDS && (
        <p className="text-xs text-muted-foreground">You can add up to {MAX_CUSTOM_FIELDS} custom fields.</p>
      )}
    </fieldset>
  );
}
