/*
 * Copyright 2013 Tiago Barroso
 * Copyright 2013 Frank Kmiec
 * Copyright 2017-2018 Joseph Lorimer <joseph@lorimer.me>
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

// execCommand needs an editing host. While reading a card there is none, so
// the document is briefly put into designMode. But when the selection already
// sits inside a contenteditable -- a field being edited during review --
// designMode would take over as the host and blur that field, and the editing
// add-on answers a blur by saving and redrawing the card, which throws away
// the highlight that was just applied. In that case leave designMode alone:
// the field is already a host, so execCommand applies directly.
function inEditableHost(sel) {
    var node = sel.anchorNode;
    var el = node && (node.nodeType === 1 ? node : node.parentElement);
    if (!el) {
        return false;
    }
    if (el.isContentEditable) {
        return true;
    }
    return !!(el.closest && el.closest('[contenteditable="true"]'));
}


// The text nodes a range actually covers, with at least one character of each
// inside it. A range that ends at offset 0 of a node, or starts at the very end
// of one, touches that node without selecting any of it.
function selectedTextNodes(range) {
    var root = range.commonAncestorContainer;
    if (root.nodeType === 3) {
        return range.toString() ? [root] : [];
    }
    var nodes = [];
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    var node;
    while ((node = walker.nextNode())) {
        if (!range.intersectsNode(node) || !node.data.trim()) {
            continue;
        }
        if (node === range.endContainer && range.endOffset === 0) {
            continue;
        }
        if (node === range.startContainer && range.startOffset >= node.data.length) {
            continue;
        }
        nodes.push(node);
    }
    return nodes;
}


// Marks the highlight just applied as the trace of an extract, so it can lead
// to the note that was made from it. execCommand decides for itself how many
// elements it needs (one per block it crosses), so rather than predict them,
// each selected piece of text is followed up to the innermost element carrying
// a background colour, which is the one the highlight just set.
function linkHighlight(range, link) {
    var boundary = document.getElementsByClassName("ir-text")[0] || document.body;
    var nodes = selectedTextNodes(range);
    for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i].parentElement;
        while (el && el !== boundary && !(el.style && el.style.backgroundColor)) {
            el = el.parentElement;
        }
        if (el && el !== boundary) {
            el.setAttribute("data-ir-extract", link);
        }
    }
}


// An extract made through the Add dialog has no note id until the dialog
// saves it, so its highlight is marked with a placeholder that this swaps for
// the id once it exists.
function linkPendingExtract(placeholder, nid) {
    var marked = document.querySelectorAll('[data-ir-extract="' + placeholder + '"]');
    for (var i = 0; i < marked.length; i++) {
        marked[i].setAttribute("data-ir-extract", String(nid));
    }
    return marked.length;
}


// Takes an extract: reads the selection, then highlights it at once, marked
// with a placeholder that is later pointed at the new note or taken off again
// (cancelPendingExtract). Returns the text; empty when nothing is selected, in
// which case nothing is highlighted.
function beginExtract(plain, bgColor, textColor, placeholder) {
    var sel = window.getSelection();
    if (!sel.rangeCount || sel.isCollapsed) {
        return "";
    }
    var text = plain ? getPlainText() : getHtmlText();
    if (!text || !sel.toString().trim()) {
        return text || "";
    }
    highlight(bgColor, textColor, placeholder);
    return text;
}


// Takes back the highlight of an extract that was never made: each marked
// element is replaced by its contents, and so is a text colour the highlight
// put inside it, or around it when that wrapper held nothing else.
function cancelPendingExtract(placeholder) {
    var marked = document.querySelectorAll('[data-ir-extract="' + placeholder + '"]');
    for (var i = 0; i < marked.length; i++) {
        var el = marked[i];
        var inner = el.querySelectorAll("font[color]");
        for (var j = 0; j < inner.length; j++) {
            unwrap(inner[j]);
        }
        var parent = el.parentElement;
        var onlyChild = parent && parent.childNodes.length === 1;
        unwrap(el);
        if (onlyChild && parent.tagName === "FONT" && parent.attributes.length === 1 &&
                parent.hasAttribute("color")) {
            unwrap(parent);
        }
    }
    return marked.length;
}


function unwrap(el) {
    var parent = el.parentNode;
    if (!parent) {
        return;
    }
    while (el.firstChild) {
        parent.insertBefore(el.firstChild, el);
    }
    parent.removeChild(el);
    parent.normalize();
}


function highlight(bgColor, textColor, link) {
    if (!window.getSelection) {
        return;
    }

    var sel = window.getSelection();
    if (!sel.rangeCount || !sel.getRangeAt) {
        return;
    }

    var range = sel.getRangeAt(0);
    var editing = inEditableHost(sel);

    if (!editing) {
        document.designMode = "on";
        sel.removeAllRanges();
        sel.addRange(range);
    }

    document.execCommand("foreColor", false, textColor);
    document.execCommand("hiliteColor", false, bgColor);

    if (link && sel.rangeCount) {
        linkHighlight(sel.getRangeAt(0), link);
    }

    if (editing) {
        // Leave a caret behind so typing can carry on; dropping every range
        // would give the next keystroke nowhere to go.
        sel.collapseToEnd();
    } else {
        document.designMode = "off";
        sel.removeAllRanges();
    }
}


function format(style) {
    var selection = window.getSelection().getRangeAt(0);
    var selectedText = selection.extractContents();
    var span = document.createElement("span");

    span.className = "ir-highlight " + style;
    span.setAttribute("ir-overlay", "on");
    span.appendChild(selectedText);

    selection.insertNode(span);
}


function toggleOverlay() {
    var elems = document.getElementsByClassName("ir-highlight");
    for (var i = 0; i < elems.length; i++) {
        if (elems[i].getAttribute("ir-overlay") == "off") {
            elems[i].setAttribute("ir-overlay", "on")
        } else {
            elems[i].setAttribute("ir-overlay", "off")
        }
    }
}


function removeText() {
    var range, sel = window.getSelection();
    if (sel.rangeCount && sel.getRangeAt) {
        range = sel.getRangeAt(0);
        var startNode = document.createElement('span');
        range.insertNode(startNode);
        var endNode = document.createElement('span');
        range.collapse(false);
        range.insertNode(endNode);
        range.setStartAfter(startNode);
        range.setEndBefore(endNode);
        sel.addRange(range);
        range.deleteContents();
    }
}


function getPlainText() {
    return window.getSelection().toString();
}


function getHtmlText() {
    var selection = window.getSelection();
    var range = selection.getRangeAt(0);
    var div = document.createElement('div');
    div.appendChild(range.cloneContents());
    return div.innerHTML;
}
