import type { LoadRuler } from "../core/ports";
import { textSheet } from "../model/textSheet";

/** The app's font, as its page is set in it (app/styles.css), at the sheet's size: what a text's sheet is measured and drawn in. */
export const appFont = () => `${textSheet.fontSize}px ${getComputedStyle(document.body).fontFamily}`;

const lettersOf = (text: string) => [...new Set(text)].join("");

/** Whether the app's font is loaded for the characters of `text`. */
export const hasFontFor = (text: string): boolean => document.fonts.check(appFont(), lettersOf(text));

/** Loads the app's font for the characters of `text`: it comes in two files by script, and ₹ is only in the second. */
export const loadFontFor = (text: string): Promise<unknown> => document.fonts.load(appFont(), lettersOf(text));

/** Measures text as a canvas draws it, once the app's font is loaded for the text's own characters; what the font lacks, such as an emoji, is measured in the computer's own. */
export const browserRuler: LoadRuler = async (text) => {
  await loadFontFor(text);
  const context = new OffscreenCanvas(1, 1).getContext("2d");
  if (context === null) throw new Error("No canvas to measure text on");
  context.font = appFont();
  return (piece) => context.measureText(piece).width;
};
