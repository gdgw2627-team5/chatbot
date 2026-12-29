from itertools import pairwise

import pytest
import yaml
from conftest import DUMMY_DATA, load_page

from chunker import ChunkSettings, chunk_blocks, estimate_tokens
from extract import Block, extract
from ingest import CHUNK_SETTINGS

SMALL = ChunkSettings(min_tokens=250, max_tokens=300, overlap_tokens=40)


def _dummy_pages() -> list:
    path = DUMMY_DATA.parent / "sources.dummy.yaml"
    sources = yaml.safe_load(path.read_text(encoding="utf-8"))
    return [
        pytest.param(source, id=source["url"].split(":8765/")[1])
        for source in sources["sources"]
        if "/blocked/" not in source["url"]
    ]


def _chunks(source: dict, settings: ChunkSettings) -> list[str]:
    path = source["url"].split(":8765/")[1]
    page = extract(
        load_page(path),
        source.get("selector", "main"),
        tuple(source.get("exclude", [])),
    )
    return chunk_blocks(source["title"], page.blocks, settings)


def _body(chunk: str) -> list[str]:
    return [line for line in chunk.split("\n")[1:] if not line.startswith("# ")]


def test_estimate_tokens():
    assert estimate_tokens("あいう") == 3
    assert estimate_tokens("abcd") == 1
    assert estimate_tokens("abcde") == 2


@pytest.mark.parametrize("settings", [CHUNK_SETTINGS, SMALL], ids=["real", "small"])
@pytest.mark.parametrize("source", _dummy_pages())
def test_chunks_fit_and_start_with_the_title(source, settings):
    chunks = _chunks(source, settings)
    assert chunks
    for chunk in chunks:
        assert estimate_tokens(chunk) <= settings.max_tokens
        assert chunk.split("\n")[0] == source["title"]


def test_neighbouring_chunks_overlap():
    source = next(p.values[0] for p in _dummy_pages() if "stay-extension" in p.id)
    chunks = _chunks(source, SMALL)
    assert len(chunks) > 2
    assert any(
        _body(after) and _body(after)[0] in before for before, after in pairwise(chunks)
    )


def test_split_table_row_repeats_its_subject():
    row = Block(
        ("Fees",), "Name: Alpha | Detail: " + "word " * 900, True, "Name: Alpha"
    )
    chunks = chunk_blocks("Title", [row], CHUNK_SETTINGS)
    assert len(chunks) > 1
    assert all(chunk.split("\n")[1] == "# Fees > Name: Alpha" for chunk in chunks)


def test_chunking_is_deterministic():
    source = next(p.values[0] for p in _dummy_pages() if "pension" in p.id)
    assert _chunks(source, CHUNK_SETTINGS) == _chunks(source, CHUNK_SETTINGS)


@pytest.mark.parametrize(
    "sizes",
    [(100, 200, 20), (500, 800, 800), (500, 800, -1)],
    ids=["no-room-for-text", "overlap-too-big", "negative-overlap"],
)
def test_impossible_settings_are_refused(sizes):
    with pytest.raises(ValueError):
        ChunkSettings(*sizes)
