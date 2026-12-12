# Package content labels: source checkpoint

Status: **SOURCE_ONLY_NOT_QUALIFIED**. No Node process, formatter, test runner,
type checker, build, server or browser has been run for this change. The active
resource/storage hold remains in effect. Git diff whitespace checking passed;
that is not runtime acceptance.

Base: `872f97669a15c5b53248226137b67bca46412812`.
The commit containing this note is a narrow successor of that exact base; it
does not include the separate consent-branding PR51 branch.

## Behavior and compatibility

The existing package manager and save-consent screens show content names from
the accepted package descriptors. The multi-game and multi-theme Preview
selectors use the same validated metadata. Selection, React keys, runtime
choice, package pin, approval and install requests continue to use immutable IDs.

| Request/client | Server | Response |
| --- | --- | --- |
| Existing client, no preference | New server | Exact legacy JSON shape, including `{id, kind}` consent items |
| New client, `contentLabels=1` | Existing 872 server | Existing server ignores the preference; new client accepts legacy JSON and displays IDs |
| New client, `contentLabels=1` | New server | Optional validated names; receipt metadata stays separate from the archived manifest |
| Empty, repeated or unsupported preference | New server | Explicit `PACKAGE_CONTENT_LABELS_VERSION` error before upload/install mutation |

Only the literal single value `1` opts in. The preference is local to the
inspection/receipt request; it is not an archive-format or runtime-protocol
version. The default report returned by `inspectPackage`, cached SQLite report,
archive manifest, approval body and approval outcome are unchanged.

Opted-in receipts add `contentLabels` entries associated by both `id` and `kind`.
Save-consent inspection embeds optional `displayName` and `displayNames` only in
its original selected `contents` items. Top-level consent keys stay unchanged.
The parser remains strict and rejects unknown fields, unsupported locales,
duplicate or mismatched identities and malformed present labels. No failed
metadata validation is hidden by a retry or a generic fallback.

## Accepted metadata source

The store first resolves the existing owner-bound row. Only an opted-in read
calls the existing `readPackage`, which checks the immutable source digest
before unpacking its validated inventory. Descriptors are read through
`normalizePackageDocument` from that inventory, not from caller-supplied
filesystem paths.

Games use the title returned by the existing complete game preflight. Themes
use their schema-validated `nameKey` in the existing localizations, after exact
manifest ID, version and theme-kind checks. This also supplies names for older
cached reports without migrating or rewriting them. Labels do not select,
rename or install content.

The supported locales are the existing nine `SHOW_THEME_LOCALES`. A complete
nonblank label is limited to 1,000 UTF-16 code units, matching the existing theme
localization limit. A game title above this bound remains unchanged in its
authored document and ordinary report; its optional display label is omitted
and the immutable ID is displayed. Text is never sliced or silently translated.
Present out-of-contract metadata is rejected. The existing maximum 40 contents
is retained.

Display fallback is requested locale, English, scalar authored name, then ID.
The UI renders text with `bdi` and wrapping, without ellipsis or HTML injection.
Actual long-name layout and RTL behavior still require browser acceptance.

## Focused checks prepared, not run

Eleven new cases are present in three existing test contexts:

1. Core helper: legacy absence, literal negotiation, locale/English fallback,
   immutable identity matching, malformed metadata rejection and full-label
   length handling.
2. Existing package-store suite: old cached report stays byte-identical, no
   database writes or legacy archive reads, validated theme/game names, unchanged
   complete authored long title, owner boundary and changed-archive rejection.
3. Existing real API suite: exact default receipt and consent keys, explicitly
   selected consent subset, foreign owner rejection and invalid negotiation
   rejected before upload/install mutation. The consent test uses the actual
   transfer store with a test-only service locator and closes it in `finally`.

After coordinated resource admission and exact-source sparse hydration, reuse
the ordinary Vitest configurations, in separate bounded sequential invocations:

```sh
# Working directory: extensions
pnpm exec vitest run src/core/packages/content-labels.test.ts
pnpm exec vitest run src/server/packages/package-runtime.test.ts -t "content labels"

# Working directory: repository root
pnpm exec vitest run --project socket packages/socket/src/api/package-runtime-security.test.ts -t "package content-label representation"
```

Run the normal changed-file formatter/lint and required extension/socket/web
type gates under the same coordinated admission; none is claimed here. The
sparse checkpoint has no installed dependency links or hydrated full source.

Independent source review is requested for the exact frozen commit:
Goldy reviews backend/default strict compatibility; Visual reviewed the original
six frontend/helper files and is asked to review the two additional Preview
selector deltas. Source review is not a substitute for the pending checks or
real owner-flow UI acceptance.
