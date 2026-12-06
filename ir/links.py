# Copyright 2026 Incremental Reading contributors
#
# Permission to use, copy, modify, and distribute this software for any purpose
# with or without fee is hereby granted, provided that the above copyright
# notice and this permission notice appear in all copies.
#
# THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH
# REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY
# AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
# INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM
# LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR
# OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
# PERFORMANCE OF THIS SOFTWARE.

"""Links between an extract and the text it came from.

Extracting marks the highlight left in the source with the new note's id, as a
data-ir-extract attribute. That is the only record: it lives in the source
note's own field, so it syncs with it and goes away with it, and needs no extra
field on anyone's note type. The way back, from an extract to its source, is a
search for that attribute.

Kept apart from the view so it can be tested without a running Anki.
"""

import html
import json
import re
from typing import List, Optional

ATTRIBUTE = "data-ir-extract"
OPEN_PREFIX = "ir:open:"

# Highlights marked through the Add dialog carry this until the note is saved.
PENDING_PREFIX = "pending-"

_LINKED = re.compile(ATTRIBUTE + r"""\s*=\s*["']?(\d+)["']?""")
_TAG = re.compile(r"<[^>]*>")


def linkedNoteIds(fieldHtml: str) -> List[int]:
    """The extracts a text links to, in the order they appear, each once."""
    seen: List[int] = []
    for match in _LINKED.finditer(fieldHtml or ""):
        nid = int(match.group(1))
        if nid not in seen:
            seen.append(nid)
    return seen


def sourceSearch(nid: int) -> str:
    """An Anki search for the note whose text links to this one.

    Anki matches unqualified terms against the raw field HTML. The `_` on each
    side stands for the quote around the attribute value, which saves escaping
    quotes inside the search, and also stops one id matching inside a longer
    one.
    """
    return f"{ATTRIBUTE}=_{int(nid)}_"


def parseOpenCommand(message) -> Optional[int]:
    """The note id an "open" message from the card asks for, or None."""
    if not isinstance(message, str) or not message.startswith(OPEN_PREFIX):
        return None
    body = message[len(OPEN_PREFIX) :]
    return int(body) if body.isdigit() else None


def plainTitle(fieldHtml: str, limit: int = 80) -> str:
    """A field's text for showing in a link: no markup, one line, not too long."""
    text = " ".join(html.unescape(_TAG.sub(" ", fieldHtml or "")).split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def scriptJson(value) -> str:
    """Data for the card script, safe to embed in a <script> block."""
    return (
        json.dumps(value)
        .replace("<", "\\u003c")
        .replace(">", "\\u003e")
        .replace("&", "\\u0026")
    )
