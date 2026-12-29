"""Fetch the pages in a sources file, chunk them, embed them and store them."""

import argparse
import sys
from dataclasses import dataclass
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
from fetcher import Fetcher, RobotsDisallowed
from models import Chunk, IngestError, Source
from sources import load_sources

DEFAULT_SOURCES = Path(__file__).resolve().parent / "sources.yaml"
CHUNK_SETTINGS = ChunkSettings(
    config.CHUNK_MIN_TOKENS, config.CHUNK_MAX_TOKENS, config.CHUNK_OVERLAP_TOKENS
)


class RunMode(Enum):
    PREVIEW = auto()
    STORE = auto()


@dataclass(frozen=True)
class SourceResult:
    last_updated: date | None
    chunks: list[Chunk]
    # Counts of chunks; zero in a dry run.
    embedded: int = 0
    kept: int = 0
    deleted: int = 0


def build_chunks(fetcher: Fetcher, source: Source):
    """Fetch one page. Returns (last_updated, chunks)."""
    page = extract(fetcher.fetch_html(source.url), source.selector, source.exclude)
    texts = chunk_blocks(source.title, page.blocks, CHUNK_SETTINGS)
    chunks = [Chunk.create(source.url, text) for text in texts]
    # Identical chunks within a page would collide on the unique hash.
    unique = {chunk.hash: chunk for chunk in chunks}
    return page.last_updated, list(unique.values())


def process_source(
    fetcher: Fetcher,
    source: Source,
    db_connection: psycopg.Connection | None,
    api_key: str,
) -> SourceResult:
    """Fetch and chunk one source, then embed and store it if connected."""
    last_updated, chunks = build_chunks(fetcher, source)
    if db_connection is None:
        return SourceResult(last_updated, chunks)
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
    return SourceResult(last_updated, chunks, len(new), len(known), deleted)


def _print_result(
    source: Source, result: SourceResult, mode: RunMode, show_chunks: bool
):
    sizes = [estimate_tokens(chunk.text) for chunk in result.chunks]
    line = (
        f"{len(result.chunks):3d} chunks  {min(sizes):4d}-{max(sizes):<4d} tokens  "
        f"updated {result.last_updated or '-'}  {source.url}"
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
    args = parser.parse_args()
    mode = RunMode.PREVIEW if args.dry_run else RunMode.STORE

    try:
        sources, dummy = load_sources(args.sources)
        api_key = (
            _required_setting("AI_GATEWAY_API_KEY") if mode is RunMode.STORE else ""
        )
        db_connection = None
        removed: dict[str, int] = {}
        if mode is RunMode.STORE or args.prune:
            db_connection = store.connect(
                _required_setting("POSTGRES_URL"), args.allow_remote_db, dummy
            )
            if args.prune:
                removed = find_removed_pages(db_connection, sources)
    except (OSError, TypeError, ValueError, yaml.YAMLError, store.StoreError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2

    fetcher = Fetcher(config.USER_AGENT, config.REQUEST_DELAY_SECONDS)
    total = done = failed = skipped = 0
    for source in sources:
        try:
            result = process_source(
                fetcher,
                source,
                db_connection if mode is RunMode.STORE else None,
                api_key,
            )
            _print_result(source, result, mode, args.show_chunks)
            total += len(result.chunks)
            done += 1
        except RobotsDisallowed as error:
            skipped += 1
            print(f"skipped: {error}")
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
    if db_connection is not None:
        db_connection.close()
    print(
        f"\n{total} chunks from {done} sources (mode={mode.name}) / "
        f"{skipped} skipped, {failed} failed"
    )
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
