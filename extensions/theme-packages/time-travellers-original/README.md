# Time Travellers: original source implementation candidate

**Status: NOT_ACCEPTED. No deployment, catalogue binding, customer change, or independent visual approval.**

This isolated package implements opening, lobby, round, question, results, standings, winner and closing views with live public Tadazz SDK data. Questions retain their DOM identity through voting and reveal. The player interaction uses native SDK answer/estimation intents. Badges, media captions, percentages and correct-answer labels have separate layout cells. Roster visibility, responder counts and final-winner ties retain host semantics. English and Hebrew layout follows the SDK, with nine existing locale message sets.

The opening uses the actual Dec6 time-machine artwork at its native 1448×580 crop. Its3Dtitle and chrome remain original. Only the inner year-counter content is native. The current SDK exposes no event date/year; the year therefore follows its serverTime. Host phaseElapsedMs supplies the short historical sequence, and reduced motion keeps the current year static. Counter alignment requires real-browser visual review.

## Provenance

The supplied 32sceneHTML has SHA256 `ae20a9b78d0b224e091f06c3c6b4d6493e21652bc284df25f6a277765cea333c`, Drive `1JDWDRwC8FVLBB0x0gF7AgxXEZpVQFeb1`, Gmail `1a25649f378aa6a5`, Asana task `1221285717770842`. It is a composition concept and does not supersede approved 3Dcovers. The exact theme section and common CSS are preserved under `original-source`. Ten SVGs were adapted to JSX with only attribute/class and noninteractive-focus normalization. QA compares all geometry against that source. The retained illustration examples never supply runtime question, room, player or score data.

Base: `5b199533ec1962e6de5059a10350cf0081df426b`. Native SDK pattern source: Number Quest `45cbce92cb6e39099d3c21f2a56654ce52c9851c`. Original Tadazz logo bytes remain unchanged. `1.0.0/original-artwork.provenance.json` records all hashes and derivatives. The complete original PNG master, where used, is outside the installable version.

## Verification and handoff

Run `node --test qa/scene-model.test.mts` from this package directory and `python3 qa/verify-source.py`. The 22 tests across both travel packages and 20 SVG geometry comparisons passed locally. These verify presentation decisions and source preservation; they do not constitute visual acceptance. `qa/source-verification.json` records the unperformed checks and limitations.

Native build and serial browser slots belong to the coordinating parent/engineering agent. Keep this candidate unbound until actual Chromium/WebKit screenshots, animation review and independent acceptance exist. No physical device has been tested. No audio completion is claimed. Deployment and final integration remain with Engineering Master.
