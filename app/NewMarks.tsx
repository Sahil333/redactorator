import { useState } from "react";
import { firstPage, type Mark } from "../engine/model/marks";

function fromText(from: readonly string[]): string {
  if (from.length === 0) return "";
  if (from.length > 2) return ` from ${from.length} other documents`;
  return ` from ${from.join(" and ")}`;
}

/** "3 new marks from 08-client-a.pdf. Check each one, then approve this document.", for the notification area. */
export function newMarksText(count: number, from: readonly string[]): string {
  return `${count === 1 ? "1 new mark" : `${count} new marks`}${fromText(from)}. Check each one, then approve this document.`;
}

const arrows = {
  previous: { label: "Previous new mark", path: "m6 12 4-4 4 4", by: -1 },
  next: { label: "Next new mark", path: "m6 8 4 4 4-4", by: 1 },
} as const;

interface NewMarksStripProps {
  /** The open document's new marks, in page order. */
  readonly marks: readonly Mark[];
  readonly onShow: (mark: Mark) => void;
}

/**
 * The strip under the Marks panel's heading that steps through the marks other documents' approval
 * brought here: "New · 1 of 3, page 1" and two arrows. Nothing while there are none.
 */
export function NewMarksStrip({ marks, onShow }: NewMarksStripProps) {
  const [at, setAt] = useState<number | undefined>(undefined);
  const count = marks.length;
  if (count === 0) return undefined;
  const step = (by: number) => {
    const next = at === undefined ? (by > 0 ? 0 : count - 1) : (at + by + count) % count;
    const mark = marks[next];
    if (mark === undefined) return;
    setAt(next);
    onShow(mark);
  };
  const shown = at === undefined ? undefined : marks[Math.min(at, count - 1)];
  return (
    <div role="region" aria-label="New marks" className="mb-2 flex items-center gap-1.5 border-y border-rule bg-accent-wash px-4 py-1.5 text-accent">
      <p aria-live="polite" className="min-w-0 flex-1 truncate">
        New · {shown === undefined ? `${count} ${count === 1 ? "mark" : "marks"}` : `${marks.indexOf(shown) + 1} of ${count}, page ${firstPage(shown.target) + 1}`}
      </p>
      {[arrows.previous, arrows.next].map((arrow) => (
        <button
          key={arrow.label}
          type="button"
          aria-label={arrow.label}
          title={arrow.label}
          onClick={() => step(arrow.by)}
          className="grid h-6 w-7 place-items-center rounded border border-accent bg-paper-raised hover:bg-paper-sunk"
        >
          <svg aria-hidden="true" viewBox="0 0 20 20" className="size-3.5 fill-none stroke-current stroke-[1.75] [stroke-linecap:round] [stroke-linejoin:round]">
            <path d={arrow.path} />
          </svg>
        </button>
      ))}
    </div>
  );
}
