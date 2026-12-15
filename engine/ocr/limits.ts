// T42's side limit (docs/designs/ocr-and-images.md): a module of its own because both the OCR
// worker, which scales pictures to it, and the engine's own file, whose stamp names it, import it.

/** T42: a longer side is scaled down to this for reading. */
export const MAX_SIDE = 3300;
