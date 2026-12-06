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

/* Keeps the floating panels out of the text.
 *
 * The table of contents and the shortcut legend are position:fixed, so they sit
 * over the card rather than beside it. Text underneath them cannot be read, and
 * cannot be clicked into when editing during review. Rather than move the
 * panels, this pads the body so the text stops short of them.
 *
 * Panels register the element they draw; the padding is measured from where
 * that element actually lands, not from an assumed width, so a panel that
 * changes size -- collapsing, or a long deck name -- stays accounted for.
 */
(function () {
    if (window.IRGutters) {
        return;
    }

    // Breathing room between the text and a panel.
    const GAP = 12;

    // Below this the card is not worth reading, so panels give way instead:
    // they are asked to go compact, and only then is the padding applied.
    const MIN_CONTENT_WIDTH = 320;

    const panels = {};

    function measure(side, el) {
        const panel = el.getBoundingClientRect();
        // The body's own margins are already part of this; padding is applied
        // inside it, so this edge does not move as a result of what we set.
        const body = document.body.getBoundingClientRect();

        if (side === "left") {
            return Math.max(0, panel.right + GAP - body.left);
        }
        return Math.max(0, body.right - panel.left + GAP);
    }

    function totals() {
        const wanted = { left: 0, right: 0 };
        for (const id of Object.keys(panels)) {
            const panel = panels[id];
            if (!panel.el.isConnected) {
                continue;
            }
            wanted[panel.side] = Math.max(wanted[panel.side], measure(panel.side, panel.el));
        }
        return wanted;
    }

    function setPadding(wanted) {
        document.body.style.paddingLeft = wanted.left ? wanted.left + "px" : "";
        document.body.style.paddingRight = wanted.right ? wanted.right + "px" : "";
    }

    function contentWidth(wanted) {
        return document.body.getBoundingClientRect().width - wanted.left - wanted.right;
    }

    function setCompact(compact) {
        let changed = false;
        for (const id of Object.keys(panels)) {
            const panel = panels[id];
            if (panel.setCompact && panel.compact !== compact) {
                panel.setCompact(compact);
                panel.compact = compact;
                changed = true;
            }
        }
        return changed;
    }

    function refresh() {
        if (!document.body) {
            return;
        }

        // Start from no padding so the measurement reflects the panels alone.
        setPadding({ left: 0, right: 0 });

        // A panel that has been squeezed gets a chance to expand again when the
        // window grows, before deciding whether it still needs to be compact.
        setCompact(false);

        let wanted = totals();
        if (contentWidth(wanted) < MIN_CONTENT_WIDTH && setCompact(true)) {
            wanted = totals();
        }

        setPadding(wanted);
    }

    let pending = null;
    function scheduleRefresh() {
        // Resizing fires continuously, and each refresh reads layout.
        if (pending !== null) {
            return;
        }
        pending = window.requestAnimationFrame(function () {
            pending = null;
            refresh();
        });
    }

    window.addEventListener("resize", scheduleRefresh);

    /* Width a panel can be dragged to. Narrower and the labels are useless;
     * wider and it is taking the card's room, which is what resizing is for. */
    const MIN_WIDTH = 110;
    const MAX_WIDTH = 600;

    const RESIZE_STYLE_ID = "ir-resize-style";

    function addResizeStyles() {
        if (document.getElementById(RESIZE_STYLE_ID)) {
            return;
        }
        const style = document.createElement("style");
        style.id = RESIZE_STYLE_ID;
        style.textContent = `
            .ir-resize-handle {
                position: absolute;
                top: 0;
                bottom: 0;
                width: 7px;
                cursor: ew-resize;
                z-index: 1;
            }
            .ir-resize-handle:hover,
            .ir-resize-handle.ir-resizing {
                background-color: rgba(52, 152, 219, 0.35);
            }
            .ir-resize-handle.ir-resize-left { left: 0; }
            .ir-resize-handle.ir-resize-right { right: 0; }
            body.ir-resizing-panel,
            body.ir-resizing-panel * {
                cursor: ew-resize !important;
                user-select: none !important;
            }
        `;
        document.head.appendChild(style);
    }

    function storedWidth(key) {
        try {
            const width = parseInt(window.localStorage.getItem(key), 10);
            return width > 0 ? width : null;
        } catch (e) {
            return null;
        }
    }

    function storeWidth(key, width) {
        try {
            if (width === null) {
                window.localStorage.removeItem(key);
            } else {
                window.localStorage.setItem(key, String(Math.round(width)));
            }
        } catch (e) {
            /* storage unavailable: the width lasts until the next card */
        }
    }

    function clampWidth(width) {
        // A panel can never be wider than most of the window, or it would hide
        // the card completely and leave nothing to drag it back with.
        const max = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, window.innerWidth * 0.6));
        return Math.max(MIN_WIDTH, Math.min(max, width));
    }

    // One drag at a time, tracked here, so that the document listeners are
    // installed once for the webview rather than once per panel per card.
    let drag = null;

    document.addEventListener("mousemove", function (e) {
        if (!drag) {
            return;
        }
        e.preventDefault();
        const delta = e.clientX - drag.startX;
        // A panel on the right grows leftwards, towards the card.
        const width = clampWidth(drag.startWidth + (drag.edge === "left" ? -delta : delta));
        drag.el.style.width = width + "px";
        if (drag.edge === "left" && drag.startLeft !== null) {
            // It has been dragged off its anchor and is placed by `left`, so
            // keep its right edge where it was.
            drag.el.style.left = drag.startLeft + drag.startWidth - width + "px";
        }
        scheduleRefresh();
    });

    document.addEventListener("mouseup", function () {
        if (!drag) {
            return;
        }
        drag.handle.classList.remove("ir-resizing");
        document.body.classList.remove("ir-resizing-panel");
        storeWidth(drag.key, drag.el.getBoundingClientRect().width);
        drag = null;
        refresh();
    });

    /* Gives a panel a draggable inner edge and remembers the width chosen.
     * edge is the side the handle goes on: the one facing the card. Double
     * clicking the handle goes back to the default width. */
    function makeResizable(el, edge, key, defaultWidth) {
        addResizeStyles();

        el.style.width = clampWidth(storedWidth(key) || defaultWidth) + "px";

        const handle = document.createElement("div");
        handle.className = "ir-resize-handle ir-resize-" + edge;
        handle.title = "Drag to resize, double-click to reset";

        handle.addEventListener("mousedown", function (e) {
            e.preventDefault();
            e.stopPropagation();
            const rect = el.getBoundingClientRect();
            drag = {
                el: el,
                edge: edge,
                key: key,
                handle: handle,
                startX: e.clientX,
                startWidth: rect.width,
                startLeft: el.style.left && el.style.left !== "auto" ? rect.left : null
            };
            handle.classList.add("ir-resizing");
            document.body.classList.add("ir-resizing-panel");
        });

        // Clicks on the edge must not reach the header underneath it, which
        // would collapse the panel or start moving it.
        handle.addEventListener("click", function (e) {
            e.stopPropagation();
        });

        handle.addEventListener("dblclick", function (e) {
            e.preventDefault();
            e.stopPropagation();
            storeWidth(key, null);
            el.style.width = clampWidth(defaultWidth) + "px";
            refresh();
        });

        el.appendChild(handle);
    }

    window.IRGutters = {
        /* side: "left" | "right". setCompact is optional, and is called with
         * true when there is not enough room left for the card. */
        register: function (id, side, el, setCompact) {
            panels[id] = { side: side, el: el, setCompact: setCompact, compact: false };
            refresh();
        },

        unregister: function (id) {
            delete panels[id];
            refresh();
        },

        refresh: refresh,

        makeResizable: makeResizable,

        // Leaves the body as it was found, for when no panel is on screen.
        reset: function () {
            for (const id of Object.keys(panels)) {
                delete panels[id];
            }
            document.body.style.paddingLeft = "";
            document.body.style.paddingRight = "";
        }
    };
})();
