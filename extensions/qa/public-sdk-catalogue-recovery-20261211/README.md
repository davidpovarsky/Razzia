# Public SDK catalogue source contract

## Status

Source implementation only, based on frozen
`872f97669a15c5b53248226137b67bca46412812`.
The exact display-only `contentLabels=1` changes from
`7d9dc5ab22ad8e02052546a8fdc4799b15d0154f` are preserved as an ordinary replay.
There is no newly approved publication, compiled original SDK artifact,
executed regression, browser acceptance, deployment or customer migration in this
checkpoint.

Engineering owns the new public core modules, server admission, offline publisher,
native package adoption and runtime/media routing. Design owns the existing
application package context union, application preview normalizer, the narrow
public asset URL adapter, public provider and presentation integration.
Those adapters must be composed before the new public regression or browser
gate. Existing private upload/room capabilities are not public publication IDs.

## Public identity and immutable evidence

Only `number-quest` -> `number-quest-original@1.2.0` and
`time-travellers` -> `time-travellers-original@1.0.0` are admissible.

`packageContext.kind` is `published-package`. Its publication record binds:

- Stable catalogue ID, exact package/theme IDs and versions.
- Source archive SHA-256 and original worker build SHA-256.
- Configured dedicated runtime origin.
- Current canonical authored catalogue show and the same show with the exact SDK
  theme selection.
- Exact public definitions and complete public asset inventory.
- The independent QA evidence file SHA-256.

The public source revision is the canonical publication record's SHA-256.
Context validation also verifies the definition/asset digests, theme runtime pins,
complete asset coverage and exact runtime origin. The normalizer/provider must
call `assertPublishedPackagePreview` to bind the show as well. No public context
contains an upload ID, account ID, private revision, room ID or ticket.

The real 872 manifests contain three PNG/WebP public media files per theme:
Number Quest 952,090 bytes; Time Travellers 580,133 bytes. These are below the
existing 256-entry / 200 MB preview budgets. No real source/build/publication
digest has been manufactured.

## Read-only public boundary

The new route is:

`GET /api/extensions/preview/public-media/:catalogueId/:sourceDigest/:name`

It serves only an enabled publication's inventoried media bytes after digest and
size verification. It cannot read package source, review evidence or customer
media. It never resolves an active account, writes files or starts compilation.

The existing isolated, cookie-free package runtime gains only this public form:

`/render?publication=<exact-publication-digest>&theme=<exact-theme-id>`

Its configuration must match the immutable receipt's runtime origin and differ
from the configured parent origin. The old signed ticket path and sandbox CSP
remain in place. A public URL cannot combine a ticket, extra query authority or
a different theme. Disabling the index entry withdraws new preview/media/runtime
reads; explicit public opt-out is respected.

The explicit `TADAZZ_PUBLIC_PACKAGE_ROOT` selects public SDK mode for the two
allowlisted IDs. With that mode selected, a missing, withdrawn or invalid
publication fails closed. It never substitutes a different built-in theme.
Without this new configuration the pre-existing catalogue behavior remains
unchanged; that is not a claim that the original SDK has been restored.

## Explicit publication operation

Publication is an offline administrator operation, separate from the HTTP
exports. It consumes the existing trusted package worker's exact archive,
`bundle.json` and successful `result.json`, plus an independently issued review
and its exact evidence file. It does not run a build or create an approval.

The reviewed declaration has `formatVersion: 1`, the complete `publication`
record, the actual `reviewer` and `reviewedAt`, and explicit
`rightsReviewed`, `contentReviewed`, `accessibilityReviewed` and
`performanceReviewed` true values. Its evidence hash must match the supplied
file. The privileged operator remains responsible for using the real independent
review, not a self-authored substitute.

The following is a recipe, not an executed command:

```sh
node --import tsx extensions/qa/publish-public-package.ts \
  --root /owned/private-publication-root \
  --catalogue number-quest \
  --runtime-origin https://configured-package-runtime.example \
  --source /owned/qualified/source.tadazz \
  --bundle /owned/qualified/bundle.json \
  --build-receipt /owned/qualified/result.json \
  --review /owned/independent-review.json \
  --qa-evidence /owned/independent-evidence.json
```

The parent/output directories must be actual owned non-symlink directories with
no group/other write permission. The publisher writes new immutable objects
exclusively and changes the index atomically under its own exclusive lock.
Same package version with a different source or build is rejected even when the
older record is withdrawn. It never rewrites a prior publication directory.

Both existing backend and isolated runtime must receive the same approved
publication root as a read-only mount, with explicit matching
`TADAZZ_PACKAGE_RUNTIME_ORIGIN` and `TADAZZ_PACKAGE_PARENT_ORIGIN` values.
No mount or provider setting was changed by this source checkpoint.

## Account installation and customer edits

Only the existing manager route can install. The native callback derives the
ordinary author principal from the active authenticated account. A verified
public object supplies the exact source/build to `PackageStore`; no caller JSON
can manufacture that object's provenance.

Native upload validation, quotas, account ownership, source collision checks,
selected content and existing install journaling remain active. The already
reviewed public build is adopted without launching an account build job. This
does not fabricate an account reviewer or relax the existing private installer.

The gallery receipt stores the exact publication digest as the template revision.
Repeated current-revision installation returns the same edited game. A changed
revision uses the existing fresh-copy path and leaves the prior customer's
game unchanged. The ordinary importer allocates native IDs and normalizes the
same exact theme; original rollback behavior for a newly created game remains.

## Prepared qualification

`src/server/packages/public-publication.test.ts` contains synthetic package,
trusted-worker and independent-review doubles. They exercise allowlisting,
source/build/media/review drift, origin pinning, explicit withdrawal, no public
writes, no private-media access, native author authorization, collision rejection,
idempotent account adoption, per-account games and preservation of customer edits.
They are not substitutes for real original SDK builds or rendered acceptance.

Once the Design adapters, source peer review, independent file custody and root
runtime admission are complete, the intended existing runner is, from
`extensions/`:

```sh
pnpm exec vitest run --config vitest.config.ts src/server/packages/public-publication.test.ts
```

The original config's 30-second case timeout remains unchanged. No broad suite,
browser, installer, build or provider action is authorized by this document.
The original relevant TypeScript projects and scoped typed lint/format checks
must qualify the final composition, followed by independent real
Preview -> install -> save -> reopen acceptance for both original themes.
