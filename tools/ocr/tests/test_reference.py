"""The reference's own steps, on hand-made inputs whose answers are known, and the committed files
against what the reference draws and ships. The models are not run here: parity.test.ts compares
the port with what they recorded, and `pnpm parity` runs them."""

import base64
import hashlib
import json
import zlib

import numpy as np

from reference import (ASSETS, DICTIONARY, FIXTURE, SELF_TEST, decode, detector_size, order_quad, pictures,
                       self_test_picture, word_quad)


def unpacked(text: str) -> bytes:
    return zlib.decompress(base64.b64decode(text))


def test_the_detector_size_rounds_half_to_even_and_is_at_least_32():
    # 48 / 32 = 1.5 rounds to 2, 80 / 32 = 2.5 to 2, 112 / 32 = 3.5 to 4.
    assert detector_size(48, 80) == (64, 64)
    assert detector_size(112, 10) == (128, 32)
    assert detector_size(203, 517) == (192, 512)


def test_a_box_s_corners_start_top_left_and_go_clockwise():
    corners = np.array([[10.0, 30.0], [10.0, 0.0], [50.0, 0.0], [50.0, 30.0]])
    assert order_quad(corners).tolist() == [[10.0, 0.0], [50.0, 0.0], [50.0, 30.0], [10.0, 30.0]]


def test_decoding_drops_blanks_and_repeats_counts_the_space_in_the_score_and_places_each_word_by_its_steps():
    chars = ["<blank>", "a", "b", " "]
    # Steps: a a _ b _ " " _ a, over a batch 80 wide whose crop takes 64, ten steps of 8.
    best = np.array([1, 1, 0, 2, 0, 3, 0, 1, 0, 0])
    probability = np.array([0.9, 0.8, 0.5, 0.7, 0.5, 0.6, 0.5, 0.4, 0.5, 0.5], np.float32)
    line = decode(best, probability, chars, 80, 64)
    assert line["text"] == "ab a"
    assert abs(line["score"] - (0.9 + 0.7 + 0.6 + 0.4) / 4) < 1e-6
    assert [word for word, _, _ in line["spans"]] == ["ab", "a"]
    assert line["spans"][0][1:] == [0.0, (3 + 1.5) * 8 / 64]
    # Its right edge, (7 + 1.5) × 8 / 64, is past the crop's end, which holds it.
    assert line["spans"][1][1:] == [(7 - 0.5) * 8 / 64, 1.0]


def test_a_word_in_a_turned_crop_runs_down_its_box_with_its_tops_to_the_right():
    assert word_quad(0.25, 0.5, 40, 200, True) == [[40, 50.0], [40, 100.0], [0, 100.0], [0, 50.0]]
    assert word_quad(0.25, 0.5, 200, 40, False) == [[50.0, 0], [100.0, 0], [100.0, 40], [50.0, 40]]


def test_the_committed_fixture_holds_the_pictures_drawn_now_and_names_the_files_shipped():
    fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))
    drawn = {name: np.asarray(picture, np.uint8) for name, picture in pictures()}
    assert [p["name"] for p in fixture["pictures"]] == list(drawn)
    for record in fixture["pictures"]:
        assert unpacked(record["rgb"]) == drawn[record["name"]].tobytes()
    shipped = {path.name: hashlib.sha256(path.read_bytes()).hexdigest() for path in ASSETS.iterdir() if path.suffix in (".onnx", ".txt")}
    assert fixture["models"] == shipped
    assert DICTIONARY.name in shipped


def test_the_self_test_holds_the_picture_drawn_now():
    stored = json.loads(SELF_TEST.read_text(encoding="utf-8"))
    grey = np.asarray(self_test_picture().convert("L"), np.uint8)
    assert (stored["width"], stored["height"]) == (grey.shape[1], grey.shape[0])
    assert unpacked(stored["grey"]) == grey.tobytes()
    assert [w["text"] for w in stored["words"]] == ["Redactorator", "self-test", "42"]
