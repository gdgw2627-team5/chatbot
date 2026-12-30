# Ingestion

Fetches source pages, splits their main text into chunks, embeds the chunks and
stores them in the `chunks` table (defined in `web/lib/db/schema.ts`).

## Setup

Requires Python 3.12 or newer. Run the following commands from `ingest/`:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

To work on the code, install `requirements-dev.txt` instead. It adds pytest and ruff,
pinned because ruff's default rules change between versions. Settings are in
`pyproject.toml`.

```bash
pip install -r requirements-dev.txt
ruff check . && ruff format --check . && pytest
```

## Try it on the dummy pages

`sources.dummy.yaml` lists made-up pages in `dummy_data/`. Serve them in one terminal:

```bash
python -m http.server 8765 --bind 127.0.0.1 --directory dummy_data
```

Then, in another. The first command fetches and chunks only; the second also
prints the chunk text.

```bash
python ingest.py --sources sources.dummy.yaml --dry-run
python ingest.py --sources sources.dummy.yaml --dry-run --show-chunks
```

A dry run needs no API key and no database. One page, under `blocked/`, is
disallowed by `dummy_data/robots.txt` and should be reported as skipped.

## A real run

Without `--dry-run` the script embeds and writes. It needs `AI_GATEWAY_API_KEY`
and `POSTGRES_URL`, taken from the environment or else from `web/.env.local`.
The database must already have the migrations.

The database in `web/.env.local` is shared by the team, so the script refuses to
write to any database that is not on your machine unless you say so. Dummy
sources are refused there even with the flag.

To try the whole pipeline locally on the dummy pages, with their server from above
still running (this does call the embedding API):

```bash
docker run -d --name chunks-db -e POSTGRES_PASSWORD=local \
  -p 127.0.0.1:54329:5432 pgvector/pgvector:pg18
until docker exec chunks-db pg_isready -h 127.0.0.1 -U postgres -q; do sleep 1; done
cat ../web/lib/db/migrations/*.sql |
  docker exec -i chunks-db psql -U postgres -v ON_ERROR_STOP=1
POSTGRES_URL=postgresql://postgres:local@127.0.0.1:54329/postgres \
  python ingest.py --sources sources.dummy.yaml
docker rm -f chunks-db
```

`sources.yaml` lists the official pages and is used when `--sources` is not
given. To ingest them into the shared database, once the team agrees:

```bash
python ingest.py --dry-run --show-chunks
python ingest.py --allow-remote-db
```

Read the notes at the top of `sources.yaml` first.

## Weekly run

`.github/workflows/ingest-weekly.yml` ingests `sources.yaml` into the shared
database every Monday at about 03:17 Japan time. If pages fail, it tries once more
after 10 minutes.

- **Alert:** if that fails too, it opens the issue "Weekly data ingest failed", or
  comments on it if it is still open. Close it once a run succeeds.
- **Run it by hand:** Actions > Weekly data ingest > Run workflow. `dry-run` writes
  nothing, `store` is the weekly run, and `store and prune` also deletes the pages
  that are no longer listed.
- **Pages no longer listed:** the weekly run keeps them and names them in the run
  summary as "not in the sources file".
- **Page removed from a site:** if it has its own entry, the run fails every week
  until you delete that entry.
- **60 days without repository activity:** GitHub turns the schedule off, and no alert
  is sent. Turn it back on under Actions > Weekly data ingest.

### Setting it up

The run logs in to the database as `ingest_bot`, which can only reach the `chunks`
table. Create it with SQL, because roles made in the Neon console get wider rights:

```sql
CREATE ROLE ingest_bot LOGIN PASSWORD '<long random password>';
GRANT USAGE ON SCHEMA public TO ingest_bot;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.chunks TO ingest_bot;
```

Then, in the repository settings, create the environment `ingest-prod`, limit
it to the `main` branch and add these secrets to it:

| Secret                | Value                                                     |
| --------------------- | --------------------------------------------------------- |
| `INGEST_POSTGRES_URL` | The shared database's URL with `ingest_bot` and its password |
| `AI_GATEWAY_API_KEY`  | A key for the AI Gateway                                  |

To change the password, run `ALTER ROLE ingest_bot PASSWORD '<new password>';` and
update the secret. If the `chunks` table is ever dropped and created again, repeat the
last `GRANT`.

## Sources file

| Field         | Required | Meaning                                                     |
| ------------- | -------- | ----------------------------------------------------------- |
| `url`         | yes      | Page to fetch (HTML only)                                    |
| `title`       | yes      | Shown with answers and repeated at the top of every chunk   |
| `language`    | yes      | `ja`, `en`, `zh` or `ko`                                    |
| `license_tag` | yes      | `government_standard_terms`, `free_reprint` or `link_only`  |
| `selector`    | no       | CSS selector for the main text (default `main`)             |
| `exclude`     | no       | CSS selectors to remove from inside it                      |

### Many pages at once

A `*` in `url` stands for any text, slashes included, and takes every matching page
from the site's sitemap:

```yaml
- url: https://www.example.ac.jp/students/*
  sitemap: https://www.example.ac.jp/page-sitemap.xml
  skip: ["*/news/*"]
  language: en
  license_tag: link_only
```

- `sitemap` is required and must list pages, not other sitemaps. Pages missing from
  it are not found.
- `skip` (optional) lists URLs to leave out; `*` works there too.
- `title` is not allowed; each page's own `<title>` is used.
- A page that also has its own entry uses that entry. If two wildcards match a page,
  the first one is used.
- If the sitemap cannot be read or nothing matches, the entry fails and nothing is
  pruned.

## How it behaves

- **Politeness:** sends a fixed user agent (`USER_AGENT` in `config.py`) and
  waits at least 2 seconds between requests to the same host, or longer if its
  `robots.txt` sets a `Crawl-delay`.
- **robots.txt:** read once per host and run, following RFC 9309, and checked on
  every redirect. The rules are obeyed on a 2xx answer. Any 4xx, including 401
  and 403, allows all paths. On a 5xx, a timeout or a network error the host is
  skipped. The status and decision are printed for each host.
- **Redirects:** up to 3 are followed, and chunks are stored under the final URL.
  The script prints a warning when that differs from the sources file; check the
  page and update the entry. Rows stored under the old URL stay until a run with
  `--prune` after that.
- **Extraction:** if the selector matches nothing, the source fails and its
  existing rows are kept.
- **Chunks:** aim for 500 to 800 tokens with about 80 of overlap. Counts are
  estimates (one per Japanese, Chinese or Korean character, one per four
  characters otherwise). Short pages give one smaller chunk.
- **Re-running:** unchanged chunks are not embedded again. For each page that
  was fetched successfully, rows that no longer match are deleted. Removing a
  page from the sources file does **not** delete its rows unless you pass
  `--prune`.
- **Pruning:** `--prune` ingests as usual, then deletes the rows of every page
  that is not in the sources file. Nothing is pruned if any source failed, or if
  the file shares no page with the database (probably the wrong file). Add
  `--dry-run` to list the pages first; this reads the database, so it needs
  `POSTGRES_URL`, and `--allow-remote-db` if that is not on your machine.
- **`source_updated_at`:** filled only when the page shows one unambiguous "last
  updated" date.

## Settings

`EMBEDDING_MODEL` and `EMBEDDING_DIMENSIONS` default to the values in
`web/lib/ai/embedding.ts`; change both places together. Chunks are embedded with
task type `RETRIEVAL_DOCUMENT`, so search queries must be embedded with
`RETRIEVAL_QUERY` and the same model and dimensions.
