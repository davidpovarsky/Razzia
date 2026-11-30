# Actual AppBridge response captures

These PNGs were captured at 2026-11-29T23:53Z from the real deployed Tadazz MCP
App resource inside an isolated local SDK AppBridge host. They are app-response
crops, 1440×1120, without a browser or AI-host wrapper. All three were visually
inspected, show the original first question, and belong to draft revision 3.

| File | Actual server-selected phase | Provenance |
| --- | --- | --- |
| revision-3-question.png | question | Initial `preview_show` selection; no invented chapter ID |
| revision-3-answer-cards.png | answerCards | Exact chapter ID returned in the first response inventory |
| revision-3-voting.png | voting | Exact chapter ID returned in the first response inventory |

The shared input context was `selectionVersion: 3`,
`expectedRevision: 3`, mode `demo`, role `spectator`, locale `en`,
`reducedMotion: false`, `join: unavailable-demo` and
`actions: synthetic-only`. The original quiz was not changed during capture.
The later restored draft revision 5 is separate from these historical images.

The filenames in the raw capture receipt were `01-settled-question-1.png`,
`02-settled-question-2.png`, and `03-settled-question-3.png`. Those ordinal labels
were a harness naming mistake: the actual returned IDs and images establish
three phases of the first question. The committed copies are byte-identical and
have accurate phase names; no screenshot content was edited.

## Suggested prompts for a future host recording

These are suggested prompts, not evidence that a model conversation took place:

1. “Preview the current version of Directory Review Quiz.”
2. “Show the answer-card phase of the first question.”
3. “Show its voting demonstration without starting a live room.”

Actual SDK input fields and image hashes are in `screenshots.json`. If a
publisher portal requires screenshots originating in Claude or ChatGPT, capture
that host after authentication and label the new provenance accurately.
