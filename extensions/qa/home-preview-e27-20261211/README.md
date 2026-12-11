# Home preview: twelve original e27 captures

**All twelve originals were opened by independent Design reviewers: eight desktop images by visual_surface_audit and four phone images by goldy_requirements. The raw driver result remains FAIL. Phone leaderboard points-unit readability remains open; this gallery does not declare overall Home PASS.**

Product source: [e27e59922bc57a813bb13b615d417385d2345e8c](https://github.com/davidpovarsky/Razzia/commit/e27e59922bc57a813bb13b615d417385d2345e8c).

The retained run contains three actual MarketingSite/hero journeys, nine phase captures and three viewport screenshots. It uses production providers/styles and a labelled synthetic QA guest, with no customer data or account authentication. These PNGs are byte-identical to the captured originals: no image editing, scaling, replacement art or new rendering was performed for this gallery. EVIDENCE.json includes all image hashes, dimensions, original receipt paths and both reviewers' complete original judgments.

## Findings and retained failure

| Scope | Visual finding | Status |
|---|---|---|
| EN desktop question, ranking, winner | Complete readable text; three rows with separate ranks, names and scores; no diffuse winner-name halo | Eight desktop images reviewed across EN/HE; no visible glyph crop or collision established |
| HE desktop question, ranking, winner | Question/answers and sample names translated; RTL card/ranking order and left-side Play control; original art retained | Exact e27 desktop observations only |
| HE phone question and winner | Complete text, punctuation and numeric scores; no diffuse gold name halo | Four phone images reviewed by Goldy |
| HE phone leaderboard | Three rows fit, but points-unit labels are conspicuously small at recorded **8 px** | Readability follow-up open; Source Recovery owns successor |
| Automated fit/overlap checks | Eleven original flags retained | **Raw FAIL unchanged** |

The nine desktop flags concern six score/points-label DOM Range overlaps (2.625 px), one HE question fit excess (1.28125 px above / 0.59375 below), and two winner-points fit excesses (1.71875 px above / 1.640625 below). The two phone flags concern winner introduction/points ranges, not the winner name. The executed driver names `Range.getBoundingClientRect()` output `ink`; these are text-range rectangles, not raster glyph bounds. The opened images do not show the flagged missing glyphs or score/label collisions. **No assertion, threshold or failed outcome was changed.**

The historical public HE question JPEG showed English question/answer copy; the new source renders Hebrew. The historical winner JPEG showed English SARAH COHEN! with a warm diffuse halo; e27 uses Hebrew with that halo removed. Those before JPEGs are 1348×926 with unbound public source, while these desktop viewport PNGs are 1363×936 at exact e27. This is not a pixel-identical baseline comparison. Before paths/hashes are preserved in EVIDENCE.json.

## English desktop — 1363×936 viewport

Question component (752×512):

![English desktop question](home-en-desktop-question.png)

Actual viewport:

![English desktop viewport](home-en-desktop-question-viewport.png)

Leaderboard:

![English desktop leaderboard](home-en-desktop-leaderboard.png)

Winner:

![English desktop winner](home-en-desktop-winner.png)

## Hebrew desktop — 1363×936 viewport

Question component (752×511):

![Hebrew desktop question](home-he-desktop-question.png)

Actual viewport:

![Hebrew desktop viewport](home-he-desktop-question-viewport.png)

Leaderboard:

![Hebrew desktop leaderboard](home-he-desktop-leaderboard.png)

Winner:

![Hebrew desktop winner](home-he-desktop-winner.png)

## Hebrew phone-size viewport — 390×844

These four originals were personally opened by Goldy, whose full independent receipt is embedded unchanged in EVIDENCE.json. Component captures are 356×415; this is a Chromium viewport, not a claim of physical-phone testing.

Question:

![Hebrew phone question](home-he-phone-question.png)

Actual viewport after ordinary scrolling:

![Hebrew phone viewport](home-he-phone-question-viewport.png)

Leaderboard — points-unit label readability remains open:

![Hebrew phone leaderboard](home-he-phone-leaderboard.png)

Winner:

![Hebrew phone winner](home-he-phone-winner.png)

## Evidence boundary

The unchanged raw report is `home-preview-he/owned-receiver-capture-e27-attempt01/raw-output/NATIVE_REPORT.json`, SHA-256 `235b7dffb1172cd27220b2cba009dd7b18047a35e71c49ccbf61082cba61d9c2`. Full absolute paths and hashes are recorded in EVIDENCE.json. Existing physical closure is a separate retained receipt; this gallery did not launch anything.

Paused stills do not qualify animation smoothness, timing, audio, every control interaction or all responsive sizes. This evidence does not establish deployment, public-server admission, authenticated account/billing, real games, install/save/reopen or persistence. No source successor is included in this QA-only commit.
