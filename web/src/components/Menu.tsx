import { useEffect, useRef, useState, type ReactNode } from "react";

import { Button } from "@app/components/Button";
import { ChevronDownIcon } from "@app/components/icons/Icon";

/**
 * A button that opens a short list of more buttons, below it.
 *
 * Below, because the one place it is used is the toolbar at the head of the list. No ellipsis on
 * the label: opening a menu asks nothing, and the chevron already says a list is coming. It
 * closes on a choice, on Escape, and on a press anywhere else.
 */
export function Menu({
  label,
  name,
  disabled,
  head,
  children,
}: {
  label: ReactNode;
  /** What it is called where its label is only a mark: no chevron then, and it opens from its
   *  right edge, since a mark alone stands at the end of a line. */
  name?: string;
  disabled?: boolean;
  /** What stands over the items, in a block of its own, and is not one of them. It scrolls when
   *  there is more of it than fits, and the items stay. */
  head?: (close: () => void) => ReactNode;
  /** The items, each given a way to close the menu once it has done its thing. */
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const close = () => setOpen(false);
  const items = (
    <div
      role="menu"
      // Level with the words of the cards over them, where there are some.
      className={`flex shrink-0 flex-col ${head ? "px-2.5 py-1.5" : "p-1"}`}
    >
      {children(close)}
    </div>
  );

  return (
    <div ref={box} className="relative">
      <Button
        size="compact"
        aria-label={name}
        title={name}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
      >
        {label}
        {name ? null : <ChevronDownIcon className={open ? "rotate-180" : ""} />}
      </Button>
      {open ? (
        <div
          className={`aloft absolute top-full z-40 mt-1.5 flex min-w-32 flex-col rounded-lg bg-bg ${
            name ? "right-0" : "left-0"
          } ${head ? "max-h-[calc(100dvh-7rem)] w-80 max-w-[calc(100vw-1.5rem)]" : ""}`}
        >
          {head ? (
            <div className="min-h-0 overflow-y-auto overscroll-contain border-b border-line p-2">
              {head(close)}
            </div>
          ) : null}
          {items}
        </div>
      ) : null}
    </div>
  );
}

/** One line of a menu. */
export function MenuItem({
  danger,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { danger?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      className={`rounded px-2.5 py-1.5 text-left text-xs whitespace-nowrap hover:bg-shade disabled:opacity-50 ${
        danger ? "text-accent" : "text-fg"
      }`}
      {...props}
    />
  );
}
