"""Writing chunks to Postgres, and refusing to write to the wrong database."""

from contextlib import contextmanager
from datetime import date

import psycopg
from psycopg.conninfo import conninfo_to_dict

from models import Chunk, IngestError, Source

LOOPBACK = {"localhost", "127.0.0.1", "::1"}


class StoreError(IngestError):
    """The database cannot or must not be written to."""


@contextmanager
def _database_errors():
    try:
        yield
    except psycopg.Error as error:
        reason = error.diag.message_primary or type(error).__name__
        raise StoreError(f"database error: {reason}") from None


def _check_target(remote: bool, allow_remote: bool, dummy: bool):
    if not remote:
        return
    if dummy:
        raise StoreError("dummy sources can only be written to a local database")
    if not allow_remote:
        raise StoreError(
            "POSTGRES_URL is not a local database. It may be shared with the "
            "team; pass --allow-remote-db if you really mean to write to it."
        )


def _is_local(host: str) -> bool:
    """A loopback address, or a directory holding a Unix socket."""
    return host in LOOPBACK or host.startswith("/")


def _url_is_remote(url: str) -> bool:
    try:
        params = conninfo_to_dict(url)
    except psycopg.Error:
        # The parser's message can contain the URL, which holds the password.
        raise StoreError("POSTGRES_URL could not be parsed") from None
    hosts = str(params.get("hostaddr") or params.get("host") or "")
    return any(host and not _is_local(host) for host in hosts.split(","))


def connect(url: str, allow_remote: bool, dummy: bool) -> psycopg.Connection:
    # Checked before connecting, and again on the live connection, which also
    # covers PGHOST and similar variables that the URL does not show.
    _check_target(_url_is_remote(url), allow_remote, dummy)
    try:
        conn = psycopg.connect(url, autocommit=True, prepare_threshold=None)
    except psycopg.Error as error:
        raise StoreError(
            f"could not connect to the database ({type(error).__name__})"
        ) from None
    try:
        # hostaddr is the resolved IP; a Unix socket shows up only in host.
        local = _is_local(conn.info.hostaddr) or conn.info.host.startswith("/")
        _check_target(not local, allow_remote, dummy)
        with _database_errors():
            table = conn.execute("SELECT to_regclass('public.chunks')").fetchone()
        if table is None or table[0] is None:
            raise StoreError("the chunks table does not exist; run the migration first")
    except BaseException:
        conn.close()
        raise
    return conn


def existing_hashes(conn: psycopg.Connection, hashes: list[str]) -> set[str]:
    with _database_errors():
        rows = conn.execute(
            "SELECT content_hash FROM chunks WHERE content_hash = ANY(%s)", (hashes,)
        )
        return {row[0] for row in rows}


def page_counts(conn: psycopg.Connection) -> dict[str, int]:
    """How many chunks each stored URL has."""
    with _database_errors():
        rows = conn.execute(
            "SELECT source_url, count(*) FROM chunks"
            " GROUP BY source_url ORDER BY source_url"
        )
        return dict(rows.fetchall())


def delete_pages(conn: psycopg.Connection, urls: list[str]) -> int:
    """Delete every chunk of these URLs. Returns how many rows were deleted."""
    with _database_errors():
        return conn.execute(
            "DELETE FROM chunks WHERE source_url = ANY(%s)", (urls,)
        ).rowcount


def replace_source(
    conn: psycopg.Connection,
    source: Source,
    last_updated: date | None,
    chunks: list[Chunk],
    vectors: dict[str, list[float]],
) -> int:
    """Make the table hold exactly these chunks for this URL.

    `vectors` has embeddings for new hashes only. Returns how many old rows
    were deleted. All of it happens in one transaction.
    """
    with _database_errors(), conn.transaction():
        for index, chunk in enumerate(chunks):
            row = {
                "chunk_index": index,
                "content": chunk.text,
                "content_hash": chunk.hash,
                "language": source.language,
                "license_tag": source.license_tag,
                "source_updated_at": last_updated,
                "source_url": source.url,
                "title": source.title,
            }
            if chunk.hash in vectors:
                row["embedding"] = "[" + ",".join(map(str, vectors[chunk.hash])) + "]"
                conn.execute(
                    """
                    INSERT INTO chunks (chunk_index, content, content_hash,
                        embedding, fetched_at, language, license_tag,
                        source_updated_at, source_url, title)
                    VALUES (%(chunk_index)s, %(content)s, %(content_hash)s,
                        %(embedding)s::vector, now() AT TIME ZONE 'utc',
                        %(language)s, %(license_tag)s, %(source_updated_at)s,
                        %(source_url)s, %(title)s)
                    ON CONFLICT (content_hash) DO UPDATE SET
                        chunk_index = EXCLUDED.chunk_index,
                        embedding = EXCLUDED.embedding,
                        fetched_at = EXCLUDED.fetched_at,
                        language = EXCLUDED.language,
                        license_tag = EXCLUDED.license_tag,
                        source_updated_at = EXCLUDED.source_updated_at,
                        title = EXCLUDED.title
                    """,
                    row,
                )
            else:
                updated = conn.execute(
                    """
                    UPDATE chunks SET chunk_index = %(chunk_index)s,
                        fetched_at = now() AT TIME ZONE 'utc',
                        language = %(language)s, license_tag = %(license_tag)s,
                        source_updated_at = %(source_updated_at)s,
                        title = %(title)s
                    WHERE content_hash = %(content_hash)s
                    """,
                    row,
                )
                if updated.rowcount != 1:
                    raise StoreError("a chunk disappeared during the update; run again")
        deleted = conn.execute(
            "DELETE FROM chunks WHERE source_url = %s AND content_hash <> ALL(%s)",
            (source.url, [chunk.hash for chunk in chunks]),
        )
        return deleted.rowcount
