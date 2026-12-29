"""Turn a page into text blocks that remember which headings they sit under."""

import re
import unicodedata
from dataclasses import dataclass
from datetime import date

from bs4 import BeautifulSoup
from bs4.element import NavigableString, PreformattedString, Tag

from models import IngestError

MIN_TEXT_CHARS = 100
ALWAYS_REMOVE = "script, style, noscript, template, nav, form, button, iframe, svg"
HEADINGS = {"h1", "h2", "h3", "h4", "h5", "h6"}
TITLE_BUTTONS = ", ".join(
    f"{tag} button" for tag in (*sorted(HEADINGS), "dt", "summary")
)
# First characters that mark a <sup> as a footnote or exponent, not "1st".
_FOOTNOTE = set("0123456789*※注(（＊")
BLOCK_TAGS = {
    "address",
    "article",
    "aside",
    "blockquote",
    "caption",
    "dd",
    "details",
    "div",
    "dl",
    "dt",
    "figcaption",
    "figure",
    "footer",
    "header",
    "hr",
    "main",
    "ol",
    "p",
    "pre",
    "section",
    "summary",
    "ul",
}

# NFKC would turn a circled 1 into a bare "1" that merges with what follows.
_CIRCLED = {
    code: f"({int(unicodedata.numeric(chr(code)))})"
    for first, last in ((0x2460, 0x2473), (0x3251, 0x325F), (0x32B1, 0x32BF))
    for code in range(first, last + 1)
}
# Characters between which a source line break should not become a space.
_NO_SPACE = r"[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]"

_ENGLISH_MONTHS = {
    "january": 1,
    "february": 2,
    "march": 3,
    "april": 4,
    "may": 5,
    "june": 6,
    "july": 7,
    "august": 8,
    "september": 9,
    "october": 10,
    "november": 11,
    "december": 12,
}
_LABEL_EN = r"last\s+updated(?:\s+date)?\s*:?\s*"
# A bare 更新日 also means "renewal date", so it only counts when no other
# Japanese text runs into it (as in 次回の更新日 or 有効期間の更新日).
_LABEL_JA = r"(?:最終更新日|ページ更新日|(?<![\u3041-\u30ff\u4e00-\u9fff])更新日期?)"
_DATE_YMD = (
    _LABEL_JA + r"\s*:?\s*(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日",
    r"(?:최종\s*수정일|최종\s*업데이트|수정일)\s*:?\s*(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일",
    _LABEL_EN + r"(\d{4})-(\d{1,2})-(\d{1,2})",
)
_DATE_MDY = _LABEL_EN + r"([a-z]+)\s+(\d{1,2}),\s*(\d{4})"


class TextExtractionError(IngestError):
    """The main text could not be found."""


@dataclass(frozen=True)
class Block:
    headings: tuple[str, ...]
    text: str
    is_atomic: bool = False  # a table row or list item: keep it whole if possible
    subject: str = ""  # a table row's first cell, repeated if the row is split


@dataclass(frozen=True)
class Page:
    blocks: list[Block]
    last_updated: date | None
    title: str


def clean(text: str) -> str:
    # Likewise a superscript footnote mark would turn 17,510 into 17,5101.
    text = re.sub(
        r"(?<=\d)[\u00b2\u00b3\u00b9\u2070\u2074-\u2079]+",
        lambda mark: f"[{unicodedata.normalize('NFKC', mark.group())}]",
        text,
    )
    text = unicodedata.normalize("NFKC", text.translate(_CIRCLED))
    text = re.sub(rf"(?<={_NO_SPACE})[ \t]*\n\s*(?={_NO_SPACE})", "", text)
    return re.sub(r"\s+", " ", text).strip()


def find_updated_date(text: str) -> date | None:
    """The page's own "last updated" date, only if it is unambiguous."""
    found = []
    for pattern in _DATE_YMD:
        for year, month, day in re.findall(pattern, text, re.IGNORECASE):
            found.append((int(year), int(month), int(day)))
    for month, day, year in re.findall(_DATE_MDY, text, re.IGNORECASE):
        if month.lower() in _ENGLISH_MONTHS:
            found.append((int(year), _ENGLISH_MONTHS[month.lower()], int(day)))
    dates = set()
    for parts in found:
        try:
            parsed = date(*parts)
        except ValueError:
            continue
        if parsed <= date.today():  # a future date is a deadline, not an update
            dates.add(parsed)
    return dates.pop() if len(dates) == 1 else None


def _int(value: object, default: int) -> int:
    try:
        return int(str(value))
    except ValueError:
        return default


def _span(cell: Tag, name: str) -> int:
    return min(max(_int(cell.get(name), 1), 1), 100)


def _table_grid(table: Tag) -> list[list[Tag | None]]:
    """Lay out cells so that merged cells appear in every position they cover."""
    grid = []
    carried = {}  # column -> (cell, rows still to cover)
    for tr in table.find_all("tr"):
        if tr.find_parent("table") is not table:
            continue
        cells = tr.find_all(["th", "td"], recursive=False)
        row = []
        while cells or any(column >= len(row) for column in carried):
            column = len(row)
            if column in carried:
                cell, left = carried.pop(column)
                row.append(cell)
                if left > 1:
                    carried[column] = (cell, left - 1)
            elif cells:
                cell = cells.pop(0)
                for _ in range(_span(cell, "colspan")):
                    if _span(cell, "rowspan") > 1:
                        carried[len(row)] = (cell, _span(cell, "rowspan") - 1)
                    row.append(cell)
            else:
                row.append(None)
        grid.append(row)
    return grid


class _Extractor:
    def __init__(self, in_cell: bool = False):
        self.blocks: list[Block] = []
        self._in_cell = in_cell
        self._headings: dict[int, str] = {}
        self._unused: set[int] = set()  # heading levels no block has carried yet
        self._buffer: list[str] = []
        self._prefix = ""

    def _path(self) -> tuple[str, ...]:
        self._unused.clear()  # every caller puts this path on a block
        return tuple(self._headings[level] for level in sorted(self._headings))

    def close_headings(self, level: int = 1):
        """Drop headings at this level and below, keeping any with no text."""
        for current in sorted(self._headings, reverse=True):
            if current < level:
                break
            text = self._headings.pop(current)
            if current in self._unused:
                self._unused.discard(current)
                self.blocks.append(Block(self._path(), text))

    def flush(self):
        text = clean("".join(self._buffer))
        self._buffer = []
        if text:
            self.blocks.append(
                Block(self._path(), self._prefix + text, bool(self._prefix))
            )
            self._prefix = ""

    def walk(self, node: Tag):
        for child in node.children:
            if isinstance(child, PreformattedString):  # comments, doctype
                continue
            if isinstance(child, NavigableString):
                self._buffer.append(str(child))
                continue
            if not isinstance(child, Tag):
                continue
            match child.name:
                case name if name in HEADINGS and not self._in_cell:
                    self.flush()
                    level = int(name[1])
                    self.close_headings(level)
                    heading = clean(child.get_text())
                    if heading:
                        self._headings[level] = heading
                        self._unused.add(level)
                case "sup" if child.get_text().strip()[:1] in _FOOTNOTE:
                    self._buffer.append("[")
                    self.walk(child)
                    self._buffer.append("]")
                case "table":
                    self.flush()
                    self._table(child)
                case "li":
                    self.flush()
                    self._prefix = self._list_marker(child)
                    self._walk_block(child)
                    self._prefix = ""
                case "br":
                    self.flush()
                case name if name in BLOCK_TAGS or name in HEADINGS:
                    self._walk_block(child)
                case _:
                    self.walk(child)

    def _walk_block(self, node: Tag):
        """Walk an element whose text must not run into its neighbours'."""
        self.flush()
        self.walk(node)
        self.flush()

    @staticmethod
    def _list_marker(item: Tag) -> str:
        if item.parent is None or item.parent.name != "ol":
            return "- "
        number = _int(item.parent.get("start"), 1)
        for sibling in reversed(item.find_previous_siblings("li")):
            number = _int(sibling.get("value"), number) + 1
        return f"{_int(item.get('value'), number)}. "

    def _add(self, text: str, subject: str = ""):
        if text:
            self.blocks.append(Block(self._path(), text, True, subject))

    def _table(self, table: Tag):
        caption = table.find("caption", recursive=False)
        if caption:
            self._add(clean(caption.get_text()))

        grid = _table_grid(table)
        header_rows = 0
        while header_rows < len(grid) - 1 and all(
            cell is not None and cell.name == "th" for cell in grid[header_rows]
        ):
            header_rows += 1

        texts = {}

        def cell_text(cell: Tag) -> str:
            if id(cell) not in texts:
                inner = _Extractor(in_cell=True)
                inner.walk(cell)
                inner.flush()
                texts[id(cell)] = " ".join(block.text for block in inner.blocks)
            return texts[id(cell)]

        labels: dict[int, list[str]] = {}
        for row in grid[:header_rows]:
            for column, cell in enumerate(row):
                value = cell_text(cell) if cell is not None else ""
                if value and value not in labels.setdefault(column, []):
                    labels[column].append(value)

        for row in grid[header_rows:]:
            # A cell spanning several columns is labelled with all of them.
            spanned: dict[int, tuple[Tag, list[str]]] = {}
            for column, cell in enumerate(row):
                if cell is None:
                    continue
                names = spanned.setdefault(id(cell), (cell, []))[1]
                label = " / ".join(labels.get(column, []))
                if label and label not in names:
                    names.append(label)
            parts = []
            for cell, names in spanned.values():
                value = cell_text(cell)
                if value:
                    parts.append(f"{', '.join(names)}: {value}" if names else value)
            subject = parts[0][:100] if len(parts) > 1 else ""
            self._add(" | ".join(parts), subject)


def extract(html: str, selector: str, exclude: tuple[str, ...] = ()) -> Page:
    soup = BeautifulSoup(html, "html.parser")
    last_updated = find_updated_date(unicodedata.normalize("NFKC", soup.get_text()))

    title = clean(soup.title.get_text()) if soup.title else ""

    matches = soup.select(selector)
    ids = {id(match) for match in matches}
    roots = [m for m in matches if not any(id(p) in ids for p in m.parents)]
    if not roots:
        raise TextExtractionError(f"selector {selector!r} matched nothing")

    extractor = _Extractor()
    for root in roots:
        for button in root.select(TITLE_BUTTONS):
            button.unwrap()
        for unwanted in root.select(", ".join((ALWAYS_REMOVE, *exclude))):
            unwanted.extract()
        extractor.walk(root)
        extractor.flush()
    extractor.close_headings()

    length = sum(len(block.text) for block in extractor.blocks)
    if length < MIN_TEXT_CHARS:
        raise TextExtractionError(
            f"only {length} characters of text under {selector!r}"
        )
    return Page(extractor.blocks, last_updated, title)
