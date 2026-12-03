import type { Session } from "../engine/api/facade";
import type { Restored } from "../engine/model/restore";
import { RestoredPdf } from "./RestoredPdf";
import { RestoredMarkdown } from "./RestoredMarkdown";
import { notSavedLine, type RestoreResult } from "./useRestore";

/** Restore's icon, on its button and on a restore tab: an arrow that turns back. */
export const restoreIcon = "M4.75 10a5.25 5.25 0 1 0 1.54-3.71 M6.25 3.25v3h3";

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

/** A restore result's tab: the line that says it is not saved, for as long as it is open, and the result. */
export function RestoreTab({ session, result }: { readonly session: Session; readonly result: RestoreResult }) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <p className="shrink-0 border-b border-rule bg-paper-sunk px-6 py-2 text-ink">{notSavedLine}</p>
      {/* Focusable, so the keys scroll it; named by its tab. */}
      <article tabIndex={0} aria-label={result.name} className="restored min-h-0 flex-1 overflow-y-auto px-8 py-6">
        <Result session={session} result={result} />
      </article>
    </div>
  );
}
