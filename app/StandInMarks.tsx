import { useId, useState } from "react";
import type { StandInRow } from "../engine/api/state";
import type { PageModel, WrittenStandIn } from "../engine/model/document";
import { markTypeLabel } from "../engine/model/markTypes";
import type { StandIn } from "../engine/model/standIns";
import { boxStyle } from "./pageGeometry";
import { reachText } from "./StandInsTab";

/**
 * One stand-in on the pseudonymised page: a dotted underline at the box it is written in, which
 * the app draws and the file does not hold. Hover, keyboard focus or a click (a tap) shows its
 * spellings, its type and its places, until the pointer leaves, focus moves on, or Escape. A stand-in with no
 * row, as one of marks that partly overlap can be (P15), shows nothing more.
 */
function StandInMark({ page, written, row }: { readonly page: PageModel; readonly written: WrittenStandIn; readonly row: StandInRow | undefined }) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  return (
    <div className="absolute" style={boxStyle(page, written.box)} onPointerEnter={() => setOpen(true)} onPointerLeave={() => setOpen(false)}>
      <button
        type="button"
        aria-label={written.standIn}
        aria-describedby={row && detailsId}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
        }}
        className="absolute inset-0 cursor-help border-b-2 border-dotted border-accent"
      />
      {row && (
        <div id={detailsId} role="tooltip" hidden={!open} className="absolute top-full left-0 z-10 mt-1 w-max max-w-64 rounded-md border border-rule bg-paper-raised px-2.5 py-2 text-xs shadow-md">
          <ul>
            {row.spellings.map((spelling, index) => (
              <li key={index} className="text-ink">
                {spelling}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-ink-muted">
            {markTypeLabel(row.type)} · {reachText(row)}
          </p>
        </div>
      )}
    </div>
  );
}

/** The stand-ins written on `page` of the pseudonymised file, each with its underline and its details. */
export function StandInMarks({ page, written, rows }: { readonly page: PageModel; readonly written: readonly WrittenStandIn[]; readonly rows: ReadonlyMap<StandIn, StandInRow> }) {
  return (
    <>
      {written.map((each, index) => (
        <StandInMark key={index} page={page} written={each} row={rows.get(each.standIn)} />
      ))}
    </>
  );
}
