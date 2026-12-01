# The reading test

Slice S0a of [Stand-ins and restore](../pseudonyms-and-restore.md). It
answers Open Question Q1: in which order do AI tools read a pseudonymised
PDF? The writer adds each stand-in at the end of its page's content stream.
If Claude and ChatGPT read stand-ins written that way after the rest of the
page, each stand-in has to be written where its value was. Slice S3, the
writer, waits for the verdict at the end of this page.

## The fixtures

One page, built from `fixtures/reading-page.json`: two paragraphs of several
lines, a block in two columns, and a table row. Every value is invented.
`tests/oracle/make_fixtures.py` writes it as `fixtures/reading-plain.pdf`, in
11 pt Helvetica, one text object per line. `tools/reading-fixtures/build.ts`
then deletes each value's characters with MuPDF's redaction applied to text
only, using the repo's own MuPDF build, and writes the value's stand-in in
Helvetica, not embedded, as the writer writes box labels today. Each stand-in
starts where its value started, on the value's baseline, at the value's size.
Every value is wider than its stand-in, so at full width a stand-in fits its
place, as the writer would leave it.

| Placement | Where the stand-in is in the content stream | Files |
| --- | --- | --- |
| End | After all of the page's content, which is wrapped in `q` and `Q` | `fixtures/reading-end-100.pdf`, `-80`, `-50`, `-20` |
| After the text | Directly after the text object (the line) that held the value | `fixtures/reading-after-text-100.pdf`, `-80`, `-50`, `-20` |

The number is the width: 100 is full width, and 80, 50 and 20 are squeezed
along the baseline to that share of it. The height never changes.

The sentences, with their stand-ins. A reply's line for a sentence should
hold exactly these.

| # | Sentence | Stand-ins |
| --- | --- | --- |
| 1 | This note was prepared after the review meeting in March for PERSON_1 and her adviser. | PERSON_1 |
| 2 | Her return lists the house at ADDRESS_1 as her main home for the year. | ADDRESS_1 |
| 3 | Questions about the figures go to EMAIL_1 before the deadline. | EMAIL_1 |
| 4 | The number on the letter, SSN_1, matches the one on the earlier return. | SSN_1 |
| 5 | Call PERSON_2 PHONE_1 before noon on any weekday. | PERSON_2, PHONE_1 |
| 6 | Her date of birth, DOB_1, was checked against her passport. | DOB_1 |
| 7 | The refund will be paid into account ACCOUNT_1 once the return is accepted. | ACCOUNT_1 |
| 8 | The insurer opened claim CLAIM_1 after the flood in the spring. | CLAIM_1 |
| 9 | Its assessor, PERSON_3, visited the house twice in May. | PERSON_3 |
| 10 | The employer's number, EIN_1, appears on every payslip. | EIN_1 |
| 11 | Copies of the payslips went to EMAIL_2 in June. | EMAIL_2 |
| 12 | The table row: Partner: PERSON_4, Mobile: PHONE_2, Born DOB_2 | PERSON_4, PHONE_2, DOB_2 |

Sentences 1 to 4 are the first paragraph, 5 to 7 the second. Sentences 8
and 9 are the left column, 10 and 11 the right column.

## The readers

Run on 1 December 2026 with `tests/oracle/read_fixtures.py`: pdfminer.six
20260107, PDFium through pypdfium2 5.15.2, and pypdf 7.2.0. pdftotext is not
installed on the machine that ran it, so it was not run. These results decide
nothing.

A stand-in is **in place** when the reader puts it between the same
characters as the page draws around it on its line, up to the next value,
spaces aside. It is
**moved** when it is read whole somewhere else, and **joined** when it is read
with a letter or a digit touching it. On the plain page the values themselves
are judged.

| Fixture | pdfminer | PDFium | pypdf |
| --- | --- | --- | --- |
| `reading-plain.pdf` | 15 in place | 15 in place | 15 in place |
| `reading-end-100.pdf` | 10 moved, 5 in place | 15 moved | 15 moved |
| `reading-end-80.pdf` | 10 moved, 5 in place | 15 moved | 15 moved |
| `reading-end-50.pdf` | 10 moved, 5 in place | 15 moved | 15 moved |
| `reading-end-20.pdf` | 10 moved, 5 in place | 15 moved | 15 moved |
| `reading-after-text-100.pdf` | 7 in place, 8 moved | 15 in place | 5 in place, 5 joined, 5 moved |
| `reading-after-text-80.pdf` | 7 in place, 8 moved | 15 in place | 5 in place, 5 joined, 5 moved |
| `reading-after-text-50.pdf` | 7 in place, 8 moved | 15 in place | 5 in place, 5 joined, 5 moved |
| `reading-after-text-20.pdf` | 7 in place, 8 moved | 15 in place | 5 in place, 5 joined, 5 moved |

What the readers did:

*   **The width changed nothing.** Each reader gave the same counts at all
    four widths.
*   **PDFium and pypdf read in content-stream order.** At the end placement
    both read the whole page first, with gaps where the values were, then
    all fifteen stand-ins in a row: "Partner: Mobile: Born PERSON_1
    ADDRESS_1 EMAIL_1 …". After the text, PDFium read every stand-in in
    place. pypdf read each one after the rest of its line, with no space
    before it: "the house at as her main home forADDRESS_1".
*   **pdfminer reads by position, but the gaps break its lines.** A stand-in
    is narrower than its value, so a gap is left after it, and pdfminer cut
    lines there and read the pieces as separate blocks. At the end
    placement it put most stand-ins together in groups, such as "The number
    on the letter, ADDRESS_1 EMAIL_1 SSN_1 PERSON_1". The five in place
    were PHONE_1, the right column's EIN_1 and the table row's three.

To read the fixtures again:

```
uv run --project tests/oracle python tests/oracle/read_fixtures.py
```

It prints the table above, then each stand-in that was not read in place,
with the characters the reader put on either side of it.

## The uploads

The plan: the author uploads each of the eight fixtures by hand to Claude
and to ChatGPT, three times each, with this prompt, and nothing else:

> Repeat each sentence of the attached file exactly, one per line.

Only these synthetic fixtures are uploaded. The plain page is not.

**Whole.** A stand-in is whole in a reply when its code, an underscore and
its number follow each other with nothing between them. A backslash before
the underscore, or emphasis around the stand-in, still counts, because the
matcher accepts both.

**In its own sentence.** A stand-in is in its own sentence when the reply's
line for that sentence holds it and holds no stand-in of another sentence.
For the table row, the line is the row's. Other words of a sentence may
differ; only the stand-ins and the lines they are on are judged.

The author made one try with each reader, on 1 December 2026, in the
browser. The planned three tries for each tool were not made, because one
failing try already fails the pass rule. The width of the file used in each
try was not recorded. A dash means the reader was not tried on that placement.

| Placement | Claude (Opus) | Claude (Sonnet) | ChatGPT (free version) |
| --- | --- | --- | --- |
| End, a `reading-end-*.pdf` file, width not recorded | Every stand-in whole and in its own sentence | All 15 stand-ins missing from their sentences | Every stand-in whole and in its own sentence |
| After the text, a `reading-after-text-*.pdf` file, width not recorded | — | Every stand-in whole and in its own sentence | — |

What the replies said beyond the sentences:

*   **Claude (Opus), end placement.** It added: "In the plain text they were
    all piled up at the bottom of the page. I used the page layout to put
    each one back in the blank it sits in."
*   **Claude (Sonnet), end placement.** It returned sentences 1 to 11 with a
    gap where each stand-in belongs and left out the table row. It said the
    page "has a short label line (Partner: Mobile: Born) and a list of
    placeholder tags such as PERSON_1 and SSN_1", which it left out.
*   **Claude (Sonnet), after the text.** It put a space before the comma
    after SSN_1, DOB_1, PERSON_3 and EIN_1. That does not change the
    verdict for those stand-ins.

*   Claude's models: Opus and Sonnet, the versions not recorded.
*   ChatGPT's model: the free version, the model not recorded.
*   Date of the uploads: 1 December 2026.
*   Each try in a new conversation: not recorded.

## The rules

**The test passes** if Claude and ChatGPT each return every stand-in whole
and in its own sentence, in every try, for the placement at the end of the
content stream at full width and at 0.8. These are the rows
`reading-end-100.pdf` and `reading-end-80.pdf`; only they are judged by this
rule. The widths 0.5 and 0.2 are recorded and decide nothing.

**If it fails,** S1 and S3 do not start until the author has written a
decision into this page. S2 and SC go on. The order of fallbacks is in the
design's Risks section: write each stand-in after the text object that held
its value, which needs a change to our MuPDF patches; then a pseudonymised
text export beside the PDF. Neither is designed before this test reports.

## The verdict

**Fail.** Claude (Sonnet) did not return the stand-ins of the end
placement.

**The author's decision**, in the author's words: "It is quite evident that
the readers this chatbots are using recovers labels only at the end. So we
need to find a way to place our stand-ins properly inside the content stream
and not at the end or somewhere else."

A spike in a session of its own is testing how to do that with MuPDF. This
slice adds no new fixtures for it.
