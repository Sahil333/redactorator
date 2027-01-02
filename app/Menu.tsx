import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { InfoHint } from "./InfoHint";
import { SwitchTrack } from "./SwitchTrack";

const menuSteps: Partial<Record<string, 1 | -1>> = { ArrowDown: 1, ArrowUp: -1 };

/** A ⋯ button and its menu, both named `label`. `boxed` outlines the button, where it would be missed among a row's other parts. */
export function Menu({ label, disabled, boxed = false, children }: { readonly label: string; readonly disabled: boolean; readonly boxed?: boolean; readonly children: ReactNode }) {
  const menuId = useId();
  return (
    <>
      <button
        type="button"
        popoverTarget={menuId}
        aria-label={label}
        aria-haspopup="menu"
        disabled={disabled}
        className={`grid place-items-center rounded-md text-ink-muted enabled:hover:bg-paper-sunk enabled:hover:text-ink disabled:opacity-50 ${boxed ? "size-6 border border-ink-muted/20" : "size-8"}`}
      >
        <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3 fill-current">
          <path d="M3 6.6a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8Zm5 0a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8Zm5 0a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8Z" />
        </svg>
      </button>
      <MenuPopover id={menuId} label={label}>
        {children}
      </MenuPopover>
    </>
  );
}

/** Where a menu opens: under its button; beside it, rising from its foot, for a button at the bottom of a strip; or beside its row, for a row's own menu. */
const placements = { under: "row-menu", beside: "beside-menu", side: "side-menu" } as const;

interface MenuPopoverProps {
  readonly id: string;
  readonly label: string;
  readonly placement?: keyof typeof placements;
  readonly children: ReactNode;
}

/**
 * The menu a button opens through `popoverTarget={id}`. Arrow keys move through the items; Escape
 * or a click outside closes it.
 */
export function MenuPopover({ id, label, placement = "under", children }: MenuPopoverProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = menuSteps[event.key];
    if (step === undefined) return;
    event.preventDefault();
    // A menu inside this one moves through its own items only.
    event.stopPropagation();
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemradio"], [role="menuitemcheckbox"]')].filter((item) => item.closest('[role="menu"]') === event.currentTarget);
    const at = items.findIndex((item) => item === document.activeElement);
    items.at((at + step) % items.length)?.focus();
  }

  return (
    <div
      ref={menuRef}
      id={id}
      popover="auto"
      role="menu"
      aria-label={label}
      onToggle={(event) => {
        // A menu opened inside this one is heard here too, and keeps the focus it took.
        if (event.target !== event.currentTarget || event.newState !== "open") return;
        // A menu of nothing but choices takes the focus on its first one.
        const first = (items: string) => menuRef.current?.querySelector<HTMLElement>(items);
        (first('[role="menuitem"], [role="menuitemcheckbox"]') ?? first('[role="menuitemradio"]'))?.focus();
      }}
      onKeyDown={onKeyDown}
      onClick={() => menuRef.current?.hidePopover()}
      className={`${placements[placement]} min-w-40 overflow-visible rounded-md border border-rule bg-paper-raised p-1 text-ink shadow-[0_4px_16px_rgb(31_27_22/0.16)]`}
    >
      {children}
    </div>
  );
}

/**
 * One item of a menu; `icon` is the path of a 20-unit icon drawn before its label, `detail` lines
 * under it, `why` the reason it is off, when it is, shown and described, `hint` its description else, and `name` its name for a
 * screen reader when the label alone says too little.
 */
export function MenuItem({ label, icon, detail, why, hint, name, onSelect }: { readonly label: string; readonly icon?: string; readonly detail?: readonly string[]; readonly why?: string | undefined; readonly hint?: string | undefined; readonly name?: string; readonly onSelect: () => void }) {
  const lines = [...(detail ?? []), ...(why === undefined ? [] : [why])];
  return (
    <button
      type="button"
      role="menuitem"
      aria-label={name}
      disabled={why !== undefined}
      aria-description={why ?? hint}
      // Focus follows the pointer, so only one item is ever highlighted, and the keys go on from it.
      onPointerEnter={(event) => event.currentTarget.focus()}
      onClick={onSelect}
      className="flex w-full items-center gap-2.5 rounded px-3 py-1.5 text-left enabled:hover:bg-paper-sunk focus:bg-paper-sunk disabled:text-ink-muted"
    >
      {icon !== undefined && (
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 shrink-0 fill-none stroke-ink-muted stroke-[1.5] [stroke-linecap:round] [stroke-linejoin:round]">
          <path d={icon} />
        </svg>
      )}
      {lines.length === 0 ? (
        label
      ) : (
        <span className="flex flex-col">
          <span>{label}</span>
          {lines.map((line) => (
            <span key={line} className="text-xs text-ink-muted">
              {line}
            </span>
          ))}
        </span>
      )}
    </button>
  );
}

interface MenuChoiceProps {
  readonly label: string;
  /** What can be picked, by its key, and which is. */
  readonly options: readonly { readonly key: string; readonly text: string }[];
  readonly picked: string;
  readonly onPick: (key: string) => void;
}

/** One choice of several in a menu, under its heading, the one picked with a tick; a line after it sets it apart. */
export function MenuChoice({ label, options, picked, onPick }: MenuChoiceProps) {
  return (
    <div role="group" aria-label={label} className="mb-1 border-b border-rule pb-1">
      <p aria-hidden="true" className="px-3 pt-1.5 pb-0.5 text-xs font-semibold text-ink-muted">
        {label}
      </p>
      {options.map(({ key, text }) => (
        <button
          key={key}
          type="button"
          role="menuitemradio"
          aria-checked={key === picked}
          onPointerEnter={(event) => event.currentTarget.focus()}
          onClick={() => onPick(key)}
          className="flex w-full max-w-64 items-center gap-2.5 rounded px-3 py-1.5 text-left enabled:hover:bg-paper-sunk focus:bg-paper-sunk"
        >
          <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0 fill-none stroke-current stroke-[1.75] [stroke-linecap:round] [stroke-linejoin:round]">
            {key === picked && <path d="m3.5 8.5 3 3 6-7" />}
          </svg>
          <span className="min-w-0 truncate">{text}</span>
        </button>
      ))}
    </div>
  );
}

interface MenuSwitchProps {
  readonly label: string;
  readonly icon: ReactNode;
  readonly on: boolean;
  readonly onSwitch: (on: boolean) => void;
  /** What its "i" says to a screen reader, and `children`, as it shows it; a switch whose label says enough has neither. */
  readonly hint?: string;
  readonly children?: ReactNode;
}

/** A menu's switch: its label, an "i" that says what it does, if given, and the switch at the end. The menu stays open as it is switched, so the switch is seen to move. */
export function MenuSwitch({ label, icon, on, onSwitch, hint, children }: MenuSwitchProps) {
  return (
    <div onClick={(event) => event.stopPropagation()} className="relative flex min-h-9 min-w-48 items-center gap-2.5 px-3">
      <button
        type="button"
        role="menuitemcheckbox"
        aria-checked={on}
        aria-label={label}
        aria-description={hint}
        onPointerEnter={(event) => event.currentTarget.focus()}
        onClick={() => onSwitch(!on)}
        className="absolute inset-0 rounded hover:bg-paper-sunk focus:bg-paper-sunk"
      />
      <span aria-hidden="true" className="pointer-events-none relative flex items-center gap-2.5">
        <span className="text-ink-muted">{icon}</span>
        {label}
      </span>
      {hint !== undefined && (
        <span className="relative -ml-2">
          <InfoHint text={hint} align="end" role="menuitem">
            {children}
          </InfoHint>
        </span>
      )}
      <span className="pointer-events-none relative ml-auto flex">
        <SwitchTrack on={on} />
      </span>
    </div>
  );
}
