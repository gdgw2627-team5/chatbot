"""Reading and checking a sources file."""

from pathlib import Path
from urllib.parse import urlsplit

import soupsieve
import yaml

import config
from models import Source
from store import LOOPBACK

REQUIRED = ("url", "title", "language", "license_tag")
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


def load_sources(path: Path) -> tuple[list[Source], bool]:
    """Return the sources and whether the file holds dummy data."""
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or not isinstance(data.get("sources"), list):
        raise TypeError(f"{path.name}: expected a 'sources:' list")
    sources, seen = [], set()
    dummy = bool(data.get("dummy"))
    for item in data["sources"]:
        if not isinstance(item, dict) or not all(
            isinstance(item.get(key), str) and item[key] for key in REQUIRED
        ):
            raise ValueError(f"{path.name}: every source needs {', '.join(REQUIRED)}")
        url = item["url"]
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
                item["title"],
                item["language"],
                item["license_tag"],
                *_selectors(url, item),
            )
        )
    if not sources:
        raise ValueError(f"{path.name}: no sources")
    return sources, dummy
