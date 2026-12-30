import type { LoadRuler } from "../core/ports";
import { textSheet } from "../model/textSheet";

/** The app's font, as its page is set in it (app/styles.css), at the sheet's size. */
const appFont = () => `${textSheet.fontSize}px ${getComputedStyle(document.body).fontFamily}`;

/** Measures text as a canvas draws it, once the app's font is loaded for the text's own characters; what the font lacks, such as an emoji, is measured in the computer's own. */
export const browserRuler: LoadRuler = async (text) => {
  const font = appFont();
  // The font comes in two files by script, and ₹ is only in the second.
  await document.fonts.load(font, [...new Set(text)].join(""));
  const context = new OffscreenCanvas(1, 1).getContext("2d");
  if (context === null) throw new Error("No canvas to measure text on");
  context.font = font;
  return (piece) => context.measureText(piece).width;
};
