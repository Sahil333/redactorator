import { useEffect, useState } from "react";
import type { PageModel } from "../engine/model/document";
import type { Box } from "../engine/model/geometry";

const icons = {
  cross: "M5 5l6 6M11 5l-6 6",
  tick: "M4 8.5l2.5 2.5L12 5.5",
} as const;

interface PlaceCrossProps {
  readonly page: PageModel;
  /** The first box of the mark or found value at this place: the button sits just above its top-right corner, clear of the box, so it never takes a drag that starts on the box or a selected value's end edge handle. */
  readonly box: Box;
  readonly label: string;
  /** Where it is, said after its name, as several crosses can share one: "place 2 of 3, page 1". */
  readonly where: string;
  readonly icon: keyof typeof icons;
  /** Shown while its mark or value is pointed at, clicked or highlighted; otherwise only with keyboard focus. */
  readonly shown: boolean;
  /** Pressed; `byKeyboard` when it had keyboard focus, which then needs a place to go once it is gone. */
  readonly onPress: (byKeyboard: boolean) => void;
  /** Keyboard focus came to it: its row is highlighted, as a click on the page does. A mouse press takes focus too, and does not count. */
  readonly onFocus: () => void;
  /** The pointer came onto it, or left it, which keeps it shown while it is pointed at. */
  readonly onHover: (on: boolean) => void;
}

// How long a cross stays after the pointer leaves its mark or value, so the pointer can reach it.
const LINGER_MS = 400;

/** `pointed`, and for a moment after it becomes undefined the one pointed at before. */
export function useLinger<T>(pointed: T | undefined): T | undefined {
  const [kept, setKept] = useState(pointed);
  if (pointed !== undefined && pointed !== kept) setKept(pointed);
  useEffect(() => {
    if (pointed !== undefined) return;
    const timer = setTimeout(() => setKept(undefined), LINGER_MS);
    return () => clearTimeout(timer);
  }, [pointed]);
  return pointed ?? kept;
}

/**
 * The button over a mark or found value on its page that removes, unticks or ticks it again, as its
 * row's control does. Hidden, it takes no clicks, so it never covers the text beside it; it stays
 * in the tab order and shows with keyboard focus.
 */
export function PlaceCross({ page, box, label, where, icon, shown, onPress, onFocus, onHover }: PlaceCrossProps) {
  return (
    <button
      type="button"
      data-place-cross=""
      aria-label={label}
      aria-description={where}
      title={label}
      onClick={(event) => onPress(event.currentTarget.matches(":focus-visible"))}
      onFocus={(event) => {
        if (event.currentTarget.matches(":focus-visible")) onFocus();
      }}
      onPointerEnter={() => onHover(true)}
      onPointerLeave={() => onHover(false)}
      className={`absolute z-10 grid size-6 -translate-x-1/2 -translate-y-[calc(100%+2px)] place-items-center rounded-full border border-rule bg-paper-raised text-ink shadow-sm hover:bg-paper-sunk ${shown ? "" : "pointer-events-none opacity-0 focus-visible:pointer-events-auto focus-visible:opacity-100"}`}
      style={{ left: `${(box.x1 / page.width) * 100}%`, top: `${(box.y0 / page.height) * 100}%` }}
    >
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-3.5 fill-none stroke-current stroke-[1.75] [stroke-linecap:round] [stroke-linejoin:round]">
        <path d={icons[icon]} />
      </svg>
    </button>
  );
}
