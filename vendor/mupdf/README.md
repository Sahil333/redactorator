# MuPDF.js, patched

The app uses this build of MuPDF.js 1.28.6 instead of the npm package. It is the official
1.28.6 source with seven patches:
- two fixes to how redaction keeps the text around a removed word in place. Without them,
  removing text can move the rest of its line, so the cleaned file's layout changes and the
  next word can slide under the redaction box;
- three save options that preparation uses to clean a file before marking (Phase 3,
  `docs/designs/pdf-leak-suite.md` part 5);
- a fix to the content filter, which lost a text-state change made where no text followed
  before a form XObject, so the form's text moved;
- a fix to saving with garbage collection, which wrote a stream as a bare dictionary, without its
  data, when anything else held a reference to its dictionary;
- a replacement text that redaction writes inside the content stream where the text it removes
  was, for pseudonymised files and for restore into a PDF (Phase 5,
  `docs/designs/pseudonym-inline-spike.md`);
- a fix to the JavaScript wrapper, which freed a shading the document still held, and could stop
  the PDF worker.

| Patch | Source | Fixes |
|---|---|---|
| `patches/0001-…` | Artifex commit 37d283e0 (Bug 709904), in MuPDF after 1.28.6 | Text after a removal in horizontally scaled text (`Tz`) lands too far along the line |
| `patches/0002-…` | Ours, not yet in MuPDF | Text after a removal moves back by the width of the first removed character. Happens whenever removal starts after the beginning of a string: in `TJ` arrays, and in `Tj` strings when one character is removed |
| `patches/0003-…` | Ours, not yet in MuPDF | Adds the save options `drop-hidden-oc` (drop content on layers that are off, and the layer markers), `drop-mc-properties` (a `BDC` with properties other than a layer becomes a `BMC`, a `DP` an `MP`) and `blank-unshown-pixels` (blank image pixels outside the page or every clip, in place, so shared images stay shared). Each runs the sanitize filter. Also fixes layer rules (OCMDs) with `/P /AllOn` or `/AnyOff`, which MuPDF judged wrongly, both when drawing and when dropping |
| `patches/0004-…` | Ours, not yet in MuPDF | The sanitize filter sends text state (`Tc`, `Tw`, `Tz`, `Tr`, `Ts`) only inside a text object, so a change made in an empty `BT`/`ET` before a form is lost, and the form's text is drawn with the text state sent before it (slice 2 Probe Findings). It now sends pending text state before a form |
| `patches/0005-…` | Ours, not yet in MuPDF; same cause as MuPDF bug 709830 | A save with `garbage` of 2 or more wrote a stream as a bare dictionary, with no data, when its dictionary holds an indirect reference and anything else also holds that dictionary, such as a live MuPDF.js `PDFObject` (MuPDF.js 1.28.6 keeps each `pdf_obj` twice, so one stays held after `destroy()`). `renumberobjs` stored its renumbered copy in a new, empty xref entry; it now moves the object's own entry first, so the entry keeps its stream (slice 3 Probe Findings) |
| `patches/0006-…` | Ours, not yet in MuPDF | Adds a replacement text to redaction. A Redact annotation may carry `/ReplaceText`, `/ReplaceFont` (a simple font), `/ReplaceAt` (the origin of the character it is written at, in the page's unrotated user space) and `/ReplaceWidth` (its room in points). The sanitize filter writes the text inside the same text object where it removes that character, in the character's size, matrix and rise, squeezed to the room, then sends the following text with its own state at its own place. It writes nothing where it cannot write correctly (vertical or Type3 text, clipping or undefined render modes, a character outside the clip, a font it cannot load), and the caller must check that every replacement was written. With no annotation carrying the keys, redaction's output is unchanged. Reviewed in 13 rounds (`docs/designs/pseudonym-inline-spike.md`). Slice S6 added a two-byte form for restore: with a composite font (`/Subtype /Type0`, `/Encoding /Identity-H`) as `/ReplaceFont`, it writes `/ReplaceCodes`, a string already in that font's two-byte codes, measured for the squeeze with the font's own widths; `/ReplaceText` is then not read, and a `/ReplaceCodes` of odd length is not written. A simple font's one-byte path is unchanged. Reviewed again in rounds of its own (pull request of slice S6) |
| `patches/0007-…` | Ours, not yet in MuPDF | A JavaScript device's `fillShade` was given a `Shade` with no reference of its own, so when it was destroyed or collected, the shading was freed while the document's store still held it: the page then drew wrongly or not at all, or the next drop stopped the worker. It now takes a reference first, as the other callbacks do. It changes `platform/wasm/lib/mupdf.ts` alone, so the WebAssembly is the same with it and without it |

The second bug is in `filter_string_in_segments` in `source/pdf/pdf-op-filter.c`: after
sending the text before a removed character, it records the end of the sent text as the
position after that character.

Patch 0003's options are in `source/pdf/pdf-op-filter.c` (hidden layers and marked
content), `source/pdf/pdf-clean.c` (pixel blanking, next to image redaction, whose pixel code
it shares) and `source/pdf/pdf-write.c` (the option parser); the layer rule fix is in
`source/pdf/pdf-layer.c`.

## Reporting it upstream

`upstream/` holds, for patch 0002, the report for MuPDF's bug tracker (`bug-report.md`, with
`repro.mjs` to reproduce it on stock MuPDF.js), the same fix rebased onto MuPDF master as a
patch, and the description for a pull request from the branch `fix-redaction-text-shift` on
https://github.com/Sahil333/mupdf. For patch 0003 it holds a feature request
(`0003-feature-request.md`), the pull request text (`0003-pull-request.md`) and
`0003-repro.mjs`, which builds synthetic files and prints PASS or FAIL for each option; run
it by hand with `node upstream/0003-repro.mjs` (it uses this folder's build unless given
the path to another `mupdf.js`). Patch 0003 has not been rebased onto master. For patch 0004
it holds a bug report (`0004-bug-report.md`) and `0004-repro.mjs`, which prints PASS or FAIL.
For patch 0005 it holds a comment for MuPDF bug 709830 (`0005-bug-report.md`) and
`0005-repro.mjs`, which prints PASS or FAIL. For patch 0006 it holds `0006-repro.mjs`, which
prints PASS or FAIL for the patch's forms of a content stream: a replacement in a `Tj`, in a `TJ`
whose strings split the value, over two `Tj`, in text that is not drawn, in a font no other text
uses, in a named colour space, and in the copy of a line that a clip does not cut away; and nothing
written, and nothing else sent, for clipping text, a character outside the clip and a font that is
not simple. For patch 0007 it holds a bug report (`0007-bug-report.md`) and `0007-repro.mjs`, which
prints PASS or FAIL. None of these has been submitted yet.

## Rebuilding

`./build.sh` clones the 1.28.6 tag with its submodules, applies `patches/` in order with
`git am`, builds in Emscripten 4.0.8's image (pinned by digest; it runs as linux/amd64) with
the build tools pinned by `build/package-lock.json`, copies the result into `package/dist`,
and checks it against `SHA256SUMS`. The build is reproducible: with no patches it gives
byte-for-byte the files in the npm package `mupdf@1.28.6`, and two runs with the same
patches give the same files.

After changing a patch, the final check fails, as it should. Regenerate the sums with
`shasum -a 256 package/dist/* > SHA256SUMS`, check them with `shasum -a 256 -c SHA256SUMS`,
then run `pnpm install` so that `node_modules` picks up the new build, and the tests below. The
app's build and dev server read `package/dist` itself (`vite.config.ts`); the typecheck and Vitest
read `node_modules`.
To make a patch, commit the change on top of the earlier patches in a clone of the 1.28.6
tag, and run `git format-patch -1`.

## Before a new build is vendored

When MuPDF is updated or a patch is changed, these run on the new build before it replaces
`package/dist`, and a build on which one fails is not taken (D20 in
`docs/designs/pseudonyms-and-restore.md`):

1. `engine/pdf/mupdfPatch.test.ts`, patch 0006 on its own: one case for each kind of text it
   writes a replacement into, and one for each kind it must leave alone. Its last group compares
   the content a redaction with no keys gives with snapshots recorded from the build before patch
   0006 (`engine/pdf/__snapshots__/`): the `package/dist` committed at `cee0a7a`, MuPDF 1.28.6
   with patches 0001 to 0005, which a local build of those patches reproduces byte for byte. They
   are recorded again only when the build changes on purpose. When MuPDF itself is updated, they
   are recorded from the new MuPDF built with patches 0001 to 0005 only, never from a build with 0006:
   run `pnpm exec vitest run -u -t "with no keys" engine/pdf/mupdfPatch.test.ts` with `mupdf` resolved to
   that build (a Vitest config with `resolve.alias`).
2. `engine/pdf/mupdfFacts.test.ts`, the six facts about MuPDF.js the writer rests on.
3. The leak suite in Pseudonymise, with every entry judged by the outside checker (slice S3 adds
   it).
4. `tests/e2e/redact-unchanged.spec.ts`, Redact's output against its record (slice S1 adds it).
5. `tests/e2e/engine-memory.spec.ts`, the worker after its garbage is collected.

The first two run on a build outside this folder with a Vitest config whose `resolve.alias`
points `mupdf` at it; nothing is copied into `package/dist` or `node_modules` for that.

## Removing

Once a MuPDF.js release has the five fixes, the three save options and the replacement text
(under these names, or others the preparation and writing code is changed to use), set `mupdf` in `package.json` back to that
npm version, delete this folder, and run the browser tests. Until then a patch can only be
dropped when its change is in the release this folder builds; patches 0003, 0004, 0005 and 0007 also
need their `upstream/000N-repro.mjs` checks to pass on that release.
