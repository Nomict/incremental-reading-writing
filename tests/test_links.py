import json
import os
import re
from pathlib import Path
from unittest import TestCase

# ir/__init__.py imports aqt unless this is set, and that import happens while
# pytest is collecting, before the conftest fixture gets a chance to set it.
os.environ.setdefault("IR_TESTING", "1")

from ir.links import (  # noqa: E402
    linkedNoteIds,
    parseOpenCommand,
    plainTitle,
    scriptJson,
    sourceSearch,
)

WEB_DIR = Path(__file__).resolve().parent.parent / "ir" / "web"


class LinkedNoteIdsTests(TestCase):
    def test_finds_each_linked_extract_once_in_order(self):
        text = (
            '<span data-ir-extract="222" style="background-color: green">a</span>'
            '<span style="background-color: green" data-ir-extract="111">b</span>'
            '<span data-ir-extract="222">c</span>'
        )

        self.assertEqual([222, 111], linkedNoteIds(text))

    def test_ignores_placeholders_of_extracts_never_saved(self):
        text = '<span data-ir-extract="pending-abc123">a</span>'

        self.assertEqual([], linkedNoteIds(text))

    def test_handles_an_empty_field(self):
        self.assertEqual([], linkedNoteIds(""))
        self.assertEqual([], linkedNoteIds(None))


class SourceSearchTests(TestCase):
    def test_matches_the_attribute_as_stored(self):
        search = sourceSearch(1700000000123)
        # Anki's `_` is any one character: here, the quotes.
        pattern = re.escape(search).replace("_", ".")
        stored = '<span data-ir-extract="1700000000123">x</span>'

        self.assertRegex(stored, pattern)

    def test_does_not_match_a_longer_id(self):
        pattern = re.escape(sourceSearch(123)).replace("_", ".")

        self.assertNotRegex('<span data-ir-extract="91234">x</span>', pattern)

    def test_needs_no_quoting(self):
        self.assertNotRegex(sourceSearch(5), r"[\s\"():]")


class ParseOpenCommandTests(TestCase):
    def test_reads_the_note_id(self):
        self.assertEqual(42, parseOpenCommand("ir:open:42"))

    def test_rejects_anything_else(self):
        for message in ["ir:open:", "ir:open:12a", "ir:extract", "open:1", None, 5]:
            self.assertIsNone(parseOpenCommand(message), message)


class PlainTitleTests(TestCase):
    def test_strips_markup_and_entities(self):
        self.assertEqual("A & B title", plainTitle("<b>A &amp; B</b>&nbsp;title"))

    def test_shortens_a_long_title(self):
        title = plainTitle("word " * 50, limit=20)

        self.assertLessEqual(len(title), 20)
        self.assertTrue(title.endswith("…"))


class ScriptJsonTests(TestCase):
    def test_cannot_close_the_script_element(self):
        rendered = scriptJson({"1": "</script><b>"})

        self.assertNotIn("<", rendered)
        self.assertEqual({"1": "</script><b>"}, json.loads(rendered))


class CardScriptTests(TestCase):
    """The card scripts run again, in the same window, for every IR card."""

    def test_nothing_is_declared_at_the_top_level_with_const_or_let(self):
        # A second top-level const/let/class of the same name is a SyntaxError
        # that stops the whole IR script on the next card -- which is how the
        # legend and table of contents disappeared after the first card.
        for script in WEB_DIR.glob("*.js"):
            for number, line in enumerate(script.read_text().splitlines(), 1):
                self.assertIsNone(
                    re.match(r"(const|let|class)\s", line),
                    f"{script.name}:{number}: {line}",
                )
