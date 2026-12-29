from urllib.error import HTTPError

import pytest
from conftest import DUMMY_DATA

import config
import fetcher as fetcher_module
from fetcher import (
    Fetcher,
    FetchPageError,
    RobotsDisallowed,
    RobotsUnavailable,
    decode_html,
)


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
    assert (
        "【ダミー】学生のアルバイト許可"
        in fetcher.fetch_html(f"{site}/immigration/side-job.html").html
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
    page = fetcher.fetch_html(f"{base}/dir")
    assert "after the redirect" in page.html
    assert page.url == f"{base}/dir/"


PAGE = (200, {"Content-Type": "text/html"}, "<p>text</p>")


@pytest.mark.parametrize("status", [400, 401, 403, 404, 410, 429])
def test_any_4xx_robots_txt_allows_all(serve_routes, fetcher, capsys, status):
    robots = (status, {}, "User-agent: *\nDisallow: /")
    base, _ = serve_routes({"/robots.txt": robots, "/page": PAGE})
    assert fetcher.fetch_html(f"{base}/page").status == 200
    assert f"{base}  HTTP {status}  allow all" in capsys.readouterr().out


@pytest.mark.parametrize("status", [500, 503])
def test_5xx_robots_txt_skips_the_host(serve_routes, fetcher, capsys, status):
    base, requests = serve_routes({"/robots.txt": (status, {}, ""), "/page": PAGE})
    for _ in range(2):
        with pytest.raises(RobotsUnavailable):
            fetcher.fetch_html(f"{base}/page")
    assert [path for path, _ in requests] == ["/robots.txt"]
    assert capsys.readouterr().out.count(f"HTTP {status}  skip host") == 1


@pytest.mark.parametrize("error", [TimeoutError("timed out"), ConnectionRefusedError()])
def test_unreachable_robots_txt_skips_the_host(fetcher, monkeypatch, capsys, error):
    def fail(*_, **__):
        raise error

    monkeypatch.setattr(fetcher._opener, "open", fail)
    with pytest.raises(RobotsUnavailable):
        fetcher.fetch_html("https://a.example/page")
    assert "skip host" in capsys.readouterr().out


def test_robots_txt_is_read_once_with_the_fixed_user_agent(serve_routes):
    base, requests = serve_routes({"/a": PAGE, "/b": PAGE})
    fetcher = Fetcher(config.USER_AGENT, delay_seconds=0)
    fetcher.fetch_html(f"{base}/a")
    fetcher.fetch_html(f"{base}/b")
    agent = "WasedaAnswersBot/0.1 (+https://github.com/gdgw2627-team5/chatbot)"
    assert requests == [("/robots.txt", agent), ("/a", agent), ("/b", agent)]


def test_robots_groups_match_the_product_name_only(serve_routes):
    robots = "User-agent: chatbot\nDisallow: /\n\nUser-agent: wasedaanswersbot\nDisallow: /no"
    base, _ = serve_routes(
        {"/robots.txt": (200, {}, robots), "/yes": PAGE, "/no": PAGE}
    )
    fetcher = Fetcher(config.USER_AGENT, delay_seconds=0)
    assert fetcher.fetch_html(f"{base}/yes").status == 200
    with pytest.raises(RobotsDisallowed):
        fetcher.fetch_html(f"{base}/no")


def _redirects(count: int) -> dict:
    hops = {f"/{n}": (302, {"Location": f"/{n + 1}"}, "") for n in range(count)}
    return {**hops, f"/{count}": PAGE}


def test_three_redirects_are_followed(serve_routes, fetcher):
    base, _ = serve_routes(_redirects(3))
    assert fetcher.fetch_html(f"{base}/0").url == f"{base}/3"


def test_four_redirects_fail(serve_routes, fetcher):
    base, _ = serve_routes(_redirects(4))
    with pytest.raises(FetchPageError, match="too many redirects"):
        fetcher.fetch_html(f"{base}/0")


def test_delay_applies_per_host(monkeypatch):
    def not_found(request, **_):
        raise HTTPError(request.full_url, 404, "Not Found", {}, None)

    waits = []
    monkeypatch.setattr(fetcher_module.time, "monotonic", lambda: 100.0)
    monkeypatch.setattr(fetcher_module.time, "sleep", waits.append)
    fetcher = Fetcher("ingest-tests", config.REQUEST_DELAY_SECONDS)
    monkeypatch.setattr(fetcher._opener, "open", not_found)
    # Two requests per host, robots.txt and the page. Only the second waits.
    for count, host in enumerate(("a.example", "b.example"), start=1):
        with pytest.raises(FetchPageError, match="HTTP 404"):
            fetcher.fetch_html(f"https://{host}/page")
        assert waits == [2.0] * count
