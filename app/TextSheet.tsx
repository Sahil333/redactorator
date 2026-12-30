import { createContext, use, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { PageModel, PageText } from "../engine/model/document";
import { appFont, hasFontFor, loadFontFor } from "../engine/host-browser/textRuler";
import type { Box } from "../engine/model/geometry";
import { textSheet } from "../engine/model/textSheet";
import { PageScale } from "./pageGeometry";

/** Whether the open document is a text, whose one sheet has no page number to name. */
export const IsText = createContext(false);

// The sheet is drawn in tiles this high, in CSS pixels, so that no canvas is larger than a screen, however long the text.
const TILE = 1000;
// How far beyond the pane tiles are drawn, so that scrolling meets no blank.
const AHEAD = 1000;
// Letters stand on the line this far down their box, as a share of the font's size.
const BASELINE = 0.98;

/** A piece of text drawn from one spot: a word, or a part of a long one as it was measured, or a quoted line's `>` marks. */
interface Piece {
  readonly text: string;
  readonly at: Box;
  readonly isQuote: boolean;
}

/** The sheet's pieces, those of each line together, by the line's number. */
function linesOf(text: PageText): ReadonlyMap<number, readonly Piece[]> {
  const found = new Map<number, Piece[]>();
  const put = (piece: Piece) => {
    const line = lineAt(piece.at.y0);
    const pieces = found.get(line);
    if (pieces === undefined) found.set(line, [piece]);
    else pieces.push(piece);
  };
  let word: { text: string; letters: number; readonly at: Box } | undefined;
  const close = () => {
    if (word !== undefined) put({ text: word.text, at: word.at, isQuote: false });
    word = undefined;
  };
  const lookAt = new Map(text.looks?.map((look) => [look.at, look.text]));
  for (const [at, { c, box }] of text.chars.entries()) {
    if (box === undefined || c.trim() === "") {
      close();
      continue;
    }
    if (word !== undefined && (word.letters === textSheet.piece || word.at.y0 !== box.y0)) close();
    word ??= { text: "", letters: 0, at: box };
    word.text += lookAt.get(at) ?? c;
    word.letters++;
  }
  close();
  for (const quote of text.quotes ?? []) put({ text: quote.text, at: quote.box, isQuote: true });
  return found;
}

/** The number of the line at `y` points down the sheet. */
const lineAt = (y: number) => Math.floor((y - textSheet.margin) / textSheet.line);

/** The first and last tile of the sheet in `frameRef` that are in or near the pane, as it scrolls. */
function useTilesInView(frameRef: RefObject<HTMLElement | null>, height: number): readonly [number, number] {
  const [tiles, setTiles] = useState<readonly [number, number]>([0, 0]);
  useEffect(() => {
    const pane = frameRef.current?.closest("main");
    if (!pane) return;
    const look = () => {
      const top = frameRef.current?.getBoundingClientRect().top;
      if (top === undefined) return;
      const { top: from, bottom: to } = pane.getBoundingClientRect();
      const last = Math.ceil(height / TILE) - 1;
      const tileAt = (y: number) => Math.min(Math.max(Math.floor(y / TILE), 0), last);
      const [first, end] = [tileAt(from - AHEAD - top), tileAt(to + AHEAD - top)];
      setTiles((current) => (current[0] === first && current[1] === end ? current : [first, end]));
    };
    look();
    pane.addEventListener("scroll", look, { passive: true });
    const observer = new ResizeObserver(look);
    observer.observe(pane);
    return () => {
      pane.removeEventListener("scroll", look);
      observer.disconnect();
    };
  }, [frameRef, height]);
  return tiles;
}

/**
 * Changes once the app's font has loaded for `text`, when it had not: a sheet stored earlier is drawn with nothing
 * measured first, and a canvas is not drawn again by itself as a font arrives.
 */
function useFontLoaded(text: PageText): PageText | undefined {
  const [loaded, setLoaded] = useState<PageText>();
  useEffect(() => {
    const letters = text.chars.map(({ c }) => c).join("");
    // A font that can't be loaded leaves the computer's own.
    if (!hasFontFor(letters)) void loadFontFor(letters).then(() => setLoaded(text), () => undefined);
  }, [text]);
  return loaded;
}

/** One stretch of the sheet, `height` CSS pixels high from `top`, drawn on a canvas of its own, and again as `font` changes. */
function Tile({ lines, font, top, height, width, scale }: { readonly font: PageText | undefined; readonly lines: ReadonlyMap<number, readonly Piece[]>; readonly top: number; readonly height: number; readonly width: number; readonly scale: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const pixels = scale * devicePixelRatio;
    canvas.width = Math.round(width * devicePixelRatio);
    canvas.height = Math.round(height * devicePixelRatio);
    context.setTransform(pixels, 0, 0, pixels, 0, (-top / scale) * pixels);
    context.font = appFont();
    context.fillStyle = getComputedStyle(canvas).color;
    for (let line = lineAt(top / scale) - 1; line <= lineAt((top + height) / scale) + 1; line++) {
      for (const { text, at, isQuote } of lines.get(line) ?? []) {
        context.globalAlpha = isQuote ? 0.5 : 1;
        context.fillText(text, at.x0, at.y0 + textSheet.fontSize * BASELINE);
      }
    }
  }, [lines, font, top, height, width, scale]);
  return <canvas ref={canvasRef} className="absolute left-0" style={{ top: `${top}px`, width: `${width}px`, height: `${height}px` }} />;
}

/** A text document's sheet as it is laid out: each word at its stored box, in the app's font, in tiles near the part in view. */
export function TextSheet({ page, text }: { readonly page: PageModel; readonly text: PageText }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const scale = use(PageScale);
  const lines = useMemo(() => linesOf(text), [text]);
  const [width, height] = [page.width * scale, page.height * scale];
  const [first, last] = useTilesInView(frameRef, height);
  const font = useFontLoaded(text);
  const tops = Array.from({ length: last - first + 1 }, (_, index) => (first + index) * TILE).filter((top) => top < height);
  return (
    <div ref={frameRef} data-sheet="" role="img" aria-label="Text" className="absolute inset-0 overflow-hidden">
      {tops.map((top) => (
        <Tile key={top} lines={lines} font={font} top={top} height={Math.min(TILE, height - top)} width={width} scale={scale} />
      ))}
    </div>
  );
}
