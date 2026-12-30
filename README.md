# Waseda Answers

A multilingual chatbot that helps Waseda University international students find answers about university procedures and life in Japan, with every answer linked to its official source.

> **Unofficial student project.** Waseda Answers is built by GDGoC Waseda Collab Team 5. It is not affiliated with Waseda University or the Japanese government. Always confirm important information, such as visa or registration deadlines, with the official source or the relevant office.

## Status

Early development. See the [project proposal](https://docs.google.com/document/d/1p5huklTT_pg1Lycpb-me4BPWeqi9fr3e2Ng1KNO8KTg/edit) for scope and plans.

## What it does

- Answers questions in English, Japanese, Korean and Chinese
- Retrieves information from official sources and cites them in every answer
- Shows a confidence level and the last-updated date of each source
- Declines and points to the relevant office when its sources do not cover a question

## Repository structure

```
web/        Next.js app: chat, retrieval and answers (based on vercel/chatbot)
ingest/     Python ingestion: fetches the sources and stores them in the database
eval/       Test questions and evaluation scripts
```

## Getting started

The app runs against a local database, so nothing you do while developing affects production. You need [Node.js](https://nodejs.org) 20 or newer, [pnpm](https://pnpm.io), [Docker Desktop](https://www.docker.com/products/docker-desktop/), and Python 3.12 or newer for the sample data.

### Run the app

1. Open Docker Desktop, wait until it is running, then start the database:

   ```bash
   docker run -d --name waseda-db -e POSTGRES_PASSWORD=local \
     -p 127.0.0.1:54329:5432 pgvector/pgvector:pg18
   ```

   Expected: a long container ID on the last line. "Unable to find image" is normal the first time.

2. Create `web/.env.local` with these five lines:

   ```
   AUTH_SECRET=<output of: openssl rand -base64 32>
   POSTGRES_URL=postgresql://postgres:local@127.0.0.1:54329/postgres
   AI_GATEWAY_API_KEY=<your Vercel AI Gateway key>
   AUTH_GOOGLE_ID=<Google OAuth client ID>
   AUTH_GOOGLE_SECRET=<Google OAuth client secret>
   ```

   Team members can ask the backend developer for the AI Gateway key and the Google OAuth client. Never commit this file or post its contents.

   Sign-in uses Google and only accepts Waseda student accounts (`@akane.waseda.jp`, `@fuji.waseda.jp` and the other student subdomains). While the Google app is in testing mode, your account must also be added as a test user.

3. Install the dependencies and create the database tables:

   ```bash
   cd web
   pnpm install
   pnpm db:migrate
   ```

   Expected: `Migrations completed in ... ms` on the last line. Database notices above it are normal. If it says "skipping migrations", `POSTGRES_URL` is missing from `web/.env.local`.

4. Start the app, and leave this terminal open:

   ```bash
   pnpm dev
   ```

5. Open http://localhost:3000, sign in with your Waseda student Google account, and send a message. The bot says it cannot find answers in the official sources, because the database is still empty.

After restarting your computer, open Docker Desktop, run `docker start waseda-db`, then run `pnpm dev` from `web/`.

> **Do not use `vercel env pull` for local development.** It can give you the production database URL, and `pnpm db:migrate` would then change production.

### Add sample data (one-time setup)

This loads made-up test pages, so answers have sources and citations. On Windows, activate the environment with `.venv\Scripts\activate` instead of `source .venv/bin/activate`.

1. In a new terminal, from the repository root, serve the test pages and leave it running:

   ```bash
   cd ingest
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   python -m http.server 8765 --bind 127.0.0.1 --directory dummy_data
   ```

2. In another terminal, from the repository root, load them into the database:

   ```bash
   cd ingest
   source .venv/bin/activate
   python ingest.py --sources sources.dummy.yaml
   ```

   Expected: `9 chunks from 6 sources (mode=STORE) / 1 skipped, 0 failed`. One page is skipped on purpose.

3. Ask the bot "How early can I apply to extend my period of stay?". It should answer 70 days and cite a source. Citation links only open while the server from step 1 is running.

See [`ingest/README.md`](ingest/README.md) for more on ingestion, including the official sources.

### Models

Chat models are configured in `web/lib/ai/models.ts`, and requests go through the Vercel AI Gateway. To compare the models on the test questions, run `pnpm eval:models` from `web/` (it needs the sample data).

To check whether the app is ready to launch, run `pnpm eval:final` from `web/`. It asks the app's model every question in `eval/bear-questions.json` three times, using the production pages, and saves a report with a GO or NO-GO to `eval/results/`. The script cannot tell whether an answer is correct, so read the answers in the report before deciding.

Some questions list facts that an answer must state (`mustMatch`) or must not state (`mustNotMatch`), taken from the pages. Update them when a page changes: for example, the transcript questions expect the notice that certificates are suspended. `eval/wide-questions.json` has 82 more questions in four languages. Run it after changing the search or the prompt: `pnpm eval:models deepseek --questions wide-questions.json`. `eval/follow-up-questions.json` tests answers that differ by school or level, and conversations: `history` holds the earlier messages.

It logs in to the production database as `eval_reader`, which can only read the `chunks` table. Create it with SQL:

```sql
CREATE ROLE eval_reader LOGIN PASSWORD '<long random password>';
ALTER ROLE eval_reader SET default_transaction_read_only = on;
GRANT USAGE ON SCHEMA public TO eval_reader;
GRANT SELECT ON public.chunks TO eval_reader;
```

Then create `web/.env.eval.local` with one line, and never commit it: `POSTGRES_URL=<production URL with eval_reader and its password>`.

### Search

Search combines vector similarity with exact matches of the question's Japanese terms and acronyms (`searchChunks` in `web/lib/db/queries.ts`). To compare it with vector search alone, run `pnpm eval:retrieval` from `web/`. It needs the official pages, not the sample data: see [`ingest/README.md`](ingest/README.md).

## Data sources and licensing

Each source is tagged in the index with its reuse terms:

- **National government sites** (e.g., Immigration Services Agency): reusable under the Government Standard Terms of Use, compatible with CC BY 4.0. Answers cite the source and note that the content was summarized or translated.
- **Japan Pension Service**: free to link and reprint, unless a page states otherwise.
- **Municipal and Waseda sites**: linking and short quotes only. Answers are written in our own words and link to the original page.

## Team

GDGoC Waseda Collab Team 5

## Credits and license

This project is based on [vercel/chatbot](https://github.com/vercel/chatbot), licensed under the Apache License 2.0. Copyright 2024 Vercel, Inc. The original license is in [LICENSE](LICENSE). Modifications are by GDGoC Waseda Collab Team 5.