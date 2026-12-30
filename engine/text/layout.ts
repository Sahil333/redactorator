// A text document's entries laid out on one sheet (docs/designs/text-documents.md, section 3).
// The layout adds nothing to the text: a wrap is only noted, since a line end there would keep
// apart a number that is whole in the source.
import type { PageChar, PageText, QuoteMarks } from "../model/document";
import { hundredths, pointBox, type Box, isPoints, type Points } from "../model/geometry";
import { textSheet, type TextRuler } from "../model/textSheet";
import { isSpace, type ReadText } from "./source";

const LEFT = textSheet.margin;
const RIGHT = textSheet.width - textSheet.margin;
// The gap between the letters' boxes on two lines, so that marks over them don't touch.
const LEADING = 2;
// The most a line's `>` marks take of it, however many there are.
const MOST_QUOTE = (RIGHT - LEFT) / 2;

function points(value: number): Points {
  if (!isPoints(value)) throw new Error("Not a length");
  return value;
}

/** The box from `x0` to `x1` on the line numbered `line`, rounded as it is stored, so that a sheet read back is the one laid out. */
function boxOn(line: number, x0: number, x1: number): Box {
  const top = textSheet.margin + line * textSheet.line;
  const box = pointBox(hundredths(x0), top, hundredths(x1), top + textSheet.line - LEADING);
  if (box === undefined) throw new Error("Not a box");
  return box;
}

/** An entry's character, and what is drawn for it. */
interface Drawn {
  readonly c: string;
  readonly look: string;
}

/** How wide each entry of a piece is, from what the ruler says of the piece up to it, so that the letters stand as the font sets them. */
function widthsOf(piece: readonly Drawn[], ruler: TextRuler): readonly number[] {
  let read = "";
  let before = 0;
  return piece.map(({ look }) => {
    read += look;
    const to = ruler(read);
    // Every letter keeps some width, so that it can be pointed at.
    const width = Math.max(1, to - before);
    before = to;
    return width;
  });
}

/** The entries in pieces that are measured whole: a line end, a space, or a word, or a part of one that is very long. */
function piecesOf({ entries, looks }: ReadText): Drawn[][] {
  const lookAt = new Map(looks.map(({ at, text }) => [at, text]));
  const pieces: Drawn[][] = [];
  let word: Drawn[] | undefined;
  for (const [at, { c }] of entries.entries()) {
    const drawn = { c, look: lookAt.get(at) ?? c };
    if (isSpace(c)) {
      pieces.push([drawn]);
      word = undefined;
      continue;
    }
    if (word === undefined || word.length === textSheet.piece) pieces.push((word = []));
    word.push(drawn);
  }
  return pieces;
}

/**
 * The page text of a text document: `read`'s entries, each in its box on one sheet, whose lines wrap before a word that
 * runs past the margin; a quoted line goes on under its own text, beside its `>` marks.
 */
export function layOut(read: ReadText, ruler: TextRuler): PageText {
  const { quotes, gaps, looks } = read;
  const known = new Map<string, readonly number[]>();
  const measured = (piece: readonly Drawn[]) => {
    const text = piece.map(({ look }) => look).join("");
    const widths = known.get(text) ?? widthsOf(piece, ruler);
    known.set(text, widths);
    return widths;
  };
  const quoteAt = new Map(quotes.map((quote) => [quote.start, quote.text]));
  const chars: PageChar[] = [];
  const wraps: number[] = [];
  const drawn: QuoteMarks[] = [];
  let line = 0;
  /** Where the text of the line starts: after its `>` marks. */
  let start: number = LEFT;
  let x: number = LEFT;

  /** Starts a line of the text at the margin, with its `>` marks. */
  function startLine() {
    start = LEFT;
    x = LEFT;
    const text = quoteAt.get(chars.length);
    if (text === undefined) return;
    const width = Math.min(MOST_QUOTE, ruler(text));
    drawn.push({ start: chars.length, text, box: boxOn(line, x, x + width) });
    start += width;
    x = start;
  }
  function wrap() {
    line++;
    x = start;
    wraps.push(chars.length);
  }
  /** Puts a space: a tab goes to the next stop, and one past the margin stays at it. */
  function putSpace(c: string) {
    const width = c === "\t" ? textSheet.tab - ((x - LEFT) % textSheet.tab) : ruler(c);
    const to = Math.min(RIGHT, x + width);
    chars.push({ c, box: boxOn(line, x, to) });
    x = to;
  }
  function putPiece(piece: readonly Drawn[]) {
    const widths = measured(piece);
    const whole = widths.reduce((sum, width) => sum + width, 0);
    if (x > start && x + whole > RIGHT) wrap();
    piece.forEach(({ c }, index) => {
      const width = widths[index] ?? 0;
      if (x > start && x + width > RIGHT) wrap();
      chars.push({ c, box: boxOn(line, x, x + width) });
      x += width;
    });
  }

  startLine();
  for (const piece of piecesOf(read)) {
    const c = piece[0]?.c ?? "";
    if (c === "\n") {
      chars.push({ c, box: undefined });
      line++;
      startLine();
    } else if (isSpace(c)) putSpace(c);
    else putPiece(piece);
  }
  const size = { width: points(textSheet.width), height: points(2 * textSheet.margin + (line + 1) * textSheet.line) };
  return { chars, wraps, quotes: drawn, gaps, looks, size };
}
