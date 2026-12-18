import { useEffect, useState } from "react";
import type { Session } from "../engine/api/facade";
import type { Restored } from "../engine/model/restore";
import { RestoredPdf } from "./RestoredPdf";
import { RestoredMarkdown } from "./RestoredMarkdown";
import { notSavedLine, type RestoreResult } from "./useRestore";

/**
 * Restore's icon, on its button and on a restore tab: an arc that turns back counter-clockwise, an
 * arrow head of one upright and one level stroke with its corner at the arc's end on the left, and
 * a dot in the centre (docs/designs/pseudonyms-and-restore.md, decisions 54 and 61). The head's
 * strokes fall on the middle of a pixel at the top bar's 16 pixels. The dot is a ring as wide as its
 * stroke, so it shows filled.
 */
export const restoreIcon = "M3.23 11.19A6.875 6.875 0 1 0 3.43 7.99 M3.125 4.375v3.75h3.75 M10 9.5a.5.5 0 1 0 0 1a.5.5 0 1 0 0-1";

/** A `.txt` file's restored text as it is, with each restored value highlighted. */
function PlainText({ restored: { text, ranges } }: { readonly restored: Restored }) {
  const parts: (string | { readonly value: string })[] = [];
  let from = 0;
  for (const { start, end } of ranges) {
    parts.push(text.slice(from, start), { value: text.slice(start, end) });
    from = end;
  }
  parts.push(text.slice(from));
  return (
    <pre className="font-sans whitespace-pre-wrap break-words">
      {parts.map((part, index) => (typeof part === "string" ? part : <mark key={index}>{part.value}</mark>))}
    </pre>
  );
}

/** A restore result as it is shown: a restored PDF page by page; text formatted for a pasted reply or a `.md` file, and as it is for a `.txt` file. */
function Result({ session, result }: { readonly session: Session; readonly result: RestoreResult }) {
  if (result.kind === "pdf") return <RestoredPdf session={session} pdf={result.pdf} />;
  return result.file.markdown ? <RestoredMarkdown restored={result.restored} /> : <PlainText restored={result.restored} />;
}

const copyIcons = {
  copy: "M8.5 7.5h7a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Z M12.5 7.5v-3a1 1 0 0 0-1-1h-7a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h3",
  copied: "M4.5 10.5 8 14l7.5-8",
} as const;

const COPIED_SHOWS_FOR = 2000;

const copyLabel = "Copy restored text";

/**
 * Copies a restored text, as it would be saved, to the clipboard (docs/designs/pseudonyms-and-restore.md,
 * decision 63): an icon, which turns to a tick beside the word "Copied" for two seconds. A screen
 * reader hears "Restored text copied." once for each copy; a copy that fails says so in the
 * notification area.
 */
function CopyButton({ onCopy }: { readonly onCopy: () => Promise<boolean> }) {
  // Counts the copies, so each is said again and shown for its own two seconds; 0 while none shows.
  const [copied, setCopied] = useState(0);
  useEffect(() => {
    if (copied === 0) return;
    const timer = setTimeout(() => setCopied(0), COPIED_SHOWS_FOR);
    return () => clearTimeout(timer);
  }, [copied]);
  const shows = copied !== 0;

  return (
    <>
      <button
        type="button"
        aria-label={copyLabel}
        title={copyLabel}
        onClick={async () => {
          // A copy that fails puts away the "Copied" of an earlier one.
          const copiedNow = await onCopy();
          setCopied((count) => (copiedNow ? count + 1 : 0));
        }}
        className={`flex h-8 min-w-8 shrink-0 items-center justify-center gap-1.5 rounded-md border px-[7px] ${shows ? "border-pass bg-pass-wash text-pass" : "border-rule bg-paper-raised text-ink hover:bg-paper"}`}
      >
        <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-[1.5] [stroke-linecap:round] [stroke-linejoin:round]">
          <path d={copyIcons[shows ? "copied" : "copy"]} />
        </svg>
        {shows && <span aria-hidden="true">Copied</span>}
      </button>
      <p aria-live="polite" className="sr-only">
        {shows && <span key={copied}>Restored text copied.</span>}
      </p>
    </>
  );
}

/**
 * A restore result's tab: the line that says it is not saved, for as long as it is open, with the
 * copy button of a restored text; and the result.
 */
export function RestoreTab({ session, result, onCopy }: { readonly session: Session; readonly result: RestoreResult; readonly onCopy: (text: string) => Promise<boolean> }) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex min-h-10 shrink-0 items-center gap-3 border-b border-rule bg-paper-sunk px-6 py-1 text-ink">
        <p className="flex-1">{notSavedLine}</p>
        {result.kind === "text" && <CopyButton onCopy={() => onCopy(result.restored.text)} />}
      </div>
      {/* Focusable, so the keys scroll it; named by its tab. */}
      <article tabIndex={0} aria-label={result.name} className="restored min-h-0 flex-1 overflow-y-auto px-8 py-6">
        <Result session={session} result={result} />
      </article>
    </div>
  );
}
