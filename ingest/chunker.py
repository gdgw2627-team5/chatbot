"""Consolidate text blocks into overlapping chunks of roughly 500-800 tokens each."""

import math
import re
from dataclasses import dataclass

from extract import Block

_WIDE = re.compile(
    r"[\u1100-\u11ff\u3000-\u30ff\u3130-\u318f\u3400-\u4dbf\u4e00-\u9fff"
    r"\uac00-\ud7af\uf900-\ufaff\uff00-\uffef\U00020000-\U0003ffff]"
)
# Zero-width split points
_SENTENCE_END = re.compile(r"(?<=。)|(?<=[.!?])(?=\s)")
# Space between title and heading lines
_HEADER_SPACE = 200


@dataclass(frozen=True)
class ChunkSettings:
    min_tokens: int
    max_tokens: int
    overlap_tokens: int

    def __post_init__(self):
        # A smaller maximum leaves no room for text, and _hard_split never ends.
        if self.max_tokens <= _HEADER_SPACE:
            raise ValueError(f"max_tokens must be more than {_HEADER_SPACE}")
        if not 0 <= self.overlap_tokens < self.max_tokens:
            raise ValueError("overlap_tokens must be at least 0 and below max_tokens")


@dataclass(frozen=True)
class _Unit:
    headings: tuple[str, ...]
    text: str
    starts_block: bool


def estimate_tokens(text: str) -> int:
    """Rough count: one per Japanese, Chinese or Korean character, else 1 per 4."""
    wide = len(_WIDE.findall(text))
    return wide + math.ceil((len(text) - wide) / 4)


def _hard_split(text: str, limit: int):
    while estimate_tokens(text) > limit:
        # `limit` characters can never be more than `limit` estimated tokens.
        space = text.rfind(" ", limit // 2, limit)
        cut = space if space > 0 else limit
        yield text[:cut]
        text = text[cut:]
    yield text


def _units(blocks: list[Block], limit: int):
    for block in blocks:
        headings = block.headings
        if block.is_atomic and estimate_tokens(block.text) <= limit:
            pieces = [block.text]
        else:
            pieces = [p for p in _SENTENCE_END.split(block.text) if p]
            if block.subject and estimate_tokens(block.text) > limit:
                # So every part of a split table row still says which row it is.
                headings = (*headings, block.subject)
        starts_block = True
        for piece in pieces:
            for part in _hard_split(piece, limit):
                yield _Unit(headings, part, starts_block)
                starts_block = False


def _render(title: str, units: list[_Unit]) -> str:
    """Return the contents of a chunk in the following format:

    <page title>
    # <heading> > <subheading>
    <block text>
    <block text>
    """
    lines = [title]
    headings = None
    for unit in units:
        if unit.headings != headings:
            headings = unit.headings
            path = headings[1:] if headings[:1] == (title,) else headings
            if path:
                lines.append("# " + " > ".join(path))
            lines.append(unit.text.strip())
        elif unit.starts_block:
            lines.append(unit.text.strip())
        else:
            lines[-1] += unit.text
    return "\n".join(lines)


def _size(title: str, units: list[_Unit]) -> int:
    return estimate_tokens(_render(title, units))


def _tail(units: list[_Unit], overlap: int) -> list[_Unit]:
    """The last few units of a chunk. Repeated at the start of the next chunk."""
    tail, total = [], 0
    for unit in reversed(units[1:]):
        size = estimate_tokens(unit.text)
        if total + size > (overlap if tail else overlap * 2):
            break
        tail.insert(0, unit)
        total += size
    return tail


def _rebalance(
    title: str,
    previous: list[_Unit],
    rest: list[_Unit],
    settings: ChunkSettings,
) -> list[list[_Unit]]:
    """Re-split the final two chunks into more even sizes."""
    units = previous + rest
    best = [previous, _tail(previous, settings.overlap_tokens) + rest]
    best_smallest = min(_size(title, chunk) for chunk in best)
    for cut in range(1, len(units)):
        pair = [units[:cut], _tail(units[:cut], settings.overlap_tokens) + units[cut:]]
        sizes = [_size(title, chunk) for chunk in pair]
        if max(sizes) <= settings.max_tokens and min(sizes) > best_smallest:
            best, best_smallest = pair, min(sizes)
    return best


def chunk_blocks(
    title: str,
    blocks: list[Block],
    settings: ChunkSettings,
) -> list[str]:
    units = list(_units(blocks, settings.max_tokens - _HEADER_SPACE))
    sizes = [estimate_tokens(unit.text) for unit in units]
    remaining = sum(sizes)  # tokens not yet placed in any chunk

    def share() -> float:
        # Aim for equal-sized chunks, to avoid a tiny one at the end.
        count = math.ceil(remaining / (settings.max_tokens - settings.overlap_tokens))
        return remaining / count if count > 1 else math.inf

    chunks: list[list[_Unit]] = []
    current: list[_Unit] = []
    fresh = 0  # tokens in `current` that are not overlap
    added = 0  # units in `current` that are not overlap
    target = share()

    for unit, size in zip(units, sizes):
        if fresh:
            full = _size(title, [*current, unit]) > settings.max_tokens
            section_end = (
                unit.headings != current[-1].headings
                and fresh >= settings.min_tokens
                and remaining >= settings.min_tokens // 2
            )
            if full or section_end or fresh >= target:
                chunks.append(current)
                current = _tail(current, settings.overlap_tokens)
                fresh = added = 0
                target = share()
        while current and not fresh:
            if _size(title, [*current, unit]) <= settings.max_tokens:
                break
            current = current[1:]
        current.append(unit)
        fresh += size
        added += 1
        remaining -= size

    if fresh:
        chunks.append(current)
        if len(chunks) > 1 and fresh < settings.min_tokens // 2:
            chunks[-2:] = _rebalance(title, chunks[-2], current[-added:], settings)
    return [_render(title, chunk) for chunk in chunks]
