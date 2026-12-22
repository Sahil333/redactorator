# Bug report for bugs.ghostscript.com: patch 0007

Attach `0007-repro.mjs` and `../patches/0007-Take-a-reference-to-a-shade-given-to-a-JavaScript-de.patch`.
Not yet filed.

---

**Summary:** MuPDF.js: a Device's fillShade callback gets a Shade that drops a reference it never took

**Version:** 1.28.6 (MuPDF.js 1.28.6); the line is unchanged on master (1b9ef91b2)

## Steps to reproduce

Save `0007-repro.mjs` and run `node 0007-repro.mjs path/to/mupdf.js`. It draws a page with an axial
shading, runs the page through a `Device` whose `fillShade` destroys the `Shade` it is given, and
draws the page again.

## Actual result

The second drawing fails or differs. With no explicit `destroy()` the same happens once the `Shade`
is garbage collected, where the drop can also throw "memory access out of bounds" from the
FinalizationRegistry callback, which stops a Web Worker's owner with an uncaught error.

## Expected result

The page draws as before.

## Cause

In `platform/wasm/lib/mupdf.ts`, `$libmupdf_device.fill_shade` passes `new Shade(shade)`. The other
callbacks keep what they wrap (`_wasm_keep_path` and the like; `Image` keeps in its constructor).

## Fix

The patch passes `new Shade(libmupdf._wasm_keep_shade(shade))`.

## Related, not fixed by the patch

A `Path` given to a callback while a display list runs points into the list's own memory, which
`fz_keep_path` does not copy. One still held when the list is destroyed reads freed memory when it
is dropped. Destroying each `Path` before the callback returns avoids it.
