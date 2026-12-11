# Home073: twelve original captures and a retained visual hold

**The 12 original PNGs were opened: eight desktop images by visual_surface_audit, four phone images by goldy_requirements, and all twelve independently by Root. The raw driver result remains FAIL. Hebrew desktop has real visible clipping; this gallery does not declare overall Home PASS.**

Product source: [07386c78a91f8e6ba8f515de7fe7dba276dd7219](https://github.com/davidpovarsky/Razzia/commit/07386c78a91f8e6ba8f515de7fe7dba276dd7219), parent [e27e59922bc57a813bb13b615d417385d2345e8c](https://github.com/davidpovarsky/Razzia/commit/e27e59922bc57a813bb13b615d417385d2345e8c).

This is the actual MarketingSite/hero fixture with its labelled synthetic QA guest and production providers/styles. It is not a live-production, authenticated-account, physical-device or whole-site acceptance. The source change targets only the phone leaderboard's points-unit labels. These files preserve the original captured bytes, dimensions and colors; no image was edited or resized.

## Observed results

| Scope | Opened | Visual result |
|---|---:|---|
| English desktop | 4/4 | Question, ranks/names/scores and winner are complete and readable. No broad diffuse winner-name glow. |
| Hebrew desktop | 4/4 | **HOLD:** content is shifted right. Question/title and right answer column, leaderboard ranks/names and winner name are visibly clipped. The full viewport confirms the question defect. |
| Hebrew phone-size viewport | 4/4, Goldy's independent review | The targeted points-unit labels are visibly larger and readable at recorded **12 px / 15 px line height**, previously 8 px / 8 px. No new visible phone regression in these stills. This is narrow target acceptance only. |
| Raw automated result | 3 journeys / 12 PNGs | **FAIL**, all eleven original failure strings retained. No thresholds or assertions changed. |

The matching e27 Hebrew desktop question/ranking/winner originals were reopened in this review and are centered and complete. The new clipped images must not be described as equivalent to that prior visual result. The source owner is diagnosing the difference; this gallery does not attribute it to the four-line phone CSS change.

The original driver uses DOM Range rectangles for its `ink` measurements. The English raster images do not confirm its reported glyph crop/field collisions. That distinction does **not** explain away the new substantial Hebrew desktop clipping. All original raw findings and failures remain intact.

## Phone label before and after

Both frames use a 390×844 Chromium viewport and a 356×415 component capture.

| e27 before: 8 px points units | 073 after: 12 px points units |
|---|---|
| [Open the original e27 phone leaderboard](https://github.com/davidpovarsky/Razzia/blob/20af991bb7bf8a7f210662504a06252efee53599/extensions/qa/home-preview-e27-20261211/home-he-phone-leaderboard.png) | [Open the original 073 phone leaderboard](home-he-phone-leaderboard.png) |

The exact e27 gallery is [20af991b](https://github.com/davidpovarsky/Razzia/tree/20af991bb7bf8a7f210662504a06252efee53599/extensions/qa/home-preview-e27-20261211). Its Hebrew desktop question, ranking and winner are the source-bound comparison controls. Historical public before JPEGs in that earlier receipt used an unbound public revision and a different viewport; they are not pixel-equivalent controls for this run.

## English desktop — 1363×936 viewport

Question component, 752×512:

![English desktop question](home-en-desktop-question.png)

Full viewport:

![English desktop viewport](home-en-desktop-question-viewport.png)

Leaderboard:

![English desktop leaderboard](home-en-desktop-leaderboard.png)

Winner:

![English desktop winner](home-en-desktop-winner.png)

## Hebrew desktop — visual hold, 1363×936 viewport

Question component, 752×511:

![Hebrew desktop question with visible clipping](home-he-desktop-question.png)

Full viewport confirming clipping:

![Hebrew desktop viewport with visible clipping](home-he-desktop-question-viewport.png)

Leaderboard — clipped right-side ranks and names:

![Hebrew desktop leaderboard with visible clipping](home-he-desktop-leaderboard.png)

Winner — clipped name:

![Hebrew desktop winner with visible clipping](home-he-desktop-winner.png)

Before controls: [e27 question](https://github.com/davidpovarsky/Razzia/blob/20af991bb7bf8a7f210662504a06252efee53599/extensions/qa/home-preview-e27-20261211/home-he-desktop-question.png), [e27 leaderboard](https://github.com/davidpovarsky/Razzia/blob/20af991bb7bf8a7f210662504a06252efee53599/extensions/qa/home-preview-e27-20261211/home-he-desktop-leaderboard.png), [e27 winner](https://github.com/davidpovarsky/Razzia/blob/20af991bb7bf8a7f210662504a06252efee53599/extensions/qa/home-preview-e27-20261211/home-he-desktop-winner.png).

## Hebrew phone-size viewport — 390×844

Goldy personally opened these four originals. Component captures are 356×415.

![Hebrew phone question](home-he-phone-question.png)

![Hebrew phone viewport](home-he-phone-question-viewport.png)

![Hebrew phone leaderboard with larger points units](home-he-phone-leaderboard.png)

![Hebrew phone winner](home-he-phone-winner.png)

## Exact retained evidence

[EVIDENCE.json](EVIDENCE.json) records all original file hashes/dimensions, the desktop review, Goldy's attributed phone review, the unchanged raw failures, source and resource receipts. [ROOT_VISUAL_REVIEW_073_v1.json](ROOT_VISUAL_REVIEW_073_v1.json) is Root's byte-identical independent review.

- Raw report: `cbb6541176417a748ed2259e963fe2e67888a0f6eee470a1d8cd659f7af745aa`.
- Physical closure: `221d17d1c249092dafc8541ebc1dfd98f3d1938f068dff245339688e82d88201`.
- Result: `918487c1b208406add50903ed0b5a1413299378c76dce8dde2b4781905d9c648`.
- The run ended naturally after 90.123 seconds, peak owned RSS 952,979,456 bytes. No forced termination, runtime errors or blocked requests were recorded.
- No compilation, browser, retry, source edit or assertion change was performed to create this gallery.
- Animation smoothness, touch/keyboard operation, public deployment and account flows remain outside this still-image review.
