# Tadazz Studio v2 recovery checkpoint — not a deployed release

This commit preserves offline corrections on the separate branch
`codex/tadazz-studio-next-recovery-20261130`, with the exact parent
`d5a9a3d3348c9b1edb9101bc4ed874c7b95254e3`.

The served review branch `codex/tadazz-studio-next-20261130` remains at d5.
This recovery branch is source preservation only. It does not deploy or approve
production, replace the served artifact, publish a release, or merge a PR.

## Validation status at preservation

- The d5 review build's first integrated browser run reported **62 passed and
  51 failed** checks. These corrections address identified failures; the first
  run is not a passing acceptance result.
- The v2 checkpoint has **not been fully typechecked, built, or verified in the
  browser**. Oracle became unavailable before that integrated validation.
- The clock correction's **8 focused tests passed on Oracle before the outage**,
  together with formatting and a scoped Git whitespace check. The preserved new
  test file contains the same submitted test logic before whitespace formatting.
- The explicit Play/Replay mode correction was applied to exact source bases
  and its patch applicability was checked offline. It has not been verified in
  the application.
- The remaining prepared corrections and Caddy template are retained for
  review and later integrated validation. Their presence is not a deployment
  receipt.

## Preserved changes

The adjacent `v2-source-manifest.json` lists the 22 supplied source files and
their SHA256 hashes. They include the Studio layout and inspector corrections,
preview clock projection, authored opening/closing text and native scene
semantics, explicit Play/Replay mode switching, and the isolated-review Caddy
template. No dependency installation or lockfile change was made for this
preservation.

Before resuming implementation or deployment, compare this checkpoint with any
recovered Oracle worktree, preserve concurrent work, run the integrated checks,
build a fresh isolated review artifact, and repeat browser acceptance. User
approval is still required before deploying to the Tadazz production address.
