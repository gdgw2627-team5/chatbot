import sys
from unittest.mock import Mock

import pytest
from conftest import DUMMY_DATA

import config
import ingest
import store
from models import Chunk, IngestError
from sources import load_sources


def test_chunk_hash_depends_on_url_and_text():
    chunk = Chunk.create("https://a.example/", "text")
    assert chunk == Chunk.create("https://a.example/", "text")
    assert chunk.hash != Chunk.create("https://b.example/", "text").hash
    assert chunk.hash != Chunk.create("https://a.example/", "other").hash


def test_default_sources_are_the_official_pages():
    assert ingest.DEFAULT_SOURCES.name == "sources.yaml"
    _, dummy = load_sources(ingest.DEFAULT_SOURCES)
    assert not dummy


def test_dry_run_on_the_test_site(serve, tmp_path, monkeypatch, capsys):
    base = serve(DUMMY_DATA)
    sources = (DUMMY_DATA.parent / "sources.dummy.yaml").read_text(encoding="utf-8")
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


URL = "https://a.example/kept"
REMOVED = "https://a.example/removed"


@pytest.fixture
def run_prune(tmp_path, monkeypatch):
    """Run main() with --prune on a file listing only URL. Returns (exit code, deleted)."""

    def run(*flags, stored, error=None):
        path = tmp_path / "sources.yaml"
        path.write_text(
            f"sources: [{{url: '{URL}', title: T, language: en,"
            " license_tag: link_only}]",
            encoding="utf-8",
        )
        deleted = []
        monkeypatch.setattr(config, "setting", lambda name: "value")
        monkeypatch.setattr(store, "connect", lambda *_: Mock(closed=False))
        monkeypatch.setattr(store, "page_counts", lambda _: stored)
        monkeypatch.setattr(store, "delete_pages", lambda _, urls: deleted.extend(urls))
        monkeypatch.setattr(
            ingest,
            "process_source",
            Mock(
                side_effect=error,
                return_value=ingest.SourceResult(None, [Chunk.create(URL, "text")]),
            ),
        )
        monkeypatch.setattr(
            sys, "argv", ["ingest.py", "--sources", str(path), "--prune", *flags]
        )
        return ingest.main(), deleted

    return run


def test_prune_deletes_only_pages_missing_from_the_file(run_prune):
    assert run_prune(stored={URL: 2, REMOVED: 3}) == (0, [REMOVED])


def test_prune_dry_run_only_lists_pages(run_prune, capsys):
    assert run_prune("--dry-run", stored={URL: 2, REMOVED: 3}) == (0, [])
    assert ingest.process_source.call_args.args[2] is None
    assert f"would prune: 3 chunks  {REMOVED}" in capsys.readouterr().out


def test_prune_is_skipped_when_a_source_fails(run_prune, capsys):
    result = run_prune(stored={URL: 2, REMOVED: 3}, error=IngestError("broken"))
    assert result == (1, [])
    assert "not pruning" in capsys.readouterr().out


def test_prune_refuses_a_file_that_shares_no_page(run_prune, capsys):
    assert run_prune(stored={REMOVED: 3}) == (2, [])
    ingest.process_source.assert_not_called()
    assert "refusing to prune" in capsys.readouterr().err


def test_prune_on_an_empty_table(run_prune):
    assert run_prune(stored={}) == (0, [])
