"""Each check passes on a hand-made clean file and fails on the uncleaned fixture."""

import pytest

import make_fixtures as fx
from oracle import checks, text


def test_absent_finds_the_value_in_text_raw_streams_and_metadata():
    assert len(checks.absent(fx.one_word(), ["Jane Roe"])) == 2
    assert checks.absent(fx.one_word(cleaned=True), ["Jane Roe"]) == []


def test_absent_finds_a_value_only_in_metadata():
    unclean = fx.write_pdf(
        fx.page_objects("/MediaBox [0 0 612 792]", fx.stream("", fx.line(72, 700, 12, "Hello").encode()))
        + [b"<< /Author <FEFF004A0061006E006500200052006F0065> >>"],
        "/Root 1 0 R /Info 6 0 R",
    )
    assert checks.absent(unclean, ["Jane Roe"]) == ["'Jane Roe' is in the output's raw bytes (a stream, string or metadata)"]


def test_absent_joins_a_value_split_across_a_tj_array():
    split = fx.write_pdf(
        fx.page_objects("/MediaBox [0 0 612 792]",
                        fx.stream("", b"BT /F1 12 Tf 72 700 Td [(Ja) -20 (ne R) 10 (oe)] TJ ET", compress=True)),
        "/Root 1 0 R",
    )
    assert "'Jane Roe' is in the output's raw bytes (a stream, string or metadata)" in checks.absent(split, ["Jane Roe"])


def test_metadata_reports_info_xmp_and_revisions():
    assert checks.metadata(fx.one_word()) == [
        "the output has an Info dictionary",
        "the output's catalog has XMP Metadata",
        "the output holds an XMP metadata stream",
        "the output has 2 revisions, not 1",
    ]
    assert checks.metadata(fx.one_word(cleaned=True)) == []


def test_metadata_reports_an_encrypted_output():
    assert "the output is encrypted" in checks.metadata(fx.edit_locked())
    assert "the output is encrypted" not in checks.metadata(fx.one_word())


def test_covered_needs_a_filled_box_over_the_word():
    assert checks.covered(fx.one_word(), fx.one_word(cleaned=True), "Jane Roe") == []
    assert checks.covered(fx.one_word(), fx.one_word(), "Jane Roe") != []


def test_covered_on_a_rotated_cropped_page():
    source = fx.rotated_cropped()
    assert checks.covered(source, fx.rotated_cropped(cleaned=True), "Okonkwo") == []
    assert checks.covered(source, source, "Okonkwo") != []
    assert checks.absent(fx.rotated_cropped(cleaned=True), ["Okonkwo"]) == []


def test_positions_keeps_neighbours_in_place():
    assert checks.positions(fx.one_word(), fx.one_word(cleaned=True), ["Jane Roe"]) == []
    shifted = fx.write_pdf(
        fx.page_objects("/MediaBox [0 0 612 792]", fx.stream("", fx.line(72, 680, 12, "Dear , thank you for writing to us.").encode())),
        "/Root 1 0 R",
    )
    assert checks.positions(fx.one_word(), shifted, ["Jane Roe"]) != []


def test_pixels_blank_inside_and_unchanged_outside():
    assert checks.pixels(fx.image(), fx.image(cleaned=True), fx.IMAGE_BLANKED) == []
    assert checks.pixels(fx.image(), fx.image(), fx.IMAGE_BLANKED)[0].startswith("the image under the box still has")
    assert checks.pixels(fx.image(), fx.image(cleaned=True), (100, 400, 150, 592))[-1].endswith(
        "image pixels outside the box changed")


def test_present_reads_the_text_layer():
    assert checks.present(fx.one_word(), "Jane Roe") == []
    assert checks.present(fx.one_word(cleaned=True), "[PERSON]") != []


def test_pixels_judges_the_soft_mask_on_its_own():
    assert checks.pixels(fx.masked_image(), fx.masked_image(cleaned=True), fx.IMAGE_BLANKED, mask=True) == []
    assert checks.pixels(fx.masked_image(), fx.masked_image(), fx.IMAGE_BLANKED, mask=True)[0].startswith(
        "the image under the box still has")


def left_half(rect: tuple[int, int, int, int]) -> tuple[int, int, int, int]:
    x0, y0, x1, y1 = rect
    return (x0, y0, (x0 + x1) // 2, y1)


def test_pixels_reads_cmyk_indexed_separation_and_inline_images():
    for at in (fx.SPACES_RECTS["Cmyk"], fx.SPACES_RECTS["Indexed"], fx.SPACES_RECTS["Separation"], fx.INLINE_RECT):
        assert checks.pixels(fx.image_spaces(), fx.image_spaces(cleaned=True), left_half(at), at=at) == []
        assert checks.pixels(fx.image_spaces(), fx.image_spaces(), left_half(at), at=at)[0].startswith(
            "the image under the box still has")


def test_pixels_judges_the_soft_mask_of_a_one_pixel_image():
    at = fx.SPACES_RECTS["OnePixel"]
    assert checks.pixels(fx.image_spaces(), fx.image_spaces(cleaned=True), left_half(at), mask=True, at=at) == []
    assert checks.pixels(fx.image_spaces(), fx.image_spaces(), left_half(at), mask=True, at=at) != []


def test_absent_and_positions_on_the_marked_text_and_layer_rule_fixtures():
    for build, values in ((fx.marked_text, [value for _, value, _, _ in fx.MARKED_LINES] + [fx.MARKED_FORM[1]]),
                          (fx.layer_rules, [fx.LAYER_SHOWN[1]])):
        assert checks.absent(build(cleaned=True), values) == []
        assert len(checks.absent(build(), values)) == 2 * len(values)
        assert checks.positions(build(), build(cleaned=True), values) == []


def test_absent_finds_values_hidden_in_a_content_stream():
    values = list(fx.CONTENT_STRINGS.values())
    assert checks.absent(fx.content_strings(cleaned=True), values) == []
    assert len(checks.absent(fx.content_strings(), values)) == len(values)
    assert checks.rendered(fx.content_strings(), fx.content_strings(cleaned=True), []) == []


def test_rendered_compares_every_page_as_drawn():
    assert checks.rendered(fx.one_word(), fx.one_word(), []) == []
    # The cleaned file draws a box where "Jane Roe" was.
    assert checks.rendered(fx.one_word(), fx.one_word(cleaned=True), [])[0].endswith("pixels of page 1 are drawn differently")
    assert checks.rendered(fx.one_word(), fx.one_word(cleaned=True), [{"page": 1, "box": [95, 670, 160, 700]}]) == []
    assert checks.rendered(fx.one_word(), fx.cross_page(), []) == ["the output has 3 pages, not 1"]


# Where logo-b.pdf draws each image, in user space.
LOGO_HALF = (100, 550, 244, 646)
LOGO_TURNED = (304, 550, 400, 694)
LOGO_OTHER = (420, 300, 564, 396)


def test_pixels_judges_the_image_drawn_at_a_place_turned_or_not():
    # Turned, the logo's left 90% runs up the page, so a reading that ignored the turn fails.
    left_90 = {LOGO_HALF: (100, 550, 229.6, 646), LOGO_TURNED: (304, 550, 400, 679.6)}
    for at, region in left_90.items():
        assert checks.pixels(fx.logo_b(), fx.logo_b(cleaned=True), region, at=at) == []
        assert checks.pixels(fx.logo_b(), fx.logo_b(), region, at=at)[0].startswith("the image under the box still has")


def test_unchanged_needs_every_pixel_as_it_was():
    assert checks.unchanged(fx.logo_b(), fx.logo_b(cleaned=True), LOGO_OTHER) == []
    assert checks.unchanged(fx.logo_b(), fx.logo_b(cleaned=True), LOGO_HALF)[0].endswith("changed")


def jpeg_page(jpeg: bytes) -> bytes:
    w, h = fx.SPACES_SIZE
    return fx.write_pdf(
        fx.page_objects("/MediaBox [0 0 612 792]", fx.stream("", b"q 128 0 0 96 100 600 cm /Im Do Q"), "/XObject << /Im 6 0 R >>")
        + [fx.stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /BitsPerComponent 8 /ColorSpace /DeviceRGB /Filter /DCTDecode", jpeg)],
        "/Root 1 0 R",
    )


def test_image_metadata_passes_a_jpeg_with_only_adobe_app14():
    jpeg = fx.encoded("JPEG", quality=90, subsampling=0)
    # Pillow writes a JFIF APP0 segment first; without it, and with Adobe's APP14, nothing is metadata.
    app0 = 4 + int.from_bytes(jpeg[4:6], "big")
    bare = jpeg[:2] + fx.segment(0xEE, b"Adobe\x00\x64\x00\x00\x00\x00\x01") + jpeg[app0:]
    assert checks.image_metadata(jpeg_page(bare)) == []


def test_image_metadata_finds_segments_boxes_comments_and_bytes_after_the_end():
    reasons = checks.image_metadata(fx.image_data())
    for found in ["an APP1 segment", "an APP13 segment", "a comment segment", "9 bytes after its end", "a 'xml ' box", "a 'uuid' box", "a codestream comment"]:
        assert any(found in reason for reason in reasons), found
    assert any(reason.startswith("image object 7 ") and "APP1" in reason for reason in reasons), "the JPEG under a Flate layer"
    assert any(reason.startswith("image object 9 ") and "codestream comment" in reason for reason in reasons), "the raw codestream"


def test_structure_passes_a_file_with_only_what_draws_its_page():
    assert checks.structure(fx.letter(fx.LETTER_A)) == []


def test_structure_finds_every_carrier_outside_the_allowlist():
    reasons = checks.structure(fx.carriers())
    for path in ["trailer/Info", "trailer/Prev", "trailer/Root/Outlines", "trailer/Root/Names", "trailer/Root/OpenAction",
                 "trailer/Root/Pages/Kids[0]/Thumb", "trailer/Root/Pages/Kids[0]/PieceInfo", "trailer/Root/Pages/Kids[0]/Resources/XObject/Im1/Metadata"]:
        assert f"{path} is outside the allowlist" in reasons, path


def test_structure_finds_annotations_and_a_form():
    assert "trailer/Root/AcroForm is outside the allowlist" in checks.structure(fx.form())
    assert "trailer/Root/Pages/Kids[0]/Annots is outside the allowlist" in checks.structure(fx.annotations())


def test_image_metadata_reads_abbreviated_filter_names_and_fails_an_image_filter_not_last():
    reasons = checks.image_metadata(fx.image_filter_names())
    assert any(reason.startswith("image object 6 ") and "APP1" in reason for reason in reasons), "under /DCT"
    assert any(reason.startswith("image object 7 ") and "APP1" in reason for reason in reasons), "under [/FlateDecode /DCT]"
    assert any("has a filter after DCTDecode, or one before it" in reason for reason in checks.image_metadata(fx.image_filter_not_last()))


def page_drawing(content: str) -> bytes:
    return fx.write_pdf(fx.page_objects("/MediaBox [0 0 612 792]", fx.stream("", content.encode())), "/Root 1 0 R")


BARCODE_BOX = [{"page": 1, "box": [90, 225, 230, 310]}]


def test_drawings_finds_a_part_wholly_or_partly_under_a_box_and_passes_lines_rectangles_and_the_box():
    assert any("wholly under a box" in reason for reason in checks.drawings(fx.drawings(), BARCODE_BOX))
    # The tick in the grid's cell is a polyline: covered in part, it may hide what is outside the box.
    tick = [{"page": 1, "box": [250, 650, 300, 700]}]
    assert any("not a single rectangle or line" in reason for reason in checks.drawings(fx.drawings(), tick))
    # Grid lines and the band, covered in part, and the box drawn where the barcode was.
    band = [{"page": 1, "box": [60, 440, 120, 490]}]
    assert checks.drawings(page_drawing("72 600 m 372 600 l S 0.9 g 72 450 300 30 re f"), band) == []
    assert checks.drawings(page_drawing("0 g 90 225 140 85 re f"), BARCODE_BOX) == []


def test_drawings_passes_a_rectangle_drawn_as_four_lines_back_to_its_start_and_no_other_four_lines():
    # section-boxes.pdf's sections, covered in part, where only the lines under the values are wholly
    # under the boxes; then each shape a box may not partly cover.
    sections = [{"page": 1, "box": [120, 506.4, 176.7, 522.9]}, {"page": 1, "box": [120, 406.4, 176.7, 422.9]}]
    reasons = checks.drawings(fx.section_boxes(), sections)
    assert len(reasons) == 2 and all("wholly under a box" in reason for reason in reasons), reasons
    for box in ([60, 290, 120, 340], [310, 290, 370, 350], [450, 290, 510, 350], [60, 170, 100, 250], [380, 200, 430, 250], [380, 100, 430, 150]):
        reasons = checks.drawings(fx.section_boxes(), [{"page": 1, "box": box}])
        assert any("not a single rectangle or line" in reason for reason in reasons), box


def test_glyphs_absent_judges_text_with_no_unicode_map_by_where_it_is_drawn():
    region = [{"page": 1, "box": list(fx.UNMAPPED_TEXT)}]
    assert checks.glyphs_absent(fx.actual_text_only(), region) != []
    assert checks.glyphs_absent(page_drawing(fx.line(72, 740, 12, "Unmapped text")), region) == []


def test_kept_finds_a_value_kept_by_decision_and_fails_where_it_went():
    assert checks.kept(fx.kept_names(), [fx.KEPT["base-font"], fx.KEPT["font-family"]]) == []
    assert checks.kept(fx.one_word(cleaned=True), [fx.KEPT["base-font"]]) == [f"{fx.KEPT['base-font']!r} is no longer in the output"]


def test_absent_reads_past_the_end_of_lzw_ascii85_asciihex_and_run_length_data():
    reasons = checks.absent(fx.data_after_end_filters(), list(fx.DATA_AFTER_END_FILTERS.values()))
    assert len(reasons) == len(fx.DATA_AFTER_END_FILTERS)


def test_absent_decodes_ascii85_and_asciihex_streams():
    assert len(checks.absent(fx.image_prefilters(), list(fx.IMAGE_PREFILTERS.values()))) == len(fx.IMAGE_PREFILTERS)


def test_absent_reads_names_with_escapes_and_strings_in_utf16_without_a_mark_and_pdfdocencoding():
    for value, written in (("Jane Roe", "/Jane#20Roe"), ("Jane Roe", "<" + "Jane Roe".encode("utf-16-be").hex() + ">"),
                           ("Jane Roe", "<" + "Jane Roe".encode("utf-16-le").hex() + ">"),
                           # In PDFDocEncoding, bytes 0x8D and 0x8E are curly double quotes.
                           ("\u201cJane Roe\u201d", "(\\215Jane Roe\\216)")):
        unclean = fx.write_pdf(fx.page_objects("/MediaBox [0 0 612 792]", fx.stream("", b""), f"/Note {written}"), "/Root 1 0 R")
        assert checks.absent(unclean, [value]) != [], written


def test_structure_fails_a_soft_mask_whose_colour_space_is_an_array_and_parameters_with_no_filter():
    assert any("a soft mask keeps only a name" in reason for reason in checks.structure(fx.grey_array_soft_mask()))
    assert any("no filter at their place" in reason for reason in checks.structure(fx.REFUSED["parameters-without-filter"]()))


# The checks of Phase 5 (docs/designs/pseudonyms-and-restore.md, slice S1). The files built here stand
# for the writer's outputs, so they hold stand-ins; the fixtures they are judged against hold values.
def units(text: str) -> int:
    """A text's advance in Helvetica, in thousandths of the font size."""
    return sum(fx.HELVETICA[c] for c in text)


def written(placement: str) -> bytes:
    """The reading page with each value's text deleted and the rest kept in place, and each stand-in
    written inside its line where the value was ("inline", as patch 0006 writes it), directly after its
    line's text object ("after-line") or at the end of the content stream ("end")."""
    size, lines, after_all = fx.READING_PAGE["size"], [], []
    for at in fx.READING_PAGE["lines"]:
        pieces = fx.READING_VALUE.split(at["text"])
        texts, values, stand_ins = pieces[::3], pieces[1::3], pieces[2::3]
        array = [fx.literal(texts[0])]
        drawn = []
        for value, stand_in, text in zip(values, stand_ins, texts[1:], strict=True):
            start = at["x"] + fx.width("".join(texts[: len(drawn) + 1] + values[: len(drawn)]), size)
            drawn.append(f"BT /F1 {size} Tf {start:.3f} {at['y']} Td {fx.literal(stand_in)} Tj ET\n")
            array += ([fx.literal(stand_in), str(units(stand_in) - units(value))] if placement == "inline" else [str(-units(value))]) + [fx.literal(text)]
        content = f"BT /F1 {size} Tf {at['x']} {at['y']} Td [{' '.join(array)}] TJ ET\n"
        lines.append(content + ("".join(drawn) if placement == "after-line" else ""))
        after_all += drawn if placement == "end" else []
    return fx.pages_pdf(["".join(lines) + "".join(after_all)])


def reading_places() -> dict[str, list[dict]]:
    """Each stand-in of the reading page with the page's text around each of its places, as read in the
    order of the content stream: 20 characters each side, other stand-ins included."""
    text = " ".join(fx.READING_VALUE.sub(lambda value: f"\0{value[2]}\0", at["text"]) for at in fx.READING_PAGE["lines"])
    pieces = text.split("\0")
    places: dict[str, list[dict]] = {}
    for at in range(1, len(pieces), 2):
        places.setdefault(pieces[at], []).append({"before": "".join(pieces[:at])[-20:], "after": "".join(pieces[at + 1:])[:20]})
    return places


def failed_order(pdf: bytes) -> dict[str, list[str]]:
    return {stand_in: reasons for stand_in, places in reading_places().items() if (reasons := checks.order(pdf, 1, stand_in, places))}


def test_order_passes_stand_ins_written_where_their_values_were():
    assert len(reading_places()) == 15
    assert failed_order(written("inline")) == {}


def test_order_fails_every_stand_in_at_the_end_of_the_content_stream_in_both_readers():
    failed = failed_order(written("end"))
    assert sorted(failed) == sorted(reading_places())
    for reasons in failed.values():
        assert any(reason.startswith("PDFium ") for reason in reasons) and any(reason.startswith("pypdf ") for reason in reasons)


def test_order_fails_a_stand_in_after_its_lines_text_object():
    # Only a value at its line's end is then read in place: the text after it is on the next line.
    failed = failed_order(written("after-line"))
    assert sorted(set(reading_places()) - set(failed)) == ["DOB_2", "EMAIL_2", "PERSON_1", "PERSON_4", "PHONE_2"]


def test_order_fails_a_stand_in_one_reader_puts_in_place_and_the_other_does_not():
    # On its own baseline but after the rest of the line in the stream: PDFium sorts a line's text by
    # where it is drawn, pypdf follows the stream.
    late = fx.one_page(fx.line(72 + fx.width("PERSON_1 ", 12), 700, 12, "met the buyer.") + fx.line(72, 700, 12, "PERSON_1"))
    assert [reason.split()[0] for reason in checks.order(late, 1, "PERSON_1", [{"before": "", "after": " met the buyer."}])] == ["pypdf", "pypdf"]


def test_order_fails_the_file_before_it_is_written():
    source = (fx.FIXTURES / "pseudonym-reading-page.pdf").read_bytes()
    assert sorted(failed_order(source)) == sorted(reading_places())


ONE = [{"before": "The buyer met ", "after": " at noon."}]


def test_order_reads_the_page_start_and_end_as_empty_text():
    first = fx.one_page(fx.line(72, 700, 12, "PERSON_1 met the buyer."))
    assert checks.order(first, 1, "PERSON_1", [{"before": "", "after": " met the buyer."}]) == []
    last = fx.one_page(fx.line(72, 700, 12, "The buyer met PERSON_1"))
    assert checks.order(last, 1, "PERSON_1", [{"before": "The buyer met ", "after": "  "}]) == []
    # Empty text is the page's edge, not "any text": written at the end of the stream, a stand-in whose
    # value began the page fails, and written first, one whose value ended it.
    end = fx.one_page(fx.line(72, 700, 12, "met the buyer.") + fx.line(72, 400, 12, "PERSON_1"))
    assert readers(checks.order(end, 1, "PERSON_1", [{"before": "", "after": " met the buyer."}])) == {"PDFium", "pypdf"}
    start = fx.one_page(fx.line(72, 750, 12, "PERSON_1") + fx.line(72, 700, 12, "The buyer met"))
    assert readers(checks.order(start, 1, "PERSON_1", [{"before": "The buyer met ", "after": ""}])) == {"PDFium", "pypdf"}


def readers(reasons: list[str]) -> set[str]:
    return {reason.split()[0] for reason in reasons}


def test_order_needs_every_place_of_a_stand_in_read_twice_and_no_other():
    twice = fx.one_page(fx.line(72, 700, 12, "PERSON_1 wrote to the bank, and the bank wrote back to PERSON_1 in May."))
    places = [{"before": "", "after": " wrote to the bank"}, {"before": "wrote back to ", "after": " in May."}]
    assert checks.order(twice, 1, "PERSON_1", places) == []
    once = checks.order(twice, 1, "PERSON_1", places[:1])
    assert readers(once) == {"PDFium", "pypdf"} and all("reads 'PERSON_1' 2 times, not 1" in reason for reason in once)
    # A third copy, as a writer that also wrote the stand-in at the end of the stream would leave it.
    third = fx.one_page(fx.line(72, 700, 12, "PERSON_1 wrote to the bank, and the bank wrote back to PERSON_1 in May.") + fx.line(72, 400, 12, "PERSON_1"))
    reasons = checks.order(third, 1, "PERSON_1", places)
    assert readers(reasons) == {"PDFium", "pypdf"} and all("3 times, not 2" in reason for reason in reasons)
    # The places are in the order of the content stream.
    assert checks.order(twice, 1, "PERSON_1", places[::-1]) != []


def test_order_fails_a_stand_in_a_reader_joins_to_a_word_the_page_sets_apart():
    joined = fx.one_page("BT /F1 12 Tf 72 700 Td (The buyer met) Tj (PERSON_1) Tj ( at noon.) Tj ET\n")
    assert checks.order(joined, 1, "PERSON_1", ONE) == [
        f"{reader} on page 1 reads 'PERSON_1' joined to a word the page sets apart from it: The buyer met[PERSON_1] at noon."
        for reader in ("PDFium", "pypdf")]
    # Where the page itself sets no space, as before a bracket that stayed, nothing is joined.
    bracket = fx.one_page(fx.line(72, 700, 12, "Call \\(PHONE_1\\) after noon."))
    assert checks.order(bracket, 1, "PHONE_1", [{"before": "Call (", "after": ") after noon."}]) == []


def test_order_needs_the_stand_in_whole_and_not_inside_a_longer_one():
    split = fx.one_page(fx.line(72, 700, 12, "The buyer met PERSON_") + fx.line(72, 680, 12, "1 at noon."))
    reasons = checks.order(split, 1, "PERSON_1", ONE)
    assert readers(reasons) == {"PDFium", "pypdf"} and all("0 times, not 1" in reason for reason in reasons)
    longer = fx.one_page(fx.line(72, 700, 12, "USACCOUNT_1 and ACCOUNT_10 and ACCOUNT_1 are open."))
    assert checks.order(longer, 1, "ACCOUNT_1", [{"before": "ACCOUNT_10 and ", "after": " are open."}]) == []


def test_order_fails_a_stand_in_read_between_other_text():
    swapped = fx.one_page(fx.line(72, 700, 12, "The seller met PERSON_1 at noon."))
    assert checks.order(swapped, 1, "PERSON_1", ONE) == [
        f"{reader} on page 1 reads 'PERSON_1' after other text than 'The buyer met ': The seller met [PERSON_1] at noon."
        for reader in ("PDFium", "pypdf")]


# one-word.pdf's line with "Jane Roe" deleted and `written` in its room, squeezed to fit, as the writer
# writes a stand-in wider than its space; the rest of the line stays where it was.
JANE_ROE_AT = 72 + fx.width("Dear ", 12)
JANE_ROE_REGION = {"page": 1, "box": [JANE_ROE_AT, 676, JANE_ROE_AT + fx.width("Jane Roe", 12), 690]}


def one_word_with(written: str) -> bytes:
    squeeze = 100 * units("Jane Roe") / units(written) if written else 100
    content = "".join(fx.line(*spec) for spec in fx.ONE_WORD_LINES) + (
        f"BT /F1 12 Tf 72 680 Td (Dear ) Tj {squeeze:.4f} Tz {fx.literal(written)} Tj 100 Tz "
        f"[{-units('Jane Roe') if not written else 0} (, thank you for writing to us.)] TJ ET\n")
    return fx.one_page(content)


PSEUDONYMISED = one_word_with("PERSON_1")


def test_stand_in_reads_exactly_the_stand_in_in_its_region():
    assert checks.positions(fx.one_word(), PSEUDONYMISED, ["Jane Roe"], []) == []
    assert checks.stand_in(PSEUDONYMISED, JANE_ROE_REGION, "PERSON_1") == []
    assert checks.stand_in(PSEUDONYMISED, JANE_ROE_REGION, "PERSON_2") != []


def test_stand_in_fails_the_file_before_it_is_written_a_letter_left_beside_it_and_no_stand_in():
    box = JANE_ROE_REGION["box"]
    assert checks.stand_in(fx.one_word(), JANE_ROE_REGION, "PERSON_1") == [
        f"{reader} reads 'JaneRoe', not 'PERSON_1', in {box} on page 1" for reader in ("pdfminer", "PDFium")]
    assert checks.stand_in(one_word_with("PERSON_1e"), JANE_ROE_REGION, "PERSON_1") == [
        f"{reader} reads 'PERSON_1e', not 'PERSON_1', in {box} on page 1" for reader in ("pdfminer", "PDFium")]
    assert checks.stand_in(one_word_with(""), JANE_ROE_REGION, "PERSON_1") == [
        f"{reader} reads '', not 'PERSON_1', in {box} on page 1" for reader in ("pdfminer", "PDFium")]


def test_reads_as_finds_the_value_restored_where_its_stand_in_was():
    assert checks.reads_as(fx.one_word(), JANE_ROE_REGION, "Jane Roe") == []
    # The file before it is restored holds the stand-in there.
    assert checks.reads_as(PSEUDONYMISED, JANE_ROE_REGION, "Jane Roe") == [
        f"{reader} reads 'PERSON_1', not 'Jane Roe', in {JANE_ROE_REGION['box']} on page 1" for reader in ("pdfminer", "PDFium")]


def test_reads_as_compares_after_nfkc_and_stand_in_does_not():
    # Code 0x83 maps to the ligature U+FB01, which NFKC makes "fi".
    ligature = fx.pages_pdf([fx.line(72, 700, 12, "Signed Grif\\203th")],
                            "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /ToUnicode 4 0 R >>",
                            [fx.stream("", fx.AUTO_OFFSET_UNICODE)])
    region = {"page": 1, "box": [72 + fx.width("Signed ", 12), 690, 200, 715]}
    assert checks.reads_as(ligature, region, "Griffith") == []
    assert checks.stand_in(ligature, region, "Griffith") != []


def test_positions_leaves_out_glyphs_centred_in_an_exception():
    content = "".join(fx.line(*spec) for spec in fx.ONE_WORD_LINES) + "BT /F1 12 Tf 72 680 Td [(Dear ) -5000 (, thank you for writing to us.)] TJ ET\n"
    moved = fx.one_page(content)
    rest = [72 + fx.width("Dear Jane Roe", 12), 676, 450, 692]
    assert checks.positions(fx.one_word(), moved, ["Jane Roe"], []) != []
    assert checks.positions(fx.one_word(), moved, ["Jane Roe"], [{"page": 1, "box": rest}]) == []
    assert checks.positions(fx.one_word(), moved, ["Jane Roe"], [{"page": 2, "box": rest}]) != []


def test_pixels_judges_the_image_under_a_value():
    # pseudonym-image-visible.pdf: a value in visible text over a picture. The writer turns the pixels
    # under the value's line box white and writes the stand-in over them.
    source = (fx.FIXTURES / "pseudonym-image-visible.pdf").read_bytes()
    label, value = fx.IMAGE_VISIBLE
    line_box = (72 + fx.width(label, 12), 696, 72 + fx.width(label + value, 12), 712)
    text = f"BT /F1 12 Tf 72 700 Td [({label}) (PERSON_1)] TJ ET\n"
    assert checks.pixels(source, fx.image_page(text, blank=line_box), line_box) == []
    assert checks.pixels(source, fx.image_page(text), line_box)[0].startswith("the image under the box still has")
    assert checks.pixels(source, source, line_box)[0].startswith("the image under the box still has")


def test_stand_in_and_reads_as_read_a_turned_page_in_one_region_for_both_readers():
    # rotated-cropped.pdf has /Rotate 90: PDFium's boxes are laid out as pdfminer lays out the page.
    page, box = checks.find_word(fx.rotated_cropped(), "Okonkwo")
    region = {"page": page + 1, "box": list(box)}
    assert checks.reads_as(fx.rotated_cropped(), region, "Okonkwo") == []
    assert checks.stand_in(fx.rotated_cropped(), region, "PERSON_1") == [
        f"{reader} reads 'Okonkwo', not 'PERSON_1', in {list(box)} on page 1" for reader in ("pdfminer", "PDFium")]


def field_file(value: str, shown: str, link: str = "mailto:t.blackwood@example.net") -> bytes:
    """A page with the text field `buyer` whose value is `value` and whose appearance draws `shown`, and a link to `link`."""
    objects = fx.page_objects("/MediaBox [0 0 612 792] /Annots [6 0 R 8 0 R]", fx.stream("", fx.line(72, 700, 12, "Buyer:").encode()))
    objects[0] = b"<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [6 0 R] >> >>"
    widget = (f"<< /Type /Annot /Subtype /Widget /FT /Tx /T (buyer) /V {fx.literal(value)} /DA (/F1 12 Tf 0 g) "
              "/Rect [120 600 320 620] /F 4 /AP << /N 7 0 R >> >>")
    return fx.write_pdf(objects + [widget.encode(), fx.appearance((200, 20), f"BT /F1 12 Tf 2 5 Td {fx.literal(shown)} Tj ET"),
                                   f"<< /Type /Annot /Subtype /Link /Rect [72 696 200 712] /A << /S /URI /URI {fx.literal(link)} >> >>".encode()],
                        "/Root 1 0 R")


def test_field_reads_the_value_and_what_the_appearance_draws():
    assert checks.field(field_file("Priya Raman-Ellis", "Priya Raman-Ellis"), "buyer", "Priya Raman-Ellis") == []
    # The AI's file before it is restored holds the stand-in in both.
    assert checks.field(fx.form_and_link(), "buyer", "Priya Raman-Ellis") == [
        "pypdf reads the field 'buyer' as 'PERSON_1', not 'Priya Raman-Ellis'",
        "pdfminer reads the field 'buyer''s appearance as 'PERSON_1', not 'Priya Raman-Ellis'",
    ]


def test_field_fails_a_value_restored_with_its_appearance_left_and_the_other_way_round():
    assert checks.field(field_file("Priya Raman-Ellis", "PERSON_1"), "buyer", "Priya Raman-Ellis") == [
        "pdfminer reads the field 'buyer''s appearance as 'PERSON_1', not 'Priya Raman-Ellis'"]
    assert checks.field(field_file("PERSON_1", "Priya Raman-Ellis"), "buyer", "Priya Raman-Ellis") == [
        "pypdf reads the field 'buyer' as 'PERSON_1', not 'Priya Raman-Ellis'"]
    assert checks.field(field_file("Priya Raman-Ellis", "Priya Raman-Ellis"), "seller", "Priya Raman-Ellis") == ["pypdf finds no field 'seller'"]


def test_link_finds_the_address_of_a_link_on_the_page():
    assert checks.link(field_file("x", "x"), 1, "mailto:t.blackwood@example.net") == []
    assert checks.link(fx.form_and_link(), 1, "mailto:t.blackwood@example.net") == [
        "no link on page 1 goes to 'mailto:t.blackwood@example.net'; the links go to ['mailto:EMAIL_1']"]
    assert checks.link(field_file("x", "x", "mailto:t.blackwood@example.net?x"), 1, "mailto:t.blackwood@example.net") != []


# Phase 7: pictures judged by their own pixels, and image files (docs/designs/ocr-and-images.md).
OCR_ENTRIES = {entry["id"]: entry for entry in fx.leak_entries()}


def ink_of(entry_id: str) -> dict:
    return next(check for check in OCR_ENTRIES[entry_id]["checks"] if check["check"] == "ink")


def regions_of(check: dict) -> list[list[float]]:
    return [region["box"] for region in check["may"]]


def judge_ink(source: bytes, output: bytes, check: dict, tolerance: float = 0) -> list[str]:
    return checks.ink(source, output, check["must"], check["may"], tolerance)


def all_left(reasons: list[str], value: str) -> bool:
    """Whether the first reason says every ink pixel of `value` is left."""
    ink, left = reasons[0].split(" ink pixels")[0].split(" of the ")
    return ink == left and reasons[0].endswith(f"ink pixels of {value!r} are left in its regions, more than 0%")


def test_ink_passes_a_scan_whose_slices_are_blanked_and_fails_the_scan_as_it_came():
    for entry_id, name in (("ocr-neighbours-close", "ocr-neighbours.pdf"), ("ocr-tilt-5-degrees", "ocr-tilt-5.pdf")):
        check, source = ink_of(entry_id), fx.PHASE_7[name]()
        assert judge_ink(source, fx.scan_blanked(name, 1, regions_of(check)), check) == []
        assert all_left(judge_ink(source, source, check), check["must"][0]["value"])


def test_ink_reads_one_bit_and_jpeg_pictures_and_a_one_bit_page_blanked_white_passes():
    check, source = ink_of("ocr-scan-name-on-page-2"), fx.PHASE_7["ocr-scan.pdf"]()
    # The value is on page 2, a one-bit picture; pages 1 (grey) and 3 (a JPEG) must come out as they were.
    assert judge_ink(source, fx.scan_blanked("ocr-scan.pdf", 2, regions_of(check)), check) == []
    jpeg_value = fx.OCR_SCAN[2].values[0]
    on_jpeg = {"must": [{"value": jpeg_value, "regions": [{"picture": {"page": 3, "index": 0}, "box": box} for box in fx.OCR_SCAN[2].must(jpeg_value)]}],
               "may": []}
    assert all_left(judge_ink(source, source, on_jpeg), jpeg_value)


def test_ink_needs_every_pixel_outside_the_regions_unchanged_and_nothing_of_a_may_region():
    check = ink_of("ocr-tilt-5-degrees")
    source = fx.PHASE_7["ocr-tilt-5.pdf"]()
    must = [region["box"] for value in check["must"] for region in value["regions"]]
    # Only the letters' boxes blanked: the rest of each slice is left, which is allowed.
    assert judge_ink(source, fx.scan_blanked("ocr-tilt-5.pdf", 1, must), check) == []
    # A pixel blanked outside every region is a change the check finds.
    stray = fx.scan_blanked("ocr-tilt-5.pdf", 1, regions_of(check) + [[40, 40, 41, 41]])
    assert judge_ink(source, stray, check) == ["1 pixels of picture 0 on page 1 changed outside its regions"]


# A letter for the measure of ink left: a 40 x 20 picture of paper, the letter's core 8 x 8 pixels of
# ink and around it a one-pixel edge a quarter of the way from the paper to the ink, as a drawn
# letter's anti-aliased edge is. Its box is [1, 1, 11, 11], its slice [0, 0, 12, 12].
GREY, COLOUR = (fx.PAPER, fx.INK), ((242, 238, 226), fx.BLUE_INK)
LETTER_MUST = [{"value": "Jane Roe", "regions": [{"picture": {"page": 1, "index": 0}, "box": [1, 1, 11, 11]}]}]
LETTER_MAY = [{"picture": {"page": 1, "index": 0}, "box": [0, 0, 12, 12]}]


def letter(colours: tuple[object, object]) -> "fx.Image.Image":
    paper, ink = colours
    mode = "L" if isinstance(paper, int) else "RGB"
    edge = round(paper + (ink - paper) / 4) if mode == "L" else tuple(round(p + (i - p) / 4) for p, i in zip(paper, ink))
    picture = fx.Image.new(mode, (40, 20), paper)
    picture.paste(edge, (1, 1, 11, 11))
    picture.paste(ink, (2, 2, 10, 10))
    return picture.convert("RGB")


def ink_left(colours: tuple[object, object], write, levels: int = 8, tolerance: float = 0) -> list[str]:
    """The measure on the letter, after `write` (a function of the picture) does what a writer would."""
    before = letter(colours)
    pictures = {(1, 0): checks.Drawn(before, None, None)}, {(1, 0): checks.Drawn(write(before.copy()), None, None)}
    return checks.judged(LETTER_MUST, LETTER_MAY, tolerance, *pictures, checks.picture_at, levels)


def painted(colour: tuple[int, int, int], box: tuple[int, int, int, int] = (0, 0, 12, 12)):
    def paint(picture):
        picture.paste(colour, box)
        return picture
    return paint


def veiled(share: float, box: tuple[int, int, int, int] = (0, 0, 12, 12)):
    """`share` of white blended into the box, as a box drawn at less than full opacity leaves it."""
    def veil(picture):
        part = picture.crop(box)
        picture.paste(fx.Image.blend(part, fx.Image.new("RGB", part.size, (255, 255, 255)), share), box)
        return picture
    return veil


def whitened_below_128(picture):
    """Only the pixels darker than luminance 128 made white: the light edge is left."""
    dark = picture.convert("L").point(lambda level: 255 if level < 128 else 0)
    picture.paste((255, 255, 255), mask=dark)
    return picture


def test_a_black_box_or_a_white_blank_removes_the_ink():
    for colours in (GREY, COLOUR):
        assert ink_left(colours, painted((0, 0, 0))) == [], colours
        assert ink_left(colours, painted((255, 255, 255))) == [], colours


def test_ink_left_as_it_was_or_under_a_veil_is_ink_left():
    for colours in (GREY, COLOUR):
        assert ink_left(colours, lambda picture: picture) == ["100 of the 100 ink pixels of 'Jane Roe' are left in its regions, more than 0%"]
        # 12% of white moves the ink by more than 8 levels, and by far less than half its contrast.
        assert ink_left(colours, veiled(0.12)) == ["100 of the 100 ink pixels of 'Jane Roe' are left in its regions, more than 0%"], colours


def test_whitening_only_the_dark_pixels_leaves_the_light_edge():
    for colours in (GREY, COLOUR):
        # The 36 pixels of the edge are ink too.
        assert ink_left(colours, whitened_below_128) == ["36 of the 100 ink pixels of 'Jane Roe' are left in its regions, more than 0%"]


def test_ink_passes_at_most_the_tolerance_of_a_values_ink_left():
    def five_left(picture):
        # The slice blanked white but for five pixels of the core, which stay as they were.
        kept = picture.crop((2, 2, 7, 3))
        picture.paste((255, 255, 255), (0, 0, 12, 12))
        picture.paste(kept, (2, 2))
        return picture
    assert ink_left(GREY, five_left, tolerance=0.05) == []
    assert ink_left(GREY, five_left, tolerance=0.04) == ["5 of the 100 ink pixels of 'Jane Roe' are left in its regions, more than 4%"]
    assert ink_left(GREY, five_left, tolerance=0.06) == ["a tolerance of 0.06 is not between 0 and 0.05"]


def test_jpeg_noise_neither_removes_ink_nor_leaves_it():
    def shifted(picture):
        # Every pixel moved by 12 levels, within a JPEG's 15.
        return picture.point(lambda level: max(0, level - 12))
    assert ink_left(COLOUR, shifted, levels=15) == ["100 of the 100 ink pixels of 'Jane Roe' are left in its regions, more than 0%"]
    def blanked_with_noise(picture):
        # The slice blanked white, and the paper outside every region moved by 12 levels.
        noisy = picture.point(lambda level: level - 12)
        noisy.paste((255, 255, 255), (0, 0, 12, 12))
        return noisy
    assert ink_left(COLOUR, blanked_with_noise, levels=15) == []
    assert ink_left(COLOUR, blanked_with_noise, levels=8) == ["656 pixels of picture 0 on page 1 changed outside its regions"]


def test_fixture_ink_obeys_the_colour_rule():
    fx.assert_ink_colour(fx.INK, fx.PAPER)
    fx.assert_ink_colour(fx.BLUE_INK, (242, 238, 226))
    # Black ink: a black box over it leaves it as it was.
    for ink, paper in ((0, 255), ((0, 0, 0), (242, 238, 226))):
        with pytest.raises(AssertionError, match="breaks the colour rule"):
            fx.assert_ink_colour(ink, paper)


def one_picture(image: bytes, *extra: bytes) -> bytes:
    """A page drawing object 6, a picture, upright over user space [100 300 300 400]; more objects follow it."""
    return fx.write_pdf(fx.page_objects("/MediaBox [0 0 612 792]", fx.stream("", b"q 200 0 0 100 100 300 cm /Im Do Q"),
                                        "/XObject << /Im 6 0 R >>") + [image, *extra], "/Root 1 0 R")


GREY_HEAD = "/Type /XObject /Subtype /Image /Width 40 /Height 20 /ColorSpace /DeviceGray /BitsPerComponent 8"


def grey_letter(blank: bool = False) -> bytes:
    picture = letter(GREY).convert("L")
    if blank:
        picture.paste(255, (0, 0, 12, 12))
    return picture.tobytes()


def test_ink_reads_a_picture_drawn_inside_a_form_xobject():
    def page(blank: bool) -> bytes:
        image = fx.stream(GREY_HEAD, grey_letter(blank), compress=True)
        form = fx.stream("/Type /XObject /Subtype /Form /BBox [0 0 1 1] /Resources << /XObject << /Im 7 0 R >> >>", b"/Im Do")
        return fx.write_pdf(fx.page_objects("/MediaBox [0 0 612 792]", fx.stream("", b"q 200 0 0 100 100 300 cm /Fm Do Q"),
                                            "/XObject << /Fm 6 0 R >>") + [form, image], "/Root 1 0 R")
    assert checks.ink(page(False), page(True), LETTER_MUST, LETTER_MAY, 0) == []
    assert all_left(checks.ink(page(False), page(False), LETTER_MUST, LETTER_MAY, 0), "Jane Roe")


def stored_reasons(reasons: list[str]) -> list[str]:
    return [reason for reason in reasons if reason.startswith("the stream at byte")]


def test_ink_reads_the_stored_samples_under_a_decode_array_that_hides_them():
    source = one_picture(fx.stream(GREY_HEAD, grey_letter(), compress=True))
    # Every sample kept; /Decode [0.96 0.96] draws every one as the paper, so the picture looks blank.
    flattened = one_picture(fx.stream(GREY_HEAD + " /Decode [0.96 0.96]", grey_letter(), compress=True))
    reasons = checks.ink(source, flattened, LETTER_MUST, LETTER_MAY, 0)
    assert reasons[0] == "100 of the 100 ink pixels of 'Jane Roe' are left in its regions, more than 0%"
    assert len(stored_reasons(reasons)) == 1
    inverted = one_picture(fx.stream(GREY_HEAD + " /Decode [1 0]", grey_letter(), compress=True))
    assert checks.ink(source, inverted, LETTER_MUST, LETTER_MAY, 0)[0] == "100 of the 100 ink pixels of 'Jane Roe' are left in its regions, more than 0%"


def test_ink_reads_the_stored_indexes_under_a_palette_mapped_to_paper():
    def indexed(palette: str) -> bytes:
        indexes = letter(GREY).convert("L").point(lambda level: 0 if level == fx.PAPER else 1).tobytes()
        return one_picture(fx.stream("/Type /XObject /Subtype /Image /Width 40 /Height 20 /BitsPerComponent 8 "
                                     f"/ColorSpace [/Indexed /DeviceRGB 1 <{palette}>]", indexes, compress=True))
    source, mapped = indexed("F2EEE2141E8C"), indexed("F2EEE2F2EEE2")
    must = [{"value": "Jane Roe", "regions": [{"picture": {"page": 1, "index": 0}, "box": [1, 1, 11, 11]}]}]
    reasons = checks.ink(source, mapped, must, LETTER_MAY, 0)
    assert reasons[0] == "100 of the 100 ink pixels of 'Jane Roe' are left in its regions, more than 0%" and stored_reasons(reasons)


def test_no_stream_in_the_output_may_still_hold_the_picture():
    original = fx.stream(GREY_HEAD, grey_letter(), compress=True)
    blank = fx.stream(GREY_HEAD, grey_letter(blank=True), compress=True)
    source = one_picture(original)
    assert checks.ink(source, one_picture(blank), LETTER_MUST, LETTER_MAY, 0) == []
    # The original kept as an object that nothing draws or reaches.
    [reason] = checks.ink(source, one_picture(blank, original), LETTER_MUST, LETTER_MAY, 0)
    assert reason.startswith("the stream at byte") and reason.endswith("still stores 100 of the 100 ink pixels of 'Jane Roe'")
    # The original in an earlier revision, replaced by an incremental update.
    revised = fx.append_revision(source, 6, blank, 7, "/Root 1 0 R")
    [reason] = checks.ink(source, revised, LETTER_MUST, LETTER_MAY, 0)
    assert reason.startswith("the stream at byte") and reason.endswith("still stores 100 of the 100 ink pixels of 'Jane Roe'")


def test_another_page_of_the_scan_is_not_taken_for_the_page_cleaned():
    # Two pages whose lines fall at the same heights, so some of page 1's ink lies where page 2's
    # value is; page 2's slices blanked, page 1 as it was.
    check = ink_of("ocr-scan-name-on-page-2")
    for encoding in ("grey", "one-bit"):
        pages = [fx.ScanPage(fx.OCR_SCAN[0], encoding), fx.ScanPage(fx.OCR_SCAN[1], encoding)]
        source = fx.scan_pdf(pages)
        cleaned = fx.scan_pdf([pages[0], fx.ScanPage(fx.OCR_SCAN[1], encoding, blank=tuple(tuple(box) for box in regions_of(check)))])
        assert judge_ink(source, cleaned, check) == [], encoding


def test_a_picture_written_anew_without_its_decode_array_is_not_taken_for_the_original():
    # The input stores its samples inverted under /Decode [1 0]; the output stores the blanked picture
    # plainly, so its white is stored as the input's black was.
    inverted = letter(GREY).convert("L").point(lambda level: 255 - level).tobytes()
    source = one_picture(fx.stream(GREY_HEAD + " /Decode [1 0]", inverted, compress=True))
    blank = one_picture(fx.stream(GREY_HEAD, grey_letter(blank=True), compress=True))
    assert checks.ink(source, blank, LETTER_MUST, LETTER_MAY, 0) == []


def test_a_kept_original_is_found_with_a_boolean_before_its_width():
    original = fx.stream("/Type /XObject /Subtype /Image /Interpolate true /Width 40 /Height 20 /ColorSpace /DeviceGray /BitsPerComponent 8",
                         grey_letter(), compress=True)
    blank = fx.stream(GREY_HEAD, grey_letter(blank=True), compress=True)
    [reason] = checks.ink(one_picture(original), one_picture(blank, original), LETTER_MUST, LETTER_MAY, 0)
    assert reason.endswith("still stores 100 of the 100 ink pixels of 'Jane Roe'")


def stored_left(reasons: list[str]) -> list[str]:
    return [reason for reason in reasons if reason.startswith("the stream at byte") and "still stores" in reason]


def with_more_ink(picture: "fx.Image.Image") -> "fx.Image.Image":
    """The letter, and another one outside every region, as a page has other words."""
    more = picture.copy()
    more.paste(picture.crop((0, 0, 12, 12)), (20, 4))
    return more


def test_a_kept_copy_is_found_whatever_else_it_changed():
    letter_grey = letter(GREY).convert("L")
    blank = fx.stream(GREY_HEAD, grey_letter(blank=True), compress=True)
    # One paper pixel changed in the copy.
    nudged = letter_grey.copy()
    nudged.putpixel((30, 15), 244)
    source = one_picture(fx.stream(GREY_HEAD, letter_grey.tobytes(), compress=True))
    assert stored_left(checks.ink(source, one_picture(blank, fx.stream(GREY_HEAD, nudged.tobytes(), compress=True)), LETTER_MUST, LETTER_MAY, 0))
    # Only the value's slice kept, on paper, as a crop or an overlay layer would hold it.
    crop = fx.Image.new("L", (40, 20), fx.PAPER)
    crop.paste(letter_grey.crop((0, 0, 12, 12)), (0, 0))
    assert stored_left(checks.ink(source, one_picture(blank, fx.stream(GREY_HEAD, crop.tobytes(), compress=True)), LETTER_MUST, LETTER_MAY, 0))
    # A JPEG original, and a copy of it written again at quality 90.
    jpeg_head = GREY_HEAD + " /Filter /DCTDecode"
    original = fx.jpeg_bytes(letter_grey)
    copy = fx.jpeg_bytes(fx.decoded(original), 90)
    jpeg_blank = fx.jpeg_bytes(fx.Image.frombytes("L", (40, 20), grey_letter(blank=True)))
    source = one_picture(fx.stream(jpeg_head, original))
    assert stored_left(checks.ink(source, one_picture(fx.stream(jpeg_head, jpeg_blank), fx.stream(jpeg_head, copy)), LETTER_MUST, LETTER_MAY, 0))
    # A stencil mask of the letter, kept apart: one bit a sample.
    stencil = letter_grey.point(lambda level: 0 if level < 200 else 255).convert("1")
    stencil_head = "/Type /XObject /Subtype /Image /Width 40 /Height 20 /ImageMask true"
    source = one_picture(fx.stream(stencil_head, stencil.tobytes(), compress=True))
    blank_stencil = stencil.copy()
    blank_stencil.paste(1, (0, 0, 12, 12))
    must = [{"value": "Jane Roe", "regions": [{"picture": {"page": 1, "index": 0}, "box": [1, 1, 11, 11]}]}]
    reasons = checks.ink(source, one_picture(fx.stream(stencil_head, blank_stencil.tobytes(), compress=True),
                                             fx.stream(stencil_head, stencil.tobytes())), must, LETTER_MAY, 0)
    assert stored_left(reasons)


def test_a_palette_renumbered_to_hide_the_value_is_found():
    # Index 0 paper, 1 ink. The output maps index 1 to the paper and draws the ink outside every
    # region with a new index 2, so the page looks clean; the region still holds index 1.
    indexes = with_more_ink(letter(GREY)).convert("L").point(lambda level: 0 if level == fx.PAPER else 1)
    head = "/Type /XObject /Subtype /Image /Width 40 /Height 20 /BitsPerComponent 8 /ColorSpace [/Indexed /DeviceRGB {} <{}>]"
    source = one_picture(fx.stream(head.format(1, "F5F5F55A5A5A"), indexes.tobytes(), compress=True))
    renumbered = indexes.copy()
    renumbered.paste(indexes.crop((12, 0, 40, 20)).point(lambda index: 2 * index), (12, 0))
    output = one_picture(fx.stream(head.format(2, "F5F5F5F5F5F55A5A5A"), renumbered.tobytes(), compress=True))
    reasons = checks.ink(source, output, LETTER_MUST, LETTER_MAY, 0)
    assert reasons[0] == "100 of the 100 ink pixels of 'Jane Roe' are left in its regions, more than 0%" and stored_left(reasons)


def test_a_scan_page_kept_whole_beside_its_cleaned_copy_is_found():
    check = ink_of("ocr-tilt-5-degrees")
    source = fx.PHASE_7["ocr-tilt-5.pdf"]()
    cleaned = fx.scan_blanked("ocr-tilt-5.pdf", 1, regions_of(check))
    original = fx.picture_xobject(fx.SCANS["ocr-tilt-5.pdf"][0])
    kept = fx.append_revision(cleaned, 7, original, 8, "/Root 1 0 R")
    [reason] = judge_ink(source, kept, check)
    assert reason.startswith("the stream at byte") and "still stores" in reason


def pages_of(*pictures: bytes) -> bytes:
    """One page for each picture stream, each drawn upright over user space [100 300 300 400]."""
    count = len(pictures)
    objects = [b"<< /Type /Catalog /Pages 2 0 R >>",
               f"<< /Type /Pages /Kids [{' '.join(f'{3 + 3 * at} 0 R' for at in range(count))}] /Count {count} >>".encode()]
    for at, picture in enumerate(pictures):
        objects += [f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im {5 + 3 * at} 0 R >> >> "
                    f"/Contents {4 + 3 * at} 0 R >>".encode(), fx.stream("", b"q 200 0 0 100 100 300 cm /Im Do Q"), picture]
    return fx.write_pdf(objects, "/Root 1 0 R")


def lit(paper: "fx.Image.Image") -> "fx.Image.Image":
    """The letter's ink and edge on `paper` in place of an even grey."""
    picture = paper.copy()
    mask = letter(GREY).convert("L").point(lambda level: 255 if level != fx.PAPER else 0)
    picture.paste(letter(GREY).convert("L"), mask=mask)
    return picture


GRADIENT = fx.Image.linear_gradient("L").rotate(90, expand=True).resize((40, 20)).point(lambda level: 250 - level * 40 // 255)


def test_a_copy_under_uneven_light_written_again_is_found():
    # Paper falling from 250 to 210 across the page; the original a JPEG at quality 90, the copy at 75.
    jpeg_head = GREY_HEAD + " /Filter /DCTDecode"
    original = fx.jpeg_bytes(lit(GRADIENT), 90)
    blank = lit(GRADIENT)
    blank.paste(255, (0, 0, 12, 12))
    copy = fx.jpeg_bytes(fx.decoded(original), 75)
    source = one_picture(fx.stream(jpeg_head, original))
    reasons = checks.ink(source, one_picture(fx.stream(jpeg_head, fx.jpeg_bytes(blank, 90)), fx.stream(jpeg_head, copy)), LETTER_MUST, LETTER_MAY, 0)
    assert stored_left(reasons)


def test_an_earlier_revision_that_blanked_only_another_value_is_found():
    both = with_more_ink(letter(GREY)).convert("L")
    other_gone, all_gone = both.copy(), both.copy()
    other_gone.paste(255, (20, 4, 32, 16))
    all_gone.paste(255, (20, 4, 32, 16))
    all_gone.paste(255, (0, 0, 12, 12))
    may = LETTER_MAY + [{"picture": {"page": 1, "index": 0}, "box": [20, 4, 32, 16]}]
    source = one_picture(fx.stream(GREY_HEAD, both.tobytes(), compress=True))
    earlier = one_picture(fx.stream(GREY_HEAD, other_gone.tobytes(), compress=True))
    revised = fx.append_revision(earlier, 6, fx.stream(GREY_HEAD, all_gone.tobytes(), compress=True), 7, "/Root 1 0 R")
    assert stored_left(checks.ink(source, revised, LETTER_MUST, may, 0))


def test_another_page_under_the_same_light_or_shading_is_not_taken_for_the_page_cleaned():
    shaded = fx.Image.new("L", (40, 20), 255)
    shaded.paste(225, (0, 0, 40, 12))
    for paper in (GRADIENT, shaded):
        page_1 = lit(paper)
        # Page 2: other ink at the value's place, on the same paper.
        page_2 = paper.copy()
        page_2.paste(90, (3, 2, 5, 10))
        page_2.paste(90, (6, 6, 12, 8))
        cleaned = page_1.copy()
        cleaned.paste(255, (0, 0, 12, 12))
        stream = lambda picture: fx.stream(GREY_HEAD, picture.tobytes(), compress=True)
        assert checks.ink(pages_of(stream(page_1), stream(page_2)), pages_of(stream(cleaned), stream(page_2)), LETTER_MUST, LETTER_MAY, 0) == []


def test_a_crop_of_the_value_on_another_fill_is_found():
    letter_grey = letter(GREY).convert("L")
    crop = fx.Image.new("L", (40, 20), 255)
    crop.paste(letter_grey.crop((0, 0, 12, 12)), (0, 0))
    source = one_picture(fx.stream(GREY_HEAD, letter_grey.tobytes(), compress=True))
    blank = fx.stream(GREY_HEAD, grey_letter(blank=True), compress=True)
    assert stored_left(checks.ink(source, one_picture(blank, fx.stream(GREY_HEAD, crop.tobytes(), compress=True)), LETTER_MUST, LETTER_MAY, 0))


def test_an_earlier_revision_that_blanked_a_neighbour_whose_slice_meets_the_value_is_found():
    # Value A's ink at (2, 2)-(10, 10), value B's beside it; B's slice reaches into A's box.
    picture = letter(GREY).convert("L")
    picture.paste(picture.crop((1, 1, 11, 11)), (15, 1))
    must = [{"value": "A", "regions": [{"picture": {"page": 1, "index": 0}, "box": [1, 1, 11, 11]}]},
            {"value": "B", "regions": [{"picture": {"page": 1, "index": 0}, "box": [14, 1, 26, 11]}]}]
    may = [{"picture": {"page": 1, "index": 0}, "box": [0, 0, 13, 12]}, {"picture": {"page": 1, "index": 0}, "box": [10, 0, 30, 12]}]
    neighbour_gone, all_gone = picture.copy(), picture.copy()
    neighbour_gone.paste(255, (12, 0, 30, 12))
    all_gone.paste(255, (0, 0, 30, 12))
    source = one_picture(fx.stream(GREY_HEAD, picture.tobytes(), compress=True))
    earlier = one_picture(fx.stream(GREY_HEAD, neighbour_gone.tobytes(), compress=True))
    revised = fx.append_revision(earlier, 6, fx.stream(GREY_HEAD, all_gone.tobytes(), compress=True), 7, "/Root 1 0 R")
    assert any("of 'A'" in reason for reason in stored_left(checks.ink(source, revised, must, may, 0)))


def test_a_copy_repainted_around_the_letters_or_cropped_to_them_is_found():
    letter_grey = letter(GREY).convert("L")
    source = one_picture(fx.stream(GREY_HEAD, letter_grey.tobytes(), compress=True))
    blank = fx.stream(GREY_HEAD, grey_letter(blank=True), compress=True)
    repainted = letter_grey.copy()
    for fill in (255, 200):
        repainted.paste(fill, (0, 0, 12, 1))
        repainted.paste(fill, (0, 11, 12, 12))
        repainted.paste(fill, (0, 0, 1, 12))
        repainted.paste(fill, (11, 0, 12, 12))
        assert stored_left(checks.ink(source, one_picture(blank, fx.stream(GREY_HEAD, repainted.tobytes(), compress=True)), LETTER_MUST, LETTER_MAY, 0))
    cropped = fx.Image.new("L", (40, 20), 255)
    cropped.paste(letter_grey.crop((2, 2, 10, 10)), (2, 2))
    assert stored_left(checks.ink(source, one_picture(blank, fx.stream(GREY_HEAD, cropped.tobytes(), compress=True)), LETTER_MUST, LETTER_MAY, 0))


def test_a_copy_under_steep_light_written_again_is_found():
    # Paper falling from 250 to 190 across the page; the letter in the middle; quality 95, then 85.
    steep = fx.Image.linear_gradient("L").rotate(90, expand=True).resize((40, 20)).point(lambda level: 250 - level * 60 // 255)
    moved = lambda box: [box[0] + 10, box[1], box[2] + 10, box[3]]
    must = [{"value": "Jane Roe", "regions": [{"picture": {"page": 1, "index": 0}, "box": moved([1, 1, 11, 11])}]}]
    may = [{"picture": {"page": 1, "index": 0}, "box": moved([0, 0, 12, 12])}]
    picture = steep.copy()
    mask = letter(GREY).convert("L").point(lambda level: 255 if level != fx.PAPER else 0).crop((0, 0, 30, 20))
    picture.paste(letter(GREY).convert("L").crop((0, 0, 30, 20)), (10, 0), mask)
    jpeg_head = GREY_HEAD + " /Filter /DCTDecode"
    original = fx.jpeg_bytes(picture, 95)
    blank = fx.decoded(original)
    blank.paste(255, (10, 0, 22, 12))
    source = one_picture(fx.stream(jpeg_head, original))
    reasons = checks.ink(source, one_picture(fx.stream(jpeg_head, fx.jpeg_bytes(blank, 95)), fx.stream(jpeg_head, fx.jpeg_bytes(fx.decoded(original), 85))), must, may, 0)
    assert stored_left(reasons)


def test_ink_what_covers_it_leaves_where_it_was_counts_as_left():
    # Light letters on a dark fill blanked white, and black letters under a black box with a white
    # label: under the cover the ink is as it was, which can't be told from ink left, so it fails
    # closed. The fixtures' colour rule keeps their ink from either case.
    picture = fx.Image.new("L", (40, 20), 255)
    picture.paste(60, (0, 0, 30, 16))
    picture.paste(250, (3, 3, 11, 11))
    blanked = picture.copy()
    blanked.paste(255, (0, 0, 12, 12))
    must = [{"value": "A", "regions": [{"picture": {"page": 1, "index": 0}, "box": [2, 2, 12, 12]}]}]
    may = [{"picture": {"page": 1, "index": 0}, "box": [0, 0, 12, 12]}]
    stream = lambda each: fx.stream(GREY_HEAD, each.tobytes(), compress=True)
    assert checks.ink(one_picture(stream(picture)), one_picture(stream(blanked)), must, may, 0)[0].startswith("64 of the 64 ink pixels of 'A' are left")
    digits = fx.Image.new("L", (40, 20), 255)
    digits.paste(0, (3, 3, 5, 11))
    digits.paste(0, (7, 3, 9, 11))
    boxed = digits.copy()
    boxed.paste(0, (0, 0, 12, 12))
    boxed.paste(255, (5, 5, 7, 9))
    check = {"must": [{"value": "11", "regions": [{"box": [2, 2, 10, 12]}]}], "may": [{"box": [0, 0, 12, 12]}], "outside": 0, "tolerance": 0}
    png = lambda each: fx.plain(each.convert("RGB"), "png")
    assert judge_image(png(digits), png(boxed), check)[0].startswith("32 of the 32 ink pixels of '11' are left")

def test_letters_recoloured_a_little_are_left():
    # An H at 90 on 245, its letters made 60: they moved by less than half their contrast with the
    # paper, and still show.
    picture = fx.Image.new("L", (40, 20), 245)
    picture.paste(90, (3, 3, 5, 11))
    picture.paste(90, (9, 3, 11, 11))
    picture.paste(90, (5, 6, 9, 8))
    recoloured = picture.point(lambda level: 60 if level == 90 else level)
    must = [{"value": "H", "regions": [{"picture": {"page": 1, "index": 0}, "box": [2, 2, 12, 12]}]}]
    may = [{"picture": {"page": 1, "index": 0}, "box": [0, 0, 12, 12]}]
    stream = lambda each: fx.stream(GREY_HEAD, each.tobytes(), compress=True)
    assert checks.ink(one_picture(stream(picture)), one_picture(stream(recoloured)), must, may, 0)[0].startswith("40 of the 40 ink pixels of 'H' are left")


def test_a_blank_that_reaches_only_some_rows_leaves_the_rest():
    picture = one_picture(fx.stream(GREY_HEAD, grey_letter(), compress=True))
    short = letter(GREY).convert("L")
    short.paste(255, (0, 0, 12, 6))
    reasons = checks.ink(picture, one_picture(fx.stream(GREY_HEAD, short.tobytes(), compress=True)), LETTER_MUST, LETTER_MAY, 0)
    assert reasons[0] == "50 of the 100 ink pixels of 'Jane Roe' are left in its regions, more than 0%"


def test_an_earlier_revision_blanked_around_light_letters_still_holds_them():
    # Light letters on a dark fill. The drawn picture is boxed black; an earlier revision blanked the
    # fill white around the letters, which keep their own samples there.
    picture = fx.Image.new("L", (40, 20), 255)
    picture.paste(60, (0, 0, 30, 16))
    picture.paste(250, (3, 3, 11, 11))
    blanked, boxed = picture.copy(), picture.copy()
    blanked.paste(255, (0, 0, 12, 12))
    blanked.paste(250, (3, 3, 11, 11))
    boxed.paste(0, (0, 0, 12, 12))
    must = [{"value": "A", "regions": [{"picture": {"page": 1, "index": 0}, "box": [2, 2, 12, 12]}]}]
    may = [{"picture": {"page": 1, "index": 0}, "box": [0, 0, 12, 12]}]
    stream = lambda each: fx.stream(GREY_HEAD, each.tobytes(), compress=True)
    revised = fx.append_revision(one_picture(stream(blanked)), 6, stream(boxed), 7, "/Root 1 0 R")
    assert stored_left(checks.ink(one_picture(stream(picture)), revised, must, may, 0))

def test_a_copy_written_again_at_a_low_jpeg_quality_is_found():
    check = ink_of("ocr-scan-name-on-page-2")
    page = fx.OCR_SCAN[0]
    value = page.values[0]
    must = [{"value": value, "regions": [{"picture": {"page": 1, "index": 0}, "box": box} for box in page.must(value)]}]
    may = [{"picture": {"page": 1, "index": 0}, "box": box} for box in page.may(value)]
    source = fx.scan_pdf([fx.ScanPage(page)])
    cleaned = fx.scan_pdf([fx.ScanPage(page, blank=tuple(tuple(box) for box in page.may(value)))])
    for quality in (60, 30):
        copy = fx.stream(GREY_HEAD.replace("40", str(page.size[0])).replace("20", str(page.size[1])) + " /Filter /DCTDecode",
                         fx.jpeg_bytes(page.picture(), quality))
        kept = fx.append_revision(cleaned, 7, copy, 8, "/Root 1 0 R")
        assert stored_left(checks.ink(source, kept, must, may, 0)), quality


def test_another_indexed_page_is_not_taken_for_the_page_cleaned():
    head = "/Type /XObject /Subtype /Image /Width 40 /Height 20 /BitsPerComponent 8 /ColorSpace [/Indexed /DeviceGray 1 <F55A>]"
    indexes = lambda picture: picture.point(lambda level: 0 if level == fx.PAPER else 1).tobytes()
    page_1 = letter(GREY).convert("L").point(lambda level: fx.PAPER if level == fx.PAPER else 90)
    page_2 = fx.Image.new("L", (40, 20), fx.PAPER)
    page_2.paste(90, (3, 2, 5, 10))
    page_2.paste(90, (6, 6, 12, 8))
    cleaned = page_1.copy()
    cleaned.paste(fx.PAPER, (0, 0, 12, 12))
    stream = lambda picture: fx.stream(head, indexes(picture), compress=True)
    assert checks.ink(pages_of(stream(page_1), stream(page_2)), pages_of(stream(cleaned), stream(page_2)), LETTER_MUST, LETTER_MAY, 0) == []


def test_a_colour_jpeg_copy_with_its_chroma_subsampled_is_found():
    page = fx.SCANS["ocr-scan.pdf"][2]
    value = page.sheet.values[0]
    must = [{"value": value, "regions": [{"picture": {"page": 1, "index": 0}, "box": box} for box in page.sheet.must(value)]}]
    may = [{"picture": {"page": 1, "index": 0}, "box": box} for box in page.sheet.may(value)]
    source = fx.scan_pdf([page])
    cleaned = fx.scan_pdf([fx.ScanPage(page.sheet, "jpeg", blank=tuple(tuple(box) for box in page.sheet.may(value)))])
    original = fx.decoded(fx.jpeg_bytes(fx.coloured(page.sheet.picture())))
    w, h = page.sheet.size
    for quality in (95, 75):
        copy = fx.stream(f"/Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode",
                         fx.jpeg_bytes(original, quality, subsampling=2))
        assert stored_left(checks.ink(source, fx.append_revision(cleaned, 7, copy, 8, "/Root 1 0 R"), must, may, 0)), quality


def test_ink_finds_a_picture_gone_or_resized():
    check = ink_of("ocr-tilt-5-degrees")
    source = fx.PHASE_7["ocr-tilt-5.pdf"]()
    assert judge_ink(source, fx.one_word(cleaned=True), check) == ["the output has no picture 0 on page 1"]


def reddest(picture: "fx.Image.Image") -> tuple[float, float]:
    """The middle of the red pixels, as a share of the picture's width and height."""
    red = [(x + 0.5, y + 0.5) for y in range(picture.height) for x in range(picture.width)
           if picture.getpixel((x, y))[0] - picture.getpixel((x, y))[1] > 100]
    return sum(x for x, _ in red) / len(red) / picture.width, sum(y for _, y in red) / len(red) / picture.height


def test_upright_turns_a_picture_as_the_page_draws_it():
    # A 3 x 2 picture with one red pixel, drawn in each of the eight ways a quarter turn and a mirror
    # can place it: the upright picture has its red pixel where PDFium draws it on the page.
    picture = fx.Image.new("RGB", (3, 2), (200, 200, 200))
    picture.putpixel((0, 0), (255, 0, 0))
    for a, b, c, d in [(30, 0, 0, 20), (-30, 0, 0, 20), (30, 0, 0, -20), (-30, 0, 0, -20),
                       (0, 30, 20, 0), (0, -30, 20, 0), (0, 30, -20, 0), (0, -30, -20, 0)]:
        page = fx.write_pdf(
            fx.page_objects("/MediaBox [-40 -40 40 40]", fx.stream("", f"q {a} {b} {c} {d} 0 0 cm /Im Do Q".encode()), "/XObject << /Im 6 0 R >>")
            + [fx.image_stream(picture.tobytes(), (3, 2))], "/Root 1 0 R")
        drawn = checks.renders(page)[0]
        drawn = drawn.crop(drawn.convert("L").point(lambda level: 255 if level < 250 else 0).getbbox())
        turned = checks.upright(picture, (a, b, c, d, 0, 0))
        assert turned.size[0] / turned.size[1] == pytest.approx(drawn.size[0] / drawn.size[1], rel=0.1), (a, b, c, d)
        assert reddest(turned) == pytest.approx(reddest(drawn), abs=0.15), (a, b, c, d)


def image_ink_of(entry_id: str) -> dict:
    return next(check for check in OCR_ENTRIES[entry_id]["checks"] if check["check"] == "image-ink")


def judge_image(source: bytes, output: bytes, check: dict) -> list[str]:
    return checks.image_ink(source, output, check["must"], check["may"], check["outside"], check["tolerance"])


# Pillow's JPEG writer at quality 95 moves pixels by up to 24 levels outside the regions of the blue
# ink's picture, more than MuPDF's writer, whose 21 slice S8 measured for the entries.
PILLOW_JPEG_OUTSIDE = 25


def test_image_ink_passes_each_format_written_anew_with_the_slices_blanked_and_fails_it_as_it_came():
    for kind in ("png", "jpeg", "webp"):
        check, source = image_ink_of(f"picture-meta-{kind}"), fx.picture_meta(kind)
        written = check | {"outside": PILLOW_JPEG_OUTSIDE} if kind == "jpeg" else check
        assert judge_image(source, fx.picture_meta(kind, cleaned=True), written) == [], kind
        assert judge_image(source, source, check)[0].endswith("are left in its regions, more than 0%"), kind


def test_image_ink_finds_a_one_percent_veil_on_a_png():
    check, source = image_ink_of("picture-meta-png"), fx.picture_meta("png")
    pixels = checks.images.pixels(source)
    for box in regions_of(check):
        veiled(0.01, checks.pixel_span(box))(pixels)
    assert judge_image(source, fx.plain(pixels, "png"), check)[0].endswith(
        "ink pixels of 'Gideon Ferreira-Lowe' are left in its regions, more than 0%")


def drawn_over(fill: tuple[int, int, int], text: str, colour: tuple[int, int, int]):
    """The value's slices filled, and `text` drawn over them anti-aliased, as Pseudonymise draws a
    stand-in into an image file's pixels, or Redact a box with its label."""
    sheet, value = fx.PICTURE_META, fx.PICTURE_META.values[0]
    def draw(picture):
        picture.paste(fill, mask=fx.mask_of(sheet.size, sheet.may(value)))
        x0, y0, x1, y1 = fx.select_box(sheet, value, 1)
        fx.ImageDraw.Draw(picture).text((x0 + 2, (y0 + y1) / 2), text, font=fx.ImageFont.load_default(size=int(y1 - y0) - 4), fill=colour, anchor="lm")
        return picture
    return draw


def test_image_ink_passes_a_stand_in_or_a_labelled_box_drawn_into_the_pixels():
    check, source = image_ink_of("picture-meta-png"), fx.picture_meta("png")
    stand_in = fx.plain(drawn_over((255, 255, 255), "PERSON_1", (0, 0, 0))(checks.images.pixels(source)), "png")
    assert judge_image(source, stand_in, check) == []
    labelled = fx.plain(drawn_over((0, 0, 0), "PERSON", (255, 255, 255))(checks.images.pixels(source)), "png")
    # One anti-aliased pixel of the label happens to be within 3 levels of a faint edge of the ink,
    # 17 levels from the paper: drawn text can match ink by chance, which a tolerance of 0 refuses.
    assert judge_image(source, labelled, check) == ["1 of the 2020 ink pixels of 'Gideon Ferreira-Lowe' are left in its regions, more than 0%"]
    assert judge_image(source, labelled, check | {"tolerance": 0.01}) == []


def test_image_ink_judges_outside_within_its_own_levels():
    check = image_ink_of("picture-meta-jpeg")
    source, cleaned = fx.picture_meta("jpeg"), fx.picture_meta("jpeg", cleaned=True)
    assert judge_image(source, cleaned, check | {"outside": 0})[0].endswith("changed outside its regions")
    assert judge_image(source, cleaned, check | {"outside": PILLOW_JPEG_OUTSIDE}) == []


def test_image_ink_judges_the_colour_of_transparent_pixels():
    check = image_ink_of("picture-alpha-png")
    for kind in ("png", "webp"):
        source = fx.PHASE_7[f"picture-alpha.{kind}"]()
        with fx.Image.open(fx.io.BytesIO(source)) as picture:
            flattened = fx.Image.new("RGB", picture.size, (255, 255, 255))
            flattened.paste(picture.convert("RGB"), mask=picture.getchannel("A"))
        # Flattened onto white, as the app reads a picture with transparency, the hidden value is gone.
        assert judge_image(source, fx.plain(flattened, kind), check) == [], kind
        assert judge_image(source, source, check)[0].endswith("are left in its regions, more than 0%"), kind


def test_image_ink_reads_regions_in_upright_pixels():
    check = image_ink_of("picture-sideways-jpeg")
    source = fx.picture_sideways()
    upright = checks.images.pixels(source)
    written = fx.plain(fx.blanked(upright, [region["box"] for region in check["may"]], (255, 255, 255)), "jpeg")
    assert judge_image(source, written, check | {"outside": PILLOW_JPEG_OUTSIDE}) == []
    # Written sideways, as it was stored, the picture is the wrong size.
    stored = fx.plain(fx.decoded(source), "jpeg")
    assert judge_image(source, stored, check) == ["picture 0 of page 1 is (280, 560) pixels, not (560, 280)"]


def test_image_data_passes_what_the_encoders_write_and_nothing_else():
    for kind in ("png", "jpeg", "webp"):
        assert checks.image_data(fx.picture_meta(kind, cleaned=True)) == [], kind


def test_image_data_finds_every_piece_of_metadata_and_bytes_after_the_end():
    assert checks.image_data(fx.picture_meta("png")) == [
        "the output holds a 'iCCP' chunk", "the output holds a 'tEXt' chunk", "the output holds a 'eXIf' chunk",
        "the output holds 14 bytes after its end"]
    assert checks.image_data(fx.picture_meta("jpeg")) == [
        "the output holds an APP1 segment", "the output holds an APP2 segment", "the output holds a comment segment",
        "the output holds 14 bytes after its end"]
    assert checks.image_data(fx.picture_meta("webp")) == [
        "the output holds a 'ICCP' chunk", "the output holds a 'EXIF' chunk", "the output holds a 'XMP ' chunk",
        "the output holds 14 bytes after its end"]
    assert checks.image_data(fx.picture_sideways()) == ["the output holds an APP1 segment"]


def jfif(thumbnail: tuple[int, int] = (0, 0)) -> bytes:
    """A JPEG of the cleaned picture whose JFIF header is replaced by one with a thumbnail of that size."""
    jpeg = fx.picture_meta("jpeg", cleaned=True)
    w, h = thumbnail
    body = b"JFIF\x00\x01\x01\x01\x00\x60\x00\x60" + bytes([w, h]) + bytes(3 * w * h)
    return jpeg[:2] + fx.segment(0xE0, body) + jpeg[4 + int.from_bytes(jpeg[4:6], "big"):]


def test_image_data_keeps_a_bare_jfif_header_alone():
    assert checks.image_data(jfif()) == []
    assert checks.image_data(jfif((2, 1))) == ["the output holds an APP0 segment"]
    adobe = fx.segment(0xEE, b"Adobe\x00\x64\x00\x00\x00\x00\x01")
    after_jfif = 4 + int.from_bytes(jfif()[4:6], "big")
    assert checks.image_data(jfif()[:after_jfif] + adobe + jfif()[after_jfif:]) == ["the output holds an Adobe APP14 segment"]
    other = fx.segment(0xEE, b"Other 4400 7304")
    assert checks.image_data(jfif()[:after_jfif] + other + jfif()[after_jfif:]) == ["the output holds an APP14 segment"]


def test_image_data_finds_the_colour_profile_chrome_writes():
    # Chrome's lossless WebP: VP8X, ICCP and VP8L. The app cuts ICCP; left, it is found.
    webp = fx.picture_meta("webp", cleaned=True)
    simple = webp[12:]
    profile = fx.colour_profile()
    chunks = (b"VP8X" + (10).to_bytes(4, "little") + bytes([0x20, 0, 0, 0]) + (639).to_bytes(3, "little") + (239).to_bytes(3, "little")
              + b"ICCP" + len(profile).to_bytes(4, "little") + profile + simple)
    assert checks.image_data(b"RIFF" + (4 + len(chunks)).to_bytes(4, "little") + b"WEBP" + chunks) == ["the output holds a 'ICCP' chunk"]


def test_a_check_given_the_wrong_kind_of_file_says_so(tmp_path):
    from oracle.__main__ import run

    image, pdf = tmp_path / "picture.png", tmp_path / "page.pdf"
    image.write_bytes(fx.picture_meta("png", cleaned=True))
    pdf.write_bytes(fx.one_word(cleaned=True))
    assert run({"input": str(image), "output": str(image), "checks": [{"check": "metadata"}]}) == [
        "metadata judges a pdf file, and the input or the output is not one"]
    assert run({"input": str(pdf), "output": str(pdf), "checks": [{"check": "image-data"}]}) == [
        "image-data judges a image file, and the input or the output is not one"]


def test_image_pixels_reads_sixteen_bits_as_eight():
    out = fx.io.BytesIO()
    fx.Image.new("I;16", (4, 2), 40000).save(out, "PNG")
    assert checks.images.pixels(out.getvalue()).getpixel((0, 0)) == (155, 155, 155)


def test_image_pixels_follow_chrome_on_an_orientation_tag_turning_a_png_and_not_a_webp():
    for kind, size in (("png", (560, 220)), ("webp", (220, 560))):
        assert checks.images.pixels(fx.picture_orientation(kind)).size == size, kind
    check = image_ink_of("picture-orientation-png")
    source = fx.picture_orientation("png")
    upright = fx.plain(fx.blanked(checks.images.pixels(source), [region["box"] for region in check["may"]], (255, 255, 255)), "png")
    assert judge_image(source, upright, check) == []


def test_image_pixels_convert_a_display_p3_input_to_srgb_by_its_profile():
    for kind in ("png", "webp"):
        source = fx.picture_p3(kind)
        with fx.Image.open(fx.io.BytesIO(source)) as picture:
            stored = picture.convert("RGB").getpixel((5, 5))
        # The paper as drawn, in sRGB, is stored as other numbers in Display P3.
        assert stored != fx.PHOTO_PAPER, kind
        assert checks.images.pixels(source).getpixel((5, 5)) == fx.PHOTO_PAPER, kind
        check = image_ink_of(f"picture-p3-{kind}")
        cleaned = fx.plain(fx.blanked(checks.images.pixels(source), [region["box"] for region in check["may"]], (255, 255, 255)), kind)
        assert judge_image(source, cleaned, check) == [], kind
        # Read without its profile, the input's paper is a picture changed all over.
        assert judge_image(source, fx.plain(fx.decoded(source), kind), check | {"outside": 0})[-1].endswith("changed outside its regions"), kind


LETTER = "Dear Rajesh Sharma,\r\n> PAN\u200b ABCPS1234F\u00e9\n\n".encode()
HIDDEN = [{"at": [5, 18], "put": "PERSON_1"}, {"at": [LETTER.index(b"ABCPS"), LETTER.index(b"ABCPS") + 10], "put": "PAN_1"}]
CLEANED = "Dear PERSON_1,\r\n> PAN\u200b PAN_1\u00e9\n\n".encode()


def test_text_exact_passes_on_the_source_with_each_range_replaced():
    assert text.exact(LETTER, CLEANED, HIDDEN) == []


@pytest.mark.parametrize(("output", "at"), [
    (LETTER, 5),
    (CLEANED.replace(b"PERSON_1,", b"PERSON_1 Sharma,"), 13),
    (CLEANED.replace(b"PAN_1", b"PAN_2"), 29),
    (CLEANED.replace(b"PAN_1", b""), 25),
    # What is not hidden changed: a line end, an invisible character, an accent, a line at the end, a space.
    (CLEANED.replace(b"\r\n", b"\n"), 14),
    (CLEANED.replace("\u200b".encode(), b""), 21),
    (CLEANED.replace("\u00e9".encode(), "e\u0301".encode()), 30),
    (CLEANED[:-1], 33),
    (CLEANED + b" ", 34),
    (b"", 0),
])
def test_text_exact_fails_from_the_first_byte_that_is_not_as_expected(output: bytes, at: int):
    [reason] = text.exact(LETTER, output, HIDDEN)
    assert f"from byte {at} on" in reason


@pytest.mark.parametrize("ranges", [[{"at": [5, 99], "put": ""}], [{"at": [5, 5], "put": ""}], [{"at": [5, 18], "put": ""}, {"at": [10, 20], "put": ""}]])
def test_text_exact_fails_on_ranges_that_are_not_in_the_file_in_order(ranges: list[dict]):
    [reason] = text.exact(LETTER, CLEANED, ranges)
    assert "is not in the file, in order and apart" in reason


def test_text_absent_passes_once_no_value_is_left():
    assert text.absent(CLEANED, ["Rajesh Sharma", "ABCPS1234F"]) == []


@pytest.mark.parametrize("left", [
    "Rajesh Sharma", "RAJESH SHARMA", "Ra\u200bjesh Sharma", "Rajesh\u200bSharma", "Raj\u00adesh\u00a0Sharma", "Rajesh\n>> Sharma",
    "Rajesh\r\n> > Sharma", "R\u00e1jesh Sharma", "Ra\u0301jesh Sharma", "Rajesh \u202aSharma\u202c", "R a j e s h Sharma",
    "\uff32ajesh Sharma", "Rajesh\u3164Sharma",
])
def test_text_absent_finds_a_value_however_it_is_broken_up(left: str):
    assert text.absent(f"Dear {left}, reply".encode(), ["Rajesh Sharma"]) == ["'Rajesh Sharma' is in the output"]


def test_text_absent_fails_on_a_value_that_folds_to_nothing():
    assert text.absent(b"anything", ["\u200b"]) == ["'\\u200b' has nothing to look for"]


def test_a_text_check_judges_plain_texts_only(tmp_path):
    from oracle.__main__ import run

    letter, broken, pdf = tmp_path / "letter.txt", tmp_path / "broken.txt", tmp_path / "letter.pdf"
    letter.write_bytes(LETTER)
    broken.write_bytes(LETTER[:-3])
    pdf.write_bytes(fx.one_word())
    utf16 = tmp_path / "utf16.txt"
    utf16.write_bytes("Dear".encode("utf-16-le"))
    checks = [{"check": "text-absent", "values": ["Meera"]}]
    assert run({"input": str(letter), "output": str(letter), "checks": checks}) == []
    for output in (broken, pdf, utf16):
        assert run({"input": str(letter), "output": str(output), "checks": checks}) == ["text-absent judges a text file, and the input or the output is not one"]
    assert run({"input": str(letter), "output": str(letter), "checks": [{"check": "metadata"}]}) == ["metadata judges a pdf file, and the input or the output is not one"]
