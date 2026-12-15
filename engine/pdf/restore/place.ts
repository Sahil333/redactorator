// Where a restored value goes (docs/designs/pseudonyms-and-restore.md, Technical Plan, section 7,
// "Where a restored value goes"): at the stand-in's first character, with the room up to one word
// space before the next character level with it, or to one font size before the page's edge.
import type { Box, PageIndex } from "../../model/geometry";
import { rangeBoxes } from "../../model/pageText";
import { along, around, level, type Point } from "../geometry";
import { naturalWidth, room, type ReplacementFont } from "../replace";
import type { readText } from "../text";
import type { FoundStandIn } from "./find";

/** A stand-in to restore: what it restores to, in which font, and where. */
export interface Placed {
  readonly page: PageIndex;
  readonly value: string;
  /** The name of the font of the build the value is written in. */
  readonly font: string;
  /** The origin of the stand-in's first character, in page space. */
  readonly at: Point;
  readonly direction: Point;
  /** How wide the value may be written, in points; a wider value is squeezed to it. */
  readonly room: number;
  /** The stand-in's ink: the area the redaction removes it under. */
  readonly area: Box;
  /** Where the value is drawn: from `at`, as wide as it is written, at the stand-in's full height. */
  readonly drawn: Box;
}

/** The box a text `width` long is drawn in from `origin` along `direction`, across the height of `line`. */
function drawnBox([ox, oy]: Point, [dx, dy]: Point, width: number, line: Box): Box {
  const end: Point = [ox + dx * width, oy + dy * width];
  // A line along the page's x axis spans the line box's height; one along its y axis, its width.
  if (Math.abs(dx) >= Math.abs(dy)) return around([[ox, line.y0], [end[0], line.y1]]);
  return around([[line.x0, oy], [line.x1, end[1]]]);
}

/**
 * Where `found` is restored on page `page`, whose reading is `reading` and whose bounds are
 * `bounds`, its value written in `font`. Undefined when its characters have no place on the page.
 */
export function placeOf(found: FoundStandIn, page: PageIndex, reading: ReturnType<typeof readText>, bounds: Box, font: { readonly name: string; readonly advance: ReplacementFont["advance"] }): Placed | undefined {
  const { start, end, text: value } = found;
  const place = reading.places[start];
  const [line] = rangeBoxes(reading.text, start, end);
  const [area] = rangeBoxes(reading.ink, start, end);
  if (place === undefined || line === undefined || area === undefined) return undefined;
  const { origin, direction, size } = place;
  const ahead = reading.ink.chars.flatMap((char, offset) => {
    if (char.box === undefined || char.c.trim() === "" || (offset >= start && offset < end) || !level(char.box, area, direction)) return [];
    const [from] = along(char.box, origin, direction);
    return from > 0 ? [from] : [];
  });
  const next = ahead.length === 0 ? undefined : Math.min(...ahead);
  const width = room(along(line, origin, direction)[1], next, along(bounds, origin, direction)[1], size);
  const written = Math.min(width, naturalWidth(font.advance, value, size));
  return { page, value, font: font.name, at: origin, direction, room: width, area, drawn: drawnBox(origin, direction, written, line) };
}
