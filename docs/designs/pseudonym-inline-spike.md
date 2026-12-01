# Spike: stand-ins inside the content stream

This spike answers one question for [Stand-ins and restore](pseudonyms-and-restore.md)
(Open Question Q1, Technical Plan section 6). How can the writer put each stand-in inside the
page's content stream, where its value's text was, so that a reader that follows the stream reads
it in its sentence? The reading test ([reading-test.md](pseudonyms-and-restore/reading-test.md))
showed that a stand-in at the end of the stream, or after its value's text object, is read in the
wrong place.

Run on 1 December 2026 with MuPDF.js 1.28.6, the repo's five patches and one trial patch. The
readers are pdfminer.six 20260107, PDFium through pypdfium2 5.15.2 and pypdf 7.2.0. The code,
the trial patch, the fixtures and every output are in `spikes/pseudonym-inline/`. Nothing here is
merged.

## The answer

**A change to our MuPDF patches works.** MuPDF's redaction already walks every character in
stream order and drops the ones a Redact annotation covers. A trial patch of 178 added lines
makes it write the stand-in at the moment it drops the value's first character. The stand-in
then sits in the stream exactly where the value was, inside the same text object, between the
same two pieces of text.

*   **PDFium and pypdf read every stand-in in place** on every input but one: 15 of 15 on the
    reading page, and every stand-in of the spike's own 16 fixtures and of the 14 leak entries.
    Before, at the end of the stream, they read 0 of 15 in place. The one exception is a line
    turned 30 degrees. There MuPDF's deletion itself removed letters next to the value, also
    without the patch. The stand-in was in place between what was left.
*   **pdfminer reads by position, not by stream order.** It read 9 of 15 in place on the
    reading page. Its misses come from the gap a narrower stand-in leaves after it. Stretched
    to fill its room, every stand-in was read in place by pdfminer too (a side test, not a
    proposal).
*   **Nothing else changed.** On every output no other character was removed or moved
    (`missingGlyphs`, `movedGlyphs`), and no pixel changed away from the values, except on the
    30-degree line. The outside checker found no value in any output.
*   **Each stand-in was written once,** also for values spread over several show operators, a
    kerned array, two text objects, two lines, and a form drawn twice.
*   **Redact is untouched.** On the 14 leak entries, today's Redact writer gives the same bytes
    with the trial build as with the repo's build, apart from the trailer's `/ID`.
*   **Editing the stream after MuPDF (approach A) was not built.** It needs a second content
    interpreter, with every font's widths and encodings, in TypeScript. Section "The approaches"
    says why that costs more and gives less.

## The results

Each output was read by the three readers, judged as `tests/oracle/read_fixtures.py` judges
(copied to `spikes/pseudonym-inline/judge.py`). "In place" means the reader put the stand-in
between the characters the page draws around its value on its line. "Moved" means it was read
whole somewhere else, "joined" that a letter touches it, "missing" that it was not read whole.
"Others kept" is `missingGlyphs`, `movedGlyphs` and a pixel comparison outside the values.
"Value gone" is the outside checker's `absent` check. "Stand-in" means it reads back whole in
MuPDF, starts at its value's first character, at that character's height, ends inside its room,
and shows dark pixels.

| Input | How the text is written | pdfminer | PDFium | pypdf | Others kept | Value gone | Stand-in | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Reading page | 11 pt Helvetica, one text object per line | 9 in place, 6 moved | 15 in place | 15 in place | yes | yes | yes | works |
| `relative-moves` | One text object, one Tj per line, Td between lines | 1 in place, 1 moved | 2 in place | 2 in place | yes | yes | yes | works |
| `tm-per-run` | A Tm for each word | 1 in place | 1 in place | 1 in place | yes | yes | yes | works |
| `kerned-array` | TJ arrays with kerning, the value split across strings | 2 moved | 2 in place | 2 in place | yes | yes | yes | works |
| `word-per-show` | One Tj for each word, no space characters | 1 in place | 1 in place | 1 in place | yes | yes | yes | works |
| `split-two-shows` | A value over two Tj in one text object | 1 in place | 1 in place | 1 in place | yes | yes | yes | works |
| `split-two-objects` | A value over two text objects on one line | 1 in place | 1 in place | 1 in place | yes | yes | yes | works |
| `identity-h` | A composite font (Type0, Identity-H) | 2 moved | 2 in place | 2 in place | yes | yes | yes | works |
| `spacing-scaling` | Tc 1.2, Tw 4, Tz 80 | 2 moved | 2 in place | 2 in place | yes | yes | yes | works |
| `rise` | The value raised by Ts 3 | 1 in place | 1 in place | 1 in place | yes | yes | yes | works |
| `matrix-scale-rotate` | Tf 1 with Tm 11 0 0 11; a line turned 90°; a line turned 30° | 1 in place, 1 missing, 1 moved | 2 in place, 1 moved | 2 in place, 1 moved | 124 pixels changed on the 30° line | yes | yes | works at 90° and with a scaling Tm; **fails at 30°**, also without the patch |
| `invisible-over-image` | Tr 3 text over a scanned image; image pixels under each line box blanked | 2 in place | 2 in place | 2 in place | yes | yes | yes | works |
| `invisible-over-image-end-patch` | The same, then the design's white patch at the end | 2 in place | 2 in place | 2 in place | yes | yes | **hidden** | **fails**: the patch covers the stand-in |
| `form-once` | Text inside a form XObject drawn once | 1 in place | 1 in place | 1 in place | yes | yes | yes | works |
| `form-twice` | A form drawn twice, both places marked | 2 in place | 2 in place | 2 in place | yes | yes | yes | works |
| `form-twice-one-marked` | A form drawn twice, one place marked | 1 in place | 1 in place | 1 in place | yes | the unmarked place keeps it, as in Redact | yes | works |
| `line-wrap` | A value that ends one line and starts the next | 1 in place | 1 in place | 1 in place | yes | yes | yes, squeezed to 0.98 | works |
| 7 leak entries from `marked-text.pdf` and `layer-rules.pdf` | Marked content, a clip, layers, a form | 7 in place (1 joined in `text-in-a-form-xobject`) | 7 in place | 7 in place | yes | yes | yes, squeezed to 0.78 | works |
| `flattened-annotation-text` | Text from a flattened annotation | 1 in place | 1 in place | 1 in place | yes | yes | yes | works |
| `flattened-form-value` | Text from a flattened form field | 1 joined | 1 in place | 1 in place | yes | yes | yes | works |
| `form-inherits-text-state-when-written` | A form drawn with Tc set outside it | 1 joined | 1 in place | 1 in place | yes | yes | yes, squeezed to 0.54 | works |
| `mark-wrapping-onto-a-tight-line` | A name over two closely set lines | 1 in place | 1 in place | 1 in place | yes | yes | yes | works |
| `letters-declared-wider` | Letters whose boxes are wider than drawn | 1 in place | 1 in place | 1 in place | yes | yes | yes, squeezed to 0.64 | works |
| `section-box-closed-by-a-line` and `…-and-a-close` | Text inside a drawn box | 2 in place | 2 in place | 2 in place | yes | yes | yes | works |

The full table, one row for each leak entry, is `spikes/pseudonym-inline/out/table.md`; each
reader's text around every stand-in not in place is in `out/readers.md`.

What the readers did:

*   **PDFium and pypdf follow the stream, and the stream is now right.** pypdf had joined
    stand-ins to the end of their line when they came after the text object ("as her main home
    forADDRESS_1"). Inline, it read "the house at ADDRESS_1 as her main home for".
*   **pdfminer cuts a line at a wide gap.** A stand-in is usually narrower than its value. The
    room after it is left empty, and pdfminer read the rest of the line as a separate block,
    for example "the house at ADDRESS_1 the year. Questions …", with "as her main home for"
    elsewhere. When each stand-in was stretched to fill its room, leaving one word space, all 15
    were in place in pdfminer. So pdfminer's misses are about the gap, not the stream
    (inferred from these two runs).
*   **pdfminer joined three squeezed stand-ins** to a neighbour, such as "Form[ACCOUNT_1] here".
    PDFium and pypdf put the spaces in.
*   **The 30-degree line.** MuPDF deletes text under an area with sides along the page's axes. A
    turned line's area takes in letters of the words beside the value, so "Copy to Dorothea
    Vanstone please." became "Copy t PERSON_3 lease.". The stock build does the same with no
    stand-in. The stand-in itself sat in its place.

## The approaches

| Approach | Works? | What it cannot do | Cost to build properly |
| --- | --- | --- | --- |
| **A.** No MuPDF change: delete with the redaction as today, then find the gap in the stream MuPDF wrote and insert the stand-in there | Not built. From the source: yes for simple text | The gap is not marked. It is a `TD` or a number inside a `TJ`, like any other move. Finding it means running the stream: text state, matrices, `q`/`Q`, `cm`, and the width of every glyph of every font. MuPDF.js gives no access to a font's encoding or to its CMap, so two-byte fonts with a CMap other than Identity, Type3 fonts and vertical text are out of reach. Forms need the same run on MuPDF's copy of each form | 2 to 3 weeks (inferred). A second content interpreter in the write path, which must agree with MuPDF's to the hundredth of a point |
| **B.** A change to our MuPDF patches: the redaction filter writes the stand-in where it drops the value's first character | **Yes, built.** All inputs above | Text that MuPDF's redaction does not reach: patterns, Type3 glyph procedures, soft masks (Redact cannot remove those either). A turned line other than 90° (MuPDF's deletion). Text made invisible by opacity 0 would give an invisible stand-in, and vertical writing a horizontal one (both inferred from the patch, not tested) | About 2 weeks for the whole writer change; see question 7 |
| **C.** MuPDF's own `after_text_object` option (stock MuPDF, C only) | No | It writes after the text object, which is the placement the reading test already failed in pypdf | — |
| **D.** Rebuild the page: record it through a JS device and replay it with the stand-ins in order (the reflow spike's method) | Not built | It loses tags, annotations, form fields, layers and shared XObjects, and re-embeds fonts, by the reflow spike's report. A cleaned file cannot lose those | Weeks, and changes far more of the file than the value |

B is the only one that is both small and exact, because MuPDF already knows, glyph by glyph,
where in the stream each value's characters are.

## The seven questions

### 1. Which approach works, and where does it fail?

Approach B. The table above is the evidence. It fails in two places, and neither is in the
stand-in's position in the stream:

*   **A line turned by an angle other than a right angle.** MuPDF's text deletion removes letters
    beside the value, with or without the patch. **The design's check would not catch it**
    (inferred from its rule 2, which exempts every character a deleted area touches; the
    spike's `missingGlyphs` call, which works the same way, found nothing, and only the pixel
    comparison did). In Redact a box covers those letters. In Pseudonymise nothing does, so the
    file silently loses them. This is a finding for the design apart from this spike's
    question.
*   **The design's white patch at the end of the content** covers a stand-in written inside the
    stream. See question 3.

### 2. What is written into the stream for one value?

The trial patch writes, at the value's first character and inside the same text object: the
stand-in's font and the value's size (`/Rpl1 11 Tf`), then only what differs from the value's
own state: `0 Tc` if it had character spacing, a `Tz` for the squeeze or to undo the value's
horizontal scaling, `0 Tr` if the text was not drawn. Then the stand-in (`(PERSON_1)Tj`). Then
the filter sends the text's own font and state again, and moves to the next kept character with
a `TD` measured from the line's start, so that character lands where it was. The text matrix and
the rise are the value's own, so the stand-in has the value's baseline, direction and height.
The fill colour is the one in force for the value.

**The reading page, line 2.** Before:

```
BT /F1 11 Tf 72 705 Td (and her adviser. Her return lists the house at 18 Wren Lane, Leeds as her main home for) Tj ET
```

After:

```
BT/F1 11 Tf 72 705 TD (and her adviser. Her return lists the house at )Tj/Rpl1 11 Tf (ADDRESS_1)Tj/F1 11 Tf 325.27 0 TD ( as her main home for)Tj ET
```

**A kerned array, with spacing and scaling elsewhere.** `kerned-array` before:

```
BT /F1 11 Tf 72 250 Td [(Paid t) 20 (o Ja) -15 (cqueline B) 30 (eaumont-Ra) 12 (y on Mon) 25 (day.)] TJ
0 -15 Td [(Card ) 10 (4929 ) -20 (1234 5) 15 (678 9012) 30 ( was used.)] TJ ET
```

After. The array is cut where the value starts; the part before it is sent first:

```
BT/F1 11 Tf 72 250 TD[(Paid t)20.00011(o )]TJ/Rpl1 11 Tf (PERSON_1)Tj/F1 11 Tf 165.78095 0 TD[( on Mon)24.999445(day.)]TJ
-165.78095 -15 TD[(Card )]TJ 26.784996 0 TD/Rpl1 11 Tf (ACCOUNT_1)Tj/F1 11 Tf 109.812969 0 TD[(was used.)]TJ ET
```

`spacing-scaling` (Tc 1.2, Tw 4, Tz 80) shows the state being set and set back:
`(The adviser )Tj/Rpl1 11 Tf 0 Tc 100 Tz (PERSON_1)Tj 1.2 Tc 80 Tz/F1 11 Tf 183.5856 0 TD ( will call.)Tj`.

**Invisible text over a scan.** Before:

```
q 612 0 0 300 0 0 cm /Im0 Do Q
BT 3 Tr /F1 11 Tf 72 250 Td (The claimant Bartholomew Nwosu) Tj 0 -15 Td (lives at 9 Kestrel Row, Bath.) Tj ET
```

After:

```
q 612 0 0 300 0 0 cm /Im1 Do Q q BT/F1 11 Tf 3 Tr 72 250 TD (The claimant )Tj/Rpl1 11 Tf 0 Tr (PERSON_1)Tj
/F1 11 Tf 3 Tr 0 -15 TD (lives at )Tj/Rpl1 11 Tf 0 Tr (ADDRESS_1)Tj/F1 11 Tf 3 Tr 134.49698 0 TD (.)Tj ET Q
```

The stand-in is drawn (`0 Tr`) in black, the filter's default fill. Where text that is not drawn
has another fill colour set, the patch sends `0 g` first and the text's own colour after.

The writer's side (`spikes/pseudonym-inline/src/inline.ts`) puts four keys on the Redact
annotation of the value's widest part, and nothing else: `/ReplaceText` (the stand-in),
`/ReplaceFont` (a Helvetica dictionary with its `/Widths`), `/ReplaceAt` (the origin of the
part's first character, in the page's PDF space) and `/ReplaceWidth` (its room, by the design's
space rule). The patch writes the text at the first character that annotation removes whose
origin is within 0.5 pt of `/ReplaceAt`, so stream order does not decide which character gets
it. It squeezes the text to `/ReplaceWidth` itself, from the font's widths and the text matrix.
MuPDF.js needs no new function: the keys go on the annotation's dictionary with `getObject()`.

### 3. What changes in the design's writer?

*   **Steps 5 and 8.** The stand-ins move from step 8 into step 5: the one pass that deletes text
    under every removal and every stretch also writes the stand-ins. Step 8 keeps the patches
    (see below) and the removals' boxes and labels at the end of the content. Step 4 still works
    out each stand-in's space in TypeScript and hands it over as `/ReplaceWidth`; the squeeze
    itself moves into MuPDF.
*   **Step 7.** Pixel blanking runs after step 5, as a second redaction pass with text left
    alone. Observed: the stand-ins written in step 5 come through that pass unchanged.
*   **The check.** Rules 2 and 4 stay as they are and still judge the result. Rule 4 also catches
    a stand-in that the patch did not write (question 5). Nothing new is needed for the order,
    though a test should read the order with PDFium or pypdf (question 7).
*   **The step shared with restore (`engine/pdf/replace.ts`).** "The text written at the end of
    the page's content stream" becomes "the keys put on the Redact annotation that deletes the
    old text". The space rule and the read-back test stay in TypeScript. The squeeze moves into
    the patch.
*   **The font resource.** The writer no longer adds the stand-ins' font to the page's
    resources. It makes one Helvetica dictionary with `/Widths`, so that MuPDF squeezes with the
    widths the readers use, and points `/ReplaceFont` at it. The patch adds it under a name of
    its own (`Rpl1`) to the resources it writes, the page's or a form copy's. Box labels keep
    `/RedactLabel` at the end.
*   **The colour rule.** The stand-in takes the colour in force for its value's first character
    without reading it in TypeScript, in any colour space. Text that is not drawn gives black.

**The image clash.** Observed on `invisible-over-image`: the scan is drawn first and the
invisible text after it, so the stand-in, written where the text was, is drawn on top of the
image. Blanking the image's pixels under the line box makes them white, and the stand-in shows
on them in black (the picture is `spikes/pseudonym-inline/out/png/invisible-over-image.png`).
The design's white patch at the end of the content then covers it: the stand-in is in the file
and read by all three readers, but not visible. The options:

1.  **Drop the patch.** Blanked pixels are already white, which is all the patch adds. This is
    the case the design has in mind (a scan with a text layer over it), and it works as observed.
2.  **For an image drawn after the text** (a picture over a value), the stand-in would be under
    the white pixels (inferred; not tested). The writer can see this case, because it knows the
    image's place in the stream from MuPDF's stext order (inferred). It could refuse that file,
    or write that value's stand-in at the end, where it is visible but read out of order.
3.  **Write the patch inline,** just before the stand-in, which needs the filter to end the text
    object, paint, and start a new one with the same state. Possible, but more patch, and it
    changes how a clipping text object clips (inferred). Not built.

Option 1 is the smallest. Option 2 needs the owner's decision.

### 4. How large is the patch, what are its risks, and how is it kept in step?

`spikes/pseudonym-inline/patch/0006-Write-a-replacement-text-where-redaction-removes-a-c.patch`:
178 added lines, none removed, in three files. `include/mupdf/pdf/interpret.h` gains one
callback in the sanitize filter's options (6 lines). `source/pdf/pdf-clean.c` remembers which
annotation removed a character and hands back its keys once (48 lines).
`source/pdf/pdf-op-filter.c` writes the text where the character was dropped (124 lines).

Risks:

*   **It runs inside the code Redact uses.** With no annotation holding the keys it does
    nothing, and the 14 leak entries gave the same bytes with and without it. That has to stay
    a standing test, such as the design's `redact-unchanged.spec.ts`.
*   **It leans on the filter's private state:** which text state, colour and matrix it thinks it
    has sent. One bug of that kind was found and fixed in this spike: for text that is not
    drawn, faking the sent colour made the filter write an empty `scn` and a `cs` with no name,
    which MuPDF and pdfminer reported as errors. A real build needs unit fixtures for each text
    state and colour space.
*   **It sits on top of patch 0002,** which changed the same function
    (`filter_string_in_segments`) and gives it the matrix before the removed character. If
    MuPDF takes 0002 in another form, 0006 must be rebased with it.
*   **Not tested:** opacity 0 text, clipping render modes (4 to 7), vertical writing, Type3
    fonts, text whose stand-in must go into a two-byte font (restore). See "What was not tested".
*   **MuPDF upstream would not take it as it is:** the keys are our own names. `/OverlayText`
    is the standard key of a Redact annotation for text drawn after redaction, but MuPDF does
    not use it, and a file may already hold it (fact 6 of S0b: applying redactions applies the
    file's own Redact annotations too). So private names are safer for us (inferred).

Keeping it in step: as with the other patches. `vendor/mupdf/build.sh` applies it in order
after 0005, `SHA256SUMS` is regenerated, and a repro script in `vendor/mupdf/upstream/` prints
PASS or FAIL for its stream forms, as 0003 to 0005 have.

### 5. What happens when a value cannot be replaced in the stream?

The patch writes the stand-in only when the redaction itself removes the character at
`/ReplaceAt`. It writes nothing when that never happens: text MuPDF's redaction does not enter
(patterns, Type3 glyphs, soft masks), text under an empty clip, or a `/ReplaceAt` that matches no
removed character. Nothing in the inputs above hit that. **A form drawn twice is not such a
case:** MuPDF's redaction already makes a copy of a form for each place it is drawn
(`instance_forms`), so each copy gets its own stand-in. The save then merges identical copies
(observed on `form-twice`: one form object with the stand-in, drawn twice).

What should the writer do then? **Refuse,** with the page and the stretch's box. Rule 4 of the
check already finds the missing stand-in. Falling back to the end of the stream would bring back
the reading-order fault the owner has ruled out, silently, for one value of a page. A refusal
says so. This is a recommendation; the owner decides.

### 6. Does the same method serve restore into a PDF?

Mostly, by reasoning from the source; nothing was built. Restore deletes a stand-in's
characters with the same text-only redaction and writes the real value where it was, so the same
four keys fit. Two things in the patch would have to grow. It measures and writes one byte per
character, which serves a simple font like Helvetica. A real value in Greek, Cyrillic or Chinese
needs an embedded two-byte font (S0b, fact 1), so the patch would have to take the value already
encoded and step through it with the font's own encoding, as the filter already does for the
text it reads. The font needs its `ToUnicode` map so the value reads back. Inline matters less
for restore, because its reader is a person, but it keeps copying and screen readers in order.
One caution: the redaction filter rewrites the whole page's content, which restore otherwise
leaves alone (inferred).

### 7. What would it cost to build properly?

About 9 to 12 working days, on top of slice S3 as planned:

| Piece | Days |
| --- | --- |
| Patch 0006 made production-ready: clipping modes, opacity 0, vertical text refused, the font name, errors; a repro script; `SHA256SUMS`, README | 3 to 4 |
| Writer: the keys in step 5, the widest part, step 8 without stand-ins, the image case (option 1 or 2 of question 3) | 2 to 3 |
| Check and proof: leak fixtures for the write-path change judged by the outside checker; a reading-order check with PDFium or pypdf in the oracle; `redact-unchanged` on the new build | 3 to 4 |
| Restore's two-byte extension, if S6 uses the method | 1 |

The estimate rests on this spike: the patch took about a day to write and one rebuild to fix,
the writer's side about a day, and both were tested only on synthetic fixtures. A rebuild of
MuPDF takes about half an hour from clean and a few minutes after a change, in Docker on this
machine. It does not include S3's own work, which the design already plans.

## How to run it

From the repo root. `spikes/pseudonym-inline/README.md` lists every file.

```
spikes/pseudonym-inline/build-mupdf.sh
node_modules/.bin/vite build -c spikes/pseudonym-inline/vite.config.ts
MUPDF=stock node_modules/.bin/vite build -c spikes/pseudonym-inline/vite.config.ts
node spikes/pseudonym-inline/.build/trial/run.mjs
node spikes/pseudonym-inline/src/stretch.mjs
uv run --project tests/oracle python spikes/pseudonym-inline/judge.py
node spikes/pseudonym-inline/src/once.mjs
node spikes/pseudonym-inline/.build/trial/redact.mjs trial
node spikes/pseudonym-inline/.build/stock/redact.mjs stock
cmp spikes/pseudonym-inline/out/redact-trial.json spikes/pseudonym-inline/out/redact-stock.json
```

The build writes the trial MuPDF into `spikes/pseudonym-inline/mupdf/dist`, which is not
committed. Nothing is written into `vendor/` or `node_modules/`. The best output for the reading
page is `spikes/pseudonym-inline/out/reading-inline.pdf`.

## What was not tested

*   **The AI tools.** The new outputs were not uploaded to Claude or ChatGPT. The reading test's
    upload table is the place for that.
*   **An image drawn after the text,** opacity 0 text, clipping render modes 4 to 7, vertical
    writing, Type3 fonts, text in a pattern.
*   **Real files.** Every input is synthetic: the spike's own 16 fixtures and the repo's.
*   **The design's full writer.** Removal boxes, labels and overlap cases were not combined with
    stand-ins on one page. Only one part of a value carries the keys, chosen as the widest; a
    stretch over two pages was not tried.
*   **pdftotext,** which is not installed on this machine.
*   **The stock MuPDF's handling of the trial keys** was seen only as "ignored": the stock build
    deleted the values and wrote no stand-in.

## Questions for the owner

*   Turned text: in Pseudonymise, a value on a line turned by other than a right angle takes
    neighbouring letters with it and the check does not see it. Refuse such a value?
*   The image clash: drop the patch (option 1 of question 3), and what to do for an image drawn
    over a value (option 2)?
*   A value whose stand-in the patch cannot write: refuse the file, as recommended?
*   pdfminer splits lines at the gap after a narrow stand-in. Does any AI tool the owner cares
    about read by position the same way? If so, the space rule could be revisited; the design
    says a stand-in is never stretched.
