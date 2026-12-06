# Activity Intelligence: release reconnaissance

Task: Asana `1221154715625729`, domain G. Read-only observations on 2026-12-04 UTC. Parent conversation: `conv-8202013c303143fdb365b1d47184b411`. Root owns release integration and production cutover.

## Verified production route

SentinelX account `Primary`, host `host_7ec8382e82747448` (`david_and_goldy`), PowerShell script execution as `NT AUTHORITY\SYSTEM`.

```powershell
ssh -o ConnectTimeout=8 -o ServerAliveInterval=4 -o ServerAliveCountMax=1 tadazz-prod hostname
```

Returned `tadazz-quiz-server`, exit 0. Effective alias is `ubuntu@132.145.25.168`; BatchMode and IdentitiesOnly are enabled and strict pinned host-key verification remains enabled. No keys, SSH configuration, ACLs, services, or production files were changed. The earlier root direct-exec timeout did not recur through the PowerShell script route.

For read-only Python inspection, a PowerShell single-quoted here-string was piped to the same SSH alias running `sudo -n python3 -`. Set `sys.dont_write_bytecode = True` before importing release helpers. Never print environment values or raw customer/log contents.

## Live identity and provenance

| Field                       | Observation                                                                   |
| --------------------------- | ----------------------------------------------------------------------------- |
| Production container        | `3434d5eccfeb81c3c3998feda3da07664e6cc41f82179559b7340b5c30e16ff7` (`tadazz`) |
| Image                       | `sha256:9ad415770e95df4252752e04389f6bad1e767e12e356732bbaea44748e723697`     |
| Revision label              | `b67d7835a6760f6003e91c7d23188cdf9152c8c9`                                    |
| Release directory           | `/home/ubuntu/tadazz-result-jump-wave6-20261204`                              |
| Deployment completed        | `2026-12-04T02:23:41.486Z`                                                    |
| Current-container startup   | `2026-12-04T02:23:36.443145093Z`                                              |
| Previous revision           | `6aea3009f019180069131b42bc3530f964d6dec8`                                    |
| Previous release directory  | `/home/ubuntu/tadazz-wave6-6aea3009-singlelayer-20261204-44c78323`            |
| Retained rollback container | `tadazz-pre-result-jump-wave6-20261204`                                       |
| Production bind mount       | `/var/lib/tadazz-release-5312660/config` → `/app/config`, read/write          |
| Published application port  | `127.0.0.1:3000`                                                              |
| Production disk             | 48 GB total, 32 GB used, 16 GB available during inspection                    |

`release.json`, `qualification.json`, and `deployment-result.json` in the current release directory agree with the observed live image and container. Qualification reports 130 checked routes. This is prior-release evidence only: it does not qualify Activity Intelligence.

The old `/home/ubuntu/tadazz-badge-release-20261203/deploy-integrated.py status` successfully reads live identity, but its own qualification and deployment results are for `0136fadbadd1f9788335f1d2a1f0450516143418`. Do not redeploy or treat that historical candidate as current.

Current deployment receipt reports auth, pricing, phone gateway, private data, billing history, environment, and mounts unchanged. Public/local application health returned HTTP 200 with `{"status":"ok"}`. Phone services remained running; none were restarted.

## Fresh room observation and race limitation

At `2026-12-04T02:38:10.363252Z`, the existing `deploy_base._registry_count_evidence` returned:

```json
{
  "count": 0,
  "source": "retained-startup-empty-registry-no-subsequent-game-events",
  "lastCountAt": "2026-12-04T02:23:36.443145093Z",
  "logBytes": 978,
  "logSha256": "9244f46b70e22e7a15ba5959278c3d085f4c2df181c2943be834a67ce859be2f",
  "checkStopRaceEliminated": false
}
```

The helper validates the current immutable container identity, the nonrotating `json-file` log driver, retained startup markers, and all registry count events from the current container lifetime. It rejects unknown count syntax or missing startup evidence. The observation supports zero rooms at that time; it is not a release lock or a guarantee about later activity.

The current deployment helper refreshes room evidence immediately before stopping the container, but explicitly does **not** eliminate the interval in which a new room could start after the check. Before cutover, implement or establish an application-level admission/drain guard that rejects new room creation while preserving existing games, then require an authoritative zero-room observation under that guard. Cover existing connected sockets as well as new HTTP requests; blocking only new browser connections cannot close this race. If such a guard cannot be safely established on the old runtime, preserve this as an unresolved release gate instead of claiming atomic safety.

## Existing release tooling and gates

Current directory contains `deploy-integrated.py`, `deploy_base.py`, `release.json`, `integrated-release.tgz`, `qualification.json`, and `deployment-result.json`. The integrated helper implements exact artifact/manifest checks, isolated qualification with no production data mount, immutable production identity comparison, backup, retained rollback, and post-start health/artifact checks.

The global deployment lock is `/var/lock/tadazz-release.lock`, acquired with nonblocking exclusive `flock`. It existed and was absent from `lslocks` during this reconnaissance. Its availability must be checked again during the actual transaction; a past observation is not ownership.

Activity Intelligence release prerequisites:

1. Reconcile source against live revision and the concurrent wave-six/release work; preserve all accepted changes and inspect for subsequent drift.
2. Freeze exact candidate SHA, artifacts, hashes, event contract, additive schema, feature flags, and rollback plan.
3. Run candidate-focused unit/integration/security/E2E checks once per assigned owner. Verify redaction, RBAC and tenant isolation, idempotency/retry/restart, consent/test classification, retention, payment and telephony semantics, and live/admin UI behavior on marked synthetic data.
4. Qualify the exact candidate in an isolated environment without production customer data or real charge/call side effects; test migration and rollback against representative fixtures.
5. Coordinate one release owner; acquire the global release lock; compare live immutable identity to the approved base; establish the room-admission/drain safety gate described above.
6. Take and validate a private backup using the existing mechanism; keep credentials and raw data on the server; preserve the phone gateway and unrelated services.
7. Perform additive migration/flagged rollout through adapted current tooling, with transaction-owned rollback. Do not reuse historical release result files or overwrite another release directory.
8. Verify public health, exact live revision/artifact identity, admin authorization and a marked synthetic journey end to end. Record production event evidence separately from estimates and test data; report any unverified acceptance as incomplete.

No deployment, migration, production mutation, or customer journey was performed by this reconnaissance.

## Superseding release-safety observations

Concurrent work changed production after the initial table above. At the later
03:29 UTC inspection, the live app was container
`eefb52065d65dc10f0ac16c12a8704548843c5e8970f62379d4c558aab560e0d`, revision
`a3a3f5b7e007efb026714bf19a56031914c98d46`, image
`sha256:4197dc56d1f8dab2ff19616a007f1bc64c0a6dde7e68b9a9a2cb8f8754fba31d`.
Never reuse the earlier b67d base identity. The manifest must pin a fresh inspected
container/image immediately before stage and activation.

The app used a private Docker bridge namespace with only `eth0` and `lo`, IPv4
listeners `0.0.0.0:3000` and `127.0.0.1:3001`, and host publication exclusively
`127.0.0.1:3000`. One established connection was observed; this is not evidence of
current drain readiness. Installed namespace/firewall tools were available.

The room race remediation is implemented in `scripts/activity/release-gate.py` and
the exact release adapter is `scripts/activity/deploy-activity.py`. See
`release-runbook.md` for precise authorization, stage, cutover and ownership-aware
rollback rules. Its real isolated namespace qualification preserved an existing
synthetic connection while rejecting all tested new application connections and
then restoring admission. No production namespace rule was applied during G QA.

Caddy is version 2.6.2. Its admin endpoint supplies no ETag in the observed build;
the implementation does **not** claim compare-and-swap support. One coordinated
configuration owner, the global lock and before/after configuration digests are
required. Runtime JSON matched `/etc/caddy/Caddyfile`; service start/reload use
that file. Exactly three app proxy handlers target `127.0.0.1:3000`, and one
existing phone proxy targets `127.0.0.1:38991`. All unrelated virtual hosts and
upstreams must survive the final logging/proxy delta unchanged.

## Final concurrent production reconciliation

At 04:36 UTC the exact-base gate detected production revision
`9d92aa5891af7fe9bcfc14009ee5b831d025aa22`, container
`95125c4a29a7926ed7ed9fc9b256ee2b751d496dc520f005bb5cb659f2b98cee`, image
`sha256:fb79fe1840fa71fd842505392216868dd6dd810d4e4e35b8bbf12bc0c492084e`.
The v4 staging attempt stopped before mutation. The task branch now merges all
five intervening host-control, opening, Family-artwork and layout commits.
The exact index union preserved 139 Activity paths and 109 incoming non-generated
paths across 14,255 tracked paths. The sole overlap was the generated preview
manifest, rebuilt from the merged source. Environment, HostConfig, mounts and
Caddy bytes were observed unchanged. A shared Heartbeat advisory identifies
this integration and release owner; an advisory is not proof of acknowledgement.

Merged-source TypeScript, integration, telephony, TDS, site, widget, native host
and the complete native browser game journey were rerun. The production fixture
test was corrected to normalize its own inherited setgid directory while still
proving the production constructor rejects it. All 67 root safety tests pass.
Seven native business-journey groups completed with zero page errors. The
original screenshot failure remains explicit. A separate fresh single-page
browser then verified the exact retained customer/room evidence and captured
the timeline. This combines real gameplay evidence with independent UI
readback; it does not relabel the failed original capture as a passing run.
The original failed serverless-browser capture receipt remains in private build
output; it is not reported as a pass. Final production acceptance is recorded
separately after activation and scoped QA session cleanup.
