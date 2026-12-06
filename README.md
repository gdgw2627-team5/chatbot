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
web/        Next.js frontend (based on vercel/chatbot)
backend/    Python RAG pipeline: ingestion, retrieval, generation
eval/       Test questions and evaluation scripts
```

## Getting started

### Frontend (`web/`)

The frontend needs the environment variables defined in [`web/.env.example`](web/.env.example). Never commit your `.env` or `.env.local` file, since it contains keys for the AI and authentication providers.

**Option A: pull variables from Vercel (recommended for team members)**

1. Install the Vercel CLI: `npm i -g vercel`
2. Link your local copy to the team's Vercel project: `vercel link`
3. Download the environment variables: `vercel env pull`

**Option B: set them manually**

Copy `.env.example` to `.env.local` and fill in the values. Outside Vercel, model calls through the Vercel AI Gateway also need `AI_GATEWAY_API_KEY`.

Then install dependencies, set up the database, and start the dev server:

```bash
cd web
pnpm install
pnpm db:migrate   # set up the database or apply the latest changes
pnpm dev
```

The app runs at http://localhost:3000.

**Models:** chat models are configured in `web/lib/ai/models.ts`. The template routes requests through the Vercel AI Gateway. We plan to use Gemini models, selected by evaluation.

### Backend (`backend/`)

Setup instructions will be added once the pipeline is in place.

## Data sources and licensing

Each source is tagged in the index with its reuse terms:

- **National government sites** (e.g., Immigration Services Agency): reusable under the Government Standard Terms of Use, compatible with CC BY 4.0. Answers cite the source and note that the content was summarized or translated.
- **Japan Pension Service**: free to link and reprint, unless a page states otherwise.
- **Municipal and Waseda sites**: linking and short quotes only. Answers are written in our own words and link to the original page.

## Team

GDGoC Waseda Collab Team 5

## Credits and license

This project is based on [vercel/chatbot](https://github.com/vercel/chatbot), licensed under the Apache License 2.0. Copyright 2024 Vercel, Inc. The original license is in [LICENSE](LICENSE). Modifications are by GDGoC Waseda Collab Team 5.