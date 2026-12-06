# Copyright 2013 Tiago Barroso
# Copyright 2013 Frank Kmiec
# Copyright 2013-2016 Aleksej
# Copyright 2017-2019 Joseph Lorimer <joseph@lorimer.me>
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
import re

from anki.cards import Card
from aqt import gui_hooks, mw

from .edit_shortcuts import shortcutsJson
from .legend import legendJson
from .links import linkedNoteIds, plainTitle, scriptJson, sourceSearch
from .settings import SettingsManager
from .util import isIrCard, loadFile, viewingIrText

# A text with more linked extracts than this only gets titles for the first
# ones; the rest still link, under a generic label.
MAX_EXTRACT_TITLES = 200


class ViewManager:
    _settings: SettingsManager = None

    def __init__(self):
        self._scrollScript = loadFile("web", "scroll.js")
        self._textScript = loadFile("web", "text.js")
        self._guttersScript = loadFile("web", "gutters.js")
        self._tocScript = loadFile("web", "table_of_contents.js")
        self._legendScript = loadFile("web", "shortcut_legend.js")
        self._editShortcutsScript = loadFile("web", "edit_shortcuts.js")
        self._extractLinksScript = loadFile("web", "extract_links.js")
        self._zoomFactor = 1

        gui_hooks.state_did_change.append(self.resetZoom)
        gui_hooks.card_will_show.append(self._prepareCard)
        mw.web.page().scrollPositionChanged.connect(self._saveScroll)

    def changeProfile(self, settings: SettingsManager):
        self._settings = settings

    def resetZoom(self, state, *_args):
        if not self._settings:
            return

        if state in ["deckBrowser", "overview"]:
            mw.web.setZoomFactor(self._settings["generalZoom"])
        elif state == "review" and not isIrCard(mw.reviewer.card):
            self._setZoom(self._zoomFactor)

    def zoomIn(self):
        if viewingIrText():
            cid = str(mw.reviewer.card.id)

            if cid not in self._settings["zoom"]:
                self._settings["zoom"][cid] = 1

            self._settings["zoom"][cid] += self._settings["zoomStep"]
            mw.web.setZoomFactor(self._settings["zoom"][cid])
        elif mw.state == "review":
            self._zoomFactor += self._settings["zoomStep"]
            mw.web.setZoomFactor(self._zoomFactor)
        else:
            self._settings["generalZoom"] += self._settings["zoomStep"]
            mw.web.setZoomFactor(self._settings["generalZoom"])

    def zoomOut(self):
        if viewingIrText():
            cid = str(mw.reviewer.card.id)

            if cid not in self._settings["zoom"]:
                self._settings["zoom"][cid] = 1

            self._settings["zoom"][cid] -= self._settings["zoomStep"]
            mw.web.setZoomFactor(self._settings["zoom"][cid])
        elif mw.state == "review":
            self._zoomFactor -= self._settings["zoomStep"]
            mw.web.setZoomFactor(self._zoomFactor)
        else:
            self._settings["generalZoom"] -= self._settings["zoomStep"]
            mw.web.setZoomFactor(self._settings["generalZoom"])

    def _setZoom(self, factor=None):
        if factor:
            mw.web.setZoomFactor(factor)
        else:
            mw.web.setZoomFactor(self._settings["zoom"][str(mw.reviewer.card.id)])

    def _prepareCard(self, html: str, card: Card, context: str) -> str:
        js = ""

        # For available contexts, see: https://addon-docs.ankiweb.net/reviewer-javascript.html
        if isIrCard(card) and context.endswith("Question"):
            cid = str(card.id)

            if cid not in self._settings["zoom"]:
                self._settings["zoom"][cid] = 1

            if cid not in self._settings["scroll"]:
                self._settings["scroll"][cid] = 0

            self._setZoom(self._settings["zoom"][cid])
            js += self._textScript
            js += self._guttersScript
            js += self._tocScript

            # Reaches the commands while a field has the caret, where the Qt
            # shortcuts cannot fire.
            js += f"IR_EDIT_SHORTCUTS = {shortcutsJson(self._settings)};\n"
            js += self._editShortcutsScript

            js += self._extractLinksJs(card)

            if self._settings["legendEnabled"]:
                js += f"IR_LEGEND = {legendJson(self._settings)};\n"
                js += self._legendScript

            js += f"""
SAVED_POSITION = {self._settings["scroll"][cid]};
LINE_SCROLL_FACTOR = {self._settings["lineScrollFactor"]};
PAGE_SCROLL_FACTOR = {self._settings["pageScrollFactor"]};
            """
            js += self._scrollScript
        else:
            # The legend is attached to document.body, which outlives the card
            # being replaced, so it has to be taken away when leaving an IR
            # question. Undefined until a legend has been shown, so this costs
            # nothing on a reviewer that has not seen one.
            js += (
                "if (window.__irLegendRemove) { window.__irLegendRemove(); }"
                "if (window.__irTocRemove) { window.__irTocRemove(); }"
                "if (window.__irExtractLinksHide) { window.__irExtractLinksHide(); }"
                # Padding reserved for the panels has to go with them.
                "if (window.IRGutters) { window.IRGutters.reset(); }"
            )

        if js:
            html += "<script id='ir-script'>" + js + "</script>"

        return html

    def _noteTitle(self, note) -> str:
        fields = dict(note.items())
        title = plainTitle(fields.get(self._settings["titleField"], ""))
        if not title:
            title = plainTitle(fields.get(self._settings["textField"], ""), 50)
        return title

    def _extractLinksJs(self, card: Card) -> str:
        """The data behind the links to and from this card's extracts.

        Lookups that fail leave a link without a title rather than break the
        card: none of this is needed to read it.
        """
        extracts = {}
        source = None
        sourceTitle = ""

        try:
            note = card.note()
            text = dict(note.items()).get(self._settings["textField"], "")

            for nid in linkedNoteIds(text)[:MAX_EXTRACT_TITLES]:
                try:
                    extracts[str(nid)] = self._noteTitle(mw.col.get_note(nid))
                except Exception:  # pylint: disable=broad-except
                    # The extract has been deleted since.
                    extracts[str(nid)] = None

            # The source predates its extract. Copies of the same highlight
            # can turn up in later extracts of the source, but those are all
            # newer, so the oldest match is the one it came from.
            older = [nid for nid in mw.col.find_notes(sourceSearch(note.id)) if nid < note.id]
            if older:
                source = int(min(older))
                sourceTitle = self._noteTitle(mw.col.get_note(source))
        except Exception:  # pylint: disable=broad-except
            pass

        return (
            f"IR_EXTRACTS = {scriptJson(extracts)};\n"
            f"IR_EXTRACT_SOURCE = {scriptJson(source)};\n"
            f"IR_EXTRACT_SOURCE_TITLE = {scriptJson(sourceTitle)};\n"
            + self._extractLinksScript
        )

    def _saveScroll(self, _event=None):
        if viewingIrText() and mw.reviewer.card is not None:
            cid = str(mw.reviewer.card.id)

            def callback(currentPos):
                # None means the position was not worth recording (see below).
                if currentPos is None:
                    return
                self._settings["scroll"][cid] = currentPos

            # While a field is being edited, another add-on may swap the field's
            # HTML for its raw value, which reflows the page and fires a bogus
            # scroll event. Don't record the position that comes out of it.
            mw.web.evalWithCallback(
                'document.querySelector("#qa[data-efdrc-editing]")'
                " ? null : window.pageYOffset;",
                callback,
            )
