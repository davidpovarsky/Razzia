# My Games and homepage recents: native source fixture

This entry mounts the actual MarketingSite, HomepageRecentGames, GamePoster,
SiteLink, native query client, native router, platform styles and i18n. It does
not recreate the cards, header, hero, responsive layout or text styling.

The fixture is prepared for the existing coordinated source-renderer harness.
Native browser runs and personally opened before/after screenshots are now recorded in [the evidence review](evidence/README.md). The exact candidate and source hashes are in [the manifest](evidence/MANIFEST.json).

## Binding the source

Resolve @qa/source to the complete selected source tree. Use the usual native
@razzia package aliases from that same tree. Before those prefix aliases, bind
the exact @razzia/web/lib/session specifier to session-fixture.ts in this
directory. Expand only the real Vite eager locale glob, as the retained
home-covers fixture already does. Bind all inputs and native assets in the
runtime receipt. A root element and the existing native base stylesheet are
required, as with the retained home-covers harness.

For before/after, keep this fixture identical and switch @qa/source between
the exact 2fa1fb9c2d8cf66725f99c16f7c1d42d4dd712a7 source and this recovery
commit. Do not replace MarketingSite or its dependencies with fixture markup.

## Explicit data boundary

Only the local QA entry supplies deterministic account/game read responses.
The read-only identity alias contains no token and writes no browser storage.
All remote requests and all non-GET requests are denied. No real account,
customer game, catalogue entry, database or backend is changed.

The four labelled QA games use existing native approved cover URLs. The source
recency helper must display only the three newest; the fourth is deliberately
older. Billing is disabled in the fixture, so no licence or payment acceptance
is implied. In missing-poster mode the actual native GamePoster fallback runs;
an unavailable account-preview source is an expected fixture limitation.

This qualifies source rendering and layout only. Authentication, real account
requests, account switching, poster capture from private game content,
save/reopen, and actual edit/host destination behavior require their existing
integration checks. Never describe this local fixture as live customer or
production acceptance.

## Cases and useful captures

Use lng=en or lng=he and one case parameter:

- recent: four source records, three rendered cards, one long title.
- empty: the native empty state and Create a game action.
- single: one actual card without synthetic additions.
- loading: the native loading status until the request is aborted.
- error: the native error and retry actions.
- missing-poster: the actual native missing-poster path.
- guest: the public homepage, with no recent-games account requests.

Suggested finite visual pass: EN desktop 1348x926, HE tablet 820x1180, and
EN/HE phones at 390x844 and 320x740. Capture the header and the recents section
separately where scrolling is needed. The lime My Games action should remain
visible on phones. The recents section should follow the existing hero.

Open each saved screenshot. Check title wrapping, card proportions, actions,
native fonts, contrast, RTL/LTR, and horizontal overflow. The edit href must
remain /manager/quizz/<encoded-id>; Host must remain
/studio/prepare?quiz=<encoded-id>. Do not follow these fixture links into a
real account or create source data to make them resolve.

window.__tadazzRecentFixture exposes the supplied case and read observations
for evidence. Guest should produce no /api/accounts/me or /api/quizz request.
A blocked mutation is evidence of the fixture boundary, not product acceptance.
