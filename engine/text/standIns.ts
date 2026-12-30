// Where the stand-ins of a pseudonymised text are drawn (docs/designs/text-documents.md, section 4):
// they are found in the text itself, as Restore finds them, so a kept file needs no record of them.
import type { PageText, WrittenStandIn } from "../model/document";
import { rangeBoxes } from "../model/pageText";
import { findStandIns } from "../model/restore";
import type { StandIn } from "../model/standIns";
import { sheetPage } from "../model/textSheet";
import type { ReadText } from "./source";

/** Each place of `standIns` in the text `read`, which `sheet` lays out: a box for each line it is on. */
export function standInsOn({ source, entries }: ReadText, sheet: PageText, standIns: Iterable<StandIn>): WrittenStandIn[] {
  let from = 0;
  return findStandIns(source, [...new Set(standIns)].map((standIn) => ({ standIn, text: "" }))).flatMap(({ start, end, record }) => {
    while (from < entries.length && (entries[from]?.from ?? 0) < start) from++;
    let to = from;
    while (to < entries.length && (entries[to]?.from ?? 0) < end) to++;
    return rangeBoxes(sheet, from, to).map((box) => ({ page: sheetPage, box, standIn: record.standIn }));
  });
}
