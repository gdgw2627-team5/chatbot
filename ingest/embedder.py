"""Embeddings through the AI Gateway's OpenAI-compatible endpoint."""

import http.client
import json
import random
import time
import urllib.error
import urllib.request

import config
from models import IngestError

MAX_ATTEMPTS = 6
TIMEOUT_SECONDS = 60


class EmbeddingError(IngestError):
    """The gateway did not return usable embeddings."""


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    # urllib might resend an API key to another page by mistake
    def redirect_request(self, *args, **kwargs):
        return None


_opener = urllib.request.build_opener(_NoRedirect)


def _post(payload: dict, api_key: str) -> dict:
    request = urllib.request.Request(
        config.EMBEDDINGS_URL,
        data=json.dumps(payload).encode(),
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "User-Agent": config.USER_AGENT,
        },
    )
    failure = ""
    for attempt in range(1, MAX_ATTEMPTS + 1):
        wait = 2**attempt + random.random()
        try:
            with _opener.open(request, timeout=TIMEOUT_SECONDS) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            try:
                detail = error.read(500).decode("utf-8", errors="replace")
            except (OSError, http.client.HTTPException):
                detail = ""
            if error.code not in (408, 429) and error.code < 500:
                raise EmbeddingError(f"HTTP {error.code}: {detail}") from error
            failure = f"HTTP {error.code}: {detail}"
            retry_after = error.headers.get("Retry-After", "")
            if retry_after.isdigit():
                wait = min(int(retry_after), 120)
        except (OSError, http.client.HTTPException, json.JSONDecodeError) as error:
            failure = f"{type(error).__name__}: {error}"
        if attempt < MAX_ATTEMPTS:
            time.sleep(wait)
    raise EmbeddingError(f"gave up after {MAX_ATTEMPTS} attempts; last {failure}")


def embed(texts: list[str], api_key: str) -> list[list[float]]:
    api_key = api_key.strip()
    if not (api_key.isascii() and api_key.isprintable()):
        raise EmbeddingError("AI_GATEWAY_API_KEY contains unusable characters")
    vectors = []
    for start in range(0, len(texts), config.EMBEDDING_BATCH_SIZE):
        batch = texts[start : start + config.EMBEDDING_BATCH_SIZE]
        response = _post(
            {
                "model": config.EMBEDDING_MODEL,
                "input": batch,
                "dimensions": config.EMBEDDING_DIMENSIONS,
                "providerOptions": {
                    "google": {
                        "outputDimensionality": config.EMBEDDING_DIMENSIONS,
                        "taskType": config.EMBEDDING_TASK_TYPE,
                    }
                },
            },
            api_key,
        )
        data = sorted(response.get("data", []), key=lambda item: item["index"])
        if len(data) != len(batch):
            raise EmbeddingError(f"sent {len(batch)} texts, got {len(data)} vectors")
        for item in data:
            vector = item["embedding"]
            if len(vector) != config.EMBEDDING_DIMENSIONS:
                raise EmbeddingError(
                    f"expected {config.EMBEDDING_DIMENSIONS} dimensions, "
                    f"got {len(vector)}"
                )
            vectors.append(vector)
    return vectors
