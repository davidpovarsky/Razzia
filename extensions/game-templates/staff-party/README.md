# Staff Party — a customizable native template

This next wave corrects the Staff occasion's old Great Guess-off mapping. It adds an explicitly labeled customization template alongside the existing public games. It does not add a Staff entry to the public-demo registry or disguise the template as a ready-to-play published demo.

## Original material

The exact recovered `Tadazz_Staff_Event_Questions.xlsx` has SHA-256 `e35451b2c2081ac8d590c2e77496f0c7eb3269aeaf36124205c3e081e8ee37f1`. Its Help sheet intentionally asks the creator to replace school-specific placeholders and add approved photos or handwriting images. All 34 original questions, choices, types, answer keys, timers and authoring notes are preserved: 9 quizzes and 25 surveys. Sixteen questions are complete; questions 7–24 require personalization, and questions 17, 19, 21 and 24 require creator media.

The unchanged original source descriptor, workbook and recovery manifest are in `source/`. The derived `staff-party.tada.json` adds a native editable opening, the five exact Help-sheet round headings, and native final leaderboard/finale/closing cards. It adds no school facts, answers, people, photos, scores or winners.

The original template used Staff theme commit `af03d01af358eaeb4ad24c9ecd92dc2d40aec168`, including the narrow Staff result alignment correction. The current combined package pins `e1776bfeaf3ee37c8155ad5c0ad3465ffda782e2`: that alignment plus the removal of nine duplicate, identical SVG accessibility attributes. `SOURCE.json` records this current theme and all ten matching input hashes while retaining `base` as the historical authoring provenance. The original question records, workbook, approved artwork and cover remain unchanged.

## Genuine import route

The catalogue template and homepage Staff card use the approved Staff artwork. The template action opens `/studio/create?template=staff-party`, behind the existing Studio account boundary. No account write occurs merely from opening the description.

The explicit import action loads the fixed first-party `.tadazz` artifact and passes it to the existing production `PackageManager`. Its normal preflight, build, preview, content selection and installation controls remain unchanged. The manifest includes both the game and `staff-party-original@1.0.0`, and the game uses the existing `themeRef` dependency. Both are selected by default. If that exact theme version is already installed, the entry explains how to select only the game. The Review template action remains available after file consumption or a recoverable upload/preflight failure without remounting the manager or discarding a pending receipt. The installer retains its dependency checks and explicit Classic opt-out; this UI does not force a fallback or claim the original Staff style was installed before native installation succeeds.

The generic Ready-made games remain the existing 13 admitted games. Staff is a separate customizable template. All games places Great Guess-off first and the Staff template second; the Staff occasion no longer promotes the unrelated family question. The template participates in relevant search, occasion, adult/school/organisation and trivia/survey filters. It makes no fixed-duration claim.

## Reproducible package preparation

From the repository root, with the already installed compatible Node/tsx dependencies:

```sh
node --import tsx extensions/qa/staff-party-template-pack.ts
node --import tsx extensions/qa/staff-party-template-pack.ts --check
```

The script uses the canonical `packPackage`, `inspectPackage` and manifest schema. It reads the immutable theme object or accepts byte-identical composed files, verifies original question preservation and every theme inventory hash, then writes the public artifact and `PACK_RECEIPT.json`. It never compiles a renderer, starts a browser or writes an account.

## Current acceptance boundary

The historical source gate on 11 December 2026 reproduced the original 788,450-byte archive and passed all 36 focused assertions (30 sign-in return-policy checks and 6 occasion/cover checks). `SOURCE_GATE_RECEIPT.json` preserves that original gate; it is not a test result for this forward composition.

A separately coordinated canonical pack completed on 11 December 2026 from immutable build input `ea4051dc39770558d307da08a502b932b83d504c`, using theme `e1776bfeaf3ee37c8155ad5c0ad3465ffda782e2`. The generated archive is 788,225 bytes with SHA-256 `cef0369106b7fa3a56ff6e0fe5d25f60b6b01e0b8cae07471c6316841be0e5cf`. The unchanged canonical packer verified package inspection and preservation of all 34 question records; the operation exited naturally and both external closure probes passed. `PACK_RECEIPT.json` is the exact generated receipt. Its `sourceBase` continues to identify historical authoring provenance, while its `themeCommit` identifies the actual current theme. No focused tests were rerun for this forward source packet.

Exact combined-package compilation, browser screenshots and isolated install/save/reopen acceptance are still pending the coordinated serial window. Historical Staff-only SDK captures are retained evidence for the original theme, not acceptance of this new combined import route. A completed Englander customer show remains distinct from this editable template.

Requirement: https://app.asana.com/0/0/1221279158790975
