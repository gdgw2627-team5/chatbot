from datetime import date

import pytest
from conftest import load_page

from extract import TextExtractionError, clean, extract, find_updated_date

CITY_EXCLUDE = (".sectionSurvey01", ".miniEnqMsg", ".fb-share-button")


@pytest.fixture(scope="module")
def stay_extension():
    return extract(load_page("immigration/stay-extension.html"), "#contentsArea")


def test_list_items_keep_their_marker_and_heading(stay_extension):
    items = [b for b in stay_extension.blocks if b.headings[-1:] == ("申請できる人",)]
    assert len(items) == 4
    assert all(b.is_atomic and b.text.startswith("- ") for b in items)
    assert (
        items[0].text
        == "- 申請者本人。ただし十五歳未満の場合は、保護者が代わりに申請します。"
    )


def test_circled_numbers_in_list_items_become_plain(stay_extension):
    documents = [
        b.text
        for b in stay_extension.blocks
        if b.is_atomic and b.headings[-1:] == ("必要な書類",)
    ]
    assert documents[0].startswith("- (1) 更新申請書。")  # ① in the page


def test_ordered_lists_are_numbered():
    html = (
        "<main><p>" + "Enough text to pass the minimum length check. " * 3 + "</p>"
        '<ol start="3"><li>three</li><li value="7">seven</li><li>eight</li></ol>'
        "</main>"
    )
    items = [b.text for b in extract(html, "main").blocks if b.is_atomic]
    assert items == ["3. three", "7. seven", "8. eight"]


def test_table_cell_spanning_columns_gets_both_labels(stay_extension):
    texts = [b.text for b in stay_extension.blocks]
    assert (
        "更新後の期間: 三年超 | 手数料 / 窓口, 手数料 / オンライン: "
        "4,444円(方法を問わず同じ)"
    ) in texts


def test_table_cell_spanning_rows_repeats_in_each_row(stay_extension):
    rows = [b for b in stay_extension.blocks if b.text.startswith("区分: 奨学生 |")]
    assert len(rows) == 2


def test_table_rows_carry_their_first_cell_as_subject(stay_extension):
    row = next(b for b in stay_extension.blocks if "1,111円" in b.text)
    assert row.subject == "更新後の期間: 三か月以下"
    assert row.is_atomic


def test_navigation_is_removed():
    page = extract(load_page("immigration/side-job.html"), "#contentsArea")
    assert not any("本文ではありません" in b.text for b in page.blocks)


def test_excluded_selectors_are_removed():
    page = extract(load_page("city/move-in.html"), "#primaryIn01", CITY_EXCLUDE)
    text = "\n".join(b.text for b in page.blocks)
    assert "アンケート" not in text
    assert "シェアする" not in text
    assert "ご意見をお聞かせください" not in text


def test_selector_matching_nothing_fails():
    with pytest.raises(TextExtractionError, match="matched nothing"):
        extract(load_page("immigration/side-job.html"), "#missing")


def test_too_little_text_fails():
    with pytest.raises(TextExtractionError, match="only 5 characters"):
        extract("<main><p>short</p></main>", "main")


@pytest.mark.parametrize(
    "text",
    [
        "最終更新日:2025年3月2日",
        "최종 수정일: 2025년 3월 2일",
        "Last updated: 2025-03-02",
        "Last updated: March 2, 2025",
    ],
)
def test_updated_date_is_found(text):
    assert find_updated_date(text) == date(2025, 3, 2)


@pytest.mark.parametrize(
    "text",
    [
        "最終更新日 2025年3月2日 最終更新日 2025年4月1日",  # two dates: ambiguous
        "Last updated: 2099-01-01",  # a future date is a deadline
        "次回の更新日 2025年3月2日",  # "next renewal date", not an update
        "Last updated: Smarch 2, 2025",  # not a month
    ],
)
def test_updated_date_is_not_guessed(text):
    assert find_updated_date(text) is None


def test_clean_keeps_numbers_apart():
    assert clean("① 申請") == "(1) 申請"
    assert clean("17,510¹ yen") == "17,510[1] yen"


def test_clean_joins_japanese_lines_without_a_space():
    assert clean("申請\n書") == "申請書"
    assert clean("a\n b") == "a b"
