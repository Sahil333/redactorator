import hashlib

import pytest

from publish import LICENCES, main

MODEL = bytes(range(25))
TOKENIZER = b'{"model": "made up"}'
CONFIG = b"{}"
PIECE = 10  # so that MODEL makes three pieces and TOKENIZER two


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


@pytest.fixture
def publish(tmp_path, capsys, monkeypatch):
    """Runs publish.py on the made-up MODEL, TOKENIZER and CONFIG, in pieces of PIECE bytes;
    returns what it printed."""
    authors = tmp_path / "authors"
    authors.mkdir()
    (authors / "tokenizer.json").write_bytes(TOKENIZER)
    (authors / "tokenizer_config.json").write_bytes(CONFIG)
    (tmp_path / "model.onnx").write_bytes(MODEL)
    monkeypatch.setattr("publish.PIECE_BYTES", PIECE)

    def run():
        main(["--model", str(tmp_path / "model.onnx"), "--tokenizer", str(authors),
              "--out", str(tmp_path / "published")])
        return capsys.readouterr().out

    return run


def test_each_file_is_cut_into_pieces_under_its_hash(publish, tmp_path):
    publish()
    folder = tmp_path / "published" / sha256(MODEL)
    assert sorted(path.name for path in folder.iterdir()) == ["0", "1", "2"]
    assert [(folder / str(n)).read_bytes() for n in range(3)] == [MODEL[:10], MODEL[10:20], MODEL[20:]]
    assert (tmp_path / "published" / sha256(TOKENIZER) / "1").read_bytes() == TOKENIZER[10:]
    assert (tmp_path / "published" / sha256(CONFIG) / "0").read_bytes() == CONFIG


def test_the_licences_are_published_beside_the_pieces(publish, tmp_path):
    publish()
    for licence in LICENCES:
        assert (tmp_path / "published" / licence.name).read_bytes() == licence.read_bytes()


def test_the_printed_field_gives_every_size_and_hash_in_order(publish):
    def file(name, data, pieces):
        return [
            "  {",
            f'    name: "{name}",',
            f"    size: {len(data)},",
            f'    sha256: "{sha256(data)}",',
            "    pieces: [",
            *[f'      {{ size: {len(piece)}, sha256: "{sha256(piece)}" }},' for piece in pieces],
            "    ],",
            "  },",
        ]

    assert publish().splitlines() == [
        "files: [",
        *file("model.onnx", MODEL, [MODEL[:10], MODEL[10:20], MODEL[20:]]),
        *file("tokenizer.json", TOKENIZER, [TOKENIZER[:10], TOKENIZER[10:]]),
        *file("tokenizer_config.json", CONFIG, [CONFIG]),
        "],",
    ]


def test_a_file_that_fills_its_last_piece_has_no_empty_piece(publish, tmp_path, monkeypatch):
    monkeypatch.setattr("publish.PIECE_BYTES", 5)
    publish()
    assert sorted(path.name for path in (tmp_path / "published" / sha256(MODEL)).iterdir()) == ["0", "1", "2", "3", "4"]


def test_a_second_run_replaces_the_first(publish, tmp_path):
    publish()
    (tmp_path / "model.onnx").write_bytes(b"new export")
    publish()
    assert not (tmp_path / "published" / sha256(MODEL)).exists()
    assert (tmp_path / "published" / sha256(b"new export") / "0").read_bytes() == b"new export"
    assert not (tmp_path / "published.new").exists()
    assert not (tmp_path / "published.old").exists()


def test_a_missing_file_stops_it_before_anything_is_written(publish, tmp_path):
    (tmp_path / "authors" / "tokenizer.json").unlink()
    with pytest.raises(SystemExit, match="tokenizer.json"):
        publish()
    assert not (tmp_path / "published").exists()
    assert not (tmp_path / "published.new").exists()


def test_a_run_that_fails_leaves_the_old_pieces_and_the_next_run_clears_its_leftovers(
        publish, tmp_path, monkeypatch):
    publish()
    (tmp_path / "model.onnx").write_bytes(b"new export")
    with monkeypatch.context() as patch:
        patch.setattr("publish.LICENCES", LICENCES + [tmp_path / "missing licence"])  # fails after the pieces
        with pytest.raises(FileNotFoundError):
            publish()
    assert (tmp_path / "published" / sha256(MODEL) / "0").read_bytes() == MODEL[:10]
    assert (tmp_path / "published.new" / sha256(b"new export") / "0").exists()
    publish()
    assert sorted(path.name for path in (tmp_path / "published").iterdir() if not path.is_file()) == sorted(
        [sha256(b"new export"), sha256(TOKENIZER), sha256(CONFIG)])
    assert not (tmp_path / "published.new").exists()
