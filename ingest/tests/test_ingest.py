import sys

from conftest import TESTDATA

import config
import ingest
from models import Chunk


def test_chunk_hash_depends_on_url_and_text():
    chunk = Chunk.create("https://a.example/", "text")
    assert chunk == Chunk.create("https://a.example/", "text")
    assert chunk.hash != Chunk.create("https://b.example/", "text").hash
    assert chunk.hash != Chunk.create("https://a.example/", "other").hash


def test_dry_run_on_the_test_site(serve, tmp_path, monkeypatch, capsys):
    base = serve(TESTDATA)
    sources = (TESTDATA.parent / "sources.yaml").read_text(encoding="utf-8")
    path = tmp_path / "sources.yaml"
    path.write_text(sources.replace("http://127.0.0.1:8765", base), encoding="utf-8")
    monkeypatch.setattr(config, "REQUEST_DELAY_SECONDS", 0)
    monkeypatch.setattr(sys, "argv", ["ingest.py", "--dry-run", "--sources", str(path)])

    assert ingest.main() == 0

    output = capsys.readouterr().out
    assert "skipped: robots.txt disallows" in output
    assert "FAILED" not in output
    assert output.rstrip().endswith(
        "9 chunks from 6 sources (mode=PREVIEW) / 1 skipped, 0 failed"
    )
