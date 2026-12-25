import { useState, type KeyboardEvent, type ReactNode } from "react";

const infoIcon = (
  <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4.5 fill-none stroke-current stroke-[1.5] [stroke-linecap:round]">
    <circle cx="10" cy="10" r="7.5" />
    <path d="M10 9v5" />
    <circle cx="10" cy="6.25" r="0.4" className="fill-current" />
  </svg>
);

/**
 * A round "i" that shows `text` in a small box beside it: on hover, on keyboard focus and on a press
 * (a tap), until the pointer leaves, focus moves on, or Escape, as a stand-in's underline does
 * (StandInMarks.tsx). A screen reader hears `text` as the button's name, so the box itself is not
 * read a second time. The box shows `children` in place of `text` when given, and opens towards the
 * left with `align` "end", for a hint near the window's right side. In a menu it is a `menuitem`, which the arrow keys reach.
 */
export function InfoHint({ text, align = "start", role, children = text }: { readonly text: string; readonly align?: "start" | "end"; readonly role?: "menuitem"; readonly children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  // Escape puts the box away first, before it reaches a dialog the hint sits in.
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== "Escape" || !open) return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(false);
  };
  return (
    <span className="relative inline-flex" onPointerEnter={() => setOpen(true)} onPointerLeave={() => setOpen(false)}>
      <button
        type="button"
        role={role}
        aria-label={text}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen(true)}
        onKeyDown={onKeyDown}
        className="grid size-7 place-items-center rounded-full text-ink-muted hover:bg-paper-sunk hover:text-ink"
      >
        {infoIcon}
      </button>
      <span role="tooltip" aria-hidden="true" hidden={!open} className={`absolute top-full z-10 mt-1 w-max max-w-64 rounded-md border border-rule bg-paper-raised px-2.5 py-2 text-xs text-ink shadow-md ${align === "start" ? "left-0" : "right-0"}`}>
        {children}
      </span>
    </span>
  );
}
