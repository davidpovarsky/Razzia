# Class Files: numeric progress direction in Hebrew

Product commit: `74ed9a5e42e1dcbf9f437fd1119a076643264b1b`
Parent: `8940ee97283bfc0b1c91a162f3f46b2d47a54b0e`

## Actual public before evidence

The four JPEGs were captured and personally opened from the live public preview at https://tadazz.com/?view=preview&game=classroom on 11 December 2026, 11:55–11:56 UTC. Cloud Chromium viewport: 1348 × 926. Interface: Hebrew. This is a desktop browser observation; the served asset revision was not independently bound to a deployed Git commit.

| Frame | Observation |
| --- | --- |
| Original opening | Class Files artwork and its live title composition are readable. The School Files catalogue title and Class Files stage identity are intentionally distinct. |
| Question 1 | The timer, question and answer cards are readable. The progress pill visually reverses its numeric sequence to `8 / 1`, while the separate footer identifies file 1 of 8. |
| Question 8, answers locked | Four longer English answer labels remain inside their cream cards. The authored English text is preserved within the Hebrew interface. |
| Four-player leaderboard | Four ranks, Hebrew sample names and scores remain contained and readable. No dirty text halo or clipped row is visible in this frame. |

The actual question DOM was `<span class="bms-file-pill">תיק 1 / 8</span>`, with computed `direction: rtl` and `unicode-bidi: normal`. The current Engineering parent's `SchoolFilesScene.tsx` has the same unisolated numeric composition; its SHA256 is `33cf2a0a48df2d82bf3d9a8c6f1cba4603e30fc4b769356426db67a600fc0f06`.

![Original opening](tadazz-public-classfiles-he-opening-20261211.jpg)

![Question and reversed numeric counter](tadazz-public-classfiles-he-question-20261211.jpg)

![Long answer labels](tadazz-public-classfiles-he-longanswers-20261211.jpg)

![Current public leaderboard](tadazz-public-classfiles-he-leaderboard-20261211.jpg)

## Product correction

Only `extensions/src/presentation/school-files/SchoolFilesScene.tsx` changes. The existing number and optional slash/total are grouped inside a `bdi` with `dir="ltr"`. The localized File label remains outside, while the existing unknown-number fallback retains automatic text direction. The numeric value, total predicate, question visibility, clock, copy, artwork, CSS and all other component behavior are unchanged. After SHA256: `70753626cc75686abfec8bc5cdc3168e293417bc531788c2dc73392dd850fe30`.

The correction applies to every School/Class Files phase rendered by the shared question composition. It does not infer or create a question number where none exists.

## Verification and remaining acceptance

The exact parent, one-file diff, byte-exact inverse, `git diff --check` and clean committed tree were verified. An independent agent opened the question screenshot and reviewed the exact source delta without finding a concrete blocker. No new Node process, type check, browser harness or build was run for this source change.

A source-bound after capture is still required: mount the actual School Files component at the final composed revision in EN and HE, verify unequal values such as 1/8 and 12/48, retain the no-number fallback and missing-total behavior, and inspect question, answer-lock and result phases. Desktop/tablet/phone and WebKit acceptance remain separate. Do not relabel these four live before screenshots as after evidence or claim production deployment. Independent QA and Engineering retain acceptance and release ownership.
