import { useEffect, useEffectEvent, useRef, useState, type FocusEvent, type ReactNode, type RefObject } from "react";

/**
 * How a message behaves. A success goes by itself, and so does one that says for how long it shows; progress lasts as long as its work; the others
 * stay. A failure and a warning are read out at once. Any of them can be dismissed.
 */
type Tone = "success" | "failure" | "warning" | "info" | "progress";

export interface Message {
  /** Unique to this occurrence: a newer message of the same kind comes with a new id. */
  readonly id: string;
  readonly tone: Tone;
  readonly text: ReactNode;
  /**
   * Whether it stays when another document is opened: the open document's own messages, which show
   * again with it, and the files not added. Other messages go then.
   */
  readonly staysOnOpening: boolean;
  /** Buttons beside Dismiss, such as Run. */
  readonly actions?: readonly { readonly label: string; readonly disabled: boolean; readonly onClick: () => void }[];
  /** What dismissing it does beyond putting it away. */
  readonly onDismiss?: () => void;
  /** It goes by itself after this many milliseconds; what it offers can then be had another way. */
  readonly showsFor?: number;
}

const ids = new WeakMap<object, string>();
let made = 0;

/** An id for the occurrence `source` stands for: one per object, so a newer state object is a newer message. */
export function occurrenceOf(source: object): string {
  const known = ids.get(source);
  if (known !== undefined) return known;
  made += 1;
  const id = `occurrence-${made}`;
  ids.set(source, id);
  return id;
}

/** Counts the times `value` has changed: a new number for each new occurrence of a message read from a plain value. */
export function useOccurrence(value: unknown): number {
  const [seen, setSeen] = useState({ value, count: 0 });
  if (Object.is(seen.value, value)) return seen.count;
  const next = { value, count: seen.count + 1 };
  setSeen(next);
  return next.count;
}

/** What the area keeps between renders: the messages' order of appearance, those put away, and the ones that go when another document opens. */
interface Tracked {
  readonly opening: string | undefined;
  readonly order: readonly string[];
  readonly goOnOpening: readonly string[];
  readonly hidden: ReadonlySet<string>;
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, index) => id === b[index]);

function track(was: Tracked, messages: readonly Message[], opening: string | undefined): Tracked {
  const present = new Set(messages.map((message) => message.id));
  const order = [...was.order.filter((id) => present.has(id)), ...messages.flatMap(({ id }) => (was.order.includes(id) ? [] : [id]))];
  const goOnOpening = messages.filter((message) => !message.staysOnOpening && message.tone !== "progress").map((message) => message.id);
  const opened = opening !== was.opening;
  if (!opened && sameList(order, was.order) && sameList(goOnOpening, was.goOnOpening)) return was;
  return { opening, order, goOnOpening, hidden: opened ? new Set([...was.hidden, ...was.goOnOpening]) : was.hidden };
}

const SUCCESS_SHOWS_FOR = 6000;
const MOST_SHOWN = 3;

/**
 * The messages shown now, newest last, and how to put one away. A success goes by itself after about
 * six seconds, and any other after its own time, unless `paused`; opening another document puts away every message not its own.
 */
function useNotifications(messages: readonly Message[], opening: string | undefined, paused: boolean) {
  const [tracked, setTracked] = useState<Tracked>(() => ({ opening, order: [], goOnOpening: [], hidden: new Set() }));
  const now = track(tracked, messages, opening);
  if (now !== tracked) setTracked(now);
  const byId = new Map(messages.map((message) => [message.id, message]));
  const shown = now.order.flatMap((id) => (now.hidden.has(id) ? [] : (byId.get(id) ?? [])));
  const hide = (hiding: readonly string[]) => setTracked((current) => ({ ...current, hidden: new Set([...current.hidden, ...hiding]) }));

  const going = shown.flatMap(({ id, tone, showsFor = tone === "success" ? SUCCESS_SHOWS_FOR : undefined }) => (showsFor === undefined ? [] : [`${showsFor} ${id}`]));
  const goingKey = going.join(",");
  useEffect(() => {
    if (paused || goingKey === "") return;
    const timers = goingKey.split(",").map((each) => {
      const [time, id = ""] = each.split(" ");
      return setTimeout(() => setTracked((current) => ({ ...current, hidden: new Set([...current.hidden, id]) })), Number(time));
    });
    return () => timers.forEach(clearTimeout);
  }, [goingKey, paused]);

  return { shown, hide };
}

const toneClass: Record<Tone, string> = {
  success: "border-pass/40 bg-pass-wash text-pass",
  failure: "border-mark/40 bg-fail-wash text-mark",
  warning: "border-warn/40 bg-warn-wash text-warn",
  info: "border-rule bg-paper-raised text-ink",
  progress: "border-rule bg-paper-raised text-ink",
};

/** Whether the keyboard's focus is in the area, and whether it was as a button went away with its message, which leaves it nowhere. */
function useFocusIn() {
  const [isIn, setIsIn] = useState(false);
  const wasIn = useRef(false);
  return {
    isIn,
    /** Whether the focus went with a button, asked once: it is out of the area from then on. */
    isLost(): boolean {
      if (!wasIn.current || document.activeElement !== document.body) return false;
      wasIn.current = false;
      setIsIn(false);
      return true;
    },
    onFocus() {
      wasIn.current = true;
      setIsIn(true);
    },
    onBlur({ relatedTarget }: FocusEvent) {
      if (relatedTarget !== null) wasIn.current = false;
      setIsIn(false);
    },
  };
}

/** A message that went with the button that had the focus, as Undo's does: the next message's first button takes it, or the caller's place. */
function useRefocus(focus: ReturnType<typeof useFocusIn>, listRef: RefObject<HTMLElement | null>, shown: readonly Message[], onEmpty: () => void) {
  const refocus = useEffectEvent(() => {
    if (!focus.isLost()) return;
    const next = listRef.current?.querySelector<HTMLElement>("button:enabled");
    if (next) next.focus();
    else onEmpty();
  });
  const ids = shown.map(({ id }) => id).join();
  useEffect(() => refocus(), [ids]);
}

interface NotificationsProps {
  readonly messages: readonly Message[];
  /** The open document; opening another puts away the messages that are not its own. */
  readonly opening: string | undefined;
  /** How far from the right of the pane the area sits, in CSS pixels: clear of the list of values. */
  readonly right: number;
  /** Where focus goes when a dismissed message held it and no other message is left to take it. */
  readonly onEmpty: () => void;
}

/**
 * The one place messages show, at the bottom-right of the pages: at most three, newest at the
 * bottom, with older ones folded into a count. The list is a live region, so each new message is
 * read out; a failure or a warning is read out at once.
 */
export function Notifications({ messages, opening, right, onEmpty }: NotificationsProps) {
  // Pointed at, or with the keyboard's focus in it, no message goes.
  const [pointed, setPointed] = useState(false);
  const focus = useFocusIn();
  const [expanded, setExpanded] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);
  const { shown, hide } = useNotifications(messages, opening, pointed || focus.isIn);
  useRefocus(focus, listRef, shown, onEmpty);
  const folded = expanded ? 0 : Math.max(0, shown.length - MOST_SHOWN);
  if (expanded && shown.length <= MOST_SHOWN) setExpanded(false);


  function dismiss(message: Message, item: HTMLElement) {
    // The message's button had focus and goes with it: the next message's first button takes it, or the caller's place.
    const next = [...(listRef.current?.querySelectorAll("button") ?? [])].find((button) => !item.contains(button) && !button.disabled);
    hide([message.id]);
    message.onDismiss?.();
    if (next === undefined) onEmpty();
    else next.focus();
  }

  return (
    <div
      className="pointer-events-none absolute bottom-16 z-30 flex w-80 max-w-[calc(100%-3rem)] flex-col items-stretch gap-2"
      style={{ right: right + 24 }}
      onPointerEnter={() => setPointed(true)}
      onPointerLeave={() => setPointed(false)}
      onFocus={focus.onFocus}
      onBlur={focus.onBlur}
    >
      {shown.length > MOST_SHOWN && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((current) => !current)}
          className="pointer-events-auto self-end rounded-md border border-rule bg-paper-raised px-2.5 py-1 text-xs text-ink-muted shadow-[0_2px_8px_rgb(31_27_22/0.12)] hover:text-ink"
        >
          {folded > 0 ? `${folded} more` : "Show fewer"}
        </button>
      )}
      {/* Folded messages are not in the list, so their text is not read out: say that they are there. */}
      <p aria-live="polite" className="sr-only">
        {folded > 0 && `${folded === 1 ? "1 older notification is" : `${folded} older notifications are`} folded. The “${folded} more” button shows them.`}
      </p>
      <ol ref={listRef} aria-label="Notifications" aria-live="polite" className="flex flex-col gap-2">
        {shown.slice(folded).map((message) => (
          <li
            key={message.id}
            className={`pointer-events-auto flex items-start gap-2 rounded-md border px-3 py-2.5 shadow-[0_2px_8px_rgb(31_27_22/0.12)] ${toneClass[message.tone]}`}
          >
            <div role={message.tone === "failure" || message.tone === "warning" ? "alert" : undefined} className="min-w-0 flex-1">
              {message.text}
            </div>
            {message.actions?.map((action) => (
              <button
                key={action.label}
                type="button"
                disabled={action.disabled}
                onClick={action.onClick}
                className="min-h-6 shrink-0 rounded border border-rule bg-paper-raised px-2 text-ink enabled:hover:bg-paper-sunk disabled:opacity-40"
              >
                {action.label}
              </button>
            ))}
            <button
              type="button"
              aria-label="Dismiss"
              title="Dismiss"
              onClick={(event) => {
                const item = event.currentTarget.closest("li");
                if (item !== null) dismiss(message, item);
              }}
              className="grid size-6 shrink-0 place-items-center rounded opacity-80 hover:bg-paper-sunk hover:opacity-100"
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" className="size-3.5 fill-none stroke-current stroke-[1.75] [stroke-linecap:round]">
                <path d="M5 5l10 10M15 5 5 15" />
              </svg>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
