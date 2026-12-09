# Changelog

All notable changes to this project will be documented in this file.

This project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html) and uses
the [Keep a Changelog](https://keepachangelog.com/en/1.0.0/) format.

---

## \[0.13.3] - 2026-12-10

### Added

- Add three-state preview with manual refresh and dirty tracking
- Support Markdown and plain-text source previews
- Preserve destination editor state during preview
- Integrate preview lifecycle with conversion and editor actions
- Handle asynchronous destination results safely
- Add theme-aware styling and localized preview tooltips
- Preserve raw editor text for copy and save operations
- virtualize plain-text preview using CodeMirror
- Added a default-on Markdown preview setting to preserve single line breaks.

### Security

- Vendored the hardened ZIP 3.0.0 module from local opencc-rs for Office/EPUB conversion, format detection, and text
  extraction. Replaced external zip with direct support crates and pure-Rust DEFLATE; documented provenance,
  licensing, dependencies, and maintenance. Added header-validation and all-format conversion regressions.
- Reject inconsistent ZIP headers, duplicate effective names, and overlapping indexed entries before document
  processing. Preserve unsafe-entry omission and extend it to drive-relative paths, alternate data streams, and NULs.

### Changed

- Added a hint to the **Custom Dictionary Slots** section clarifying that applying with no custom dictionaries
  configured resets the current converter to the default base dictionary.
- Extended auto-detect CJK text encoding detection with Shift-Jis.
- Optimized font placeholder restoration during Office and EPUB document conversion.
- Update core converter to `opencc-fmmseg` v0.13.3.

---

## \[0.12.0] - 2026-09-18

### Added

- Added a setting to use extended Unicode compatibility mappings for CJK normalization.
- Added localization for all Settings checkboxes.
- Added a Dictionary tab for generating ZSTD, CBOR, and readable JSON dictionary artifacts from `OpenCC` text
  dictionaries.
- Added dynamic custom dictionary slots with canonical slot selection, Append/Override modes, persisted rows, and
  optional startup application.
- Added transactional hot-swapping between the permanent built-in converter and custom dictionary converters.
- Added English, Simplified Chinese, and Traditional Chinese localization for Dictionary controls, statuses, and
  validation messages.
- Added CJK encoding detection and manual text encoding reload.
- Added an optional Batch Conversion setting to auto-detect legacy CJK encodings for plain-text source files while
  preserving the existing UTF-8 behavior by default.
- Added Ignore Untrusted PDF Text for PDF text extraction.

### Changed

- Updated `opencc-fmmseg` to v0.12.0.
- Centralized batch text conversion through a reusable `TextConverter`, capturing the active `OpenCC` configuration and
  punctuation setting once and reusing the same text-to-text conversion policy for plain text, filenames, PDF output,
  and Office/EPUB content.
- Refactored Office conversion to accept a generic `Fn(&str) -> String` text-conversion contract, removing `OpenCC`
  configuration and punctuation handling from DOCX, XLSX, PPTX, ODF, and EPUB processing.
- Expanded PPTX conversion to cover slides, notes, slide masters, slide layouts, comments, and comment authors with
  case-insensitive part matching.
- Improved XLSX conversion to handle inline strings while leaving formulas and unrelated XML content untouched.
- Hardened Office archive processing with stricter ZIP entry path validation and transactional output handling.
- Optimized file skipping log display in Batch Conversion.
- Added a default-on, persisted option to include non-empty custom dictionary rows in generated artifacts or generate
  from the base directory only.
- Updated Dictionary SVG icons to use theme-aware `currentColor` fills.
- Updated dictionary JSON import and export to use the public `DictMaxLen` API and rebuild derived length metadata.
- Expanded English, Simplified Chinese, and Traditional Chinese localization for editor, file, conversion,
  normalization, DeToFu, comparison, encoding reload, Batch Conversion runtime statuses, and Batch Conversion logs.

### Fixed

- Fixed intermittent drag-and-drop failures, especially with multiple files, by routing drops from the actual drop
  position instead of stale hover state.
- Fixed drag-and-drop hit testing on high-DPI and scaled displays by converting Tauri physical coordinates to CSS
  pixels and testing target bounds independently of nested editor DOM elements.
- Serialized editor file drops to prevent overlapping file-open listener lifecycles during rapid consecutive drops.
- Fixed Dialog Quotes Validator to handle go-to-line out of bounds.
- Fixed misplaced SVG icon buttons on Linux.
- Fixed Dictionary button icon and text vertical alignment.
- Fixed Dictionary path fields and dropdown backgrounds in dark, light, and system themes.
- Fixed Dictionary generation validation and backend errors not being shown in the tab status box.
- Fixed dictionary JSON compatibility with the encapsulated `DictMaxLen` implementation in `opencc-fmmseg` v0.12.0.

---

## \[0.11.4] - 2026-07-13

### Added

- Added Normalize Compatibility Ideographs and DeTofu features via UI controls.
- Added button Normalize CJK Dialog Quotes and Validate Dialog Quotes.
- Added i18n for UI controls.
- Added `zh-Hant` support for dialog quotes normalization and validation.
- Added manual conversion config selections for `t2hkp` and `hk2tp`.

### Changed

- Update `opencc-fmmseg` to v0.11.4

---

## \[0.11.1] - 2026-06-28

### Added

- Added config selection for `s2hkp()` + `hk2sp()` via UI controls.

### Changed

- Update `opencc-fmmseg` to v0.11.1

---

## \[0.10.1] - 2026-05-31

### Changed

- Update `opencc-fmmseg` to v0.10.1

---

## \[0.10.0] - 2026-05-24

### Changed

- Update `opencc-fmmseg` to v0.10.0

---

## \[0.9.2] - 2026-05-10

### Changed

- Update `opencc-fmmseg` to v0.9.2

### Fixed

- Fixed: Reset previous selection after update new context to Editor Left.

---

## \[0.9.1] – 2026-03-21

### Changed

- Update `opencc-fmmseg` to v0.9.1

---

## \[0.9.0] – 2026-03-07

### Changed

- Refactored `compare.ts` to use **CodeMirror StateEffect-based decoration updates** (Plan-3 architecture)
- Replaced external decoration refresh logic with transaction-driven updates
- Added update gate using `value.map(tr.changes)` to prevent range errors such as  
  `Position x is out of range for changeset of length y`
- Improved stability when replacing destination text during convert, reflow, or clear operations
- Enhanced robustness during development hot-reload (Vite / WebView reload scenarios)
- Optimized Unicode-safe comparison logic for very large texts (tested with multi-million character documents)
- Compare decorations now remain fully **copy/paste friendly** as an overlay instead of modifying editor content
- Internal architecture simplified for clearer state flow between editor document updates and compare overlay

### Renamed

- Project renamed from **`tauri-zho-vite`** → **`opencc-fmmseg-gui`**

---

## \[0.0.0] – 2026-03-00

### Added

- Initial public release of **opencc-fmmseg-gui**
- Cross-platform **Tauri 2** GUI
- Supports **Simplified ↔ Traditional Chinese conversion**
- Built using Rust-based **Opencc-Fmmseg** library

---
