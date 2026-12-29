from pathlib import Path

import pytest
import yaml
from conftest import DUMMY_DATA

from fetcher import Fetcher
from models import IngestError, Source
from sources import expand_wildcard, load_sources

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


WILDCARD = {
    "url": "https://example.org/a/*",
    "sitemap": "https://example.org/sitemap.xml",
    "skip": ["*/news/*"],
    "language": "en",
    "license_tag": "link_only",
}


def test_wildcard_loads(tmp_path):
    sources, _ = load_sources(_write(tmp_path, {"sources": [WILDCARD]}))
    assert sources[0].sitemap == WILDCARD["sitemap"]
    assert sources[0].skip == ("*/news/*",)


@pytest.mark.parametrize(
    ("entry", "error", "message"),
    [
        ({**WILDCARD, "sitemap": ""}, ValueError, "needs url, sitemap"),
        ({**WILDCARD, "title": "T"}, ValueError, "takes its titles from the pages"),
        ({**WILDCARD, "skip": "*/news/*"}, TypeError, "skip must be a list"),
        ({**WILDCARD, "url": "https://*.org/"}, ValueError, "after the host name"),
        ({**VALID, "skip": ["*/news/*"]}, ValueError, "need a \\* in the url"),
    ],
)
def test_bad_wildcard_is_refused(tmp_path, entry, error, message):
    with pytest.raises(error, match=message):
        load_sources(_write(tmp_path, {"sources": [entry]}))


def _expand(tmp_path, serve_routes, sitemap: str, used_paths=()):
    routes = {}
    base, _ = serve_routes(routes)
    routes["/map.xml"] = (200, {}, sitemap.replace("BASE", base))
    entry = {**WILDCARD, "url": f"{base}/a/*", "sitemap": f"{base}/map.xml"}
    sources, _ = load_sources(_write(tmp_path, {"sources": [entry]}))
    used = {base + path for path in used_paths}
    pages = expand_wildcard(sources[0], Fetcher("ingest-tests", 0), used)
    assert not any(page.sitemap or page.skip for page in pages)
    return [page.url.removeprefix(base) for page in pages]


def test_wildcard_takes_matching_pages_once(tmp_path, serve_routes):
    paths = ["/a/", "/a/b/c", "/a/b/c", "/a/news/1", "/a/own", "/other"]
    locs = "".join(f"<url><loc> BASE{path} </loc></url>" for path in paths)
    # Some sites append debug output that is not valid XML.
    sitemap = f"<urlset>{locs}</urlset><!-- -- <pre> -->"
    assert _expand(tmp_path, serve_routes, sitemap, ["/a/own"]) == ["/a/", "/a/b/c"]


@pytest.mark.parametrize(
    ("sitemap", "message"),
    [
        ("<urlset><loc>BASE/other</loc></urlset>", "no page in the sitemap"),
        ("<sitemapindex><loc>BASE/a/x</loc></sitemapindex>", "other sitemaps"),
    ],
)
def test_wildcard_without_pages_fails(tmp_path, serve_routes, sitemap, message):
    with pytest.raises(IngestError, match=message):
        _expand(tmp_path, serve_routes, sitemap)


def test_wildcard_scheme_wins_over_the_sitemap():
    class Sitemap:
        def fetch_sitemap(self, _):
            return ["http://example.org/a/b"]

    source = Source("https://example.org/a/*", "", "en", "link_only", sitemap="x")
    pages = expand_wildcard(source, Sitemap(), set())
    assert [page.url for page in pages] == ["https://example.org/a/b"]
