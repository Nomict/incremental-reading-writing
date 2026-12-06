# Copyright 2013 Tiago Barroso
# Copyright 2013 Frank Kmiec
# Copyright 2013-2016 Aleksej
# Copyright 2017 Christian Weiß
# Copyright 2018 Timothée Chauvin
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

import uuid
from collections import defaultdict

from anki.decks import DeckId
from anki.notes import Note
from aqt import gui_hooks, mw
from aqt.addcards import AddCards
from aqt.editcurrent import EditCurrent
from aqt.utils import getText, showInfo, showWarning, tooltip

from .links import PENDING_PREFIX
from .settings import SettingsManager
from .util import fixImages, getField, setField

SCHEDULE_EXTRACT = 0


class TextManager:
    _history = defaultdict(list)
    _settings: SettingsManager = None

    # True while the caret sits in a field with nothing selected. That is
    # typing, and the text commands are bound to bare letters, so they have to
    # stay out of the way.
    #
    # Focus alone is not the test. With the editing add-on's ctrl_click option
    # off, every field is permanently contenteditable, and selecting text means
    # clicking in it -- so the field is always focused at the moment a command
    # is wanted, and gating on focus made extract impossible for those users.
    # A selection is the signal instead: every one of these commands acts on
    # one, and typing does not begin with text selected.
    _IS_TYPING_JS = """
(function () {
    var active = document.activeElement;
    var inField = !!(
        document.hasFocus() &&
        active && active.closest && active.closest("[data-EFDRCfield]")
    );
    if (!inField) {
        return false;
    }
    var selection = window.getSelection();
    return !selection || selection.isCollapsed || !selection.toString().trim();
})()
"""

    # True while a field is focused at all, selection or not. Only undo uses
    # this: it needs no selection, and its mw.reset() pulls the reviewer to
    # another card, which would take unsaved typing with it.
    _IS_EDITING_JS = """
(function () {
    if (document.querySelector("#qa[data-efdrc-editing]")) {
        return true;
    }
    if (!document.hasFocus()) {
        return false;
    }
    var active = document.activeElement;
    return !!(active && active.closest && active.closest("[data-EFDRCfield]"));
})()
"""

    def changeProfile(self, settings: SettingsManager):
        self._settings = settings

    def _evalUnlessTyping(self, script):
        """Run script against the current card, unless the user is typing."""
        mw.web.eval(f"if (!{self._IS_TYPING_JS}) {{ {script} }}")

    def highlight(self, bgColor=None, textColor=None, link=None):
        """Highlight the selection; link, if given, marks it as an extract's.

        link is a note id, or a placeholder for one (see _editExtract). Both
        are generated here, never user text, so they are safe to put in the
        script as they are.
        """
        if not bgColor:
            bgColor = self._settings["highlightBgColor"]
        if not textColor:
            textColor = self._settings["highlightTextColor"]

        linkArg = f", '{link}'" if link else ""
        script = f"highlight('{bgColor}', '{textColor}'{linkArg})"
        self._evalUnlessTyping(script)
        self.save()

    def format(self, style):
        self._evalUnlessTyping(f"format('{style}')")
        self.save()

    def toggleOverlay(self):
        self._evalUnlessTyping("toggleOverlay()")
        self.save()

    def extract(self, settings=None):
        if mw.state != "review":
            return

        if not settings:
            settings = self._settings

        plain = "true" if settings["plainText"] else "false"
        placeholder = PENDING_PREFIX + uuid.uuid4().hex
        bgColor = settings["extractBgColor"]
        textColor = settings["extractTextColor"]

        def callback(text):
            # None means the caret is in a field with nothing selected, so the
            # key press was typing. Say nothing and leave the text alone.
            if text is None:
                return

            if not text and not settings["editExtract"]:
                showInfo("Please select some text to extract.")
                return

            # The highlight went on with the text, so keep it: the dialogs
            # that follow can move the card on before the extract is resolved.
            if text:
                self.save()

            self.create(text, settings, placeholder if text else None)

        # The selection is read and highlighted in one go, before any dialog
        # opens. Opening one takes focus from the card, and while a field is
        # being edited the editing add-on answers that blur by saving and
        # redrawing the card -- after which there is no selection left to
        # highlight. The highlight carries a placeholder until the note exists.
        mw.web.evalWithCallback(
            f"{self._IS_TYPING_JS}"
            f" ? null"
            f" : beginExtract({plain}, '{bgColor}', '{textColor}', '{placeholder}')",
            callback,
        )

    def create(self, text, settings, placeholder=None):
        """Make the extract note.

        placeholder marks the highlight already put on the extracted text: it
        is pointed at the new note once that exists, or taken off again if the
        extract is cancelled.
        """
        currentCard = mw.reviewer.card
        currentNote = currentCard.note()
        model = mw.col.models.by_name(settings["modelName"])
        newNote = Note(mw.col, model)
        newNote.tags = currentNote.tags
        setField(newNote, settings["textField"], fixImages(text))

        if settings["extractDeck"]:
            deck = mw.col.decks.by_name(settings["extractDeck"])
            if not deck:
                showWarning(
                    "Destination deck no longer exists. Please update your settings."
                )
                self._resolvePendingExtract(currentCard.nid, placeholder, None)
                return
            did = deck["id"]
        else:
            did = currentCard.did

        if settings["isQuickKey"]:
            newNote.tags += settings["tags"]

            if settings["sourceField"]:
                setField(
                    newNote,
                    settings["sourceField"],
                    getField(currentNote, self._settings["sourceField"]),
                )

            if settings["editExtract"]:
                added = self._editExtract(newNote, did, placeholder)
            else:
                added = True
                newNote.note_type()["did"] = did
                mw.col.addNote(newNote)
        else:
            if settings["copyTitle"]:
                title = getField(currentNote, settings["titleField"])
            else:
                title = ""

            setField(
                newNote,
                settings["sourceField"],
                getField(currentNote, settings["sourceField"]),
            )
            if settings["prioEnabled"]:
                setField(
                    newNote,
                    settings["prioField"],
                    getField(currentNote, settings["prioField"]),
                )

            if settings["editExtract"]:
                setField(newNote, settings["titleField"], title)
                added = self._editExtract(newNote, did, placeholder)
            else:
                added = self._getTitle(newNote, did, title, settings)

            if settings["scheduleExtract"] and not settings["prioEnabled"]:
                cards = newNote.cards()
                if cards:
                    mw.readingManager.scheduler.answer(cards[0], SCHEDULE_EXTRACT)

        # None: the Add dialog is open and settles the highlight itself.
        if added is not None:
            # The note has been added by now, so it has its id: the highlight
            # left behind in the source leads to it. Cancelled, it goes.
            self._resolvePendingExtract(
                currentCard.nid, placeholder, newNote.id if added else None
            )

        if settings["editSource"]:
            EditCurrent(mw)

    def _editExtract(self, note: Note, deckId: DeckId, placeholder):
        """Open the Add dialog on the extract; returns None, as it is not added yet.

        The dialog adds its own copy of the note, in the background, after its
        button is pressed, so the highlight is settled by hooks: pointed at the
        note when it arrives, or taken off if the dialog closes without one.
        """
        sourceNid = mw.reviewer.card.nid if mw.reviewer.card else None
        addCards = AddCards(mw)
        state = {"pressed": False, "settled": False}

        def onNoteAdded(added: Note):
            # Only a note added from this dialog, after its button was pressed.
            if not state["pressed"] or state["settled"]:
                return
            state["settled"] = True
            gui_hooks.add_cards_did_add_note.remove(onNoteAdded)
            self._resolvePendingExtract(sourceNid, placeholder, added.id)

        def onPressed():
            state["pressed"] = True

        def onClosed(*_args):
            # Removing a hook that has already gone is harmless.
            gui_hooks.add_cards_did_add_note.remove(onNoteAdded)
            if not state["settled"]:
                state["settled"] = True
                self._resolvePendingExtract(sourceNid, placeholder, None)

        gui_hooks.add_cards_did_add_note.append(onNoteAdded)
        addCards.addButton.clicked.connect(onPressed)
        addCards.destroyed.connect(onClosed)
        addCards.set_note(note, deckId)

        return None

    def _resolvePendingExtract(self, sourceNid, placeholder, nid):
        """Settle the highlight put on an extract's text when it was taken.

        With the note's id, the highlight is pointed at it. Without one -- the
        extract was cancelled -- the highlight is taken off again.

        Only while the source is still on screen: the reviewer may have moved
        on while a dialog was open. Then the highlight stays, linking nowhere.
        """
        if not placeholder:
            return

        card = mw.reviewer.card
        if card is None or card.nid != sourceNid or mw.state != "review":
            return

        def callback(count):
            if count:
                self.save()

        if nid:
            script = f"linkPendingExtract('{placeholder}', {int(nid)})"
        else:
            script = f"cancelPendingExtract('{placeholder}')"

        mw.web.evalWithCallback(
            f"typeof linkPendingExtract === 'function' ? {script} : 0",
            callback,
        )

    def _getTitle(self, note, did, title, settings):
        title, accepted = getText("Enter title", title="Extract Text", default=title)

        if accepted:
            setField(note, settings["titleField"], title)
            note.note_type()["did"] = did
            mw.col.addNote(note)

        return accepted

    def remove(self):
        self._evalUnlessTyping("removeText()")
        self.save()

    def undo(self):
        # This one touches no DOM, so the check has to be made explicitly.
        # mw.reset() below would otherwise pull the reviewer to another card
        # mid-sentence and take any unsaved edit with it.
        def callback(editing):
            if editing:
                return

            note = mw.reviewer.card.note()

            if note.id not in self._history or not self._history[note.id]:
                showInfo("No undo history for this note.")
                return

            note["Text"] = self._history[note.id].pop()
            # note.flush()
            mw.col.update_note(note)
            mw.reset()
            tooltip("Undone")

        mw.web.evalWithCallback(self._IS_EDITING_JS, callback)

    # Reads back the text container's HTML. If another add-on (e.g. Edit Field
    # During Review) has wrapped the field in its own element, read the inside
    # of that wrapper, so its markup -- attributes and inline handlers and all
    # -- is never stored in the field.
    #
    # This runs while a field is being edited too, which is deliberate. The
    # wrapper holds the raw field value mid-edit, so the inside of it is
    # exactly what belongs in the note; refusing to read it was what lost a
    # highlight applied to selected text with the field focused.
    _READ_TEXT_JS = """
(function () {
    var container = document.getElementsByClassName("ir-text")[0];
    if (!container) {
        return null;
    }
    var field = container.querySelector("[data-EFDRCfield]");
    return field ? field.innerHTML : container.innerHTML;
})();
"""

    def save(self):
        def callback(text):
            if not text:
                return

            note = mw.reviewer.card.note()
            # A command that was suppressed still reaches here, so an unchanged
            # field must not churn the note or stack up undo history.
            if note["Text"] == text:
                return

            self._history[note.id].append(note["Text"])
            note["Text"] = text
            # note.flush()
            mw.col.update_note(note)

        mw.web.evalWithCallback(self._READ_TEXT_JS, callback)
