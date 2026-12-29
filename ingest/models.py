"""Types shared by the steps of the pipeline."""

import hashlib
from dataclasses import dataclass

import config


class IngestError(Exception):
    """Raised whenever there is a problem while ingesting a source."""


@dataclass(frozen=True)
class Source:
    url: str
    title: str
    language: str
    license_tag: str
    selector: str = "main"
    exclude: tuple[str, ...] = ()
    # Only for a wildcard URL, until it is expanded into pages.
    sitemap: str = ""
    skip: tuple[str, ...] = ()


@dataclass(frozen=True)
class Chunk:
    hash: str
    text: str

    @classmethod
    def create(cls, url: str, text: str) -> "Chunk":
        parts = (config.EMBEDDING_MODEL, str(config.EMBEDDING_DIMENSIONS), url, text)
        return cls(hashlib.sha256("\0".join(parts).encode()).hexdigest(), text)
