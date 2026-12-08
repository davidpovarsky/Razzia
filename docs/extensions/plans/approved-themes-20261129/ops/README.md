# Approved themes lane operations

These are the lane-owned operations for `/mnt/development/projects/tadazz-approved-themes-20261129`.
Run local operations as `ubuntu`. Runtime helpers in `.approved-qa/` point to these durable copies.
No helper silently installs dependencies, publishes source, or deploys as part of a build.

## Ownership and source freeze

The renderer, core catalogue, artwork, adopted gallery/editor source, QA fixture and these operations
must be settled before the sole builder takes the source snapshot. The snapshot includes tracked
and nonignored source and documentation; only the generated application-preview manifest may change
during a build. Candidate output, isolated configuration, node_modules and `.approved-qa` receipts
are excluded. A post-build source edit requires a new candidate and matching browser receipts.
Do not replace evidence from a failed run or edit a report to mark it successful.

## Dependencies

`setup-dependencies.py` verifies the source lane's dependency manifests and lockfile, creates
only this worktree's per-package link directories, and binds all five `@razzia/*` packages locally.
Third-party dependencies resolve to the established locked cache; it never changes that cache.
Check without changing links:

```bash
sudo -n -u ubuntu python3 /mnt/development/projects/tadazz-approved-themes-20261129/.approved-qa/setup-dependencies.py --check-only
```

The initial receipt records 155 links, including 35 workspace aliases across seven package roots.
Mutable Vite caches and application/widget outputs stay in this worktree.

## Build and isolated activation

Wait for the integration owner's explicit source freeze. There is one builder.

```bash
sudo -n -u ubuntu python3 /mnt/development/projects/tadazz-approved-themes-20261129/.approved-qa/build-candidate.py --run candidate-v1
sudo -n -u ubuntu python3 /mnt/development/projects/tadazz-approved-themes-20261129/.approved-qa/activate-candidate.py --run candidate-v1
```

The build sequentially creates the application preview, website, full-show widget, and native host.
It writes `.approved-qa/candidate-v1/build-receipt.json`, source snapshots, command logs,
`artifacts.json`, `web/index.html`, and `native/`. The widget lives under
`extensions/src/mcp-app/widget/dist/` and is independently hash-pinned.

The selected frontend/socket ports are **4330/4331**, on loopback. Activation rechecks both ports;
it refuses an existing runtime unless `--replace-owned` was explicitly supplied and the saved
owner, process environment, and current working directory all match this lane.

The supported fixture configuration is this worktree's `packages/e2e/.config`; other worktrees'
fixtures are untouched. Outbound fixture traffic is blocked except the in-process test-mail sink.
The activation helper prepares a unique synthetic account for this candidate and installs the
six approved games plus classroom and family-mixup through the local real API.
Credentials are kept in `.approved-qa/synthetic-account-<run>.json` and the current
`.approved-qa/synthetic-account.json`, both mode 0600. They are never release inputs or printed.

Use `prepare-fixtures.py` separately only with the matching successful owned runtime.
Do not run the legacy full-show Playwright config against this configuration while the fixture
is active: that config deletes and reseeds CONFIG_PATH.

Environment is centralized in `qa_settings.environment(run)`: Node heap 2048 MB, Rayon 2,
site/accounts/package/preview features enabled, isolated dummy mail/auth values, and candidate
web/preview/native output paths. No production credentials are loaded locally.

## Browser acceptance contract

The integration owner runs actual browser QA. Both theme and gallery reports must contain:

```json
{
  "run": "candidate-v1",
  "success": true,
  "buildReceiptSha256": "<sha256 of that run's build-receipt.json>",
  "candidateIndexSha256": "<candidateIndexSha256 from build receipt>",
  "browsers": ["chromium", "webkit"],
  "checks": [{ "name": "actual completed check", "passed": true }],
  "errors": [],
  "screenshots": ["relative-to-report-directory.png"]
}
```

Each screenshot may instead be an object with `path`, and optional exact `sha256` and `bytes`.
It must be an existing nonempty image under this lane's `.approved-qa`; the package recomputes
its hash and copies the physical screenshot into release evidence. Reports are distinct and
must refer to the same build; a failed check or error blocks packaging.

The six-theme report additionally records `coverage.themes`, exactly one entry per approved ID:

```json
{
  "id": "royal-quiz",
  "version": "1.1.0",
  "questionCount": 18,
  "visitedQuestionIndices": [
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17
  ],
  "renderedSlots": [
    "firstPaint",
    "opening",
    "lobby",
    "question",
    "answerCards",
    "voting",
    "timer",
    "voteLock",
    "resultsReveal",
    "leaderboard",
    "rankUpdate",
    "zzTransition",
    "interlude",
    "closing",
    "personalResult"
  ],
  "flowComplete": true,
  "passed": true
}
```

The other IDs are neon-arcade, mystery-noir, sports-arena, magic-storybook, and retro-tv.
State/slot observations and question traversal must come from actual browser execution.
The two reports preserve their original checks; this tooling never synthesizes passing results.

## Compact package

Commit every build input after the generated preview manifest settles. The source snapshot and
physical artifacts must still match. Use a full final commit SHA:

```bash
sudo -n -u ubuntu python3 /mnt/development/projects/tadazz-approved-themes-20261129/.approved-qa/package-release.py \
  --run candidate-v1 --revision <final-40-character-SHA> \
  --browser-report <six-theme-report.json> --gallery-report <gallery-report.json> \
  --evidence <targeted-test-receipt.json> --mode compact \
  --base-image sha256:d33596c776abcf6c4842684982920679f16c70c51eac895b2d215fde0622af9c \
  --expected-container 64e31508dea5e5e2d7e0f5a127be4a023d4e9deee5e80eff8e421635bbc769f0
```

This base pin is valid only while production remains at revision
711c64cb050bd65b099197c09358bef35bc0c869. Reinspect before release and do not substitute a newer
image without capturing and verifying its complete baseline.

Every preexisting public media file remains byte-identical. The prior immutability guard is
unchanged. The only permitted additions under the media roots are the **12 versioned 1.1.0 WebP
files in approved-media.json**, whose hashes also match the artwork provenance. Both local packaging
and remote qualification repeat this boundary.

The archive carries only changed application files, required entrypoints, and exact evidence.
The release manifest still describes every expected application file, including reused files.
The package is below the connector's 512 MiB limit and uses deterministic member metadata.

## Explicit publication and release operations

These are separate integration-owner actions, not part of building or browser validation:

```bash
sudo -n -u ubuntu python3 /mnt/development/projects/tadazz-approved-themes-20261129/.approved-qa/github-relay-push.py --revision <final-SHA> --package <package-dir>
sudo -n -u ubuntu python3 /mnt/development/projects/tadazz-approved-themes-20261129/.approved-qa/release-transport.py install-operator --package <package-dir> --timeout 900
sudo -n -u ubuntu python3 /mnt/development/projects/tadazz-approved-themes-20261129/.approved-qa/release-transport.py stage --package <package-dir> --timeout 900
sudo -n -u ubuntu python3 /mnt/development/projects/tadazz-approved-themes-20261129/.approved-qa/release-transport.py qualify --package <package-dir> --timeout 900
sudo -n -u ubuntu python3 /mnt/development/projects/tadazz-approved-themes-20261129/.approved-qa/release-transport.py activate --package <package-dir> --timeout 900
```

The Git relay uses a fresh Windows bare repository and nonforced push of only
`codex/tadazz-approved-themes-20261129` to `https://github.com/davidpovarsky/Razzia.git`.
It fetches and verifies the published 711c64c UI-audit base before importing the bundle.
Compare relevant remote branch tips again before publication; do not move back to the older main.

The authenticated production route remains Oracle -> existing david-win alias -> pinned Windows
OpenSSH connection -> tadazz-quiz-server. Host-key verification remains strict. The operator is
content-addressed under `/home/ubuntu/tadazz-approved-themes-ops-20261129/`.
The release directory is `/home/ubuntu/tadazz-unified-site-20261129-<sha7>`.

Qualification verifies every file in the actual immutable base and candidate images, network-isolated
synthetic startup, source/build/browser evidence, all new artwork, preserved old media, disk headroom,
account boundaries, disabled billing, runtime/widget/native pins, and unchanged live identity.
The existing committed deploy operator preserves zero-active-room, config/env/mount/gateway, backup,
health and automatic rollback gates. It does not claim an atomic lock between room check and stop.

Each transport writes an action receipt and refuses duplicate retries. On timeout, the remote
outcome is unknown: inspect remote receipts and current identities before any retry.
Production backups remain private. The previous container is retained as
`tadazz-pre-unified-site-<new-sha7>`; do not delete it or restore old data over later customer writes.

## Preparation verification

Offline preparation validation compiles Python source, exercises only argument help and dependency
checks, verifies the approved image hashes and unused local ports, and records
`.approved-qa/tooling-validation.json`. It does not qualify a browser or production release.

## Synthetic renderer fixture

After build and successful activation, start the separately identified exact-source fixture:

```bash
sudo -n -u ubuntu python3 /mnt/development/projects/tadazz-approved-themes-20261129/.approved-qa/start-fixture-qa.py --run candidate-v1
```

It uses loopback4332 with strict port ownership, local workspace aliases, the same isolated API
on4331, and no generated-router plugin. The actual built candidate remains on4330.
Set APPROVED_FIXTURE_URL to
http://127.0.0.1:4332/@fs//mnt/development/projects/tadazz-approved-themes-20261129/extensions/qa/approved-themes/renderer-fixture.html.
The distinct source-fixture receipt explicitly records syntheticSourceFixture:true, source
snapshot/build pins, the URL, PID, owner and config hash; it verifies source agreement before
and after startup. This evidence is not mislabeled as production-image rendering.

Reuse PLAYWRIGHT_BROWSERS_PATH=/mnt/development/tooling/tadazz/ms-playwright for both browser engines.
The existing cache requires no install. The lane's .approved-assets transfer directory is excluded
from snapshots and serving; only the durable provenance and final12versioned artwork files are
source/release inputs.
