/*
 * Copyright 2026 Incremental Reading contributors
 *
 * Permission to use, copy, modify, and distribute this software for any
 * purpose with or without fee is hereby granted, provided that the above
 * copyright notice and this permission notice appear in all copies.
 *
 * THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
 * WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
 * MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY
 * SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
 * WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION
 * OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN
 * CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
 */

/* Links between an extract and the text it was extracted from.
 *
 * Extracting marks the highlight it leaves in the source with the new note's
 * id (data-ir-extract). Here, hovering such a highlight offers a button that
 * opens that note; Alt+click opens it directly. In the other direction, an
 * extract whose source can be found shows a link back to it above the text.
 *
 * A plain click is left alone: with the editing add-on, clicking into the text
 * is how editing starts, and a link there would take that away.
 *
 * IR_EXTRACTS (id -> title, or null when the note is gone) and
 * IR_EXTRACT_SOURCE (the source note's id, or null) with IR_EXTRACT_SOURCE_TITLE
 * are set in the Python code.
 */
(function () {
    const CHIP_ID = "ir-extract-chip";
    const STYLE_ID = "ir-extract-style";
    const SOURCE_ID = "ir-extract-source";
    const HIDE_DELAY = 350;

    // Survives the script running again on the next card.
    const state = window.__irExtractLinks || (window.__irExtractLinks = {
        installed: false,
        hideTimer: null,
        nid: null
    });

    function extracts() {
        return typeof IR_EXTRACTS === "object" && IR_EXTRACTS ? IR_EXTRACTS : {};
    }

    function open(nid) {
        window.pycmd("ir:open:" + nid);
    }

    function addStyles() {
        if (document.getElementById(STYLE_ID)) {
            return;
        }
        const style = document.createElement("style");
        style.id = STYLE_ID;
        style.textContent = `
            .ir-text [data-ir-extract] {
                box-shadow: inset 0 -2px 0 rgba(0, 0, 0, 0.25);
            }

            #${CHIP_ID} {
                position: fixed;
                z-index: 1001;
                display: none;
                max-width: 260px;
                padding: 2px 8px;
                border: 1px solid #ccc;
                border-radius: 4px;
                background-color: #fff;
                color: #2a6ebb;
                box-shadow: 0 2px 5px rgba(0, 0, 0, 0.15);
                font-family: sans-serif;
                font-size: 12px;
                line-height: 1.5;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
                cursor: pointer;
                user-select: none;
            }

            #${CHIP_ID}.ir-extract-missing {
                color: #999;
                cursor: default;
            }

            #${SOURCE_ID} {
                margin: 0 0 8px;
                font-family: sans-serif;
                font-size: 12px;
                text-align: left;
            }

            #${SOURCE_ID} a {
                color: #2a6ebb;
                text-decoration: none;
                cursor: pointer;
            }

            #${SOURCE_ID} a:hover {
                text-decoration: underline;
            }

            body.nightMode #${CHIP_ID},
            body.night_mode #${CHIP_ID} {
                border-color: #56565e;
                background-color: #2a2a2f;
                color: #7fb3ec;
            }

            body.nightMode #${SOURCE_ID} a,
            body.night_mode #${SOURCE_ID} a {
                color: #7fb3ec;
            }
        `;
        document.head.appendChild(style);
    }

    function chip() {
        let el = document.getElementById(CHIP_ID);
        if (el) {
            return el;
        }
        el = document.createElement("div");
        el.id = CHIP_ID;
        el.addEventListener("mousedown", function (e) {
            // Keep the selection and the field's focus where they are.
            e.preventDefault();
        });
        el.addEventListener("click", function (e) {
            e.preventDefault();
            e.stopPropagation();
            if (state.nid && extracts()[state.nid] !== null) {
                open(state.nid);
            }
        });
        el.addEventListener("mouseenter", cancelHide);
        el.addEventListener("mouseleave", scheduleHide);
        document.body.appendChild(el);
        return el;
    }

    // The highlight under the pointer, if it is the trace of an extract.
    function linkedHighlight(target) {
        const el = target && target.closest ? target.closest("[data-ir-extract]") : null;
        if (!el || !el.closest(".ir-text")) {
            return null;
        }
        const nid = el.getAttribute("data-ir-extract");
        // A placeholder left by an extract that was never saved leads nowhere.
        return /^\d+$/.test(nid) ? { el: el, nid: nid } : null;
    }

    function show(found) {
        const el = chip();
        const known = Object.prototype.hasOwnProperty.call(extracts(), found.nid);
        const title = extracts()[found.nid];

        state.nid = found.nid;
        el.classList.toggle("ir-extract-missing", known && title === null);
        if (known && title === null) {
            el.textContent = "Extracted note was deleted";
            el.title = "";
        } else {
            el.textContent = "↗ " + (title || "Open extract");
            el.title = "Open the note extracted from this text (or Alt+click the highlight)";
        }

        // Sit just above the line under the pointer, or below it at the top of
        // the window.
        const rect = found.el.getClientRects()[0] || found.el.getBoundingClientRect();
        el.style.display = "block";
        const height = el.offsetHeight;
        const top = rect.top - height - 2 >= 0 ? rect.top - height - 2 : rect.bottom + 2;
        const left = Math.max(4, Math.min(rect.left, window.innerWidth - el.offsetWidth - 4));
        el.style.top = top + "px";
        el.style.left = left + "px";
    }

    function hide() {
        cancelHide();
        const el = document.getElementById(CHIP_ID);
        if (el) {
            el.style.display = "none";
        }
        state.nid = null;
    }

    function cancelHide() {
        if (state.hideTimer !== null) {
            clearTimeout(state.hideTimer);
            state.hideTimer = null;
        }
    }

    function scheduleHide() {
        cancelHide();
        state.hideTimer = setTimeout(hide, HIDE_DELAY);
    }

    // Window listeners, installed once: the script runs again on every card.
    function install() {
        if (state.installed) {
            return;
        }
        state.installed = true;

        document.addEventListener("mouseover", function (e) {
            if (e.target && e.target.id === CHIP_ID) {
                return;
            }
            const found = linkedHighlight(e.target);
            if (found) {
                cancelHide();
                show(found);
            } else if (state.nid !== null) {
                scheduleHide();
            }
        });

        document.addEventListener("click", function (e) {
            if (!e.altKey) {
                return;
            }
            const found = linkedHighlight(e.target);
            if (found && extracts()[found.nid] !== null) {
                e.preventDefault();
                e.stopPropagation();
                open(found.nid);
            }
        }, true);

        window.addEventListener("scroll", hide, { passive: true });
    }

    function addSourceLink() {
        const source = typeof IR_EXTRACT_SOURCE === "undefined" ? null : IR_EXTRACT_SOURCE;
        const text = document.querySelector(".ir-text");
        if (!source || !text || document.getElementById(SOURCE_ID)) {
            return;
        }

        const line = document.createElement("div");
        line.id = SOURCE_ID;

        const link = document.createElement("a");
        link.textContent = "↖ Extracted from: " + ((typeof IR_EXTRACT_SOURCE_TITLE === "string" && IR_EXTRACT_SOURCE_TITLE) || "source note");
        link.title = "Open the note this was extracted from";
        link.addEventListener("click", function (e) {
            e.preventDefault();
            open(source);
        });

        line.appendChild(link);
        // Outside the text container, so saving the text never picks it up.
        text.parentNode.insertBefore(line, text);
    }

    function render() {
        addStyles();
        install();
        hide();
        addSourceLink();
    }

    // For a render that is not an IR question: the chip lives on document.body.
    window.__irExtractLinksHide = hide;

    onUpdateHook.push(render);
})();
