import pytest
from conftest import DUMMY_DATA

from fetcher import Fetcher, FetchPageError, RobotsDisallowed, decode_html


def test_shift_jis_header_decodes_as_cp932():
    # 髙 is only in cp932, the encoding sites labelled Shift_JIS really use.
    assert decode_html("髙橋".encode("cp932"), "Shift_JIS") == "髙橋"


def test_utf8_byte_order_mark_is_dropped():
    assert decode_html(b"\xef\xbb\xbfhello", "UTF-8") == "hello"


def test_charset_falls_back_to_the_meta_tag():
    body = b"<meta charset=sjis>" + "あ".encode("cp932")
    assert decode_html(body, None).endswith("あ")


def test_unknown_charset_fails():
    with pytest.raises(FetchPageError, match="unknown charset"):
        decode_html(b"hello", "no-such-charset")


def test_garbled_text_fails():
    with pytest.raises(FetchPageError, match="does not decode"):
        decode_html("あ".encode("cp932") * 100, "utf-8")


@pytest.fixture
def site(serve):
    return serve(DUMMY_DATA)


@pytest.fixture
def fetcher():
    return Fetcher("ingest-tests", delay_seconds=0)


def test_page_is_fetched(site, fetcher):
    assert "【ダミー】学生のアルバイト許可" in fetcher.fetch_html(
        f"{site}/immigration/side-job.html"
    )


def test_robots_txt_is_obeyed(site, fetcher):
    with pytest.raises(RobotsDisallowed):
        fetcher.fetch_html(f"{site}/blocked/internal.html")


def test_missing_page_fails(site, fetcher):
    with pytest.raises(FetchPageError, match="HTTP 404"):
        fetcher.fetch_html(f"{site}/missing.html")


def test_non_html_page_fails(site, fetcher):
    with pytest.raises(FetchPageError, match="not an HTML page"):
        fetcher.fetch_html(f"{site}/robots.txt")


def test_redirect_is_followed_and_missing_robots_txt_allows_all(
    serve, fetcher, tmp_path
):
    (tmp_path / "dir").mkdir()
    (tmp_path / "dir" / "index.html").write_text("<p>after the redirect</p>")
    base = serve(tmp_path)  # no robots.txt here: the server answers 404
    # The server redirects /dir to /dir/ with a 301.
    assert "after the redirect" in fetcher.fetch_html(f"{base}/dir")
