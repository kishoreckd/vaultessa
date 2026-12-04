import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { usePrefs } from '@/lib/prefs';
import { cn } from '@/lib/utils';

const WIDTH = {
  md: 'data-[side=right]:sm:max-w-md',
  lg: 'data-[side=right]:sm:max-w-lg',
  xl: 'data-[side=right]:sm:max-w-xl',
};

export const MIN_DRAWER_WIDTH = 384;
const KEYBOARD_STEP = 48;

/** Largest width that still leaves some of the page visible. */
function maxDrawerWidth() {
  if (typeof window === 'undefined') return 4096; // server-side render in tests
  return Math.max(MIN_DRAWER_WIDTH, Math.round(window.innerWidth * 0.95));
}

export function clampDrawerWidth(width: number, max = maxDrawerWidth()) {
  return Math.round(Math.min(Math.max(width, MIN_DRAWER_WIDTH), max));
}

/**
 * Right-side drawer for create/edit/share tasks: fixed header, scrolling body, sticky footer.
 * Put the primary action in `footer` (use `form="<id>"` on submit buttons).
 * Drag the left edge (or focus it and use ← →) to resize; double-click it to reset.
 */
export function Drawer({
  open,
  onOpenChange,
  title,
  description,
  footer,
  size = 'lg',
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  footer?: ReactNode;
  size?: keyof typeof WIDTH;
  children: ReactNode;
}) {
  const savedWidth = usePrefs((s) => s.drawerWidth);
  const setPrefs = usePrefs((s) => s.set);
  const [dragging, setDragging] = useState(false);
  const width = savedWidth ? clampDrawerWidth(savedWidth) : null;

  const resizeTo = (next: number | null) => setPrefs({ drawerWidth: next === null ? null : clampDrawerWidth(next) });

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (dragging) resizeTo(window.innerWidth - event.clientX);
  }
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const current = width ?? event.currentTarget.parentElement?.getBoundingClientRect().width ?? MIN_DRAWER_WIDTH;
    const next = {
      ArrowLeft: current + KEYBOARD_STEP,
      ArrowRight: current - KEYBOARD_STEP,
      Home: MIN_DRAWER_WIDTH,
      End: maxDrawerWidth(),
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    resizeTo(next);
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className={cn('gap-0 p-0 data-[side=right]:w-full', WIDTH[size], dragging && 'select-none')}
        style={width ? { maxWidth: width } : undefined}
      >
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize panel"
          aria-valuemin={MIN_DRAWER_WIDTH}
          aria-valuemax={maxDrawerWidth()}
          aria-valuenow={width ?? undefined}
          tabIndex={0}
          title="Drag to resize · double-click to reset"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={() => setDragging(false)}
          onPointerCancel={() => setDragging(false)}
          onDoubleClick={() => resizeTo(null)}
          onKeyDown={onKeyDown}
          className="group absolute inset-y-0 -left-1.5 z-10 hidden w-3 cursor-col-resize touch-none outline-none sm:block"
        >
          <span
            className={cn(
              'absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-transparent transition-colors group-hover:bg-primary/60 group-focus-visible:bg-primary',
              dragging && 'bg-primary',
            )}
          />
          <span className="absolute top-1/2 left-1/2 h-10 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-border group-hover:bg-primary/60 group-focus-visible:bg-primary" />
        </div>
        <SheetHeader className="border-b pr-12">
          <SheetTitle className="text-lg font-semibold">{title}</SheetTitle>
          {description && <SheetDescription>{description}</SheetDescription>}
        </SheetHeader>
        <div className="flex-1 overflow-y-auto p-4">{children}</div>
        {footer && <SheetFooter className="flex-row justify-end border-t bg-muted/30">{footer}</SheetFooter>}
      </SheetContent>
    </Sheet>
  );
}
