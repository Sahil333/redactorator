| Input | How the text is written | pdfminer | PDFium | pypdf | Others kept | Value gone | Stand-in | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `reading-inline` | The reading page: 11 pt Helvetica, one text object per line | 9 in place, 6 moved | 15 in place | 15 in place | yes | yes | yes | works |
| `relative-moves` | One text object, one Tj per line, Td moves between lines | 1 moved, 1 in place | 2 in place | 2 in place | yes | yes | yes | works |
| `tm-per-run` | A text matrix (Tm) for each word | 1 in place | 1 in place | 1 in place | yes | yes | yes | works |
| `kerned-array` | TJ arrays with a kerning number every few letters, the value split across strings | 2 moved | 2 in place | 2 in place | yes | yes | yes | works |
| `word-per-show` | One Tj for each word, no space characters, words placed by Td | 1 in place | 1 in place | 1 in place | yes | yes | yes | works |
| `split-two-shows` | A value split over two Tj in one text object | 1 in place | 1 in place | 1 in place | yes | yes | yes | works |
| `split-two-objects` | A value split over two text objects on one line | 1 in place | 1 in place | 1 in place | yes | yes | yes | works |
| `identity-h` | A composite font (Type0, Identity-H), two-byte glyph codes | 2 moved | 2 in place | 2 in place | yes | yes | yes | works |
| `spacing-scaling` | Character spacing 1.2, word spacing 4, horizontal scaling 80 | 2 moved | 2 in place | 2 in place | yes | yes | yes | works |
| `rise` | The value raised by a text rise (Ts 3), the text around it on the baseline | 1 in place | 1 in place | 1 in place | yes | yes | yes | works |
| `matrix-scale-rotate` | A text matrix that scales (Tf 1 with Tm 11 0 0 11), one turned 90 degrees, one turned 30 degrees | 1 in place, 1 missing, 1 moved | 2 in place, 1 moved | 2 in place, 1 moved | missing 0, moved 0, 124 px | yes | yes |  |
| `invisible-over-image` | Invisible text (Tr 3) over a scanned image, pixels under the value blanked; image pixels under each line box blanked, no patch | 2 in place | 2 in place | 2 in place | yes | yes | yes | works |
| `invisible-over-image-end-patch` | Invisible text (Tr 3) over a scanned image, pixels under the value blanked; then the design's white patch at the end of the content | 2 in place | 2 in place | 2 in place | yes | yes | not visible |  |
| `form-once` | Text inside a form XObject drawn once | 1 in place | 1 in place | 1 in place | yes | yes | yes | works |
| `form-twice` | Text inside a form XObject drawn twice, both places marked | 2 in place | 2 in place | 2 in place | yes | yes | yes | works |
| `form-twice-one-marked` | Text inside a form XObject drawn twice, only the first place marked | 1 in place | 1 in place | 1 in place | yes | no (unmarked copy) | yes |  |
| `line-wrap` | A value that ends one line and starts the next | 1 in place | 1 in place | 1 in place | yes | yes | yes (squeezed to 0.98) | works |
| `leak-text-in-marked-content-with-properties` | Leak entry text-in-marked-content-with-properties (fixtures/marked-text.pdf), prepared | 1 in place | 1 in place | 1 in place | yes | yes | yes (squeezed to 0.78) | works |
| `leak-text-in-marked-content-without-properties` | Leak entry text-in-marked-content-without-properties (fixtures/marked-text.pdf), prepared | 1 in place | 1 in place | 1 in place | yes | yes | yes (squeezed to 0.78) | works |
| `leak-text-after-marked-content-points` | Leak entry text-after-marked-content-points (fixtures/marked-text.pdf), prepared | 1 in place | 1 in place | 1 in place | yes | yes | yes (squeezed to 0.78) | works |
| `leak-text-inside-a-clip` | Leak entry text-inside-a-clip (fixtures/marked-text.pdf), prepared | 1 in place | 1 in place | 1 in place | yes | yes | yes (squeezed to 0.78) | works |
| `leak-text-on-a-layer-that-is-on` | Leak entry text-on-a-layer-that-is-on (fixtures/marked-text.pdf), prepared | 1 in place | 1 in place | 1 in place | yes | yes | yes (squeezed to 0.78) | works |
| `leak-text-in-a-form-xobject` | Leak entry text-in-a-form-xobject (fixtures/marked-text.pdf), prepared | 1 joined | 1 in place | 1 in place | yes | yes | yes (squeezed to 0.78) | works |
| `leak-text-on-a-layer-rule-any-off` | Leak entry text-on-a-layer-rule-any-off (fixtures/layer-rules.pdf), prepared | 1 in place | 1 in place | 1 in place | yes | yes | yes (squeezed to 0.78) | works |
| `leak-flattened-annotation-text` | Leak entry flattened-annotation-text (fixtures/annotations.pdf), prepared | 1 in place | 1 in place | 1 in place | yes | yes | yes | works |
| `leak-flattened-form-value` | Leak entry flattened-form-value (fixtures/form.pdf), prepared | 1 joined | 1 in place | 1 in place | yes | yes | yes | works |
| `leak-form-inherits-text-state-when-written` | Leak entry form-inherits-text-state-when-written (fixtures/inherited-text-state.pdf), prepared | 1 joined | 1 in place | 1 in place | yes | yes | yes (squeezed to 0.54) | works |
| `leak-mark-wrapping-onto-a-tight-line` | Leak entry mark-wrapping-onto-a-tight-line (fixtures/tight-lines.pdf), prepared | 1 in place | 1 in place | 1 in place | yes | yes | yes | works |
| `leak-letters-declared-wider` | Leak entry letters-declared-wider (fixtures/wide-letter-boxes.pdf), prepared | 1 in place | 1 in place | 1 in place | yes | yes | yes (squeezed to 0.64) | works |
| `leak-section-box-closed-by-a-line` | Leak entry section-box-closed-by-a-line (fixtures/section-boxes.pdf), prepared | 1 in place | 1 in place | 1 in place | yes | yes | yes | works |
| `leak-section-box-closed-by-a-line-and-a-close` | Leak entry section-box-closed-by-a-line-and-a-close (fixtures/section-boxes.pdf), prepared | 1 in place | 1 in place | 1 in place | yes | yes | yes | works |
| `reading-inline-stretched` | Side test: the reading page's stand-ins stretched to fill their room | 15 in place | 15 in place | 15 in place | — | yes | — |  |
