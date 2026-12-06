/*
 * Copyright 2025 Vy Hong <contact@vyhong.com>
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

/* The reviewer page is not reloaded between cards: this script runs again on
 * every IR card, in the same window. So nothing is declared at the top level
 * with const or let -- a second declaration of the same name is a SyntaxError
 * that would stop the whole IR script, and with it every panel, from running
 * on the next card -- and listeners that belong to the window are installed
 * once only.
 */
(function () {
    const TOC_ID = 'ir-toc-container';
    const TOC_STYLE_ID = 'ir-toc-style';
    const TOC_COLLAPSED_KEY = 'ir-toc-collapsed';
    const TOC_WIDTH_KEY = 'ir-toc-width';
    const TOC_DEFAULT_WIDTH = 190;

    const state = window.__irTocState || (window.__irTocState = {
        timer: null,
        drag: null,
        listening: false
    });

    function createTableOfContents() {
        addTocStyles();
        installDragListeners();

        // Wait for the card's own scripts and images to settle before reading
        // its headings.
        cancelPending();
        state.timer = setTimeout(() => {
            state.timer = null;
            removeTocContainerElement();

            const tocItems = parseHeadings();
            addTocContainerElement(tocItems);
        }, 500);
    }

    function cancelPending() {
        if (state.timer !== null) {
            clearTimeout(state.timer);
            state.timer = null;
        }
    }

    function addTocStyles() {
        if (document.getElementById(TOC_STYLE_ID)) {
            return;
        }
        const style = document.createElement('style');
        style.id = TOC_STYLE_ID;
        style.textContent = `
            .ir-toc-container {
                position: fixed;
                top: 20px;
                right: 20px;
                width: ${TOC_DEFAULT_WIDTH}px;
                max-height: 80vh;
                margin: auto; /* Needed so ToC container doesn't drop when dragged */
                display: flex;
                flex-direction: column;
                box-sizing: border-box;
                background-color: #fff;
                color: #333;
                border: 1px solid #ddd;
                border-radius: 5px;
                box-shadow: 0 2px 5px rgba(0,0,0,0.1);
                z-index: 1000;
                overflow: hidden;
                font-size: 12px;
                line-height: 1.35;
                text-align: left;
                opacity: 0.5;
                transition: opacity 0.3s;
            }

            .ir-toc-container:hover {
                opacity: 1;
            }

            body.nightMode .ir-toc-container,
            body.night_mode .ir-toc-container {
                border-color: #4a4a50;
                background-color: #2a2a2f;
                color: #e0e0e4;
            }

            .ir-toc-header {
                flex: none;
                margin: auto 0;
                padding: 3px 8px 3px 10px;
                background-color: #f5f5f5;
                border-bottom: 1px solid #ddd;
                display: flex;
                font-size: 12px;
                justify-content: space-between;
                align-items: center;
                cursor: move;
                font-weight: bold;
                user-select: none;
            }

            body.nightMode .ir-toc-header,
            body.night_mode .ir-toc-header {
                border-bottom-color: #4a4a50;
                background-color: #34343a;
            }

            #ir-toc-toggle {
                background: none;
                border: none;
                color: inherit;
                font-size: 14px;
                cursor: pointer;
                width: 18px;
                height: 18px;
                padding: 0;
                line-height: 1;
            }

            .ir-toc-content {
                margin: 0;
                padding: 6px 8px 6px 10px;
                overflow-y: auto;
                min-height: 0;
            }

            .ir-toc-list {
                list-style-type: none;
                padding: 0;
                margin: 0;
            }

            .ir-toc-item {
                margin: 2px 0;
            }

            .ir-toc-item a {
                text-decoration: none;
                color: inherit;
                display: block;
                padding: 1px 0;
                overflow-wrap: anywhere;
            }

            .ir-toc-item a:hover {
                color: #3498db;
            }

            .ir-toc-level-h1 { margin-left: 0; }
            .ir-toc-level-h2 { margin-left: 8px; }
            .ir-toc-level-h3 { margin-left: 16px; }
            .ir-toc-level-h4 { margin-left: 24px; }
            .ir-toc-level-h5 { margin-left: 32px; }
            .ir-toc-level-h6 { margin-left: 40px; }
        `;

        document.head.appendChild(style);
    }

    function parseHeadings() {
        // Only the card's own headings: never a panel's.
        const root = document.getElementById('qa') || document.body;
        const headings = root.querySelectorAll('h1, h2, h3, h4, h5, h6');

        if (headings.length === 0) {
            return null;
        }

        const tocItems = [];
        headings.forEach((heading, index) => {
            // Add IDs if doesn't exist, so we can link to it
            if (!heading.id) {
                heading.id = 'toc-heading-' + index;
            }

            tocItems.push({
                id: heading.id,
                text: heading.textContent,
                level: heading.tagName.toLowerCase()
            });
        });

        return tocItems;
    }

    function removeTocContainerElement() {
        const tocContainer = document.getElementById(TOC_ID);
        if (tocContainer) {
            tocContainer.remove();
        }
        if (window.IRGutters) {
            window.IRGutters.unregister(TOC_ID);
        }
    }

    function isTocCollapsed() {
        try {
            return window.localStorage.getItem(TOC_COLLAPSED_KEY) === '1';
        } catch (e) {
            return false;
        }
    }

    function rememberTocCollapsed(collapsed) {
        try {
            window.localStorage.setItem(TOC_COLLAPSED_KEY, collapsed ? '1' : '0');
        } catch (e) {
            /* nothing to do */
        }
    }

    // Collapsing to its header is how the ToC gives way when the window is too
    // narrow to hold both it and a readable card.
    function setTocCollapsed(collapsed) {
        const tocContent = document.getElementById('ir-toc-content');
        const toggleButton = document.getElementById('ir-toc-toggle');
        if (!tocContent || !toggleButton) {
            return;
        }
        tocContent.style.display = collapsed ? 'none' : 'block';
        toggleButton.textContent = collapsed ? '+' : '−';
    }

    function addTocContainerElement(tocItems) {
        if (!tocItems) {
            return false;
        }

        const tocContainer = document.createElement('div');
        tocContainer.id = TOC_ID;
        tocContainer.className = 'ir-toc-container';

        tocContainer.appendChild(createTocHeaderElement());
        tocContainer.appendChild(createTocContentElement(tocItems));

        document.body.appendChild(tocContainer);
        setTocCollapsed(isTocCollapsed());

        // The edge facing the card can be dragged to make it narrower or wider.
        if (window.IRGutters && window.IRGutters.makeResizable) {
            window.IRGutters.makeResizable(tocContainer, 'left', TOC_WIDTH_KEY, TOC_DEFAULT_WIDTH);
        }

        // Reserve the strip it occupies so the card text stops short of it rather
        // than running underneath, where it can be neither read nor clicked into.
        if (window.IRGutters) {
            window.IRGutters.register(
                TOC_ID,
                'right',
                tocContainer,
                function (compact) {
                    setTocCollapsed(compact || isTocCollapsed());
                }
            );
        }

        return true;
    }

    function createTocHeaderElement() {
        const header = document.createElement('div');
        header.className = 'ir-toc-header';
        header.innerHTML = '<span>Contents</span><button id="ir-toc-toggle">−</button>';

        const toggleButton = header.querySelector('#ir-toc-toggle');
        toggleButton.addEventListener('mousedown', function (e) {
            // A click on the button is not the start of a move.
            e.stopPropagation();
        });
        toggleButton.addEventListener('click', function () {
            const tocContent = document.getElementById('ir-toc-content');
            const collapse = tocContent.style.display !== 'none';

            setTocCollapsed(collapse);
            rememberTocCollapsed(collapse);

            // Collapsing frees the space it was holding, so give it back.
            if (window.IRGutters) {
                window.IRGutters.refresh();
            }
        });

        header.addEventListener('mousedown', function (e) {
            e.preventDefault(); // Prevent text selection during drag
            const tocContainer = document.getElementById(TOC_ID);
            state.drag = {
                el: tocContainer,
                initialX: tocContainer.offsetLeft,
                initialY: tocContainer.offsetTop,
                initialMouseX: e.clientX,
                initialMouseY: e.clientY
            };
        });

        return header;
    }

    function createTocContentElement(tocItems) {
        const tocContent = document.createElement('div');
        tocContent.id = 'ir-toc-content';
        tocContent.className = 'ir-toc-content';

        const tocList = document.createElement('ul');
        tocList.className = 'ir-toc-list';

        tocItems.forEach(item => {
            const tocItem = document.createElement('li');
            tocItem.className = 'ir-toc-item ir-toc-level-' + item.level;

            tocItem.appendChild(createItemLinkElement(item));
            tocList.appendChild(tocItem);
        });

        tocContent.appendChild(tocList);
        return tocContent;
    }

    function createItemLinkElement(item) {
        const link = document.createElement('a');
        link.href = '#' + item.id;
        link.textContent = item.text;
        link.title = item.text;
        link.addEventListener('click', function(e) {
            e.preventDefault();

            // Scroll to heading with a slight offset
            const targetHeading = document.getElementById(item.id);
            if (!targetHeading) {
                return;
            }
            const topOffset = targetHeading.getBoundingClientRect().top + window.scrollY - 20;
            window.scrollTo({
                top: topOffset,
                behavior: 'smooth'
            });
        });

        return link;
    }

    // Moving the ToC by its header. Installed once for the window: installing
    // them per card left one more pair of listeners behind for every card read.
    function installDragListeners() {
        if (state.listening) {
            return;
        }
        state.listening = true;

        document.addEventListener('mousemove', function (e) {
            const drag = state.drag;
            if (!drag) {
                return;
            }
            e.preventDefault();

            const deltaX = e.clientX - drag.initialMouseX;
            const deltaY = e.clientY - drag.initialMouseY;

            drag.el.style.left = (drag.initialX + deltaX) + 'px';
            drag.el.style.top = (drag.initialY + deltaY) + 'px';
            drag.el.style.right = 'auto';
        });

        document.addEventListener('mouseup', function () {
            if (state.drag && window.IRGutters) {
                // It has been moved, so the strip it needs is somewhere else now.
                window.IRGutters.refresh();
            }
            state.drag = null;
        });
    }

    // Like the legend, the ToC lives on document.body and outlives the card, so
    // a render that is not an IR question calls this to take it away -- and to
    // stop one that is still waiting to be drawn.
    window.__irTocRemove = function () {
        cancelPending();
        removeTocContainerElement();
    };

    // Hook into Anki's onUpdateHook (https://addon-docs.ankiweb.net/reviewer-javascript.html)
    onUpdateHook.push(createTableOfContents);
})();
