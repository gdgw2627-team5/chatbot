"""Fetch the pages in a sources file, chunk them, embed them and store them."""

import argparse
import sys
from dataclasses import dataclass, replace
from datetime import date
from enum import Enum, auto
from pathlib import Path

import psycopg
import yaml

import config
import store
from chunker import ChunkSettings, chunk_blocks, estimate_tokens
from embedder import embed
from extract import extract
from fetcher import FetchedPage, Fetcher, RobotsDisallowed, RobotsUnavailable
from models import Chunk, IngestError, Source
from sources import expand_wildcard, load_sources

DEFAULT_SOURCES = Path(__file__).resolve().parent / "sources.yaml"
CHUNK_SETTINGS = ChunkSettings(
    config.CHUNK_MIN_TOKENS, config.CHUNK_MAX_TOKENS, config.CHUNK_OVERLAP_TOKENS
)


class RunMode(Enum):
    PREVIEW = auto()
    STORE = auto()


@dataclass(frozen=True)
class SourceResult:
    url: str  # after redirects
    http_status: int
    last_updated: date | None
    chunks: list[Chunk]
    # Counts of chunks; zero in a dry run.
    embedded: int = 0
    kept: int = 0
    deleted: int = 0


def _at_final_url(source: Source, final_url: str, used_urls: set[str]) -> Source:
    """The source under the URL it redirects to, which no other source may use."""
    if final_url == source.url:
        return source
    print(f"WARNING: {source.url} redirects to {final_url}; update the sources file")
    if final_url in used_urls:
        # Storing both would make each delete the other's chunks.
        raise IngestError(f"redirects to {final_url}, which another source uses")
    used_urls.add(final_url)
    return replace(source, url=final_url)


def build_chunks(fetched: FetchedPage, source: Source):
    """Chunk one page. Returns (title, last_updated, chunks)."""
    page = extract(fetched.html, source.selector, source.exclude)
    title = source.title or page.title
    if not title:
        raise IngestError("the page has no title")
    texts = chunk_blocks(title, page.blocks, CHUNK_SETTINGS)
    chunks = [Chunk.create(source.url, text) for text in texts]
    # Identical chunks within a page would collide on the unique hash.
    unique = {chunk.hash: chunk for chunk in chunks}
    return title, page.last_updated, list(unique.values())


def process_source(
    fetcher: Fetcher,
    source: Source,
    db_connection: psycopg.Connection | None,
    api_key: str,
    used_urls: set[str],
) -> SourceResult:
    """Fetch and chunk one source, then embed and store it if connected."""
    fetched = fetcher.fetch_html(source.url)
    source = _at_final_url(source, fetched.url, used_urls)
    title, last_updated, chunks = build_chunks(fetched, source)
    source = replace(source, title=title)
    result = SourceResult(source.url, fetched.status, last_updated, chunks)
    if db_connection is None:
        return result
    known = store.existing_hashes(db_connection, [chunk.hash for chunk in chunks])
    new = [chunk for chunk in chunks if chunk.hash not in known]
    vectors = embed([chunk.text for chunk in new], api_key)
    deleted = store.replace_source(
        db_connection,
        source,
        last_updated,
        chunks,
        {chunk.hash: vector for chunk, vector in zip(new, vectors)},
    )
    return replace(result, embedded=len(new), kept=len(known), deleted=deleted)


def _print_result(result: SourceResult, mode: RunMode, show_chunks: bool):
    sizes = [estimate_tokens(chunk.text) for chunk in result.chunks]
    line = (
        f"HTTP {result.http_status}  {len(result.chunks):3d} chunks  "
        f"{min(sizes):4d}-{max(sizes):<4d} tokens  "
        f"updated {result.last_updated or '-'}  {result.url}"
    )
    if mode is RunMode.STORE:
        line += (
            f"  [embedded {result.embedded}, kept {result.kept}, "
            f"deleted {result.deleted}]"
        )
    print(line)
    if show_chunks:
        for index, chunk in enumerate(result.chunks):
            print(f"----- chunk {index} -----\n{chunk.text}")


def _required_setting(name: str) -> str:
    value = config.setting(name)
    if not value:
        raise store.StoreError(f"{name} is required")
    return value


def _expand_wildcards(
    fetcher: Fetcher, sources: list[Source]
) -> tuple[list[Source], int]:
    """Replace each wildcard by its pages. Returns (sources, failed wildcards)."""
    # A page with its own entry keeps that entry's title and selectors.
    used_urls = {source.url for source in sources}
    expanded, failed = [], 0
    for source in sources:
        if not source.sitemap:
            expanded.append(source)
            continue
        try:
            pages = expand_wildcard(source, fetcher, used_urls)
            print(f"matched: {len(pages):3d} pages  {source.url}")
            expanded += pages
        except IngestError as error:
            failed += 1
            print(f"FAILED:  {source.url}: {error}")
    return expanded, failed


def find_removed_pages(
    db_connection: psycopg.Connection, sources: list[Source]
) -> dict[str, int]:
    """Chunk counts of stored URLs that are not in the sources file."""
    stored = store.page_counts(db_connection)
    removed = {url: stored[url] for url in stored.keys() - {s.url for s in sources}}
    if stored and len(removed) == len(stored):
        raise store.StoreError(
            "refusing to prune: no page in the database is in this sources file. "
            "Check --sources; if it is right, run once without --prune first."
        )
    return dict(sorted(removed.items()))


def _prune(db_connection: psycopg.Connection, removed: dict[str, int], mode: RunMode):
    if mode is RunMode.STORE and removed:
        store.delete_pages(db_connection, list(removed))
    verb = "pruned" if mode is RunMode.STORE else "would prune"
    for url, count in removed.items():
        print(f"{verb}: {count} chunks  {url}")
    if not removed:
        print("nothing to prune")


def _print_unlisted(db_connection: psycopg.Connection, listed_urls: set[str]):
    """Name the stored pages that --prune would delete."""
    for url, count in store.page_counts(db_connection).items():
        if url not in listed_urls:
            print(f"not in the sources file: {count} chunks  {url}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--sources",
        type=Path,
        default=DEFAULT_SOURCES,
        help="sources file (default: sources.yaml)",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="fetch and chunk; no embedding, no writes",
    )
    parser.add_argument("--show-chunks", action="store_true", help="print chunk text")
    parser.add_argument(
        "--allow-remote-db",
        action="store_true",
        help="permit using a database that is not on this machine",
    )
    parser.add_argument(
        "--prune",
        action="store_true",
        help="delete stored pages that are not in the sources file; "
        "with --dry-run, only list them",
    )
    parser.add_argument(
        "--fail-on-skip",
        action="store_true",
        help="exit with 1 if robots.txt caused any page to be skipped",
    )
    args = parser.parse_args()
    mode = RunMode.PREVIEW if args.dry_run else RunMode.STORE

    try:
        sources, dummy = load_sources(args.sources)
        api_key = (
            _required_setting("AI_GATEWAY_API_KEY") if mode is RunMode.STORE else ""
        )
        fetcher = Fetcher(config.USER_AGENT, config.REQUEST_DELAY_SECONDS)
        db_connection = None
        removed: dict[str, int] = {}
        if mode is RunMode.STORE or args.prune:
            db_connection = store.connect(
                _required_setting("POSTGRES_URL"), args.allow_remote_db, dummy
            )
        sources, failed = _expand_wildcards(fetcher, sources)
        # Pages of a failed wildcard would look removed.
        if args.prune and not failed:
            removed = find_removed_pages(db_connection, sources)
    except (OSError, TypeError, ValueError, yaml.YAMLError, store.StoreError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2

    used_urls = {source.url for source in sources}
    total = done = skipped = 0
    for source in sources:
        try:
            result = process_source(
                fetcher,
                source,
                db_connection if mode is RunMode.STORE else None,
                api_key,
                used_urls,
            )
            _print_result(result, mode, args.show_chunks)
            # Stored just now under a URL that is not in the sources file.
            removed.pop(result.url, None)
            total += len(result.chunks)
            done += 1
        except (RobotsDisallowed, RobotsUnavailable) as error:
            skipped += 1
            print(f"skipped: {source.url}: {error}")
        except IngestError as error:
            failed += 1
            print(f"FAILED:  {source.url}: {error}")
            if db_connection is not None and db_connection.closed:
                print("stopping: the database connection was lost")
                break

    if args.prune and db_connection is not None:
        if failed:
            print("not pruning: some sources failed")
        else:
            try:
                _prune(db_connection, removed, mode)
            except store.StoreError as error:
                failed += 1
                print(f"FAILED:  prune: {error}")
    elif mode is RunMode.STORE and not failed:
        try:
            _print_unlisted(db_connection, used_urls)
        except store.StoreError as error:
            failed += 1
            print(f"FAILED:  listing stored pages: {error}")
    if db_connection is not None:
        db_connection.close()
    print(
        f"\n{total} chunks from {done} sources (mode={mode.name}) / "
        f"{skipped} skipped, {failed} failed"
    )
    return 1 if failed or (args.fail_on_skip and skipped) else 0


if __name__ == "__main__":
    sys.exit(main())
