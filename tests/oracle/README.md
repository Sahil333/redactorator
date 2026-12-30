# The outside checker

Judges every file the app exports, PDFs, image files (PNG, JPEG and WebP) and plain texts, with tools that
share no code with the app or MuPDF: pdfminer.six for text and geometry, Pillow for image pixels, PDFium
(pypdfium2) to draw pages and read their text, pypdf to read text in the order of the
content stream, and our own raw scan (`oracle/raw.py`). The raw scan
finds streams, their filters and strings with its own code, and decodes them with
pdfminer's stream decoders: every stream through its chain of lossless filters,
with each filter's output, its undecoded bytes and the bytes after its zlib data's
end; every string as UTF-16 with or without a byte-order mark, UTF-8,
PDFDocEncoding and Latin-1; and every name with its `#xx` escapes undone.

```
uv run --project tests/oracle python -m oracle spec.json
```

Exit 0 when every check passes; otherwise exit 1 and print one reason per line.
Browser tests call it through `tests/e2e/oracle.ts`.

## Spec

```json
{ "input": "fixtures/one-word.pdf", "output": "/tmp/out.pdf", "checks": [ { "check": "metadata" } ] }
```

Each check has a sort (`CHECKS` in `oracle/__main__.py`). A **leak** check proves
something is gone, so it fails on the uncleaned file; a **keep** check proves
something stayed, so it passes there.

| Check | Sort | Fields | Passes when |
| --- | --- | --- | --- |
| `absent` | leak | `values` | No value is in the output's text layer, or anywhere the raw scan reads: a stream at any stage of its decoding, a string, a name or metadata. Whitespace is ignored, and strings in one stream are also joined, so text split across a `TJ` array is found |
| `metadata` | leak | — | No Info dictionary, no XMP, exactly one revision, and no encryption (which would hide streams from `absent`) |
| `covered` | leak | `word` | A filled shape in the output covers the word's box as pdfminer reads it in the input |
| `pixels` | leak | `region`, `mask`?, `at`? | Image pixels wholly inside the region are one colour; pixels wholly outside are unchanged. With `mask`, the image's soft mask is judged. With `at`, the image drawn over that box is judged; without it, the file must draw one image |
| `structure` | leak | — | Every key reachable from the trailer is one its type keeps: the type read from the vendored Arlington PDF Model (`vendor/arlington`), with a walker of its own (`oracle/structure.py`), and the keeps written there from the design's rules; it shares no code with the app's allowlist. A soft mask keeps only a name as its colour space, and parameters need a filter at their place |
| `image-metadata` | leak | — | No JPEG holds an APPn segment other than Adobe's APP14, a comment segment, or bytes after its end-of-image marker, and no JPEG 2000 image holds a box other than those that draw it or a comment in its codestream; a JPEG under lossless filters such as a Flate layer is judged with that layer undone. It reads the images' own bytes with its own parser |
| `drawings` | leak | `boxes` | No drawing part lies wholly under a box, and a part a box covers in part is a single rectangle or straight line, as pdfminer reads them: a rectangle is `re`, or four lines back to the start with or without a close, its sides along the axes in turn. A part is one subpath, as pdfminer splits a path at each move; its bounds are every point of its path, control points included, grown by half its line width when stroked. A filled rectangle the size of a box (within 0.5 pt) is the box itself |
| `glyphs-absent` | leak | `regions` | No glyph's box has its centre inside a region, so text whose letters have no Unicode map is judged by where it is drawn |
| `stand-in` | leak | `region`, `standIn` | pdfminer and PDFium each read exactly the stand-in, white space aside, from the characters whose boxes are centred in the region: it is there whole, and nothing else is centred there |
| `order` | leak | `page`, `standIn`, `places` | PDFium and pypdf, which both read a page in the order of its content stream, each read the stand-in on the page once for each place, in the places' order, each directly between its `before` and its `after` (below) |
| `reads-as` | leak | `region`, `text` | pdfminer and PDFium each read the text from the characters centred in the region, compared without white space and after NFKC: a restored value is where its stand-in was |
| `field` | leak | `name`, `value` | pypdf reads the form field of that full name as the value, and pdfminer reads the text each of its widgets' normal appearance draws as the value, without white space and after NFKC: a restored field holds and shows its value |
| `link` | leak | `page`, `address` | pypdf finds a link annotation on the page whose URI action goes to exactly that address |
| `present` | keep | `text` | The text is in the output's text layer (for example a `[PERSON]` label) |
| `kept` | keep | `values` | Each value is still somewhere the raw scan reads: a value kept by decision ("What preparation promises" in the design) is recorded where it stays |
| `positions` | keep | `words`, `exceptions`? | Every glyph of the input outside the given words, and not centred in an exception, is in the output at the same place (0.5 pt) |
| `unchanged` | keep | `at` | Every pixel of the image drawn over `at` is as it was (within 8 levels) |
| `rendered` | keep | `exceptions`? | Every page, drawn by PDFium as for printing with annotations and form fields at 72 dpi, looks as it did (within 8 levels a channel), outside the exceptions |
| `ink` | leak | `must`, `may`, `tolerance`? | A PDF's pictures, judged by their own pixels and stored samples: for each value, at most `tolerance` (0.05 unless the entry says less) of its ink in its `must` regions is left, in the pictures and in any stream of the file; every picture is unchanged within 8 levels a channel outside every region; nothing is asked of a `may` region (below) |
| `image-ink` | leak | `must`, `may`, `outside`, `tolerance`? | `ink` for an image file's pixels, whose regions name no picture, with `outside` levels a channel in place of 8: 0 for PNG and WebP, and 21 for JPEG, the most the app's JPEG writer (MuPDF at quality 95), read back by the checker, moved a pixel outside every region of `picture-meta.jpg` and `picture-sideways.jpg` in slice S8 (`JPEG_OUTSIDE`); for a Display P3 file, what Chrome's conversion into sRGB differs from Little CMS's adds: 1 for PNG and WebP, 25 for JPEG (`P3_OUTSIDE`) |
| `image-data` | leak | — | The image file holds only the pieces its format needs and its encoder's own, and nothing after its end marker (below) |
| `text-exact` | leak | `ranges` | The output is the source with each of `ranges`, `{ "at": [from, to], "put": text }`, replaced, byte for byte. `at` is in UTF-8 bytes of the source, and the ranges are in order and apart. So nothing hidden stayed, and nothing else changed: a line end, a space, an accent written as two characters |
| `text-absent` | leak | `values` | No value is in the text, once both are folded: compatibility forms as plain letters (NFKD), no case, no accents, no invisible characters, no white space and no `>` marks |

A check judges PDFs, image files or plain texts (`judges` in `CHECKS`); given another kind as input or
output, it fails with a reason. A plain text is UTF-8 with no NUL, and none of the others. `oracle/images.py` reads an image file: its pixels through Pillow,
turned upright by its orientation tag where Chrome turns it, in a JPEG and a PNG but not a WebP
(`TURNED_BY_TAG`, found in slice S8), so its regions are where the app reads the value; converted
into sRGB by the file's ICC profile, as Chrome decodes it for the app, with Little CMS (`in_srgb`;
a file with no profile, or one that is not RGB's, is sRGB already); and taken without
transparency. With code of its own it reads its pieces (PNG chunks, JPEG segments, WebP chunks)
and the bytes after its end marker.

`boxes`, `regions` and `exceptions` are lists of `{ "page": n, "box": [x0, y0, x1, y1] }`:
a 1-based page and points from the drawn page's bottom-left corner; the `region` of
`stand-in` and `reads-as` is one such object. PDFium's character boxes are laid out with the
matrix pdfminer lays the page out with, its rotation and media box, so both readers judge
one region.

The leak checks of Phase 5 (`docs/designs/pseudonyms-and-restore.md`) each fail on the
file before it is written: `stand-in` and `order` on a file that still holds the value, and
`reads-as`, `field` and `link` on a file before it is restored. The checker's own tests also
fail `field` on a field whose value is restored while its appearance still draws the stand-in,
and the other way round. The `pixels` check judges an image
under a value as it judges one under a box: its region is the value's line box.

### How `order` judges a place

`order` is the main guard for goal G12, a stand-in read in its sentence: the app's own check
does not judge the reading order. Each reader's text of the page is judged on its own, and a
stand-in either reader misplaces fails the check, so the two readers disagreeing is a failure.

- `places` lists every place of the stand-in on the page, in the order of the content stream.
  Each is `{ "before": text, "after": text }`: the text the page reads just before and just
  after it, other stand-ins included.
- Text is compared without white space and after NFKC. Nothing but white space may come
  between `before`, the stand-in and `after`.
- A `before` or `after` that is empty, or only white space, is the page's start or end: no
  text may be read before or after the stand-in. A stand-in whose value began the page, written
  at the end of the stream, fails.
- A stand-in is read where its characters follow each other with nothing between: a reader
  that breaks it with a space or a line break does not read it. A code that ends another code,
  `ACCOUNT_1` in `USACCOUNT_1`, and a number that starts another, `PERSON_1` in `PERSON_10`,
  are not read as it.
- Each reader must read the stand-in exactly as many times as `places` lists. A stand-in that
  occurs twice on a page gets one check with both places; a copy written at the end of the
  stream as well as in place fails.
- Where `before` ends or `after` starts with white space, a reader that puts a letter or digit
  directly against the stand-in has joined it to a word the page sets apart, and fails. Where
  the page itself sets no space, as with a bracket kept beside the stand-in, nothing is asked.

A pixel's place on the page follows the matrix the image is drawn with, so a
turned or resized image is judged where its pixels actually land. Images are read
in DeviceGray, DeviceRGB, DeviceCMYK, ICCBased, Indexed and Separation (with a
type 2 tint transform) colour spaces at 8 bits, as one-bit grey or stencil masks,
or as JPEGs, inline or not, and compared as RGB.

`region` and `at` are PDF user space as pdfminer lays out the page: points, origin
bottom-left. Input and output are always read the same way, so no check depends
on the app's own box convention.

## Pictures judged by their own pixels

Phase 7 (`docs/designs/ocr-and-images.md`, "The outside checker") judges a scan or a photo by the
pixels of the picture itself, not by the page as drawn.

**A region** is `{ "picture": { "page": n, "index": i }, "box": [x0, y0, x1, y1] }`: a 1-based
page, the picture's place among the pictures that page draws (in the order it draws them, form
XObjects included), and a box in the picture's own pixels after it is turned upright, origin
top-left. Upright means turned to the quarter turn at which the page draws it and un-mirrored
(T10), the space OCR reads it in. An image file's regions leave `picture` out. A pixel is in a
region when it overlaps the box by more than an edge.

pdfminer finds each picture and the matrix that places it (`page_images`, under `placed_images`);
PDFium decodes its pixels, so one-bit, JBIG2 and JPEG 2000 pictures are read too. The two are
paired by the order the page draws its pictures in, and must read each at the same size in pixels.

- **`must`** lists, for each value, one upright box around each of its letters as
  `make_fixtures.py` drew them, small enough to hold no other letter's ink.
- **`may`** is the padded region of each of the value's words, cut into slices, as the writer
  blanks it (T26). The rule is written twice on purpose, once in the app (slice S2) and once in
  `make_fixtures.py` (`slices`), so that neither is checked against itself:
  > From the word's quad (four corners from its start, clockwise), its length *L* along the line
  > and its height *H* across it: grow the box by 0.25 *H* at each end along the line and 0.10 *H*
  > on each side across it; cut the grown box into the fewest slices of equal length no longer
  > than 0.5 *H*, that is ceil((*L* + 0.5 *H*) / 0.5 *H*) slices; each slice's upright box is a
  > region, rounded outwards to a hundredth of a pixel.
- **The noise level** is 8 levels a channel for a PDF's pictures and `outside` for an image file: a
  change no larger is no change.
- **The paper's colour** around a value is, in each channel, the most common level among the
  pixels of its ring (`ring_of`): the `may` slices that meet its `must` boxes and no other value's,
  outside every value's boxes. Where the ring is empty, it is read over the whole picture. So a page's
  lighting, or a shaded row the value sits in, is the paper there. Colour is taken without
  transparency.
- **Ink** is every pixel in a `must` region whose largest channel differs from the paper's by more
  than the noise level: the light anti-aliased edge of a letter as well as its body.
- **Ink is removed** where the output moved it by more than the noise level and by at least half of
  its own contrast with the paper, the largest of its channels' differences. Anything less is ink
  left: a white blank, and a black box or a stand-in drawn into an image file's pixels, remove it;
  a veil, such as 12% of white, a letter whose dark body is whitened and whose edge is not, or
  letters recoloured a little, leave it. Ink that what covers it leaves where it was (black ink
  under a black box, white letters under a white blank) can't be told from ink left, and counts as
  left: the check fails closed there, and the fixtures' ink is drawn so that it never happens.
- **`ink` also reads the stored samples.** A picture's samples are read as its stream stores them,
  before its colour space and `/Decode` are applied: an Indexed picture's samples are its palette's
  indexes. Its leading lossless filters are undone with the raw scan's decoders, a JPEG or JPEG
  2000 picture is decoded by Pillow, and its channels are found from its length. Ink is also left
  where the drawn picture holds the value in its samples (below). So a picture that keeps its samples and only changes its `/Decode` or its
  palette still holds the value. A picture whose filters the checker can't decode (JBIG2, CCITT)
  keeps them when its encoded bytes are the same; a picture stored at another size or with other
  channels has had its samples written anew.
- **What holds a value.** A stream, the drawn picture's own included, holds a value when it is
  stored at the input picture's size and with its channels; keeps more of the value's ink inside
  the value's `must` boxes than it changes pixels there by half the ink's median contrast, measured
  in the samples (a step of one index in a palette's indexes), so that a JPEG's ringing is no
  change; in a lossy copy, ink moved by less than that counts as kept, as JPEG's chroma
  subsampling blurs a letter's edges and colours. A copy keeps the value: whole, re-encoded even at a low quality, cropped to
  the letters, repainted around them outside their boxes, or under another palette or `/Decode`. Another page of a
  scan, whose ink falls on some of the same places, changes more than it keeps. A lossless copy
  whose levels were all shifted is another picture, and a picture written anew under another
  `/Decode`, whose samples mean other colours, is compared by its samples all the same.
- **No stream may still hold the picture.** `ink` reads every stream in the output's bytes with a
  width and a height, in any revision, drawn or not, reachable or not (the raw scan's walk), and
  fails when one keeps more than `tolerance` of a value's ink in its samples. An inline image lives
  inside a content stream, so this clause does not reach one.
- **`ink` and `image-ink` pass** when, for each value, the ink left in its `must` regions is at
  most `tolerance` of its ink there; when every picture is there at its size, unchanged within the
  noise level outside every region; and whatever a `may` region holds. A value whose regions hold
  no ink in the input fails, as a fixture fault.

**The fixtures' ink** is mid grey (90) on grey 245, and pure blue (0, 0, 255) on a cream paper.
For the ink and each of its blends with the paper that counts as ink, a black box and a white blank
each move it by more than 25 levels, the largest noise level (`LARGEST_NOISE`, a Display P3
JPEG's `outside`), and by at least half its contrast:
`make_fixtures.py` asserts this for every ink it draws (`assert_ink_colour`). On pure blue an
anti-aliased black stand-in, or a white label on a black box, drawn into an image file's pixels
also removes the ink; a faint edge pixel,
close to the paper, can still be matched by a drawn pixel by chance, which a tolerance of 0 refuses.
So an image file's Pseudonymise checks have a tolerance of `DRAWN_TEXT_TOLERANCE`, 0.01, the share
the owner accepted for such outputs (slice S0); its Redact checks keep 0. A one-bit scan is the
one exception: its ink can only be black, and in a PDF nothing is drawn into a picture's own pixels,
so a black box never meets it there; a white blank still removes it. Before it writes a picture,
`make_fixtures.py` checks on the picture as stored that every pixel of a value's ink lies in its
`must` boxes, that no other letter's does, and that every ink pixel in a `must` box lies in a `may`
slice. Its JPEGs are written at quality 98 with every channel at full resolution, so the ringing
around a letter stays in the letter's box.

**`image-data`'s pieces** were fixed from what the app's encoders write (T39), each run on a
drawn page:

| Format | Encoder | Writes | Allowed |
| --- | --- | --- | --- |
| PNG | MuPDF (`asPNG`) | `IHDR`, `pHYs`, `IDAT`, `IEND` | those, and `PLTE`, the one other chunk a PNG needs to be drawn |
| JPEG | MuPDF (`asJPEG(95)`) | a JFIF `APP0` of 14 bytes with no thumbnail, `DQT`, `SOF2`, `DHT`, `SOS` | one bare JFIF header, first, and the coding segments `jpeg_metadata` keeps; not Adobe's `APP14`, which the writer does not write |
| WebP | Chrome, lossless (`convertToBlob` at quality 1) | `VP8X`, `ICCP`, `VP8L` | `VP8X` and `VP8L`: the app cuts `ICCP`. `VP8X`'s flags are not judged; they carry no data |

Nothing may follow the end marker: PNG's `IEND`, JPEG's end of image, or the end of WebP's `RIFF`.
More than one frame is not a check but a refusal entry, `image-frames`.

## Fixtures

`make_fixtures.py` writes them into `fixtures/` byte by byte; each builder can also
write the "cleaned" file a correct redaction should produce, which the checker's
own tests (`tests/`) use. All values are synthetic. `encrypted.pdf`, `edit-locked.pdf`
and every `locked-` file come out different on every run, because encryption draws a fresh random salt each time;
keep the committed copies unless their builders changed.

```
uv run --project tests/oracle python tests/oracle/make_fixtures.py
uv run --project tests/oracle python -m pytest tests/oracle
```

`make_pack_fixtures.py` writes `fixtures/packs/<pack>.pdf` and
`<pack>.truth.json` for each pack with rules, from the packs' YAML sources
(PyYAML), reusing `make_fixtures.py`'s PDF helpers. Each example and near-miss
is a line of its own block, a grouped number is written in seven ways, and
python-stdnum checks each example and near-miss of a rule that names a
`stdnum` module. `tests/e2e/packs.spec.ts` matches Auto mode's rows against the
truth file. It also writes `speed-100.pdf`, 100 pages of 60 lines, 12 points
apart: every pack's planted lines spread evenly among synthetic statement rows
(a date, a payee and reference, an amount and a balance), and
`speed-100.truth.json` with the planted values. `tests/e2e/auto-speed.spec.ts`
times a run with every pack loaded on it. `pnpm packs` runs it after the pack
compiler. The files are not
committed: `pnpm build`, `pnpm dev` and the tests run `pnpm packs` first. How to write a rule's
examples: [tools/packs/README.md](../../tools/packs/README.md).

Geometry in the app's box convention (MuPDF page space: points, origin top-left,
rotation and crop applied):

| Fixture | Page | Contents |
| --- | --- | --- |
| `one-word.pdf` | 612 × 792 | "Dear Jane Roe, thank you for writing to us." with "Jane Roe" at x 101.3–152.7, y 99.1–115.6. "Jane Roe" is also in Info, XMP and an incremental update |
| `image.pdf` | 612 × 792 | A 64 × 48 RGB image at x 100–356, y 200–392. Its left half, x 100–228, is user space `[100, 400, 228, 592]` |
| `rotated-cropped.pdf` | 720 × 540 shown (`/Rotate 90`, CropBox inset 36 pt) | "Account holder: Amara Okonkwo", running down the page; "Okonkwo" at x 459.8–479.0, y 210.3–268.6 |
| `encrypted.pdf` | — | AES-256 with a user password; must be listed as needing a password |
| `locked-letter.pdf`, `locked-letter-2.pdf` | As the plain file | `one-word.pdf` and `two-pages.pdf`, AES-256, both opened by one password (`LOCKED_PASSWORD`) |
| `locked-accent.pdf` | As the plain file | `letter-a.pdf`, whose password holds an accent written as a letter of its own (NFD) |
| `locked-xfa.pdf` | — | `xfa-form.pdf` with `LOCKED_PASSWORD`; opens, and can't be cleaned |
| `locked-scan.pdf` | As the plain file | `ocr-scan.pdf` with `SCAN_PASSWORD` |
| `revisions.pdf`, `locked-revisions.pdf` | 612 × 792 | "Balance 4400 9611"; an earlier version of the page drew "Balance 4400 9612", whose stream the file still holds. The second is locked with `LOCKED_PASSWORD`, its revision appended after that, as locking a file merges its versions |
| `edit-locked.pdf` | 612 × 792 | `one-word.pdf`'s page and geometry, AES-128 with an empty password to open it and an owner password that locks editing and copying; must be cleaned, with no encryption left |
| `cross-page.pdf` | 612 × 792, three pages | "… signed by Jane" ends page 1 (x 236.1–262.1, y 99.1–115.6) and "Roe, on behalf …" starts page 2 (x 72.0–97.3, y 79.1–95.6). Each page draws its header "Agreement 2026" after the body, then a footer "Page N of 3". Page 2 has two side-by-side columns whose lines are 15 pt apart, so their character boxes overlap; page 3 starts "Closing words of the claim." |
| `table.pdf` | 612 × 792 | A two-column table drawn row by row ("Engagement" / "Design and build", "Duration" / "Three months from the start," and "in four parts", "Monthly fee" / "Fifty thousand rupees each month"), left cells at x 72 and right at x 320, between a line above and a line below that start at x 64 |
| `masked-image.pdf` | 612 × 792 | `image.pdf`'s image and place, with a soft mask (SMask) holding a filled circle that crosses the image's left half |
| `letter-a.pdf` | 612 × 792 | Four lines at x 72, 12 pt, starting "Jane Roe" (x 72–123.4, y 79.1–95.6), "1234 5678" (x 72–128.7, y 99.1–115.6), "Roe" (x 72–94.0, y 119.1–135.6) and "We" |
| `letter-b.pdf` | 612 × 792 | The same values written otherwise: "Statement by JANE  ROE" ("Statement" at x 72–126.7, y 79.1–95.6), "1234-5678" and "1234.5678", "Monroe Street", "Jane" ending one line and "Roe" starting the next, and "91234 5678", which holds no match |
| `tj-strings.pdf` | 612 × 792 | `one-word.pdf`'s three lines and places, with no metadata. The line "Dear Jane Roe, thank you for writing to us." is one `TJ` array: "Dear Jane Roe, thank you for wri", a kerning of 20, then "ting to us.", so "Jane Roe" (x 101.3–152.7, y 99.1–115.6) starts in the middle of a string |
| `logo-a.pdf` | 612 × 792 | "Acme Ltd", a 96 × 64 RGB logo (red rings and a bar on cream) at x 100–388, y 100–292, and "Reference 4471" at x 100, baseline y 342 |
| `logo-b.pdf` | 612 × 792 | The logo's pixels drawn at half size over user space `[100 550 244 646]` and a quarter turned over `[304 550 400 694]` (one shared image); a JPEG re-save of it over `[100 250 388 442]`; a different 96 × 64 image over `[420 300 564 396]`; and the logo again off the page, over `[700 900 844 996]`. The logo's left 90% is `[100 550 229.6 646]` at half size and `[304 550 400 679.6]` turned |
| `unmatchable-images.pdf` | 612 × 792, two pages | Each page draws the same three images: a 102 × 132 one over the whole page, as a scan does; a patterned 24 × 24 one at x 100–196, y 96–192; and a plain grey 64 × 64 one at x 300–428, y 64–192 |
| `signatures.pdf` | 612 × 792, two pages | A signature-like shape drawn as a 96 × 64 stencil mask (ImageMask), and a black 96 × 64 logo whose shape lives in its soft mask. Page 1 draws them over user space `[100 500 292 628]` and `[100 200 292 328]`; page 2 at half size over `[300 600 396 664]` and `[300 300 396 364]` |
| `image-spaces.pdf` | 612 × 792 | Four 32 × 24 images drawn 4 pt a pixel: CMYK over user space `[100 600 228 696]`, Indexed (RGB base) over `[300 600 428 696]`, Separation (CMYK alternate) over `[100 400 228 496]`, a 1 × 1 RGB image whose shape lives in a 32 × 24 soft mask over `[300 400 428 496]`, and an RGB inline image over `[300 200 428 296]`. Each one's left half is its first 64 pt; in the app's box convention, `[100 96 164 192]`, `[300 96 364 192]`, `[100 296 164 392]`, `[300 296 364 392]` and `[300 496 364 592]` |
| `marked-text.pdf` | 612 × 792 | Six 12 pt lines at x 72, each "Label 4400 nnnn here": inside marked content with a property list (`4400 1111`, x 116.0–172.7, y 79.1–95.6), inside BMC (`4400 2222`, x 114.7–171.4, y 99.1–115.6), after a DP and an MP (`4400 3333`, x 102.7–159.4, y 119.1–135.6), inside a clip (`4400 4444`, x 116.0–172.7, y 139.1–155.6), on a layer that is on (`4400 5555`, x 105.3–162.1, y 159.1–175.6), and drawn by a form XObject (`4400 6666`, x 103.3–160.0, y 179.1–195.6) |
| `layer-rules.pdf` | 612 × 792, two pages | Two layers, one on and one off. Page 1: "Statement 4400 7777 here" on a `/P /AnyOff` rule over both, which is met, so it shows (`4400 7777` at x 130.0–186.7, y 79.1–95.6). Page 2: "Page two" (x 72–122.0, y 39.1–55.6) on no layer, then "Hidden 4400 8888 here" (x 72–197.4, y 79.1–95.6) on a `/P /AllOn` rule over both, which is not met, so it is hidden |
| `content-strings.pdf` | 612 × 792 | Two shown lines, a shown abbreviation and a blue square, with values no reader draws hidden in the content stream: `4400 9001` in a BDC's ActualText, `4400 9002` in an Alt, `4400 9003` in an E, `4400 9004` in a DP's properties, `4400 9005` under an extra key of an inline image's dictionary, `4400 9006` in a comment, and `4400 9007` as the operand of an unknown operator inside BX/EX |
| `line-feed-glyph.pdf` | 612 × 792 | Two lines at x 72, 12 pt. Its font names byte 10's glyph `uni000A`, so the first line, "Dear Jane Roe", then a line-feed glyph, then " thank you for writing to us.", draws a line break as a glyph with a box: "Jane Roe" at x 101.3–152.7 and the glyph at x 152.7–156.0, y 79.1–95.6 |
| `annotations.pdf` | 612 × 792 | "Notes page", and annotations holding `4400 91nn`: a shown free-text note "Note 4400 9101" over user space `[72 600 300 630]` (app box x 104.7–161.4, y 169.1–185.6), with contents and author; hidden, not-viewed and off-layer notes; a sticky note with a pop-up; a pending redaction; a link; and a file attachment. PDFium draws the off-layer note, over `[72 450 300 480]`, which a reader that follows optional content does not |
| `form.pdf` | 612 × 792 | "Client name:" and a filled text field "Jane Roe" over `[160 734 360 754]` (app box x 162–213.4, y 39.1–55.6) whose name, tooltip and default hold `4400 9203`, `4400 9201` and `4400 9202`; a hidden field `4400 9204`; and a signed signature whose stamp "Signed 4400 9207" is over `[72 600 300 640]`, with signer and certificate `4400 9206` and `4400 9208` |
| `carriers.pdf` | 612 × 792 | "Carriers page" and an image, with `4400 93nn` in what the allowlist deletes: bookmarks, embedded files, scripts, named destinations, the open action, page labels, structure, Info, XMP, page-piece data, a thumbnail, viewer preferences, document and page actions, page and image XMP; and "Old 4400 9312", removed from the content by an incremental update |
| `hidden-content.pdf` | media box 1000 × 792, crop box 612 × 792 | Text on a layer that is off (`4400 9401`), a form XObject on it (`4400 9402`), text beyond the media box (`4400 9403`) and between the crop box and the media box (`4400 9404`); a 32 × 24 image over `[500 600 628 696]`, past the page's edge, and another, unlike it, over `[100 400 228 496]` clipped to its left half |
| `image-data.pdf` | 612 × 792 | Four 32 × 24 images with metadata in their own data: a JPEG with EXIF, JFXX, IPTC, Adobe and comment segments and bytes after its end (`4400 9501` to `9505`), over `[100 600 228 696]`; a JPEG with EXIF under a Flate layer (`4400 9506`); a JP2 file with XML and UUID boxes and a codestream comment (`4400 9507` to `9509`); and a raw J2K codestream with a comment (`4400 9510`) |
| `structure-keys.pdf` | 612 × 792 | "Structure keys page", drawn through a graphics state whose type-5 halftone has its own `/HalftoneName` (`4400 9603`) beside a colorant's halftone; the catalog has `/constructor /Client4400_9601` and the page `/toString /Client4400_9602`, keys that name JavaScript built-ins |
| `wrong-array.pdf` | 612 × 792 | "Wrong array", on a page whose media box `[0 0 (4400 9604) 792]` holds a string |
| `stray-parent.pdf` | 612 × 792 | "Stray parent", on a page whose `/Parent` is a page-tree node outside the page tree, with `4400 9605`; preparation refuses it |
| `image-filter-names.pdf` | 612 × 792 | Two 32 × 24 JPEGs with EXIF, under the abbreviated filter name `/DCT` with `/ColorTransform 1` (`4400 9511`, over `[100 600 228 696]`) and under `[/Fl /DCT]` with `[null << /ColorTransform 1 >>]` (`4400 9512`, over `[300 600 428 696]`); and a third under `[/FlateDecode /DCTDecode]` whose one `/DecodeParms` dictionary, a PNG predictor, belongs to the Flate layer (`4400 9518`, over `[100 450 228 546]`) |
| `jpeg-extension.pdf` | 612 × 792 | A 32 × 24 JPEG over `[100 600 228 696]` with a JPG0 extension segment holding `Extension 4400 9519` |
| `jpeg-long-adobe.pdf` | 612 × 792 | A 32 × 24 JPEG over `[100 600 228 696]` whose Adobe APP14 holds `4400 9520` after its 12 bytes; preparation refuses it |
| `grey-soft-masks.pdf` | 612 × 792 | Two 32 × 24 RGB images, over `[100 600 228 696]` and `[300 600 428 696]`, whose soft masks are a left-to-right ramp in `CalGray` and in a one-channel ICC profile (a stand-in, drawn by its `/Alternate /DeviceGray`) |
| `shading-graphics-state.pdf` | 612 × 792 | "Shading page" and a square filled with a shading pattern whose `/ExtGState` holds a soft mask group with `/ActualText (4400 9913)` and the text "Mask 4400 9914", which is never drawn |
| `abbreviated-stream-keys.pdf` | 612 × 792 | A JPEG XObject with EXIF (`4400 9915`) whose filter is named `/F /DCTDecode`; preparation refuses it |
| `inherited-text-state.pdf` | 612 × 792 | "Spaced" at y 700 with `3.9 Tc`, then an empty `BT 0 Tc ET`, then a form XObject that draws "Secret text" at x 72, y 650 with `0 Tc` (app box of "Secret" x 72–106.7, y 129.1–145.6) |
| `tight-lines.pdf` | 612 × 792 | "Done to Jane" in 6 pt at x 72, y 700, and "Roe" in 12 pt at y 689.5 ending where "Jane" starts (x 94.68), under the kept "to": the 12 pt line's font height reaches 0.7 pt into the 6 pt line's letters, though their ink does not touch (a drag down x 95.1 from y 88 to 101 selects "Jane Roe") |
| `data-after-end.pdf` | 612 × 792 | A 32 × 24 RGB image over `[100 600 228 696]` whose Flate data is followed by `Tail 4400 9901`, which no reader decodes |
| `image-prefilters.pdf` | 612 × 792 | A JPEG with EXIF (`4400 9902`) under `[/ASCII85Decode /DCTDecode]` over `[100 600 228 696]`, and a JP2 file with an XML box (`4400 9903`) under `[/AHx /JPXDecode]` over `[300 600 428 696]` |
| `jpx-data.pdf` | 612 × 792 | Two 32 × 24 JPEG 2000 images: a raw codestream with `4400 9514` after its end, over `[100 600 228 696]`, and a JP2 file with a second `jp2c` box holding `4400 9515`, over `[300 600 428 696]` |
| `icc-under-dct.pdf` | 612 × 792 | A 32 × 24 image over `[100 600 228 696]` whose ICC profile stream is JPEG data with EXIF (`4400 9516`) under `DCTDecode`; preparation refuses it |
| `inline-jpeg.pdf` | 612 × 792 | "Inline JPEG" and a fully shown inline JPEG over `[100 600 228 696]` with EXIF (`4400 9517`) in its data |
| `image-filter-not-last.pdf` | 612 × 792 | A JPEG with EXIF (`4400 9513`) under `[/DCTDecode /FlateDecode]`, whose image data can't be cut; preparation refuses it |
| `two-roles.pdf` | 612 × 792 | A grey 32 × 24 image with `/Matte` drawn on its own as `/A` over `[100 600 228 696]`, and used as the soft mask of `/B`, an RGB image over `[300 600 428 696]`: as a plain image it keeps no `/Matte`, as a soft mask it does, so preparation refuses it |
| `marked-pattern.pdf` | 612 × 792 | "Marked elsewhere": a tiling pattern's cell content holds `/ActualText (4400 9701)`, used to fill a square |
| `marked-type3.pdf` | 612 × 792 | "Marked elsewhere": a Type 3 glyph's procedure holds `/Alt (4400 9702)`; the page shows that glyph |
| `marked-soft-mask.pdf` | 612 × 792 | "Marked elsewhere": a soft mask's group holds `/E (4400 9703)`; the page draws a blue square through it |
| `marked-escaped-name.pdf` | 612 × 792 | "Marked elsewhere": page content holds `/Actual#54ext (4400 9704)`, the name written with a `#xx` escape |
| `marked-nul-delimiter.pdf` | 612 × 792 | "Marked elsewhere": page content holds `/ActualText` ended by a NUL, then `(4400 9705)` |
| `postscript-xobject.pdf` | 612 × 792 | "PostScript page", which draws a PostScript XObject whose code shows `Client 4400 9801`; PDF 2.0 readers draw nothing for it |
| `null-elements.pdf` | 612 × 792 | "Null elements" and a 32 × 24 grey image over `[72 500 200 596]` whose `/DecodeParms` array holds an explicit `null` for its first filter; explicit `null` values too in each kind of the page's resources, its `/Annots`, the catalog's layer lists and the image's own `/Note` |
| `hybrid-xfa.pdf` | 612 × 792 | "Client name:" and a filled text field "Jane Roe" over `[160 734 360 754]`, with an XFA stream beside the form whose datasets hold `4400 9904`, which the page never shows |
| `xfa-form.pdf` | 612 × 792 | "Please wait...", the page an XFA form shows to a reader without XFA; its catalog's form names an XFA stream, so adding it is refused |
| `visibility-expression.pdf` | 612 × 792 | "Rule page" and a free-text note "On a rule" over `[72 600 300 630]` on a layer rule written as a `/VE` expression, which preparation refuses |
| `tall-letter-boxes.pdf` | 612 × 792 | Helvetica under a font descriptor that declares its letters 2,000 units tall (`/Ascent 1000 /Descent -1000`): "Above the name" at x 72, baseline y 700, and "Dear Jane Roe here" 13 pt below ("Jane" at x 101.3–127.4). MuPDF's redaction removes a letter whose declared box meets the area, so removing "Jane" would also remove "name" above it (CUJ 8) |
| `signature-stroke.pdf` | 612 × 792, two pages | Page 1: "Dear Jane Roe, thank you for writing to us." Page 2: "Signed" at x 100, baseline y 680, and a signature drawn as one stroke of four curves, 1.5 pt wide, from (100, 620) to (300, 605), whose control points reach x 100–300, y 560–690 (CUJ 3) |
| `kept-names.pdf` | 612 × 792 | "Kept names A" and drawings that use free text in keys kept by decision: `Kept4400_81nn` as the font's `BaseFont`, `FontName`, `CharSet` and a `Differences` glyph name; `Kept 4400 8103` as `FontFamily`; a CID font's `Registry`, `Ordering` and `Panose` (`Kept44008105`); a ToUnicode `CMapName`; a Type 3 glyph name; the names content uses for a font, graphics state, colour space, pattern and shading; `Separation`, `DeviceN`, `Colorants` and type 5 halftone colorant names; an image's `Intent` and `Indexed` palette (`Kept4400_8123xx`); `TR`, `BG2`, `UCR2` and `HT` given as names; and the first `ID` string (`Kept4400_8124ab`). The image's own resource name, `Kept4400_8114`, is named anew by step 5 |
| `drawings.pdf` | 612 × 792 | A grid of 0.5 pt lines over user space x 72–372, y 600–700, with `4400 8201` at x 185, y 668 and a 2 pt tick (240, 672)–(266, 690) in one cell; a grey band `[72 450 372 480]` with "Shaded 4400 8202" on it and 0.5 pt hatching from (x, 380) to (x + 60, 440) for x 72–312 every 10; a barcode of 40 bars, one path of `re` parts, over x 100–219, y 250–300, with `4400 8203` under it at y 235 |
| `covering-boxes.pdf` | 612 × 792 | Two zigzags of three lines each, stroked 2 pt wide with mitred joins: a large one over x 100–250, y 100–200, and a small one over x 300–330, y 130–150 (CUJ 3; `docs/designs/pdf-leak-suite.md`, Appendix B) |
| `clip-stroke.pdf` | 612 × 792 | A zigzag of three lines over x 100–250, y 100–200, stroked 2 pt wide and made the clipping path with the same operator (`W S`), which MuPDF's redaction bounds without its stroke (CUJ 3) |
| `section-boxes.pdf` | 612 × 792 | Two form sections, each a box over x 20–574 drawn as four lines back to its start, filled white and then stroked with a 0.25 pt line as two paths: over y 488–548 ending at the fourth line (`m l l l l`), with `4400 8601` at x 120, baseline y 510; over y 388–448 with a close after it (`m l l l l h`), with `4400 8602` at baseline y 410. Each value is underlined by a 0.5 pt line from x 121 to 175.5, 1.5 pt below its baseline. Below them, 1 pt strokes a box may not partly cover: an open zigzag of four lines over x 72–232, y 300–330; a parallelogram back to its start over x 320–440, y 300–340, and the same with a close after it over x 460–560; a bow-tie over x 72–152, y 180–240; and a path out and back along the axes, (320, y) to (420, y), up 60 pt and back down, then to its start, with a fourth line at y 180 and with a close at y 80 |
| `layer-states.pdf` | 612 × 792 | Layers `On` and `Off` under `/BaseState /OFF` with `/ON [On]`, and an OCMD `/P /AllOn` over both, not met. Page text "Base 4400 8803" on `Off` and "Rule 4400 8804" on the rule; free-text notes "Base 4400 8801" on `Off` over `[72 600 300 630]` and "Rule 4400 8802" on the rule over `[72 550 300 580]`, which PDFium draws |
| `jpeg-thumbnail.pdf` | 612 × 792 | A 32 × 24 JPEG over `[100 600 228 696]` whose JFIF APP0 segment carries a 3 × 1 thumbnail, its nine bytes `4400 8301` |
| `actual-text-only.pdf` | 612 × 792 | "Unmapped text", and eight 10 pt glyphs of a Type 3 font whose glyph names (`/Gx0`…) map to no Unicode, over user space `[72 598 160 612]`, inside `/ActualText (4400 8401)` |
| `wide-letter-boxes.pdf` | 612 × 792 | "Dear Jane Roe here" at x 72, baseline y 700, in a font named `WideSans`, not embedded, whose `/Widths` are Helvetica's half as wide again: "Jane" at x 116.0–155.0 (app box y 79.1–95.6) |
| `data-after-end-filters.pdf` | 612 × 792 | Four 32 × 24 RGB images whose data, under `LZWDecode`, `ASCII85Decode`, `ASCIIHexDecode` and `RunLengthDecode`, is followed by `Tail 4400 8701` to `8704`, over `[100 600 228 696]`, `[300 600 428 696]`, `[100 400 228 496]` and `[300 400 428 496]` |
| `name-trees.pdf` | 612 × 792 | "Name trees page", and a catalog `/Names` holding only a `JavaScript` tree (`4400 8705`) and an `AP` tree whose appearance draws `4400 8706` |
| `grey-array-soft-mask.pdf` | 612 × 792 | A 32 × 24 RGB image over `[100 600 228 696]` whose soft mask's colour space is the array `[/DeviceGray]` |
| `wrong-type-value.pdf` | 612 × 792 | "Wrong type", on a page whose `/Rotate` holds the string `4400 8601` |
| `jpx-parameters.pdf` | 612 × 792 | A 32 × 24 J2K codestream over `[100 600 228 696]` with `/DecodeParms << /Note (4400 8602) >>`, though `JPXDecode` takes none |
| `postscript-left.pdf` | 612 × 792 | "PostScript left", and a PostScript XObject with no `/Subtype2`, showing `Client 4400 8603`, in the page tree's own resources, which no page draws |
| `refused-no-role.pdf` | 612 × 792 | A font with `/Subtype /Bogus` and `/Note (4400 8501)`, which no font role fits; preparation refuses it |
| `refused-role-tie.pdf` | 612 × 792 | A font with no `/Subtype` (`4400 8502`), which every font role fits equally; preparation refuses it |
| `refused-wrong-element.pdf` | 612 × 792 | A font whose `/Widths` hold the string `4400 8503` among numbers; preparation refuses it |
| `refused-parameters-without-filter.pdf` | 612 × 792 | An image over `[100 600 228 696]` with `/DecodeParms` (`4400 8504`) and no `/Filter`; preparation refuses it |
| `refused-crypt-filter.pdf` | 612 × 792 | An image over `[100 600 228 696]` under `[/Crypt]` with Identity crypt-filter parameters; preparation refuses it |
| `refused-filter-before-image-filter.pdf` | 612 × 792 | A JPEG with EXIF (`4400 8506`) under `[/CCITTFaxDecode /DCTDecode]`; preparation refuses it |
| `refused-jpeg-unwalkable.pdf` | 612 × 792 | A JPEG with `Stray 4400 8507` between two segments, where a marker must start; preparation refuses it |
| `refused-separation-soft-mask.pdf` | 612 × 792 | An RGB image whose soft mask is under a one-channel `Separation`; preparation refuses it |
| `refused-parameters-array-element.pdf` | 612 × 792 | An image under `[/ASCIIHexDecode /FlateDecode]` whose `/DecodeParms` array gives `ASCIIHexDecode`, which takes none, `<< /Note (4400 8509) >>`; preparation refuses it |
| `refused-element-without-place.pdf` | 612 × 792 | An image whose colour space `[/ICCBased s (4400 8510)]` has an element the model has no place for; preparation refuses it |
| `refused-two-roles-reversed.pdf` | 612 × 792 | `two-roles.pdf` with the image whose soft mask the grey image is drawn first; preparation refuses it |
| `refused-jpeg-without-end.pdf` | 612 × 792 | A JPEG with no end-of-image marker; preparation refuses it |
| `refused-codestream-without-end.pdf` | 612 × 792 | A J2K codestream with no end-of-codestream marker; preparation refuses it |
| `refused-jp2-without-codestream.pdf` | 612 × 792 | A JP2 file with no `jp2c` box, which MuPDF can't read; preparation refuses it at step 5 |
| `auto-card.pdf` | 612 × 792 | Auto mode's first fixture, in 12 pt Helvetica at x 72: "Statement for June 2026", "Card number 4111 1111 1111 1111", a card number that passes the Luhn check, and "Reference 4111 1111 1111 1112", a near-miss that fails it |
| `auto-offset.pdf` | 612 × 792 | "Paid to 𝐀 ﬁrm, card 4000 0000 0000 0002 in full": the font's `ToUnicode` map gives code 0x80 as U+1D400, stored as two UTF-16 units, and code 0x83 as the ligature U+FB01, both before the card number. MuPDF's JavaScript reads U+1D400 as one unit, U+D400, and the ligature as `f` and `i` |
| `auto-shapes.pdf` | 612 × 792, two pages | Page 1: two card numbers that touch, `4222222222222220/4555555555555550`; and `4333 3333` ending one line and `3333 3339` starting the next, which no rule finds, since a line end is no separator. Page 2: 300 different card numbers, `4000 0000 0000 0010` on, six to a 7 pt line, with ", " between them |
| `auto-pages.pdf` | 612 × 792, twelve pages | "Statement page N" on each page, and a different card number on pages 1, 5 and 12: `4666 6666 6666 6669`, `4777 7777 7777 7778` and `4888 8888 8888 8887` |
| `auto-edges.pdf` | 612 × 792 | Six lines in 12 pt Helvetica at x 72, from y 700 down by 30: "Acct No. 7788 2211 opened", "Acct No. 7788 2211 closed", "Ref 7788 2211 held", "Member 4471-2290-5531 since 2019", "Member card 4471 2290 5531 renewed" and "Card 4471.2290 issued", for moving the edges of a found value |
| `merge-names.pdf` | 612 × 792, four pages | Lines in 12 pt Helvetica at x 72, from y 700 down by 30. Page 1: "I, Shams Hasan Rizvi, of 14 Park Road, state as follows."; page 2: "The lease was signed by Shams" and "Hasan Rizvi in front of the agent.", the name broken over the two lines; page 3: "Later Shams called Priya Natarajan and Hasan Rizvi."; page 4: "Card number 4111 1111 1111 1111", for merging the parts of a name the model splits |
| `merge-statement.pdf` | 612 × 792, two pages | A statement of nine points in 12 pt Helvetica at x 72, from y 700 down by 30, its words in `MERGE_STATEMENT_PAGES`: "Shams" and "Hasan Rizvi" side by side on both pages, apart in point 1, and "Hasan Rizvi" alone in point 8; "Leela" and "Fernandes" over two lines; "Arjun Mehta Rao" twice; "MEERA K. S." twice and "MEERA K" once; "Dev Malhotra", and "Dev" alone; for merging values and for rows that split as their edges move |
| `merge-letter.pdf` | 612 × 792, one page | Three lines in the same place: "Shams" twice, "Hasan Rizvi" and "Priya Natarajan" once each, for the gate's one question about a merged value |
| `merge-form.pdf` | 612 × 792, one page | Two people side by side in a table: "Mira" and "Tomas" in one row, "Okafor" under each, so the page reads "Mira Tomas Okafor Okafor"; and "Signed by Ms Okafor." below, for merging one name into two people's rows |
| `spelled-form.pdf` | 612 × 792, two pages | One name spelled in three ways: "N O R A" and "O K A F O R" a letter to a box, "NORA OKAFOR" twice on page 1 and once on page 2, and "NORA 0KAFOR", with a zero, on page 2; and "Tomas Berg" on both, for the one value merge |
| `spelled-letter.pdf` | 612 × 792, one page | "NORA OKAFOR" and "NORA 0KAFOR" once each, for the gate's one question about a value spelled in several ways |
| `will-lease.pdf`, `will-note.pdf` | 612 × 792, three pages and one | Lines in 12 pt Helvetica at x 72, from y 700 down by 30. A person called "Will" at 2 places and the word "will" at 9; "Whitlock" and "Rizvi", each alone and inside a full name; the note names Will too. For a value's places that Auto did not find |
| `age-lease.pdf` | 612 × 792 | Five lines in 12 pt Helvetica at x 72, from y 700 down by 30: "Tenant Dana Whitlock, aged 30, of Flat 2." ("Dana Whitlock" at x 112.7–190.0, the age "30" at x 226.7–240.1, y 79.1–95.6), "Rent is due on day 30 of each month." ("30" at x 175.4–188.7), "Either side gives 30 days of notice." (x 163.4–176.7), "The deposit is kept for 30 weeks." (x 193.4–206.7) and "Signed by Whitlock for the tenant." ("Whitlock" at x 128.7–174.0, y 199.1–215.6), for hiding an age at one place only (docs/designs/phased-workbench.md, slice 3) |
| `age-invoice.pdf` | 612 × 792 | "Invoice for Dana Whitlock" and "Paid within 30 days." ("30" at x 133.4–146.7, y 109.1–125.6), in the same lines |

### Phase 7's fixtures

Pictures of made-up text, drawn letter by letter in Aileron Regular, the font Pillow carries, so
every letter's place is known. A scan page is a picture of 1020 × 1320 pixels drawn over a whole
612 × 792 page, 0.6 points a pixel; the paper is grey 245. Image files are drawn on an even, warm
paper, and their regions are in upright pixels. `make_fixtures.py` also writes
phase 7's entries at the end of `leak-vectors.json`, with each entry's `words`, `must` boxes,
`may` slices and the box its mark is selected by: edit them there, not in the JSON; the meta-test
fails when the entries or the files differ from what it writes. It checks each picture's regions
before it writes it, as "The fixtures' ink" above says.

| Fixture | Contents | Value |
| --- | --- | --- |
| `ocr-scan.pdf` | Three scanned pages, a name on each: a grey picture, a one-bit one and a colour JPEG | "Marisol Quintero-Hale", "Desmond Achterberg" (marked, page 2), "Ottilie Brannagh-Moss" |
| `ocr-neighbours.pdf` | A grey scan, lines 28 pixels apart and words half a space apart: "and is held for Florian Weisskopf only by" between two lines | "Florian Weisskopf" |
| `ocr-tilt-2.pdf`, `ocr-tilt-5.pdf` | Scans turned 2 degrees (a colour JPEG) and 5 degrees (grey) about the picture's centre | "Caspar Lindqvist", "Ines Varga" |
| `ocr-part-level.pdf`, `ocr-part-tilt-5.pdf` | Grey scans, level and turned 5 degrees, of four lines whose letters are set 4 pixels apart; their reading gives each word's letter edges, halfway between its letters' inks (T47). Each value is part of one word, and its entries' `may` slices are that part's, its inner ends grown by 4% of the word's height (T26). `make_fixtures.py` also checks that most of the ink of each of the word's other letters lies outside them, so the check holds those letters unchanged | "ROSALIND" of "ROSALIND/KTBK0042117", "7731048" of "NX77310482QZ", "OKWUOSA" of "MERIDITH-OKWUOSA", each marked in an entry of its own |
| `ocr-stamp-in-word.pdf` | A grey scan, and "PAID" typed in red Helvetica 8 pt inside the box of the scanned word "today", beside the value | "Benedikt Sorensen" |
| `ocr-typed-turned.pdf` | Typed Helvetica, no picture: "Notice of transfer", then "Copy to Rosamund Okafor and the bank" turned 5 degrees about its start (72, 640) | "Rosamund Okafor" |
| `ocr-foreign-displaced.pdf` | A grey scan, and the same lines as invisible Helvetica text set off 6 pt right and 9 pt down from the print | "Annika Strandberg" |
| `ocr-foreign-stamp.pdf` | Invisible Helvetica text of the lines drawn before the scan, then "APPROVED 4400 7301" typed after it in render mode 0 | "Teodor Malinowski" |
| `ocr-foreign-stamp-over.pdf` | Phase 5's bar scan with "Paid to Imogen Rask in full." as invisible text, and "PAID" printed in red over the layer's words; no entry | — |
| `ocr-foreign-clear.pdf` | The bar scan with that line in render mode 0, filled with no opacity, drawn after the picture; no entry | — |
| `ocr-foreign-edge.pdf` | A picture over `[200 300 500 600]` under a typed title, invisible text over it, an invisible "7" whose box reaches 0.2 pt into the picture's left edge, and a visible "#" typed over the 7; no entry | — |
| `ocr-foreign-covered-line.pdf` | A report's cover over a grey picture of the whole page: "Version 2026" in 13 pt, below it a 9 pt placeholder covered by a white Square annotation, and its replacement typed over it in a FreeText annotation, set as the report sets them. The placeholder's letters' boxes reach the line above; one lies under the replacement's ink; the replacement's comma's box holds a placeholder letter's ink. Its entry, with no mark, judges the working copy | — (the placeholder, "[Publication date to be set]", must go) |
| `ocr-twice-drawn.pdf` | "Quarterly statement" in 14 pt drawn twice, 0.3 pt apart up the page, over a light picture of the whole page, as a program draws bold; no entry | — |
| `ocr-many-paths.pdf` | Eight pages, each `ocr-twice-drawn.pdf`'s heading over its picture with 90 to 720 small curved paths, no two pages alike, for the test that the engine frees no path twice; no entry | — |
| `ocr-typed-over-picture.pdf` | Three typed lines over a light picture of the whole page; no entry | — |
| `picture-meta.png`, `.jpg`, `.webp` | A 640 × 240 visitor pass, with EXIF holding a GPS position and a 64 × 24 JPEG thumbnail in IFD1, a text block (PNG `tEXt`, JPEG comment, WebP `XMP `) holding `4400 7302`, an sRGB profile, and `Tail 4400 7303` after the end | "Gideon Ferreira-Lowe" |
| `picture-alpha.png`, `.webp` | An opaque 480 × 180 picture, and the value's letters as fully transparent pixels in the ink's colour; no mark | "Leontyne Abara" |
| `picture-sideways.jpg` | A 560 × 280 parcel label stored a quarter turn anticlockwise, with EXIF orientation 6 | "Ottoline Varga-Mbeki" |
| `picture-orientation.png` | A 560 × 220 locker key, "Locker key" and "Holder: Clement Abiodun-Hart", stored a quarter turn anticlockwise, with EXIF orientation 6 in an `eXIf` chunk, which Chrome applies | "Clement Abiodun-Hart" |
| `picture-orientation.webp` | The same sheet as stored, 220 × 560, its lines "Locker key", "Holder:", "Clement" and "Abiodun-Hart", lossless, with EXIF orientation 6 in an `EXIF` chunk, which Chrome does not apply: its regions are in the stored pixels | "Clement" |
| `picture-p3.png`, `.jpg`, `.webp` | A 640 × 240 membership card, "Membership card", "Holder: Philippa Okonkwo-Reyes" and "Expires 1 March 2027", its colours converted into Display P3 and stored with a made-up Display P3 profile (`p3_profile`: version 2, a matrix and sRGB's tone curve); read in sRGB it looks as drawn, while its stored levels are other numbers. The JPEG at quality 98, the WebP lossless | "Philippa Okonkwo-Reyes" |
| `picture-frames.png`, `.webp` | Two frames, "Frame one" and "Frame two"; refused when added | — |

### Phase 5's fixtures

Inputs for Phase 5's writer (slice S3) and restore (slice S6), from
`docs/designs/pseudonyms-and-restore.md`, slice S1. Which files hold what:

- `pseudonym-*.pdf` hold **values to be marked, never a stand-in**: they are what a user adds.
- `ai-*.pdf` hold **stand-ins**: they stand for a PDF an AI tool wrote, given to Restore.
- The files `tests/test_checks.py` builds hold stand-ins: they stand for the writer's outputs.

The `pseudonym-*.pdf` files are one 612 × 792 page of Helvetica 12 pt at x 72, lines at
baselines 700, 680, 660 … (user space) unless the row says otherwise. "Refused" is the outcome
the design names for Pseudonymise; every other file is expected to be written.

| Fixture | Contents | Values to mark |
| --- | --- | --- |
| `pseudonym-short-value.pdf` | "Signed by Al on 3 May at the office." | "Al", far narrower than its stand-in |
| `pseudonym-line-end.pdf` | A five-line letter: "Letter of engagement", "Priya Raman-Ellis confirms that this firm will act for Theodore Blackwood", "in the sale of 4 Juniper Close, Hove, which completes in June.", "Questions go to t.blackwood@example.net or 01632 960 118.", "Theodore Blackwood signs below to agree." | The two people, the address, the email and the phone; "Theodore Blackwood" ends line 2. The round trips' file |
| `pseudonym-clip-line-end.pdf` | Lines that end inside a clipping path: "The returns were filed late by Suvarna" at 700, in a clip that ends 6 pt after it; "Deposit paid in full by Devika" at 660, in a clip of its own inside that one, ending 5 pt after it; "Checked by Imelda" down the page from (552, 300), in a clip that ends 6 pt after it | "Suvarna", "Devika", "Imelda", each with less room to the clip's edge than `PERSON_1` is wide |
| `pseudonym-two-values.pdf` | "Please call Jane Roe 0161 496 0123 before noon today." | "Jane Roe" and "0161 496 0123", one space between |
| `pseudonym-spellings.pdf` | "Jane Roe signed the lease on 3 May.", "J. Roe paid the deposit by card.", "Ms Roe asked Bob Lee for a receipt.", "Call 0161 496 0123 before noon." | Three spellings of one person, "Bob Lee" and the phone: linking by hand (slice S7) |
| `pseudonym-tinted-band.pdf` | "Beneficiary: Odette Marchetti, by deed." on a grey band (`[64 694 364 716]`), the name underlined | "Odette Marchetti" |
| `pseudonym-form-table.pdf` | A table of straight lines, x 72–540, y 634–690; "Client name" / "Ines Varga" on an underline at y 667, and "Matter" / "Sale of land" | "Ines Varga" |
| `pseudonym-drawn-name.pdf` | "Signed:", then a name drawn as curves over x 150–296, with "Konstantin Avery" as invisible text over it | "Konstantin Avery". Refused: a drawing under a value |
| `pseudonym-gradient-tab.pdf` | "Candidate: Cordelia Ravenscroft, shift one.", and lower a tab with rounded corners (x 200–400, y 520–545) made the clipping path and painted with a shading that states no bounds, with "Invigilator: Thaddeus Ellingham" on it, and a band (x 200–400, y 446–468) painted with the same shading through a plain rectangle, with "Marker: Marguerite Oduya" on it | "Cordelia Ravenscroft": no warning, as the shading reaches no further than its clipping path. "Thaddeus Ellingham" and "Marguerite Oduya": each warned of in Pseudonymise, a drawing under a value; for the second only the shading is one, as its clipping path is a plain rectangle |
| `pseudonym-many-gradients.pdf` | "Candidate: Cordelia Ravenscroft, shift one." and, below it, 160 bands (x 72–528, y 100–574), each painted with a gradient of its own, for the test that the engine frees no gradient twice; no entry | — |
| `pseudonym-tight-lines-image.pdf` | Four 11 pt lines 10 pt apart over a grey picture of the page: "Lines set close over a picture:", "Lorcan Whitfield wrote first,", "Mireille Dufresne wrote next,", "and both signed the page." | "Lorcan Whitfield" and "Mireille Dufresne": the line boxes are trimmed so they do not blank the picture under the line above |
| `pseudonym-punctuation.pdf` | "The lease was signed by Jane Roe, on 3 May." and "Call (555) 123-4567 after noon." | "Jane Roe," with its comma, and "(555) 123-4567" with its brackets (CUJ 21) |
| `pseudonym-twelve-phones.pdf` | Twelve lines, "01632 960 101" to "01632 960 112" | Each, so a project gives PHONE_1 to PHONE_12 |
| `pseudonym-brackets.pdf` | "Ring (555) 123-4567, or write.", "Deliver to 12 High Street (rear), Leeds.", "Witness (Jane Roe) signed; Jane Roe paid.", "Fax [(555) 987-6543] only." and "Ref (Ext 12 open." | Each case of decision 56: "(555) 123-4567,", "12 High Street (rear),", "(Jane Roe)" and "Jane Roe", "[(555) 987-6543]" and "(Ext 12" |
| `pseudonym-image-visible.pdf` | "Patient: Hamish Calloway-Reid" in black over a grey picture of the page | "Hamish Calloway-Reid" |
| `pseudonym-image-invisible.pdf` | A scan: dark bars for each word over the page, and "Scanned for Gwendolyn Ashworth-Pike on 3 May." / "Filed by the clerk." as invisible text over them, the fill colour unset; then a box in that fill. From slice S6 the invisible text is another program's layer, which preparation deletes: the four entries carry `words`, the bars' boxes in the 153 × 198 picture, and run with OCR on against the app's own layer, with no `positions` check. From slice S7, their Pseudonymise runs too: `pixels` judges the padded region the writer blanks around the name's two words (`docs/designs/ocr-and-images.md`, T26) | "Gwendolyn Ashworth-Pike" (CUJ 13) |
| `pseudonym-invisible-grey.pdf`, `-invisible-named-space.pdf`, `-invisible-bare-sc.pdf` | The same scan, the fill set before the text by `0.3 g`, by `/CS0 cs` (a CalRGB space, after a red fill), and by a bare `0.5 sc` | "Gwendolyn Ashworth-Pike" |
| `pseudonym-rotated.pdf` | "Reviewer: Marisol Etxeberria" turned a quarter turn, "Copied to Dorothea Vanstone" half a turn, "Filed by Leopold Kowalczyk" three quarters | Each name |
| `pseudonym-justified.pdf` | "The estate of Cosima Albrecht passes to her heirs.", word spacing 9 | "Cosima Albrecht" |
| `pseudonym-page-rotate-90.pdf`, `-page-rotate-270.pdf` | A page turned by `/Rotate 90` or `/Rotate 270`, its three lines set upright on the unturned page: "Statement for the account of", the name and an address, "dated 3 December 2026." | "Theodora Quigley-Marsh" and "Barnaby Ellsworth-Pryce". On the 90 page PDFium reads the stand-in before the page's text, so it has no leak entry |
| `pseudonym-margin-turned.pdf` | Two upright lines of a paper, and in the left margin a 10 pt line turned a quarter turn, running up the page: "Preprint 2612.01234, corresponding author Ingrid Halvorsen, 3 Dec 2026" | "Ingrid Halvorsen" |
| `pseudonym-overlap-a.pdf` | "Sent to Anneliese Brandt-Okoye at noon." | Case A: "Anneliese Brandt-Okoye", and "Brandt-Okoye" inside it |
| `pseudonym-overlap-b.pdf` | "The account name Juniper Holdings is still open." | Case B: "Juniper Holdings" with two types |
| `pseudonym-overlap-c.pdf` | "Witness Rosalind Achebe-Nwosu signed the deed." | Case C: "Rosalind Achebe" and "Achebe-Nwosu", one type |
| `pseudonym-overlap-d.pdf` | "Deliver to Morwenna Pike, 7 Gull Lane, Truro today." | Case D: "Morwenna Pike" (Person) and "Pike, 7 Gull Lane, Truro" (Address) |
| `pseudonym-overlap-e.pdf` | "Copy to Delphine Moreau Laurent Vasseur please." | Case E: "Delphine Moreau", "Moreau Laurent" and "Laurent Vasseur", a chain |
| `pseudonym-overlap-f.pdf` | "Notified Evangeline Thistlewood by post." | Case F: the name, and a box of the type Redacted over part of it |
| `pseudonym-overlap-g.pdf` | Two pages: "The deed was witnessed by Wilhelmina" / "Castellanos at the office, and is held by Augustin", then page 2 "Beaumont-Ray in trust." | Case G: "Wilhelmina Castellanos" over a line break, "Augustin Beaumont-Ray" over a page break |
| `pseudonym-overlap-h-1.pdf`, `-overlap-h-2.pdf` | "The trustee Ottilie Fairbanks-Rhodes agreed." and "Ottilie Fairbanks-Rhodes wrote again in May." | Case H: the name in both, with overlapping marks in the first only |
| `pseudonym-overlap-i.pdf` | "Write to jane.roe@example.com for help." | Case I: the email, and "jane.roe" inside it (CUJ 5) |
| `pseudonym-under-box.pdf` | "Paid to Cornelius Abernathy in full." | The name, and a mark of the type Redacted over all of it: a stretch with no run |
| `pseudonym-box-clips.pdf` | "The notary Seraphina Holloway-Grant sealed it." | The name, and a box over its first letter |
| `pseudonym-reading-page.pdf` | The reading page of the reading test, 11 pt: two paragraphs, a block in two columns and a table row, from `fixtures/reading-page.json`. Each value there is written `[value\|STAND_IN]` with the stand-in it gets when the values are marked in page order | The 15 values (CUJ 22) |
| `pseudonym-relative-moves.pdf` | One text object, a show for each line, `Td` between: "Send the signed letter to Cornelius Abernathy before Friday." / "His phone is 0161 496 0123 and he answers after noon." | The name and the phone |
| `pseudonym-matrix-per-word.pdf` | "The account holder Philippa Oyelaran-Smith signed it.", each word placed by its own `Tm`, no space characters | "Philippa Oyelaran-Smith" |
| `pseudonym-kerned-array.pdf` | `TJ` arrays with a kerning every few letters: "Paid to Jacqueline Beaumont-Ray on Monday." / "Card 4929 1234 5678 9012 was used." | The name and the card, each split across strings |
| `pseudonym-show-per-word.pdf` | "The witness was Ottoline Fairweather of Leeds.", one show for each word, placed by `Td`, no space characters | "Ottoline Fairweather" |
| `pseudonym-split-two-shows.pdf`, `-split-two-objects.pdf` | "Please pay Maximilian Hartwell-Jones today.", split after "Ha" into two shows, and into two text objects | "Maximilian Hartwell-Jones" |
| `pseudonym-two-byte-font.pdf` | A Type0 font with two-byte codes (Identity-H): "The payee Ingrid Solberg-Haas will be paid by" / "transfer to 77-01-42 55519023 on Monday." | The name and the account |
| `pseudonym-spacing-scaling.pdf` | Character spacing 1.2, word spacing 4, horizontal scaling 80: "The adviser Evangeline Thistlewood will call." / "Her line is 020 7946 0321 on weekdays." | The name and the phone |
| `pseudonym-rise.pdf` | "Signed by Augustina Pemberton in the presence of a witness.", the name raised by `3 Ts` | "Augustina Pemberton" |
| `pseudonym-scaling-matrix.pdf` | "Refer the file to Leopold Kowalczyk today.", `1 Tf` scaled by `12 0 0 12 … Tm` | "Leopold Kowalczyk" |
| `pseudonym-form-once.pdf`, `-form-twice.pdf` | "A form follows, then the same form again.", then a form holding "The tenant Rosalind Achebe signed the lease." drawn once, or twice at y 660 and 620 | "Rosalind Achebe": once; twice, both places or the first only |
| `pseudonym-form-inherits-colour.pdf` | A form drawn with a blue fill set outside it, holding "Scanned for Leocadia Brightwater today." as invisible text, then "Seen by the clerk." and a box | "Leocadia Brightwater" |
| `pseudonym-own-font.pdf` | "Witness: Bartholomew Okonkwo-Reyes signed.", the name in Times-Roman, which nothing else uses | The name |
| `pseudonym-fonts-a-b-a.pdf` | "Ask Primrose Vantongeren first.", "Ignatius Featherstonehaugh" as clipping text (`7 Tr`), "Then Wolfgang Abernethy-Price." | The three names. The middle one is clipping text, which takes no stand-in: Pseudonymise deletes it and writes nothing in its place (`docs/designs/ocr-and-images.md`, T35) |
| `pseudonym-missing-font.pdf` | "Early line." in a font `/F9` the resources lack, then "Pay Octavia Wainwright-Hale now." | "Octavia Wainwright-Hale" |
| `pseudonym-clipped-copy.pdf` | "Paid to Evander Quillfeather today." twice at one place, the first copy clipped away | The name, in the copy shown |
| `pseudonym-refused-clip-modes.pdf` | Four lines in text modes 4 to 7, "Mode 4: Cassius Ambrose" … "Mode 7: Seren Aldwych" | Each name. Clipping text takes no stand-in: Pseudonymise deletes it and writes nothing in its place (T35) |
| `pseudonym-refused-vertical.pdf` | "Ysolde Marchbank" in a two-byte font written down the page (Identity-V) | The name. Found with `stand-in-missing`, and written with its warning: no stand-in can be written, and the deletion leaves its first letter where it was (T35; warn-never-refuse.md) |
| `pseudonym-refused-type3.pdf` | "Type three: Ezra Quill" in a Type3 font whose letters are filled boxes | "Ezra Quill". Takes no stand-in: deleted with nothing in its place (T35) |
| `pseudonym-refused-scaling.pdf` | "Squeezed away: Perpetua Lindgren" at horizontal scaling 0, and "Mirrored: Caspian Thorne" at -100 | Each name. Takes no stand-in: deleted with nothing in its place (T35) |
| `pseudonym-refused-clipped-away.pdf` | "Clipped: Aurelio Fontanesi-Vale" in a clip that ends inside the name; MuPDF reads it only up to "Fontanesi-Va" | The name as MuPDF reads it. Its stand-in is written where the name started and the clip cuts it, as the name was; from slice S7 of phase 7 the file is written, as "shows" no longer refuses (T35). No test marks it |
| `pseudonym-refused-pattern.pdf`, `-refused-soft-mask.pdf` | "Pattern: Isadora Penhallow" inside a tiling pattern, and "Mask: Florian Esterhazy" inside a soft mask. MuPDF reads them; pdfminer, PDFium and pypdf do not | Each name. Found with `stand-in-missing`, and written with its warning: MuPDF's redaction does not reach them, so their letters are left where the value was (T35; warn-never-refuse.md) |
| `pseudonym-refused-turned-30.pdf` | "Copy to Dorothea Vanstone please." turned 30 degrees | The name. Found with `extra-text-removed` in both modes, and written with its warning: its letters are deleted one area a letter (T28), and the areas still take letters beside it |
| `pseudonym-refused-picture-over.pdf` | "Received from Benedict Ashcombe today.", and a picture drawn after it over `[140 694 240 718]` | "Benedict Ashcombe". From slice S6, preparation deletes the letters the picture hides, as it would another program's layer (T30), so its entry has no mark: the hidden name is not in the working copy |

There is no fixture for a text mode PDF does not define (`8 Tr`): MuPDF reads no text from it,
so it can't be marked.

The `ai-*.pdf` files use the stand-ins `pseudonym-line-end.pdf`'s values get when marked in page
order: `PERSON_1` (Priya Raman-Ellis), `PERSON_2` (Theodore Blackwood), `ADDRESS_1`,
`EMAIL_1` and `PHONE_1`. `PERSON_9` is given to no value.

| Fixture | Contents | Restored | Left as it is |
| --- | --- | --- | --- |
| `ai-relative-moves.pdf` | One text object with `Td` between three lines | Every stand-in | — |
| `ai-matrix-per-run.pdf` | "The buyer is PERSON_2, who lives at ADDRESS_1.", each run placed by its own `Tm` | Both | — |
| `ai-kerned-arrays.pdf` | One `TJ` array with kernings inside "PERSON_2" and "EMAIL_1" | Both | — |
| `ai-word-per-operator.pdf` | "PERSON_1 signed for PERSON_2 on Friday.", one show for each word | Both | — |
| `ai-table-cell.pdf` | A table of lines, "Seller" / "PERSON_1" and "Phone" / "PHONE_1" | Both | — |
| `ai-split-lines.pdf` | "The deed was sent by PERSON_" / "2 on Monday, and PERSON_1 replied." | `PERSON_1` | `PERSON_2`, split over two lines |
| `ai-line-end-digit.pdf` | "For questions, write to EMAIL_1 or call PHONE_1" / "2 copies of the deed are enclosed." | Both: `PHONE_1` at a line end before a digit too (decision 58) | — |
| `ai-line-end-twelve.pdf` | For `pseudonym-twelve-phones.pdf`'s project: "For the deed, call PHONE_1" / "2 copies are enclosed." | `PHONE_1`, as PHONE_1's value with the "2" after it, though the project gave PHONE_12 too: the cost of decision 58 | — |
| `ai-invented.pdf` | "PERSON_1 met PERSON_9 at the office." | `PERSON_1` | `PERSON_9`, invented |
| `ai-word-start.pdf` | "We thank PERSON_1ji for the deed, and PERSON_10ji for the keys." | `PERSON_1`, with "ji" after its value | `PERSON_10`, not given |
| `ai-form-link.pdf` | "Write to EMAIL_1 about the sale." with a link over `EMAIL_1` to `mailto:EMAIL_1`, and a filled text field `buyer` whose value and appearance are `PERSON_1` | `EMAIL_1` in the page's text, the link's address and the field (decision 57) | — |
| `ai-field-unknown.pdf` | Text fields `witness` = `PERSON_9` and `agent` = `PERSON_10 for PERSON_1` | `PERSON_1` in `agent` | `PERSON_9`, invented, and `PERSON_10` |
| `ai-field-narrow.pdf` | "Signed by PERSON_1 today." and a text field `seller` = `PERSON_2`, 60 pt wide | `PERSON_1` | `PERSON_2`: its value would be clipped, so it fails restore's check |
| `ai-field-no-font.pdf` | For `scripts-names.pdf`'s values: text fields `greek` = `PERSON_1`, `chinese` = `PERSON_3` and `hebrew` = `PERSON_4` | The Greek and the Chinese value | `PERSON_4`, which no font of the build writes |
| `ai-field-kinds.pdf` | Text fields `limited` (`MaxLen` 10), `comb` and `rich` = `PERSON_1`; `shared` = `PERSON_2`, shown by two widgets; two widgets with no name, = `PERSON_1` and `PERSON_2` | `PERSON_2` in both of `shared`'s widgets | The value past `MaxLen`, the comb and rich text fields, and the unnamed widgets |
| `ai-links.pdf` | Four lines, each under a link: `mailto:EMAIL_1?subject=PERSON_1`, `https://example.invalid/clients/PERSON_2?phone=PHONE_1`, `https://PERSON_1.example.invalid/` and `tel:PHONE_1` | The first two addresses, each value written as UTF-8 with `%` | `PERSON_1` in a host, and the `tel:` address |

## Leak vectors

`leak-vectors.json` lists ways a PDF can leak, each with a fixture, the mark a test makes
and the checks that judge the output (fields as in `docs/designs/pdf-leak-suite.md`, Detailed
item 28). Each entry expects one of four outcomes:

- `"clean"`: the value is gone. `tests/e2e/leak-suite.spec.ts` runs one browser test per entry
  that makes a mark: the fixture is added, marked, written and judged. Entries that make none
  are what preparation alone must clean: one browser test per fixture adds it and judges the
  working copy the app stored, which is what a document with no marks downloads as, and checks
  that preparing it recorded each entry's kind. An entry of phase 7 with no mark is judged on the
  file downloaded in each mode instead: the app writes a scan's file even with no mark, to take its
  own OCR layer out (`docs/designs/ocr-and-images.md`, T34).
- `"kept"`: the value stays, by decision ("What preparation promises"), and its `kept` check
  shows it is still in the working copy, so a change in what preparation keeps is seen.
- `{ "refusal": code, "at": "add" }`: the file is refused with that code's sentence when it is
  added, and nothing is downloaded. Only refusals a synthetic file reaches are listed;
  `apply-failed` is reached through the fake worker (`tests/e2e/preview.spec.ts`), and
  `mark-lost` through edited stored text (`tests/e2e/anchoring.spec.ts`).
- `{ "warning": code }`, with rule `warn` and no checks: on Preview after its mark, the app's check
  of the written file finds `code` (`docs/designs/warn-never-refuse.md`). While that code's switch
  in `engine/model/check.ts` is `"warn"`, as every one is from 16 December 2026, the file is
  written, the warning shows with its sentence, and the file downloads; set to `"refuse"`, the leak
  suite expects the refusal's sentence and no file instead, so switching a rule back needs no change
  here. Only findings a synthetic file reaches are listed; `text-moved` and `check-failed` are
  reached through the fake worker. A scan's file adds two findings of the writer's own, as it takes
  the app's OCR layer out: a letter of that layer left in the file (`check-failed`), and a letter
  that is not the layer's lost with it (`extra-text-removed`). `engine/pdf/write/check.test.ts`
  reaches both on pages it builds. Through the app, neither is reached: from slice S6, preparation
  deletes another program's text layer over a picture, so no letter but the app's own lies in its
  layer's areas; and a file that came with such a layer keeps the app's layer, without the marked
  words, instead of losing it (T33). The outside checker judges each such file's `structure`
  and `metadata`, which the writer promises whatever the check found; its leak checks are not
  run there, as the warning says the file may hold what was marked.

An entry whose mark is text of a type other than Redacted, on a value with a letter or a digit,
also has `pseudonymise: { expect, checks }`: what the file written in Pseudonymise must be. It
expects `"clean"`, a refusal or a warning: `refused-letters-declared-taller` is written with a
warning of `extra-text-removed` in both modes, since the same pass deletes its text. A clean entry's checks
are `absent` for the value, `order` for its stand-in and `positions` for the rest; slice S3 adds
`stand-in` with the region the writer draws it in. Entries with a box, or of the type Redacted,
have no such field and are judged by `checks` in both modes. The leak suite runs only `checks`
until slice S3.

`tests/test_manifest.py` is the meta-test. It runs each entry's checks with its uncleaned
fixture as both input and output, what an export would be if the app removed nothing. Every leak
check must then fail, as its negative control, except `structure`, which may pass where the
fixture holds only kept keys, as a guard on what the app writes; and an entry expecting `"clean"`
needs at least one leak check that fails. A `"kept"` entry's checks all pass there. It also
fails an entry with a malformed field, a check not in `CHECKS`, or no fixture file. The same
rules hold for `pseudonymise`'s checks, and the field has a shape check of its own: it is on
exactly the entries with a typed text mark.

Phase 7's entries carry two more fields (`docs/designs/ocr-and-images.md`, "A leak entry's new
fields"):

- `words`: `{ page, picture, words: { text, quad, line }[] }[]`, the fixed reading a browser test
  gives the fake OCR engine for each picture: a 1-based page, the picture's index on it, and each
  word's quad, four corners from its start, clockwise, in the picture's own upright pixels.
- `since`: `{ redact, pseudonymise }`, the slice from which the leak suite runs the entry in each
  mode. `tests/e2e/leakVectors.ts` holds the slices merged so far; until a mode's slice is there
  the entry is skipped in that mode. A test that runs in no mode, an entry with no mark or one
  refused when added, waits for both. Entries without `since` run as before. Once its Redact
  slice is there, `tests/e2e/redact-unchanged.spec.ts` records the entry's Redact output once in
  `fixtures/golden/redact-content.json` and compares it after; an image file's output, which MuPDF
  reads no pages of, is recorded by its format and a SHA-256 of its pixels as Chrome decodes them.

An entry of a protected fixture carries `password`, which the browser test types, and `plain`, the
file it was locked from: the checker opens no password, so it reads `plain` as the entry's source
(docs/designs/password-protected-pdfs.md, slice 2).

An entry may also carry `more`: `{ page, box }[]`, further boxes of its mark's type, drawn in order
after `mark`, for what several boxes over one drawing do (`docs/designs/pdf-leak-suite.md`,
Appendix B).

A plain text's entry (`docs/designs/text-documents.md`, section 8) has a `.txt` fixture and says where
its marks are by their letters: `mark` is `{ "find": "Rajesh Sharma", "nth": 1 }`, the first place of
those letters, and each of `more` is the same with a `markType` of its own, since the marks that
overlap differ in type. Its checks, and its `pseudonymise` field's, are one `text-exact` and one
`text-absent`; `tests/test_manifest.py` also holds that each mark lies in a range Redact replaces, and
that Pseudonymise replaces nothing outside those. `text_leaks.py` holds the texts, with what goes in
each mode and what stands there written by hand, and `make_fixtures.py` writes the files and the
entries from it. `tests/e2e/leakVectors.ts` gives them apart from the others, so the leak suite and
`redact-unchanged.spec.ts` leave them out, and `tests/e2e/text-documents.spec.ts` runs them, each chosen
in the picker and marked over its letters. An entry with `"auto": true` has no mark: Auto finds its
values, which a mark by hand would hide even if the app never found them. `labelled` lists the checks of
Redact's file with labels on in Settings, over the same ranges as `checks`.

For an entry with `words` on a phase 7 scan, the meta-test's negative control judges the fixture
with those words added as an invisible text layer, which the app's working copy holds once the
scan is read: a scan arrives with no text, so `absent` could not fail on it alone. Phase 5's scans
with `words` arrive with their text as another program's layer, and are judged as they are. An image fixture takes only the
checks that judge image files, and a PDF only those that judge PDFs. The refusals a chosen file
reaches also include `unsupported-file`, `image-too-large` and `image-frames`, at add.

The list covers:

- what MuPDF patch 0003 changed on the write path: image redaction in CMYK, Indexed and
  Separation colour spaces, through a one-pixel image's soft mask and in an inline image, text
  redaction inside marked content, a clip, a layer and a form XObject, and the corrected
  `/P /AnyOff` layer rule;
- the text step 5's content filter must drop from a content stream;
- each preparation rule path: annotations deleted before flattening (hidden, not viewed, on a
  layer that is off by its group, by `BaseState /OFF` or by a rule, pending redactions,
  pop-ups), flattened (comments, links, attachments), and their flattened text marked; form
  fields, a hidden one and a signed signature, and a flattened value marked; the carriers the
  allowlist deletes from the catalog, the page and an image, each name tree's kind, and an
  earlier revision; keys that must be read as the model's alone, a rectangle that is not four
  numbers, a value of a type the model does not allow, parameters for a filter that takes none,
  and a PostScript XObject, drawn or left in the page tree's resources; content on a layer that
  is off, beyond the crop box and the media box; image pixels past the page's edge and outside
  a clip; metadata inside JPEG and JPEG 2000 data, a JFIF thumbnail included; and bytes after
  the end of a Flate, LZW, ASCII85, ASCIIHex or RunLength stream;
- the writer's line art: a grid, a shaded band with hatching, a barcode and a signature stroke
  under a box, judged by `drawings`; text with no Unicode map under a box, judged by
  `glyphs-absent`; and a font declaring its letters wider than drawn;
- the free text in keys kept by decision: font, CMap and CID names, resource, glyph and colorant
  names, an image's intent, a palette, graphics-state function names and the file ID;
- one entry per refusal a synthetic file reaches: an XFA form, a file with
  no pages, each `prepare-failed` rule of Appendix A.1 and A.2, letters declared taller than
  drawn (CUJ 8) and a partly covered drawing (CUJ 3);
- phase 7's pictures of text: a value read by OCR on a scan of several pages and kinds of picture,
  with neighbours set close, on lines tilted 2 and 5 degrees, beside a typed stamp inside a scanned
  word, under another program's text layer set off from the print or drawn under the picture, and a
  scan with no mark, whose layer must not leave with it; a value on a typed line turned 5 degrees;
  and in each image format, metadata, bytes after the end, a value in transparent pixels, an
  orientation tag (in a JPEG's `APP1`, a PNG's `eXIf` and a WebP's `EXIF`), a Display P3 colour
  profile and a second frame.

Two refusal rules have no entry: no array the walk reaches can hold a PostScript XObject, so
"a role we delete met as an array element" can't be reached, and a JP2 file with no `jp2c` box
is refused at step 5, where MuPDF fails to read it, before step 7's rule. The structural check's
cases that only check mode reaches, a filter left ahead of image data and an `Encrypt` left in
the trailer, are unit tests in `engine/pdf/allowlist.test.ts`.
