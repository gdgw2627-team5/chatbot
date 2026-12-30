import sys
from functools import partial
from unittest.mock import Mock

import pytest
import yaml
from conftest import DUMMY_DATA

import config
import ingest
import store
from fetcher import FetchedPage, RobotsUnavailable
from models import Chunk, IngestError, Source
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
    assert "robots.txt disallows" in output
    assert "FAILED" not in output
    assert output.rstrip().endswith(
        "9 chunks from 6 sources (mode=PREVIEW) / 1 skipped, 0 failed"
    )


@pytest.fixture
def run_dry(tmp_path, monkeypatch, capsys):
    """Dry-run main() on these URLs. Returns (exit code, output)."""

    def run(*urls):
        path = tmp_path / "sources.yaml"
        entries = [
            {"url": url, "title": "T", "language": "en", "license_tag": "link_only"}
            for url in urls
        ]
        path.write_text(yaml.safe_dump({"sources": entries}), encoding="utf-8")
        monkeypatch.setattr(config, "REQUEST_DELAY_SECONDS", 0)
        monkeypatch.setattr(
            sys, "argv", ["ingest.py", "--dry-run", "--sources", str(path)]
        )
        return ingest.main(), capsys.readouterr().out

    return run


PAGE = (200, {"Content-Type": "text/html"}, f"<main><p>{'Some text. ' * 30}</p></main>")


def test_redirect_warns_and_reports_the_final_url(serve_routes, run_dry):
    base, _ = serve_routes({"/old": (301, {"Location": "/new"}, ""), "/new": PAGE})
    code, output = run_dry(f"{base}/old")
    assert code == 0
    assert f"WARNING: {base}/old redirects to {base}/new" in output
    assert f"updated -  {base}/new\n" in output


def test_redirect_to_another_source_fails(serve_routes, run_dry):
    base, _ = serve_routes({"/old": (301, {"Location": "/new"}, ""), "/new": PAGE})
    code, output = run_dry(f"{base}/old", f"{base}/new")
    assert code == 1
    assert "which another source uses" in output
    assert "1 chunks from 1 sources" in output


def test_host_without_readable_robots_txt_is_skipped(serve_routes, run_dry):
    base, _ = serve_routes({"/robots.txt": (503, {}, ""), "/new": PAGE})
    code, output = run_dry(f"{base}/new")
    assert code == 0
    assert "1 skipped, 0 failed" in output


def test_chunks_are_stored_under_the_final_url(monkeypatch):
    final = "https://a.example/new"
    stored = Mock(return_value=0)
    monkeypatch.setattr(store, "existing_hashes", lambda *_: set())
    monkeypatch.setattr(store, "replace_source", stored)
    monkeypatch.setattr(ingest, "embed", lambda texts, _: [[0.0]] * len(texts))
    fetcher = Mock()
    fetcher.fetch_html.return_value = FetchedPage(PAGE[2], final, 200)
    source = Source("https://a.example/old", "T", "en", "link_only")

    result = ingest.process_source(fetcher, source, Mock(), "", {source.url})

    _, stored_source, _, chunks, _ = stored.call_args.args
    assert result.url == stored_source.url == final
    assert chunks == [Chunk.create(final, chunk.text) for chunk in chunks]


def _wildcard_file(tmp_path, base):
    path = tmp_path / "wildcard.yaml"
    entry = {
        "url": f"{base}/*",
        "sitemap": f"{base}/map.xml",
        "language": "en",
        "license_tag": "link_only",
    }
    path.write_text(yaml.safe_dump({"sources": [entry]}), encoding="utf-8")
    return path


def test_wildcard_pages_use_their_own_titles(
    serve_routes, tmp_path, monkeypatch, capsys
):
    routes = {"/new": (*PAGE[:2], f"<title> Page  title </title>{PAGE[2]}")}
    base, _ = serve_routes(routes)
    routes["/map.xml"] = (200, {}, f"<urlset><loc>{base}/new</loc></urlset>")
    path = _wildcard_file(tmp_path, base)
    monkeypatch.setattr(config, "REQUEST_DELAY_SECONDS", 0)
    monkeypatch.setattr(
        sys,
        "argv",
        ["ingest.py", "--dry-run", "--show-chunks", "--sources", str(path)],
    )
    assert ingest.main() == 0
    output = capsys.readouterr().out
    assert f"matched:   1 pages  {base}/*" in output
    assert "----- chunk 0 -----\nPage title\n" in output


def test_failed_wildcard_prevents_pruning(serve_routes, tmp_path, monkeypatch, capsys):
    base, _ = serve_routes({})  # the sitemap answers 404
    deleted = Mock()
    monkeypatch.setattr(config, "REQUEST_DELAY_SECONDS", 0)
    monkeypatch.setattr(config, "setting", lambda name: "value")
    monkeypatch.setattr(store, "connect", lambda *_: Mock(closed=False))
    monkeypatch.setattr(store, "page_counts", lambda _: {f"{base}/new": 2})
    monkeypatch.setattr(store, "delete_pages", deleted)
    path = _wildcard_file(tmp_path, base)
    monkeypatch.setattr(sys, "argv", ["ingest.py", "--prune", "--sources", str(path)])
    assert ingest.main() == 1
    deleted.assert_not_called()
    assert "not pruning" in capsys.readouterr().out


URL = "https://a.example/kept"
REMOVED = "https://a.example/removed"


@pytest.fixture
def run_prune(run_store):
    """run_store with --prune."""
    return partial(run_store, "--prune")


@pytest.fixture
def run_store(tmp_path, monkeypatch):
    """Run main() on a file listing only URL. Returns (exit code, deleted)."""

    def run(*flags, stored, error=None, result_url=URL):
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
                return_value=ingest.SourceResult(
                    result_url, 200, None, [Chunk.create(URL, "text")]
                ),
            ),
        )
        monkeypatch.setattr(sys, "argv", ["ingest.py", "--sources", str(path), *flags])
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


def test_prune_keeps_a_page_just_stored_after_a_redirect(run_prune):
    result = run_prune(stored={URL: 2, REMOVED: 3}, result_url=REMOVED)
    assert result == (0, [])


def test_store_lists_unlisted_pages_without_deleting_them(run_store, capsys):
    assert run_store(stored={URL: 2, REMOVED: 3}) == (0, [])
    output = capsys.readouterr().out
    assert f"not in the sources file: 3 chunks  {REMOVED}" in output
    assert output.count("not in the sources file") == 1


def test_skipped_page_fails_the_run_only_with_the_flag(run_store):
    error = RobotsUnavailable("robots.txt returned HTTP 503")
    assert run_store(stored={URL: 2}, error=error) == (0, [])
    assert run_store("--fail-on-skip", stored={URL: 2}, error=error) == (1, [])
