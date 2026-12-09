from unittest.mock import Mock

import psycopg
import pytest

import store


@pytest.mark.parametrize(
    "url",
    [
        "postgresql://u:p@127.0.0.1:54329/x",
        "postgresql://u:p@localhost/x",
        "postgresql://u:p@[::1]/x",
        "postgresql://u@%2Ftmp/x",  # Unix socket
        "postgresql:///x",  # default socket
    ],
)
def test_local_urls(url):
    assert not store._url_is_remote(url)


@pytest.mark.parametrize(
    "url",
    [
        "postgresql://u:p@db.example.com/x",
        "postgresql://u:p@localhost,db.example.com/x",  # any remote host counts
    ],
)
def test_remote_urls(url):
    assert store._url_is_remote(url)


def test_unparsable_url_does_not_leak_the_password():
    with pytest.raises(store.StoreError) as raised:
        store._url_is_remote(
            "postgresql://u:secret-password@host/x?sslmode=nonsense ==="
        )
    assert "secret-password" not in str(raised.value)


def test_local_database_is_always_allowed():
    store._check_target(remote=False, allow_remote=False, dummy=True)


def test_remote_database_needs_the_flag():
    with pytest.raises(store.StoreError, match="--allow-remote-db"):
        store._check_target(remote=True, allow_remote=False, dummy=False)
    store._check_target(remote=True, allow_remote=True, dummy=False)


def test_dummy_sources_never_reach_a_remote_database():
    with pytest.raises(store.StoreError, match="dummy sources"):
        store._check_target(remote=True, allow_remote=True, dummy=True)


def test_driver_errors_become_store_errors():
    conn = Mock(spec=psycopg.Connection)
    conn.execute.side_effect = psycopg.OperationalError("server closed the connection")

    with pytest.raises(store.StoreError, match="database error"):
        store.existing_hashes(conn, ["hash"])
