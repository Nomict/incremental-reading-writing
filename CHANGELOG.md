# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Extracts link back and forth with their source. The highlight left by an
  extract shows a button to open the extracted note on hover (or Alt+click it),
  and an extract shows an "Extracted from" link to its source note.
- The table of contents and the shortcut legend can be resized by dragging the
  edge facing the card (double-click the edge to reset). The width is remembered.

### Changed
- The table of contents and the shortcut legend are narrower and use smaller text.
- The table of contents remembers whether it was collapsed.

### Fixed
- Extracting left no highlight while the text was being edited during review
  (Edit Field During Review): the extract dialog took focus, the card was
  redrawn, and the selection was gone. The highlight now goes on as the text is
  taken, and comes off again if the extract is cancelled.
- The shortcut legend, table of contents, scroll keys and text commands stopped
  working after the first IR card of a session.
- The arrow and page keys scrolled once for every IR card seen so far.
- The table of contents stayed on screen after leaving IR cards.

## [4.13.0] - 2025-04-23

### Added
- Table of contents (#67)

### Changed
- Remove nav tags during import (#65)


## [4.12.1] - 2025-01-13

### Fixed
- Fix LinkedIn import issue where some images don't have a src attribute (#56).
- Major refactoring of the import process (#43).
- (Try to) fix an issue with epub import on Windows where tempfile returns a relative temp path (#37).

## [4.12.0] - 2024-12-30

### Fixed
- Don't switch to deck browser after import (#38).
- Properly handle importing a page when title is missing (#34).
- Missing About menu on OSX (#47).

### Changed
- Various improvements to development process (#43).

### Removed
- Remove `maxWidth` configuration as this should be part of the card's CSS. New
users will have the correct CSS, but existing users might need to manually
update their Card template's CSS to
https://github.com/tvhong/incremental-reading/blob/main/ir/web/model.css


## [4.11.9] - 2023-03-05

### Added
- Add ability to import Epub files (lujun9972@).

### Fixed
- Fix compatibility with 23.10 (lujun9972@, khonkhortisan@, tvhong@).

## [4.11.8]

### Fixed
- Use resolved title from Pocket when import from Pocket (contribution by lujun9972@).

## [4.11.7]

### Fixed
Fix bug for first time user creating IR cards.

## [4.11.6]

### Fixed
- Fix bug in enabling priority queue.

## [4.11.5]

### Fixed
- Fix images and named anchors importing.

## [4.11.4]

### Fixed
- Fix HTTPS imports in MacOS.

## [4.11.3]

### Removed
- Remove deprecated imports from Anki 2.1.54.