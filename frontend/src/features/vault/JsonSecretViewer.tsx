import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Copy, Eye, EyeOff } from 'lucide-react';
import { IconAction } from '@/components/common/icon-action';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useClipboard } from '@/hooks/useClipboard';
import { cn } from '@/lib/utils';
import { JsonEditor } from './JsonEditor';

export const isSensitiveJsonKey = (key: string) => {
  const normalized = key.replace(/[^a-z0-9]/gi, '').toLowerCase();
  return ['apikey', 'clientsecret', 'password', 'passwd', 'privatekey', 'secret', 'token', 'accesstoken', 'accesskey', 'auth'].some(
    (candidate) => normalized === candidate || normalized.endsWith(candidate),
  );
};

export function JsonSecretViewer({ value }: { value: string }) {
  const parsed = useMemo((): { valid: boolean; value: unknown } => {
    try {
      return { valid: true, value: JSON.parse(value) as unknown };
    } catch {
      return { valid: false, value: null };
    }
  }, [value]);

  return (
    <Tabs defaultValue="tree" className="w-full">
      <TabsList aria-label="JSON view">
        <TabsTrigger value="code">Code</TabsTrigger>
        <TabsTrigger value="tree" disabled={!parsed.valid}>Tree</TabsTrigger>
      </TabsList>
      <TabsContent value="code" className="mt-3">
        <JsonEditor value={value} readOnly label="JSON code" />
      </TabsContent>
      <TabsContent value="tree" className="mt-3">
        <div className="max-h-[65vh] overflow-auto rounded-lg border bg-muted/20 p-3 font-mono text-xs">
          <JsonNode value={parsed.value} path="$" depth={0} />
        </div>
      </TabsContent>
    </Tabs>
  );
}

function JsonNode({ value, path, depth, property }: { value: unknown; path: string; depth: number; property?: string }) {
  const copy = useClipboard();
  const [open, setOpen] = useState(depth < 2);
  const [revealed, setRevealed] = useState(false);
  const sensitive = property ? isSensitiveJsonKey(property) : false;
  const collection = value !== null && typeof value === 'object';
  const entries = collection ? Object.entries(value as Record<string, unknown>) : [];

  if (!collection) {
    const display = sensitive && !revealed ? '••••••••••••' : JSON.stringify(value);
    return (
      <span className="inline-flex min-w-0 items-center gap-1 align-middle">
        <span className={cn('break-all', typeof value === 'string' && 'text-emerald-600 dark:text-emerald-400')}>{display}</span>
        {sensitive && (
          <IconAction label={revealed ? `Hide ${property}` : `Reveal ${property}`} onClick={() => setRevealed((current) => !current)} className="size-7">
            {revealed ? <EyeOff /> : <Eye />}
          </IconAction>
        )}
        <IconAction label={`Copy ${property ?? 'value'}`} onClick={() => copy(typeof value === 'string' ? value : JSON.stringify(value), property ?? 'JSON value')} className="size-7">
          <Copy />
        </IconAction>
      </span>
    );
  }

  const bracket = Array.isArray(value) ? ['[', ']'] : ['{', '}'];
  return (
    <div>
      <button type="button" className="inline-flex items-center rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
        {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        <span>{bracket[0]}{!open && ` ${entries.length} ${Array.isArray(value) ? 'items' : 'keys'} ${bracket[1]}`}</span>
      </button>
      {open && (
        <div className="ml-3 border-l pl-3">
          {entries.map(([key, child], index) => (
            <div key={`${path}.${key}`} className="py-0.5">
              <span className="text-rose-600 dark:text-rose-400">{Array.isArray(value) ? key : JSON.stringify(key)}</span>
              <span>: </span>
              <JsonNode value={child} property={key} path={`${path}.${key}`} depth={depth + 1} />
              {index < entries.length - 1 && <span>,</span>}
            </div>
          ))}
        </div>
      )}
      {open && <span>{bracket[1]}</span>}
    </div>
  );
}
