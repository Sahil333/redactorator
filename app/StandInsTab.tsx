import { useState } from "react";
import type { SessionState, StandInRow } from "../engine/api/state";
import { markTypeLabel } from "../engine/model/markTypes";
import { errorText } from "./errors";
import { plural } from "./marks";

/** Where a stand-in occurs: "2 places in 1 document". */
export const reachText = ({ reach }: StandInRow) => `${plural(reach.places, "place")} in ${plural(reach.documents, "document")}`;

/** Whether `row`'s stand-in or one of its spellings holds `search`, ignoring case. */
function matches(row: StandInRow, search: string): boolean {
  const wanted = search.trim().toLocaleLowerCase();
  return [row.standIn, ...row.spellings].some((text) => text.toLocaleLowerCase().includes(wanted));
}

function Rows({ rows }: { readonly rows: readonly StandInRow[] }) {
  return (
    <table className="w-full border-collapse text-left">
      <thead className="text-xs text-ink-muted">
        <tr className="border-b border-rule">
          <th scope="col" className="py-1.5 pr-4 font-normal">
            Stand-in
          </th>
          <th scope="col" className="py-1.5 pr-4 font-normal">
            Spellings
          </th>
          <th scope="col" className="py-1.5 pr-4 font-normal">
            Type
          </th>
          <th scope="col" className="py-1.5 font-normal">
            Where
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.standIn} className="border-b border-rule align-top">
            <th scope="row" className="py-2 pr-4 font-mono text-[13px] font-normal">
              {row.standIn}
            </th>
            <td className="py-2 pr-4">
              <ul>
                {row.spellings.map((spelling, index) => (
                  <li key={index} className="break-words">
                    {spelling}
                  </li>
                ))}
              </ul>
            </td>
            <td className="py-2 pr-4">{markTypeLabel(row.type)}</td>
            <td className="py-2 text-ink-muted">{reachText(row)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * The Stand-ins tab: one row for each stand-in in use, with its spellings, its type and where it
 * occurs, and a search box that filters them by stand-in or by spelling. Read only.
 */
export function StandInsTab({ rows }: { readonly rows: SessionState["standIns"] }) {
  const [search, setSearch] = useState("");
  if (rows === "unreadable") return <p className="m-auto max-w-md p-8 text-ink-muted">{errorText({ code: "stand-ins-unreadable" })}</p>;
  if (rows.length === 0) return <p className="m-auto max-w-md p-8 text-ink-muted">Stand-ins are given when you first view or download a pseudonymised file.</p>;
  const shown = rows.filter((row) => matches(row, search));
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-6">
      <h2 className="font-display text-base font-semibold">Stand-ins</h2>
      <input
        type="search"
        aria-label="Search stand-ins"
        placeholder="Stand-in or spelling"
        value={search}
        onChange={(event) => setSearch(event.currentTarget.value)}
        className="h-8 w-72 rounded border border-field bg-white px-2"
      />
      <p aria-live="polite" className={shown.length === 0 ? "text-ink-muted" : "sr-only"}>
        {shown.length === 0 ? "No stand-in or spelling matches this search." : `${plural(shown.length, "stand-in")} shown.`}
      </p>
      {shown.length > 0 && <Rows rows={shown} />}
    </div>
  );
}
