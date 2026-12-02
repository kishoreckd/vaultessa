import { useState } from 'react';
import { addDays, addYears, endOfDay, format, isValid, startOfDay } from 'date-fns';
import { CalendarDays, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

type Props = {
  id: string;
  value: string | null;
  onChange: (value: string | null) => void;
  error?: string;
};

export function expirationIsoForDate(date: Date): string {
  return endOfDay(date).toISOString();
}

export function ExpirationPicker({ id, value, onChange, error }: Props) {
  const [open, setOpen] = useState(false);
  const selected = value ? new Date(value) : undefined;
  const validSelected = selected && isValid(selected) ? selected : undefined;
  const today = startOfDay(new Date());
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const choose = (date: Date | undefined) => {
    onChange(date ? expirationIsoForDate(date) : null);
    if (date) setOpen(false);
  };

  return (
    <div className="grid gap-2">
      <div className="flex gap-2">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              id={id}
              type="button"
              variant="outline"
              aria-invalid={!!error}
              className={cn('min-h-11 flex-1 justify-start text-left font-normal', !validSelected && 'text-muted-foreground')}
            >
              <CalendarDays />
              {validSelected ? format(validSelected, 'PPP') : 'Never expires'}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto p-0">
            <Calendar
              mode="single"
              selected={validSelected}
              onSelect={choose}
              disabled={{ before: today }}
              captionLayout="dropdown"
              startMonth={today}
              endMonth={addYears(today, 20)}
              timeZone={timeZone}
              className="[--cell-size:--spacing(9)]"
            />
            <div className="grid grid-cols-3 gap-1 border-t p-2">
              <Button type="button" size="sm" variant="ghost" onClick={() => choose(addDays(today, 30))}>30 days</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => choose(addDays(today, 90))}>90 days</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => choose(addYears(today, 1))}>1 year</Button>
            </div>
          </PopoverContent>
        </Popover>
        {validSelected && (
          <Button type="button" variant="outline" size="icon" aria-label="Remove expiration date" onClick={() => onChange(null)}>
            <X />
          </Button>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <p className="text-xs text-muted-foreground">Optional. The item is marked expired at the end of the selected day and is never deleted automatically.</p>
    </div>
  );
}
