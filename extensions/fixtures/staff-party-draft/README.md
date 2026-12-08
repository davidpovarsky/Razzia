# Staff Party — unpublished native template draft

This source fixture is **not published or accepted as a ready-made game**. It is not registered in the public catalogue, homepage occasions, customer accounts or production storage.

## Source and preserved content

The exact recovered `Tadazz_Staff_Event_Questions.xlsx` contains 34 questions: 9 quiz questions and 25 surveys. The native descriptor preserves every question and answer string, source order, type, correct-answer index and timer. Categories use the five round labels in the workbook Help sheet. No extra opening, transition, score or closing content has been invented.

Questions 7–24 contain 18 school-specific placeholders. They remain surveys with no correct answer, as explicitly instructed by the source workbook. Each has a native authoring `note` saying that the creator must supply verified choices, confirm the answer and change the question to a quiz before hosting. Questions 17, 19, 21 and 24 also require creator-supplied approved media. No image, person, school fact or answer is fabricated.

The workbook is the complete recovered designed sample. It does **not** establish possession of Englander's latest filled customer bank.

## Existing native package mechanism

- `package/games/staff-party.tada.json` uses the canonical `tada-show` v1 schema and existing show/card notes.
- `package/manifest.json` uses `tadazz-package` v1 with a private game (`demo: false`) and an inventoried cover.
- `package/shared/staff-party-cover.png` is the original approved Out of Office artwork, unchanged. SHA-256: `eafeed9ed64ca13686759de22bcfe62ba627bc6089618fa1768dfcfc72927c19`.
- The relative `posterUrl` is intentionally resolved by the existing package importer. The raw descriptor must go through that mechanism before standalone native validation/import; it does not claim an already uploaded `/media/` URL.
- `SOURCE_MANIFEST.json` records provenance and unresolved customization outside the engine descriptor. It adds no new engine contract.
- `source/Tadazz_Staff_Event_Questions.xlsx` is retained outside the portable package inventory for reproducible source comparison; portable packages do not embed workbook archives.

The recovered cover's exact bytes were verified against its saved original and inspected visually. Independent byte identity with the linked Drive object has not been established. No new artwork was generated.

## Acceptance boundary

The focused data tests compare the native descriptor against the actual original workbook through the existing workbook parser, check notes through native conversion, validate the package inventory/cover and confirm that the draft remains absent from the public catalogue. These are data/contract checks, not editor, playback, live-room, visual or deployment acceptance.

No authenticated package installation, account game, native live journey, public listing or deployment is part of this fixture change. Before public admission: obtain creator-approved school facts/media and the final customer source, complete the dedicated theme, exercise save/reopen/edit/preview/live flows in an isolated test account and perform product and visual acceptance.

Source task: https://app.asana.com/0/0/1221279158790975
