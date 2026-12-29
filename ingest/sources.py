"""Reading and checking a sources file, and expanding its wildcards."""

import re
from dataclasses import replace
from pathlib import Path
from urllib.parse import urlsplit

import soupsieve
import yaml

import config
from fetcher import Fetcher
from models import IngestError, Source
from store import LOOPBACK

REQUIRED = ("url", "title", "language", "license_tag")
WILDCARD_REQUIRED = ("url", "sitemap", "language", "license_tag")
ALLOWED = {"language": config.LANGUAGES, "license_tag": config.LICENSE_TAGS}


def _selectors(url: str, item: dict) -> tuple[str, tuple[str, ...]]:
    """Check the CSS selectors before anything is fetched or written."""
    selector = item.get("selector", "main")
    exclude = item.get("exclude", [])
    # A bare string here would be read as one selector per character.
    if not isinstance(exclude, list):
        raise TypeError(f"{url}: exclude must be a list, such as [.menu]")
    for css in (selector, *exclude):
        if not isinstance(css, str) or not css.strip():
            raise ValueError(f"{url}: empty or non-text selector")
        try:
            soupsieve.compile(css)
        except soupsieve.SelectorSyntaxError:
            raise ValueError(f"{url}: invalid CSS selector {css!r}") from None
    return selector, tuple(exclude)


def _is_wildcard(url: object) -> bool:
    return isinstance(url, str) and "*" in url


def _skip(url: str, item: dict) -> tuple[str, ...]:
    """Check the keys that only make sense for one kind of entry."""
    skip = item.get("skip", [])
    if not isinstance(skip, list) or not all(isinstance(s, str) and s for s in skip):
        raise TypeError(f"{url}: skip must be a list of URLs")
    if not _is_wildcard(url) and ("sitemap" in item or skip):
        raise ValueError(f"{url}: sitemap and skip need a * in the url")
    if _is_wildcard(url) and "title" in item:
        raise ValueError(f"{url}: a url with * takes its titles from the pages")
    if "*" in (urlsplit(url).netloc if "://" in url else url):
        raise ValueError(f"{url}: * is only allowed after the host name")
    return tuple(skip)


def _matches(pattern: str, url: str) -> bool:
    """Whether the URL fits, with * standing for any text, slashes included."""
    return re.fullmatch(".*".join(map(re.escape, pattern.split("*"))), url) is not None


def expand_wildcard(
    source: Source, fetcher: Fetcher, used_urls: set[str]
) -> list[Source]:
    """The pages in the sitemap that fit a wildcard and are not used elsewhere."""
    scheme = urlsplit(source.url).scheme
    pages = []
    for listed in fetcher.fetch_sitemap(source.sitemap):
        # Some sitemaps still say http for a site that has moved to https.
        url = re.sub(r"^https?(?=://)", scheme, listed)
        if not _matches(source.url, url) or url in used_urls:
            continue
        if any(_matches(pattern, url) for pattern in source.skip):
            continue
        used_urls.add(url)
        pages.append(replace(source, url=url, sitemap="", skip=()))
    if not pages:
        raise IngestError("no page in the sitemap matches")
    return pages


def load_sources(path: Path) -> tuple[list[Source], bool]:
    """Return the sources and whether the file holds dummy data."""
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or not isinstance(data.get("sources"), list):
        raise TypeError(f"{path.name}: expected a 'sources:' list")
    sources, seen = [], set()
    dummy = bool(data.get("dummy"))
    for item in data["sources"]:
        wildcard = isinstance(item, dict) and _is_wildcard(item.get("url"))
        required = WILDCARD_REQUIRED if wildcard else REQUIRED
        if not isinstance(item, dict) or not all(
            isinstance(item.get(key), str) and item[key] for key in required
        ):
            kind = "source with a *" if wildcard else "source"
            raise ValueError(f"{path.name}: every {kind} needs {', '.join(required)}")
        url = item["url"]
        skip = _skip(url, item)
        for field, allowed in ALLOWED.items():
            if item[field] not in allowed:
                raise ValueError(f"{url}: {field} must be one of {allowed}")
        if url in seen:
            raise ValueError(f"{url}: listed twice")
        seen.add(url)
        dummy = dummy or (urlsplit(url).hostname or "") in LOOPBACK
        sources.append(
            Source(
                url,
                item.get("title", ""),
                item["language"],
                item["license_tag"],
                *_selectors(url, item),
                item.get("sitemap", ""),
                skip,
            )
        )
    if not sources:
        raise ValueError(f"{path.name}: no sources")
    return sources, dummy
