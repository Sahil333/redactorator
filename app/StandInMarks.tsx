import { useId, useState } from "react";
import type { StandInRow } from "../engine/api/state";
import type { OcrRange, PageModel, PageText, WrittenStandIn } from "../engine/model/document";
import type { PagePoint, Quad } from "../engine/model/geometry";
import { markTypeLabel } from "../engine/model/markTypes";
import type { StandIn } from "../engine/model/standIns";
import { boxStyle, quadStyle } from "./pageGeometry";
import { reachText } from "./StandInsTab";

/**
 * The band a stand-in written on our OCR layer takes, leaning with its line as the writer puts it
 * (docs/designs/ocr-and-images.md, T36): its line's direction is that of the word it starts at, and
 * its box is the band's bounds. Undefined where no such word is under it, where it is written level.
 */
function leaningPlace({ box }: WrittenStandIn, text: PageText | undefined): Quad | undefined {
  // The writer starts a stand-in on our layer at its word's start: a word under it that starts
  // elsewhere, as one read from a picture under typed text can, is not its line.
  const fromStart = ({ quad: [start, , , lowerStart] }: OcrRange) => Math.min(Math.abs(start[0] - box.x0), Math.abs(lowerStart[0] - box.x0));
  const height = ({ quad: [start, , , lowerStart] }: OcrRange) => Math.hypot(lowerStart[0] - start[0], lowerStart[1] - start[1]);
  const word = (text?.ocrWords ?? [])
    .filter((each) => {
      const ys = each.quad.map(([, y]) => y);
      return fromStart(each) <= height(each) && Math.max(...ys) > box.y0 && Math.min(...ys) < box.y1;
    })
    .toSorted((a, b) => fromStart(a) - fromStart(b))[0];
  if (word === undefined) return undefined;
  const [start, end] = word.quad;
  const run = Math.hypot(end[0] - start[0], end[1] - start[1]);
  const [dx, dy] = [(end[0] - start[0]) / run, (end[1] - start[1]) / run];
  // A band `length` along the line and `across` it has bounds this wide and high; near a turn of 45
  // degrees the two can't be told apart, and its upright box is underlined instead.
  const [width, high, cos, sin] = [box.x1 - box.x0, box.y1 - box.y0, Math.abs(dx), Math.abs(dy)];
  const determinant = cos * cos - sin * sin;
  if (!(Math.abs(determinant) > 0.1)) return undefined;
  const length = (width * cos - high * sin) / determinant;
  const across = (high * cos - width * sin) / determinant;
  // Up the page from the baseline, in page space, whose y runs down.
  const up: PagePoint = [dy, -dx];
  const centre: PagePoint = [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2];
  const corner = (alongLine: number, upward: number): PagePoint => [
    centre[0] + (dx * alongLine * length + up[0] * upward * across) / 2,
    centre[1] + (dy * alongLine * length + up[1] * upward * across) / 2,
  ];
  return [corner(-1, 1), corner(1, 1), corner(1, -1), corner(-1, -1)];
}

interface StandInMarkProps {
  readonly page: PageModel;
  /** The original page's text, whose words of our OCR layer the stand-ins lean with. */
  readonly text: PageText | undefined;
  readonly written: WrittenStandIn;
  readonly row: StandInRow | undefined;
}

/**
 * One stand-in on the pseudonymised page: a dotted underline along the line it is written on,
 * which the app draws and the file does not hold. Hover, keyboard focus or a click (a tap) shows its
 * spellings, its type and its places, under the box it is written in, until the pointer leaves,
 * focus moves on, or Escape. A stand-in with no row, as one of marks that partly overlap can be
 * (P15), shows nothing more.
 */
function StandInMark({ page, text, written, row }: StandInMarkProps) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const leaning = leaningPlace(written, text);
  return (
    <div className="contents" onPointerEnter={() => setOpen(true)} onPointerLeave={() => setOpen(false)}>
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
        style={leaning === undefined ? boxStyle(page, written.box) : quadStyle(page, leaning)}
        className="absolute cursor-help border-b-2 border-dotted border-accent"
      />
      {row && (
        <div
          id={detailsId}
          role="tooltip"
          hidden={!open}
          style={{ left: `${(written.box.x0 / page.width) * 100}%`, top: `${(written.box.y1 / page.height) * 100}%` }}
          className="app-theme absolute z-10 mt-1 w-max max-w-64 rounded-md border border-rule bg-paper-raised px-2.5 py-2 text-xs shadow-md"
        >
          <ul>
            {row.spellings.map(({ key, text }) => (
              <li key={key} className="text-ink">
                {text}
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
export function StandInMarks({
  page,
  text,
  written,
  rows,
}: Omit<StandInMarkProps, "written" | "row"> & { readonly written: readonly WrittenStandIn[]; readonly rows: ReadonlyMap<StandIn, StandInRow> }) {
  return (
    <>
      {written.map((each, index) => (
        <StandInMark key={index} page={page} text={text} written={each} row={rows.get(each.standIn)} />
      ))}
    </>
  );
}
