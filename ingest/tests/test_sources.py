from pathlib import Path

import pytest
import yaml
from conftest import DUMMY_DATA

from sources import load_sources

VALID = {
    "url": "https://example.org/page.html",
    "title": "A page",
    "language": "en",
    "license_tag": "link_only",
}


def _write(tmp_path: Path, data: dict) -> Path:
    path = tmp_path / "sources.yaml"
    path.write_text(yaml.safe_dump(data, allow_unicode=True), encoding="utf-8")
    return path


def test_dummy_sources_file_loads():
    sources, dummy = load_sources(DUMMY_DATA.parent / "sources.dummy.yaml")
    assert len(sources) == 7
    assert dummy
    city = next(s for s in sources if "move-in" in s.url)
    assert city.selector == "#primaryIn01"
    assert city.exclude == (".sectionSurvey01", ".miniEnqMsg", ".fb-share-button")


def test_defaults_and_remote_urls(tmp_path):
    sources, dummy = load_sources(_write(tmp_path, {"sources": [VALID]}))
    assert sources[0].selector == "main"
    assert sources[0].exclude == ()
    assert not dummy


def test_loopback_url_counts_as_dummy(tmp_path):
    local = {**VALID, "url": "http://127.0.0.1:8765/page.html"}
    _, dummy = load_sources(_write(tmp_path, {"sources": [local]}))
    assert dummy


@pytest.mark.parametrize(
    ("change", "error", "message"),
    [
        ({"title": ""}, ValueError, "every source needs url, title"),
        ({"language": "fr"}, ValueError, "language must be one of"),
        ({"license_tag": "cc_by"}, ValueError, "license_tag must be one of"),
        ({"exclude": ".menu"}, TypeError, "exclude must be a list"),
        ({"selector": "main >>> p"}, ValueError, "invalid CSS selector"),
        ({"exclude": [""]}, ValueError, "empty or non-text selector"),
    ],
)
def test_bad_source_is_refused(tmp_path, change, error, message):
    path = _write(tmp_path, {"sources": [{**VALID, **change}]})
    with pytest.raises(error, match=message):
        load_sources(path)


def test_duplicate_url_is_refused(tmp_path):
    with pytest.raises(ValueError, match="listed twice"):
        load_sources(_write(tmp_path, {"sources": [VALID, VALID]}))


def test_empty_list_is_refused(tmp_path):
    with pytest.raises(ValueError, match="no sources"):
        load_sources(_write(tmp_path, {"sources": []}))


def test_missing_list_is_refused(tmp_path):
    with pytest.raises(TypeError, match="expected a 'sources:' list"):
        load_sources(_write(tmp_path, {"pages": []}))
