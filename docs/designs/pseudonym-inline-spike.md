# Spike: stand-ins inside the content stream

This spike answers one question for [Stand-ins and restore](pseudonyms-and-restore.md)
(Open Question Q1, Technical Plan section 6). How can the writer put each stand-in inside the
page's content stream, where its value's text was, so that a reader that follows the stream reads
it in its sentence? The reading test (slice S0a, `docs/designs/pseudonyms-and-restore/reading-test.md`
on the branch `claude/phase-5-s0a-reading-test-88b495`, pull request #84) showed that a stand-in at the end of the stream, or after its value's text object, is read in the
wrong place.

Run on 1 and 2 December 2026 with MuPDF.js 1.28.6, the repo's five patches and the patch this
spike wrote, now `vendor/mupdf/patches/0006-…`. The readers are pdfminer.six 20260107, PDFium
through pypdfium2 5.15.2 and pypdf 7.2.0. The spike's code, fixtures and outputs were in
`spikes/pseudonym-inline/` on the branch `claude/pseudonym-inline-spike-64b60f`; only the patch
and this report are on `main`. The reading page and its readers script
(`fixtures/reading-page.json`, `tests/oracle/read_fixtures.py`) come from the reading test's
branch.

## The answer

**A change to our MuPDF patches works.** MuPDF's redaction already walks every character in
stream order and drops the ones a Redact annotation covers. A trial patch (408 added lines
after review; the first version had 178) makes it write the stand-in at the moment it drops the
value's first character. The stand-in
then sits in the stream exactly where the value was, inside the same text object, between the
same two pieces of text.

*   **PDFium and pypdf read every stand-in in place** on every input but one: 15 of 15 on the
    reading page, and every stand-in written on the spike's own 26 fixtures and on the 14 leak
    entries with a typed text mark.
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
*   **Redact is untouched.** On all 175 leak entries, today's Redact writer and its check give
    the same result with the trial build as with the repo's build: the same bytes before the
    trailer for the 143 it writes, the same refusal for the 32 it refuses.
*   **The patch was reviewed in 13 rounds** (section "The review of the patch"). Rounds 1 to 11
    each found something that was fixed, among them one leak: a font used only by the value was
    kept. Rounds 12 and 13 found nothing important.
*   **The repo's tests pass on the patched build.** With the app bundling the patched MuPDF,
    the browser suite passed 406 of 406, and so did the unit tests (132) and the tool tests
    (214 and 8). Two `fallow` steps of `pnpm test` fail, only because the spike's own files sit
    outside the repo's boundary zones (section "The tests with the patched build").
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

| Input | How the text is written | pdfminer | PDFium | pypdf | Others kept | Value gone | Stand-in |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Reading page | 11 pt Helvetica, one text object per line | 9 in place, 6 moved | 15 in place | 15 in place | yes | yes | yes |
| `relative-moves` | One text object, one Tj per line, Td moves between lines | 1 moved, 1 in place | 2 in place | 2 in place | yes | yes | yes |
| `tm-per-run` | A text matrix (Tm) for each word | 1 in place | 1 in place | 1 in place | yes | yes | yes |
| `kerned-array` | TJ arrays with a kerning number every few letters, the value split across strings | 2 moved | 2 in place | 2 in place | yes | yes | yes |
| `word-per-show` | One Tj for each word, no space characters, words placed by Td | 1 in place | 1 in place | 1 in place | yes | yes | yes |
| `split-two-shows` | A value split over two Tj in one text object | 1 in place | 1 in place | 1 in place | yes | yes | yes |
| `split-two-objects` | A value split over two text objects on one line | 1 in place | 1 in place | 1 in place | yes | yes | yes |
| `identity-h` | A composite font (Type0, Identity-H), two-byte glyph codes | 2 moved | 2 in place | 2 in place | yes | yes | yes |
| `spacing-scaling` | Character spacing 1.2, word spacing 4, horizontal scaling 80 | 2 moved | 2 in place | 2 in place | yes | yes | yes |
| `rise` | The value raised by a text rise (Ts 3), the text around it on the baseline | 1 in place | 1 in place | 1 in place | yes | yes | yes |
| `matrix-scale-rotate` | A text matrix that scales (Tf 1 with Tm 11 0 0 11), one turned 90 degrees, one turned 30 degrees | 1 in place, 1 missing, 1 moved | 2 in place, 1 moved | 2 in place, 1 moved | missing 0, moved 0, 124 px | yes | yes |
| `invisible-over-image` | Invisible text (Tr 3) over a scanned image, pixels under the value blanked; image pixels under each line box blanked, no patch | 2 in place | 2 in place | 2 in place | yes | yes | yes |
| `invisible-over-image-end-patch` | Invisible text (Tr 3) over a scanned image, pixels under the value blanked; then the design's white patch at the end of the content | 2 in place | 2 in place | 2 in place | yes | yes | not visible |
| `form-once` | Text inside a form XObject drawn once | 1 in place | 1 in place | 1 in place | yes | yes | yes |
| `form-twice` | Text inside a form XObject drawn twice, both places marked | 2 in place | 2 in place | 2 in place | yes | yes | yes |
| `form-twice-one-marked` | Text inside a form XObject drawn twice, only the first place marked | 1 in place | 1 in place | 1 in place | yes | no (unmarked copy) | yes |
| `clip-text` | Text drawn as a clip (Tr 7), then a filled box seen only through the letters | 1 missing | 1 missing | 1 missing | missing 0, moved 0, 2202 px | yes | not written |
| `overlap-first-letter` | A Redact annotation with no stand-in, listed first, over the value's first letter | 1 in place | 1 in place | 1 in place | yes | yes | yes |
| `form-invisible-inherits-blue` | Invisible text (Tr 3) in a form drawn with a blue fill set outside it, then visible text and a box | 1 in place | 1 in place | 1 in place | yes | yes | yes |
| `font-name-after-skip` | Three values with fonts A, B, A for their stand-ins; B's value is clipping text | 2 in place, 1 missing | 2 in place, 1 missing | 2 in place, 1 missing | yes | yes | not written; yes |
| `clipped-copy-first` | The same line drawn twice at one place, the first copy clipped away, the second shown | 1 moved | 1 in place | 1 in place | yes | yes | yes |
| `value-own-font` | The value in a font (F2, Times) that no other text uses | 1 in place | 1 in place | 1 in place | yes | yes | yes |
| `invisible-bare-sc` | Invisible text (Tr 3) whose fill was set with a bare sc, then a box filled with it | 1 in place | 1 in place | 1 in place | yes | yes | yes |
| `missing-font-names` | Text before the values names a missing font Rpl70000; two stand-ins in two fonts; text after names both of their names | 2 moved | 2 in place | 2 in place | yes | yes | yes |
| `own-font-gs-in-text` | The value in a font (F2) no other text uses, with a gs inside its text object | 1 in place | 1 in place | 1 in place | yes | yes | yes |
| `invisible-device-gray` | Invisible text (Tr 3) after 0.3 g, then a box filled with it | 1 in place | 1 in place | 1 in place | yes | yes | yes |
| `invisible-named-space` | Invisible text (Tr 3) after /CS0 cs (CalRGB, initial colour black, an earlier fill red), then a box | 1 in place | 1 in place | 1 in place | yes | yes | yes |
| `line-wrap` | A value that ends one line and starts the next | 1 in place | 1 in place | 1 in place | yes | yes | yes (squeezed to 0.98) |
| 7 leak entries from `marked-text.pdf` and `layer-rules.pdf` | Marked content, a clip, layers, a form | 7 in place (1 joined in `text-in-a-form-xobject`) | 7 in place | 7 in place | yes | yes | yes, squeezed to 0.78 |
| `flattened-annotation-text` | Text from a flattened annotation | 1 in place | 1 in place | 1 in place | yes | yes | yes |
| `flattened-form-value` | Text from a flattened form field | 1 joined | 1 in place | 1 in place | yes | yes | yes |
| `form-inherits-text-state-when-written` | A form drawn with Tc set outside it | 1 joined | 1 in place | 1 in place | yes | yes | yes, squeezed to 0.54 |
| `mark-wrapping-onto-a-tight-line` | A name over two closely set lines | 1 in place | 1 in place | 1 in place | yes | yes | yes |
| `letters-declared-wider` | Letters whose boxes are wider than drawn | 1 in place | 1 in place | 1 in place | yes | yes | yes, squeezed to 0.64 |
| `section-box-closed-by-a-line` and `…-and-a-close` | Text inside a drawn box | 2 in place | 2 in place | 2 in place | yes | yes | yes |

The full table, one row for each leak entry, is `spikes/pseudonym-inline/out/table.md`; each
reader's text around every stand-in not in place is in `out/readers.md`. Every row was run on
the final patch.

Where the verdict is not plain:

*   **`matrix-scale-rotate`:** right at 90° and with a scaling Tm. The 124 changed pixels are
    on the 30° line, where MuPDF's deletion also removes letters beside the value, with or
    without the patch.
*   **`invisible-over-image-end-patch`:** the design's white patch at the end covers the
    stand-in (question 3).
*   **`form-twice-one-marked`:** the unmarked copy keeps its value, as it does in Redact.
*   **`clip-text` and `font-name-after-skip`:** "not written" is by design. The value is
    clipping text (render mode 7), and drawing a stand-in there would change what the clip
    shows. The writer's check then refuses the file. The 2202 changed pixels of `clip-text`
    are the same with the stock build: MuPDF drops the box drawn through the removed letters.
*   **`form-invisible-inherits-blue`, `invisible-bare-sc`, `invisible-named-space`:** the
    stand-in takes the fill colour in force (blue, 50% grey, black), because the patch cannot
    send it back exactly after a black stand-in. Nothing after it changes colour.
*   **`own-font-gs-in-text`:** the stand-in is right, but F2, a font only the value used, stays
    in the file. The stock build keeps it too; it is today's Redact behaviour, not the patch's
    (section "The review of the patch", round 6).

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
own state: `0 Tc` and `0 Tw` if it had spacing, a `Tz` for the squeeze or to undo the value's
horizontal scaling, `0 Tr` if the text was not drawn. Then the stand-in (`(PERSON_1)Tj`), then
the font in force before it. Then the filter sends the text's own font and state again, and moves to the next kept character with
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
`(The adviser )Tj/Rpl1 11 Tf 0 Tc 0 Tw 100 Tz (PERSON_1)Tj/F1 11 Tf 1.2 Tc 4 Tw 80 Tz 183.5856 0 TD ( will call.)Tj`.
The `/F1 11 Tf` straight after the stand-in is the font that was in force before it, sent again
so that a form drawn next finds it.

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

The stand-in is drawn (`0 Tr`) in the fill in force, which on a page with no fill set is black.
Where the text's fill was set in a device space (`g`, `rg`, `k`), the patch sends `0 g` before the
stand-in and the text's own colour after it (`invisible-device-gray`:
`.3 g … /Rpl1 11 Tf 0 Tr 0 g (PERSON_1)Tj/F1 11 Tf .3 g 3 Tr`). In any other space it leaves the
colour alone, because it cannot send it back exactly inside a text object.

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
    without reading it in TypeScript, in any colour space. Text that is not drawn gives black
    where its fill is a device colour, and otherwise the colour in force, which the check must
    find visible.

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
408 added lines, none removed, in three files. The first version had 178; the review added the
rest (section "The review of the patch").

*   `include/mupdf/pdf/interpret.h` gains two callbacks in the sanitize filter's options (9 lines).
*   `source/pdf/pdf-clean.c` finds, among every Redact annotation that covers a removed
    character, one whose keys match it, hands back its text, and records it as written only when
    the filter says so (104 lines).
*   `source/pdf/pdf-op-filter.c` decides whether it can write, brings the text state to the
    removed character without the removed text's font, writes the stand-in, restores the font
    and colour, and keeps the stand-in's font name apart from the content's (295 lines).

Risks:

*   **It runs inside the code Redact uses.** With no annotation holding the keys it sends
    nothing different; all 175 leak entries gave the same result with and without it. That has
    to stay a standing test, such as the design's `redact-unchanged.spec.ts`.
*   **It leans on the filter's private state:** which text state, colour, font and matrix the
    filter thinks it has sent. Most review findings were of this kind (a colour sent back in the
    wrong space, a font name that pointed at nothing, a font kept that only the value used). A
    real build needs a fixture for each of those cases; the spike's 26 hold most of them.
*   **It sits on top of patch 0002,** which changed the same function
    (`filter_string_in_segments`) and gives it the matrix before the removed character. If
    MuPDF takes 0002 in another form, 0006 must be rebased with it.
*   **Where it writes nothing,** the writer must refuse the file: see question 5.
*   **MuPDF upstream would not take it as it is:** the keys are our own names. `/OverlayText`
    is the standard key of a Redact annotation for text drawn after redaction, but MuPDF does
    not use it, and a file may already hold it (fact 6 of S0b: applying redactions applies the
    file's own Redact annotations too). So private names are safer for us (inferred).

Keeping it in step: as with the other patches. `vendor/mupdf/build.sh` applies it in order
after 0005, `SHA256SUMS` is regenerated, and a repro script in `vendor/mupdf/upstream/` prints
PASS or FAIL for its stream forms, as 0003 to 0005 have.

### 5. What happens when a value cannot be replaced in the stream?

The patch writes the stand-in only when the redaction itself removes the character at
`/ReplaceAt`, and only where it can write it correctly. It writes nothing, sends nothing for that
character, and leaves the annotation unwritten, for:

*   text MuPDF's redaction does not enter (patterns, Type3 glyph procedures, soft masks);
*   text in a Type3 font, vertical text, or text with horizontal scaling of 0 or less;
*   clipping text (render modes 4 to 7) and modes PDF does not define;
*   a character outside the clip that the filter knows of (it knows the bounding box of
    path clips in the same content only);
*   a font that cannot be loaded, or no free font name;
*   a `/ReplaceAt` that matches no removed character.

Of the inputs above, `clip-text` and the clipping value of `font-name-after-skip` hit this, and
nothing was written for them. **A form drawn twice is not such a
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

About 8 to 11 working days, on top of slice S3 as planned:

| Piece | Days |
| --- | --- |
| Patch 0006 made production-ready: the review's accepted items decided, a unit fixture for each case it handles, a repro script; `SHA256SUMS`, README | 2 to 3 |
| Writer: the keys in step 5, the widest part, step 8 without stand-ins, the image case (option 1 or 2 of question 3) | 2 to 3 |
| Check and proof: leak fixtures for the write-path change judged by the outside checker; a reading-order check with PDFium or pypdf in the oracle; `redact-unchanged` on the new build | 3 to 4 |
| Restore's two-byte extension, if S6 uses the method | 1 |

The estimate rests on this spike: the patch took about a day to write and another day of 13
review rounds, the writer's side about a day, and both were tested only on synthetic fixtures. A rebuild of
MuPDF takes about half an hour from clean and a few minutes after a change, in Docker on this
machine. It does not include S3's own work, which the design already plans.

## The review of the patch

The owner asked for the trial patch and the writer's side (`src/inline.ts`) to be reviewed
before deciding. Each round had a fresh reviewer agent, which knew nothing of the spike, read
the patch against MuPDF's source and the PDF rules for text state, with the same questions:
- can the patch change a page with no keys;
- can it leave the text state, colour, font or matrix wrong;
- can it write twice or not at all;
- can it read or write outside a buffer;
- what happens on an error part-way;
- how does it sit on patch 0002.

Round 1 also ran the `code-review` skill at high effort, and I read each round's fixes myself.
Each finding was judged against `REVIEW.md`'s "follow the data" and "follow the failures".

**13 rounds.** Rounds 1 to 11 each found something that was fixed. Rounds 12 and 13 found
nothing important: round 12 one nit (fixed), round 13 two minor points, both left as they are,
below. After every round with a fix, the trial build was rebuilt and every input of the results
table was run again. The table above is from the final patch.

| Round | Finding | What was done |
| --- | --- | --- |
| 1 | **Clipping text (Tr 4 to 7):** the stand-in made MuPDF's rule for an emptied clip (clip to nothing) stop firing, so content drawn through the removed letters showed in full | Fixed: no stand-in for clipping text; fixture `clip-text` |
| 1 | **Overlapping annotations:** only the first covering annotation was asked, so a removal listed first hid the stand-in | Fixed: every covering annotation is asked; fixture `overlap-first-letter` |
| 1 | **Writer:** parts of a value were found by box overlap, so on tight lines the keys could go on the wrong line | Fixed in `inline.ts`: parts follow the page text's line ends |
| 1 | **An error part-way** (a bad `/ReplaceFont`) was swallowed by MuPDF's interpreter mid-string, so the rest of the string was lost and an `/ActualText` kept the redacted letters | Fixed: everything that can fail is done before anything is sent |
| 1 | The "written" mark was set on the annotation before writing, and stayed after an error | Fixed: kept in the filter's state, set after the write |
| 1 | Word spacing not reset; text in a NUL-containing string cut short; a non-simple font accepted; a missing `/ReplaceAt` read as (0, 0); the font-name search tried two names | Fixed |
| 1 | Vertical text gets a horizontal stand-in | Fixed: not written |
| 1 | Invisible stand-in for opacity-0 text | Left: the writer's visibility check must refuse it |
| 2 | **A font name that pointed at nothing** after a skipped stand-in (fonts A, B, A) | Fixed; fixture `font-name-after-skip` |
| 2 | **Invisible text in a form:** sending black lost the caller's colour for what followed | Fixed: see round 10 |
| 2 | Type3 fonts: the size and direction leave out the FontMatrix | Fixed: not written |
| 2 | Missing `fz_var`; part of the work outside the error handler; a NaN `/ReplaceAt` matched everything | Fixed |
| 2 | A copy on a hidden layer, under an image, or with `black_boxes` takes the stand-in | Left: preparation drops hidden layers; the check judges visibility |
| 2 | The stand-in is not added to an `/ActualText` span | Left: preparation removes ActualText |
| 3 | **A copy clipped away took the stand-in,** and the shown copy had none | Fixed: not written outside the clip; fixture `clipped-copy-first` |
| 3 | A pending stand-in could survive a swallowed error | Fixed: cleared for each string |
| 3 | Two keyed annotations at one character write once | Left: the writer gives each value one keyed annotation |
| 4 | **A leak: a font used only by the value was kept,** because the flush before the stand-in sent the removed text's own Tf | Fixed: the flush leaves the removed text's font out; fixture `value-own-font` |
| 4 | Text in a TJ moved when the stand-in's font failed to load | Fixed |
| 4 | A colour command with no name (`/ cs`) after a bare `sc` | Fixed; fixture `invisible-bare-sc` |
| 5 | A form drawn next could pick up the stand-in's font | Fixed: the font in force before is sent again |
| 5 | When it decided not to write, the patch had already sent state (an empty `BT … ET`) | Fixed: it decides before sending anything |
| 6 | A name clash with a font the content names but lacks | Fixed; fixture `missing-font-names` |
| 6 | **Not the patch:** with a `gs` inside a text object, today's Redact keeps a font only removed text used | Left for the owner; fixture `own-font-gs-in-text` confirms it on the stock build |
| 7 | A very high `RplN` in the content stopped the page's redaction; the rename covered only the last name | Fixed |
| 7 | A form with no resources of its own naming that missing font | Left: it needs two faults in one file |
| 8 | **After a bare `sc` in a form,** later fills used the wrong colour space | Fixed: see round 10 |
| 8 | The rename could fire with no keys, on a name with `#2F` | Fixed: only RplN names, only after a stand-in |
| 8 | The flush cleared the "text removed" flag a clip rule needs | Fixed |
| 9 | Six-digit `RplN` names | Fixed: at most five digits |
| 9 | A clip set outside a form; a clip that is not a rectangle | Left: the check judges visibility |
| 10 | **After `/CS0 cs`, a later fill got stale components** instead of the space's initial colour | Fixed: black only where the fill is a device colour; fixtures `invisible-device-gray`, `invisible-named-space`, `form-invisible-inherits-blue` |
| 11 | Zero or negative horizontal scaling put the stand-in on the wrong side | Fixed: not written |
| 12 | Render modes 8 to 11 (undefined) | Fixed: only 0 to 3 |
| 12 | A marked-content span whose text is all removed is now sent, so its structure `/Alt` is edited | Left: it removes more, not less; preparation strips these properties; a question for the owner |
| 13 | Stroked stand-ins use the line width last sent | Left: kept stroked text has the same behaviour today |
| 13 | The "written" mark is set even if the output had no Tf or Tj operator | Left: the redaction's output always has both |

Every "Left" item is either handled outside the patch (preparation, or the writer's check, which
must refuse a file where a stand-in is missing or not visible) or has no effect on the output.
None lets a value's text out.

## The tests with the patched build

**The spike's own proof, on the final patch.** Every input of the results table was run again:
- the three readers;
- `missingGlyphs`, `movedGlyphs` and the pixel comparison;
- the outside checker's `absent` check;
- the count of each stand-in.

The table is that run. **Redact unchanged:** today's Redact writer and its check
(`engine/pdf/write`, unchanged) were run on every one of the 175 leak entries, with the repo's
build (`stock/dist`, from git) and with the patched build. A text mark is the drag over its
select box, a box mark is a box edit, and an entry with no mark is written with no edit. The two
results are byte-identical:
- for the 143 entries it writes, the page content streams and the file's bytes before the
  trailer match;
- 8 entries are refused by the check, with the same code;
- 24 are refused when added.

**The repo's suite, with the app on the patched MuPDF.** For this one purpose the patch was put
into `vendor/` as a trial: `vendor/mupdf/patches/0006-…`, a row in `vendor/mupdf/README.md`
marked as a trial, the rebuilt `package/dist` and `SHA256SUMS`. That change is in the spike's
working tree and is not committed: the repo's commit gate (`fallow audit`) blocks every commit
on this branch while the spike's own files are on it (the last row of the table below). This is
how it was built and linked:

1. The five files of `vendor/mupdf/package/dist` were unlinked first (one link each), so that
   `vendor/mupdf/build.sh`'s copy made new files.
2. The clean build came out byte-identical to the spike's trial build.
3. `SHA256SUMS` was regenerated.
4. The five files of this worktree's `node_modules/mupdf/dist` (one link each, not shared with
   the main checkout) were unlinked and copied fresh from `vendor/`. `pnpm install` was not run.
5. The main checkout's `node_modules/mupdf/dist/mupdf-wasm.wasm` checksum is the same before
   and after: `89468496…f9a44b`.
6. The app bundle the browser tests ran (`dist-coverage/assets/mupdf-wasm-*.wasm`) is
   byte-identical to the patched build.

| Step of `pnpm test` | Result |
| --- | --- |
| `pnpm packs` | passed |
| `pnpm typecheck` | passed |
| `fallow architecture --boundaries` | **failed**: 9 files of `spikes/pseudonym-inline/` match no boundary zone. `pnpm test` stops here, so the steps below were run one by one, in its order |
| `vitest run` | passed, 132 of 132 |
| `pnpm test:tools` | passed: 214 oracle tests and 8 dataset tests |
| `pnpm test:coverage` (Playwright, the whole browser suite, including every leak entry judged by the outside checker) | **passed, 406 of 406** |
| `pnpm exec fallow audit` | **failed**, on spike code only. The findings: 8 unused files and 9 files with no boundary zone, all in `spikes/`; 4 clone groups, each with a spike file in it (the engine's `redact.ts` and the reading fixtures' `build.ts` appear as the other half); and complexity in spike files and in `tools/reading-fixtures/build.ts`, which came with the reading test before this spike |

The two failures are about where the spike's files sit, not about MuPDF. They fail the same way
with the stock build, because they read only the repo's TypeScript (inferred: neither step loads
MuPDF). No test that runs MuPDF failed.

## How to run it

**The spike's folder is no longer on this branch.** It was removed when patch 0006 was added to
`vendor/mupdf/`, because its scripts are not part of the engine; later slices write the
engine's own tests. It is on the branch `claude/pseudonym-inline-spike-64b60f` (commit 8588990,
before the review). The paths below are those of the folder as it was; the final state of its code, fixtures, outputs and test logs is kept outside
the repository. The patch itself is `vendor/mupdf/patches/0006-…`.


From the repo root. `spikes/pseudonym-inline/README.md` lists every file.

```
mkdir -p spikes/pseudonym-inline/stock/dist
for f in mupdf.js mupdf.d.ts mupdf-wasm.js mupdf-wasm.d.ts mupdf-wasm.wasm; do git show 8588990:vendor/mupdf/package/dist/$f > spikes/pseudonym-inline/stock/dist/$f; done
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
committed; `stock/dist` holds the repo's build with five patches, taken from git, for the
comparisons. These scripts write nothing into `vendor/` or `node_modules/`. The trial change
that puts the patch into `vendor/` is described in "The tests with the patched build". The best
output for the reading page is `spikes/pseudonym-inline/out/reading-inline.pdf`.

## What was not tested

*   **The AI tools.** The new outputs were not uploaded to Claude or ChatGPT. The reading test's
    upload table is the place for that.
*   **An image drawn after the text,** opacity 0 text, vertical writing, Type3 fonts, text in a
    pattern, stroked text (render modes 1 and 2), and a font that fails to load. For the cases
    where the patch writes nothing, only clipping text was run; the others rest on the review.
*   **Real files.** Every input is synthetic: the spike's own 26 fixtures and the repo's.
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
*   **A Redact finding, not the patch's:** with a `gs` inside a text object, today's Redact
    keeps a font that only the removed value used (`own-font-gs-in-text`, stock and trial
    alike). With an embedded subset font, that font holds the value's letters. Should this get
    its own fix?
*   The patch's flush now sends a marked-content span whose text is all removed, so the span's
    structure `/Alt` is edited as for removed text; stock left it untouched. Preparation strips
    those properties first, so the app never sees this. Keep it?
*   pdfminer splits lines at the gap after a narrow stand-in. Does any AI tool the owner cares
    about read by position the same way? If so, the space rule could be revisited; the design
    says a stand-in is never stretched.
