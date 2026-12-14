"""Settings for the ingestion script.

The environment wins. web/.env.local is a fallback for the few keys below only,
and nothing from it is copied into the process environment.
"""

import os
from pathlib import Path

from dotenv import dotenv_values

ENV_FILE = Path(__file__).resolve().parent.parent / "web" / ".env.local"

_FILE_KEYS = (
    "AI_GATEWAY_API_KEY",
    "POSTGRES_URL",
    "EMBEDDING_MODEL",
    "EMBEDDING_DIMENSIONS",
)


def setting(name: str, default: str = "") -> str:
    if os.environ.get(name):
        return os.environ[name]
    if name in _FILE_KEYS and ENV_FILE.exists():
        return dotenv_values(ENV_FILE).get(name) or default
    return default


# Match web/lib/ai/embedding.ts
EMBEDDING_MODEL = setting("EMBEDDING_MODEL", "google/gemini-embedding-001")
EMBEDDING_DIMENSIONS = int(setting("EMBEDDING_DIMENSIONS", "768"))

# The query side should use RETRIEVAL_QUERY under the same model and dimensions.
EMBEDDING_TASK_TYPE = "RETRIEVAL_DOCUMENT"
EMBEDDINGS_URL = "https://ai-gateway.vercel.sh/v1/embeddings"
EMBEDDING_BATCH_SIZE = 16

# Loose estimate of token counts (see chunker.estimate_tokens).
CHUNK_MIN_TOKENS = 500
CHUNK_MAX_TOKENS = 800
CHUNK_OVERLAP_TOKENS = 80

USER_AGENT = setting(
    "INGEST_USER_AGENT",
    "GDGWasedaTeam5Bot/0.1 (+https://github.com/gdgw2627-team5/chatbot)",
)
REQUEST_DELAY_SECONDS = 3.0

LANGUAGES = ("ja", "en", "zh", "ko")
LICENSE_TAGS = ("government_standard_terms", "free_reprint", "link_only")
