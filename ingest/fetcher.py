"""Polite HTTP fetching: robots.txt, a delay per host, checked redirects."""

import codecs
import html
import http.client
import re
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from http import HTTPStatus
from urllib.parse import quote, urljoin, urlsplit

from protego import Protego

from models import IngestError

MAX_BYTES = 5 * 1024 * 1024
MAX_REDIRECTS = 3
MAX_ROBOTS_REDIRECTS = 5  # RFC 9309 asks for at least five
TIMEOUT_SECONDS = 30
REDIRECT_CODES = (301, 302, 303, 307, 308)
# Left alone when percent-encoding a URL; everything non-ASCII gets encoded.
URL_SAFE = "!#$%&'()*+,/:;=?@[]~"
SHIFT_JIS_NAMES = {"shift_jis", "shift-jis", "sjis", "x-sjis", "windows-31j"}
_CHARSET_ALIASES = {
    **dict.fromkeys(SHIFT_JIS_NAMES, "cp932"),  # what sites labelled Shift_JIS use
    "utf-8": "utf-8-sig",
    "utf8": "utf-8-sig",
}


class FetchPageError(IngestError):
    """Raised if the page could not be fetched."""


class RobotsDisallowed(IngestError):
    """Raised if robots.txt does not allow this URL."""


class RobotsUnavailable(IngestError):
    """Raised if a host is skipped because its robots.txt could not be read."""


@dataclass(frozen=True)
class FetchedPage:
    html: str
    url: str  # after redirects
    status: int


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class Fetcher:
    def __init__(self, user_agent: str, delay_seconds: float):
        self.user_agent = user_agent
        # robots.txt groups name the product only. The full string also contains
        # words from the contact URL, which could match another bot's group.
        self._robots_name = user_agent.split("/")[0]
        self.delay_seconds = delay_seconds
        self._opener = urllib.request.build_opener(_NoRedirect)
        self._robots = {}
        self._last_request = {}  # by host name

    def fetch_html(self, url: str) -> FetchedPage:
        """Return the page a URL leads to."""
        body, headers, final_url, status = self._fetch(url)
        content_type = headers.get_content_type()
        if content_type not in ("text/html", "application/xhtml+xml"):
            raise FetchPageError(f"not an HTML page ({content_type}): {final_url}")
        text = decode_html(body, headers.get_content_charset())
        return FetchedPage(text, final_url, status)

    def fetch_sitemap(self, url: str) -> list[str]:
        """Return the page URLs in a sitemap."""
        body, *_ = self._fetch(url)
        if b"<sitemapindex" in body:
            raise FetchPageError(f"lists other sitemaps, use one of those: {url}")
        # Not an XML parser: some sites append debug output that is not valid XML.
        found = re.findall(rb"<loc>\s*(.*?)\s*</loc>", body, re.DOTALL)
        return [html.unescape(loc.decode("utf-8", errors="replace")) for loc in found]

    def _fetch(self, url: str):
        """Follow redirects, checking robots.txt on every hop."""
        first_url = request_url = quote(url, safe=URL_SAFE)
        for _ in range(MAX_REDIRECTS + 1):
            robots = self._robots_for(request_url)
            if not robots.can_fetch(request_url, self._robots_name):
                raise RobotsDisallowed(f"robots.txt disallows {request_url}")
            status, headers, body = self._get(
                request_url, robots.crawl_delay(self._robots_name)
            )
            match status:
                case code if code in REDIRECT_CODES and headers.get("Location"):
                    request_url = _redirect_target(request_url, headers["Location"])
                    continue
                case HTTPStatus.OK:
                    final_url = url if request_url == first_url else request_url
                    return body, headers, final_url, status
                case _:
                    raise FetchPageError(f"HTTP {status} from {request_url}")
        raise FetchPageError(f"too many redirects from {url}")

    def _get(self, url: str, crawl_delay: float | None = None):
        _check_scheme(url)
        host = urlsplit(url).hostname
        if host in self._last_request:
            delay = max(self.delay_seconds, crawl_delay or 0)
            wait = delay - (time.monotonic() - self._last_request[host])
            if wait > 0:
                time.sleep(wait)
        request = urllib.request.Request(url, headers={"User-Agent": self.user_agent})
        try:
            with self._opener.open(request, timeout=TIMEOUT_SECONDS) as response:
                status, headers = response.status, response.headers
                body = response.read(MAX_BYTES + 1)
                # A connection closed early raises nothing here, and a partial
                # page would delete the stored chunks for the missing part.
                if len(body) <= MAX_BYTES and response.length:
                    raise FetchPageError(f"incomplete response from {url}")
        except urllib.error.HTTPError as error:
            status, headers, body = error.code, error.headers, b""
        except (OSError, http.client.HTTPException, ValueError) as error:
            raise FetchPageError(f"request to {url} failed: {error}") from error
        finally:
            self._last_request[host] = time.monotonic()
        if len(body) > MAX_BYTES:
            raise FetchPageError(f"page is larger than {MAX_BYTES} bytes: {url}")
        return status, headers, body

    def _robots_for(self, url: str) -> Protego:
        """The host's rules, read once per run. A failure is remembered too."""
        _check_scheme(url)
        parts = urlsplit(url)
        origin = f"{parts.scheme}://{parts.netloc}"
        if origin not in self._robots:
            try:
                self._robots[origin] = self._load_robots(origin)
            except RobotsUnavailable as error:
                self._robots[origin] = error
        result = self._robots[origin]
        if isinstance(result, RobotsUnavailable):
            raise result
        return result

    def _load_robots(self, origin: str) -> Protego:
        """Apply RFC 9309: obey a 2xx, allow all on a 4xx, otherwise skip the host."""
        try:
            status, body = self._get_robots(origin)
        except FetchPageError as error:
            print(f"robots:  {origin}  no status ({error})  skip host")
            raise RobotsUnavailable(f"no robots.txt from {origin}: {error}") from error
        if 200 <= status < 300:
            print(f"robots:  {origin}  HTTP {status}  obey rules")
            return Protego.parse(body.decode("utf-8-sig", errors="replace"))
        if 400 <= status < 500:
            print(f"robots:  {origin}  HTTP {status}  allow all")
            return Protego.parse("")
        print(f"robots:  {origin}  HTTP {status}  skip host")
        raise RobotsUnavailable(f"robots.txt at {origin} returned HTTP {status}")

    def _get_robots(self, origin: str) -> tuple[int, bytes]:
        request_url = f"{origin}/robots.txt"
        for _ in range(MAX_ROBOTS_REDIRECTS + 1):
            status, headers, body = self._get(request_url)
            if status not in REDIRECT_CODES or not headers.get("Location"):
                return status, body
            request_url = _redirect_target(request_url, headers["Location"])
        raise FetchPageError(f"too many redirects from {origin}/robots.txt")


def _check_scheme(url: str):
    if urlsplit(url).scheme not in ("http", "https"):
        raise FetchPageError(f"not an http(s) URL: {url}")


def _redirect_target(request_url: str, location: str) -> str:
    # http.client reads headers as Latin-1; this restores the original bytes.
    encoded = quote(location.encode("latin-1", errors="replace"), safe=URL_SAFE)
    try:
        return urljoin(request_url, encoded)
    except ValueError as error:
        raise FetchPageError(f"bad redirect from {request_url}") from error


def decode_html(body: bytes, header_charset: str | None) -> str:
    """Charset from the HTTP header, then the meta tag, then UTF-8."""
    charset = header_charset
    if not charset:
        match = re.search(
            rb"<meta[^>]+charset=[\"']?\s*([A-Za-z0-9_\-]+)", body[:4096], re.IGNORECASE
        )
        charset = match.group(1).decode("ascii") if match else "utf-8"
    charset = _CHARSET_ALIASES.get(charset.lower(), charset.lower())

    try:
        codecs.lookup(charset)
    except LookupError as error:
        raise FetchPageError(f"unknown charset {charset!r}") from error

    text = body.decode(charset, errors="replace")
    if text.count("�") > max(5, len(text) // 200):
        raise FetchPageError(f"page does not decode as {charset}")
    return text
