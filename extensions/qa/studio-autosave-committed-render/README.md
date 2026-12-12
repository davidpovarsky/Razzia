# Committed-render autosave regression

This dedicated client regression mounts the production
`QuizzEditorProvider`, `StudioEditorProvider`, `InstalledThemeCatalogProvider`
and `useCompositeQuizzSave` under real React, React Hook Form, TanStack Query
and TanStack Router providers. It does not replace or edit Scenario 1 in
`packages/e2e/tests/browser-acceptance.spec.ts`.

## Behavior under test

The production change publishes the autosave callback through React 19.3
`useEffectEvent`. It deliberately reads the latest **committed** render
instead of a callback written into a ref by a render that later suspends.
The original 1,400 ms timer, eight dependencies, gates, manual save,
revision/conflict handling and cleanup remain in the production hook.

The one dedicated case has three phases:

1. Commit a valid extras-only authoring note A and arm the real timer. Let the
   independent 350 ms browser-draft timer settle. Transition only the real React
   extras state to B and suspend after the production save hook has rendered.
   At 1,399 ms no composite PUT is allowed; at 1,400 ms its payload must still
   contain A. The committed observation and DOM must remain A; a commit counter
   rejects an intervening commit that could mask the old ref-publication bug.
2. Release B and observe its actual commit. Its subsequent PUT must contain B,
   preserve the original base form and question identities, and use revision 2
   returned by the first save.
3. Commit C, then unmount the actual editor before its timer is due. Advancing
   the clock past the deadline must not create another PUT.

The fixture's attempted-render flag and post-hook Effect observation are
test-only instrumentation. They do not select or invoke the save callback,
change a production ref, or implement a replacement autosave. Only the real
extras setter is transitioned; no imperative form value is changed.

## Network and acceptance boundary

Playwright intercepts only the synthetic fixture's composite GET/PUT and the
real theme catalog provider's existing installer-off 404 branch. All other API
requests fail the case. The PUT is made by the unchanged production
`CompositeApiClient`; the test validates its body, identity and revision.
The synthetic client token is not a server credential.

This is a client concurrency regression. It does not qualify server
authentication, server persistence, a production environment, or visual
rendering. The existing Scenario 1 remains the separate real-backend save and
disk-persistence acceptance. No existing test body or assertion is removed.

## Existing toolchain and dedicated invocation

From the repository root, in a separately admitted private source/dependency
receiver:

```sh
pnpm --dir extensions exec playwright test --config qa/studio-autosave-committed-render/playwright.config.ts
```

The dedicated configuration builds this fixture with the existing web Vite
toolchain, then previews only its build on loopback port 45720. It selects
exactly one Chromium case, one worker and zero retries. It does not change the
ordinary E2E configuration or its case ledger. The host owner must verify the
source/dependency pins, a free loopback port and fresh owned output/cache
directories before any execution. No dependency installation is part of the
command.

Playwright's existing clock controls the test deadline; the production delay
is unchanged. Loading completes before the clock is paused. This test does not
change the clock used by the existing Scenario 1.

## Source contracts and current status

- React 19.3 documents latest-committed-value semantics and the timer-in-Effect
  use of Effect Events:
  https://react.dev/reference/react/useEffectEvent
- Playwright documents installing the clock before navigation, pausing after
  loading and advancing it with `runFor`:
  https://playwright.dev/docs/api/class-clock

Source prepared against C21
`5e83d4442ca0ab7d2437fd72b19eb59c108cab5e`.
The candidate, formatter, type check, browser case and expected failing
preimage control have **not been executed**. A source-level expectation that
the former render-time ref can expose B is not an observed failing test.

## Additional hosted CI companion

The dedicated `Studio autosave committed render` workflow is an additional,
path-filtered pull-request job with a manual dispatch entry. It uses the
repository's pinned checkout, original Node 26/pnpm 11 frozen-lockfile setup,
Chromium installation command and sealed-artifact action. Existing workflows,
the ordinary 153-case admission and Scenario 1 are unchanged.

The companion runs this exact one-case configuration twice in the ephemeral
checkout. The candidate runs first. Only its fully qualified natural pass, with two
successful process/port absence probes and no supervisor termination, admits
the old-hook phase. Any candidate failure stops before old-hook source
replacement or execution. After that candidate gate, the supervisor installs the complete frozen C21 hook from
`frozen-c21-hook.json`, verifies its decoded byte count, SHA-256 and Git blob,
then rebuilds and runs the same unmodified spec once. This does not require a
historical Git object to be present in the shallow checkout. No failure is
relabelled as a passing test.

The candidate must have exactly one expected pass, no skips, retries, flaky
results or global errors, and command exit 0. The old hook must have exactly
one failed result with command exit 1, no global/setup error or timeout, and
the raw error must identify the current spec's unique
`expect(first.note).toBe("A")` assertion with Expected `"A"` and Received
`"B"`. An unrelated build failure, unavailable browser, different assertion,
timeout or malformed report fails the combined qualification. Both results
must qualify, with clean source bookends, before the job reports success.

Each phase retains its own original JSON report, combined command log,
Playwright output/traces, build, Vite cache and temporary/transform cache.
The fixed fixture `dist`, `.cache` and test-output paths must be absent before
execution. Only outputs created by that phase are moved to its evidence
directory after closure; no previous output is deleted or reused. Playwright
may remove its own transient files during normal teardown; the companion
does not claim to retain files the original tool never leaves behind.

Playwright starts detached web-server and browser process groups. The Linux
supervisor acts as a child subreaper so these original children remain
observable after their intermediate parent exits. Cleanup addresses only
the supervisor's actual descendants with matching PID/start identities;
the outer PID is protected. Two absence/loopback-port probes must close each
phase before source replacement or a subsequent phase. Any supervisor-sent
termination or failed closure disqualifies the affected phase. Unexpected source
bytes are never overwritten: the final restore replaces only the exact
frozen preimage with the saved candidate. An externally forced CI termination
can prevent a final receipt; such an incomplete run cannot qualify.

The original case deadline remains 30 seconds, web-server deadline 120
seconds, one worker and zero retries. Each complete CLI phase has a finite
200-second outer bound; the supervisor has a 480-second bound plus finite
cleanup/restore, within the job's 20-minute limit. Initial free storage must
be at least 1 GiB and remaining free storage at least 256 MiB. Complete
original evidence is limited to 64 MiB before sealing; an over-budget run is
failed with its originals retained and no partial upload. Those storage
checks are observations during the run, not a filesystem quota.

Only the allowlisted ordinary tool environment reaches the child. No
provider, production-account, mail, signing or paid-service credentials are
passed. The existing fixture still handles its finite synthetic catalog and
composite routes; this job does not exercise server authentication or
production persistence. Build/dependency installation traffic belongs to
the established hosted setup, not the synthetic application.

`PLAYWRIGHT_JSON_OUTPUT_FILE` and `--reporter=json` retain the original report
without parsing console prose:
https://playwright.dev/docs/test-reporters#json-reporter

The companion is a source proposal until separately reviewed and published.
Neither its candidate nor its exact old-hook browser control has been run
as part of this preparation.
