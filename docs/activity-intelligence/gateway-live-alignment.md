# Phone gateway alignment and telemetry rollout

## Release decision

Enable Yemot observation with a new **loopback forwarding proxy**. Keep the
existing stateful Yemot gateway and SIP adapter running unchanged. All callbacks,
including those for calls that began before release, continue to the same Yemot
process. A graceful Caddy route change introduces observation without moving or
recreating any phone session.

Root owns startup and release. G's reviewed release adapter owns the **single
final Caddy transaction**, including app logging and the phone upstream change.
This document records preparation; it is not evidence of production activation.

## Exact runtime evidence

Read-only inspection through the pinned `tadazz-prod` SSH alias on 4 December
2026 established the following. Times below are UTC.

| Runtime                         | Observed identity / provenance                                                                                                                                                                                                                                                              |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Yemot, 03:28:44                 | Container `81f760430248b808ea4546d29c0a715871c307155b6fc1ed86589c8d05e1642b`, image `sha256:db1888623e93a18cb9e4005a0142e01b3e6c503b029bbd7856144a5f41e7aa5e`, revision `a6e2dcf1594a35d5c6593d6c4fc59299edacd7cd`. Host networking, loopback port 38991, `TADA_YEMOT_GLOBAL_JOIN=1`.       |
| Yemot source                    | `/opt/tadazz-phone-gateway/releases/a6e2dcf1594a35d5c6593d6c4fc59299edacd7cd/tada-pilot-gateway.cjs`, SHA-256 `5609fac4ce10fb6ad4341f2fcc2e2368d30191fa989e50f27e455bdb8931f715`. Byte-for-byte identical to GitHub `davidpovarsky/Razzia` at that revision. Existing mounts are read-only. |
| Shared audio source             | `tada-audio-logic.cjs`, SHA-256 `c0b0f7af02dea9cf92359a99d913d754e6587eca68c7fc33513d2a5478cbfdb9`.                                                                                                                                                                                         |
| SIP, 03:28:44                   | Container `da4bac71c7b3ba11a7857202b5197f6dc00b6e5e5f253c231693848479c18869`, image `sha256:376d5d9830b90bf1b3e214d635d4e8974551e7b6c8738fc90df02fba91d92a9b`, read-only `/opt/tadazz-aa-sip/adapter` mount, loopback port 3187.                                                            |
| SIP source                      | `aa-sip-pilot.cjs` SHA-256 `915bb8428c179bae2aa3be70fa7a0454d16b84c6a1777053ab014bd33b24d646`; `aa-sip-adapter.cjs` SHA-256 `b73f0a86b8c74f7981ed049467e2bc17e4a0fe465fa0a2314c64ca479e5030fd`. These exact live-file digests establish the overlay baseline.                               |
| Caddy, 03:38:32                 | `handle_path /phone/*` forwards to `127.0.0.1:38991`. Observed Caddyfile SHA-256 `a51d26a52c8d0cdfd659556562763946ed00f40bb7ab4c3e1b368044c0a9cef6`.                                                                                                                                        |
| Listener availability, 03:39:22 | 38991 and 3187 accepting loopback connections; 38992 not listening. Recheck immediately before startup.                                                                                                                                                                                     |

The SIP image label `1e7a81231b5d8da2c44730287661aac921aca425` points to a
family-artwork commit whose tree has no SIP adapter files. It does **not** prove
the SIP mount's source revision. Do not replace those files from that label.

The local Yemot source includes the verified a6e global-room-code behavior and
its original test, while retaining the newer separate backend-secret support.
The current release does not replace the running gateway with that source.

## Proxy artifact and startup

The machine-readable specification is `deploy/activity/phone-proxy-manifest.json`.

- Artifact ID: `7b46fccbbfb793e8f6b8ecf31b6f40879354d1ad76ff87fdd6476c3cf3805037`.
- New container: `tadazz-phone-activity-proxy`.
- Reuse the already present image
  `sha256:db1888623e93a18cb9e4005a0142e01b3e6c503b029bbd7856144a5f41e7aa5e`.
- Entrypoint `node`; command `/app/phone-gateway/tada-activity-proxy.cjs`.
- Host network; the code binds **only** `127.0.0.1:38992` and forwards to
  `http://127.0.0.1:38991`. No Docker published-port mapping is required.
- Read-only container, user `1000:1000`, drop all capabilities,
  `no-new-privileges`, 256 MiB memory, 64 PIDs, restart `unless-stopped`.
- New immutable release directory:
  `/opt/tadazz-activity-phone-proxy/releases/7b46fccbbfb793e8f6b8ecf31b6f40879354d1ad76ff87fdd6476c3cf3805037`.
- Bind exactly two files read-only from that directory to
  `/app/phone-gateway/tada-activity-proxy.cjs` and
  `/app/phone-gateway/tada-activity.cjs`. Verify the manifest SHA-256 values
  before startup. Ensure user 1000 can read the files and traverse directories.

Create `/etc/tadazz-activity-phone-proxy/proxy.env` with mode 0600, inside the
production host. Read the existing gateway's Docker environment **in memory**;
copy only `TADA_PILOT_SECRET`, `TADA_RAZZIA_API_URL`, and, if present,
`TADA_PILOT_INTERNAL_SECRET`. Never print values or insert them into a command
line, source file, receipt or log. The internal secret takes precedence; the
existing public-route secret is the compatibility fallback. Preserve the app's
matching protected backend credential.

Add these non-secret settings to the private environment file:

```dotenv
TADAZZ_ACTIVITY_ENABLED=true
TADAZZ_ACTIVITY_PROXY_PORT=38992
TADAZZ_ACTIVITY_PROXY_UPSTREAM=http://127.0.0.1:38991
TADAZZ_ACTIVITY_PROXY_REVISION=7b46fccbbfb793e8f6b8ecf31b6f40879354d1ad76ff87fdd6476c3cf3805037
```

The observed backend URL is `http://127.0.0.1:3000/api/games/pilot-phone`.
The proxy posts bounded observations to its `/activity` subroute. Optional
`TADAZZ_ACTIVITY_PHONE_LINES` can reuse the app's private alias mapping.
Otherwise the actual returned shared-line welcome identifies the Hebrew/English
alias. Unobserved language or line facts remain unknown.

Start only the new owned container, passing the private environment file with
Docker `--env-file`. Do not stop, rename, replace or edit the old gateway,
SIP services or their mounts. Record the new container and immutable image IDs.

### Reproducible startup helper

Root can stage the exact artifact with `scripts/activity/stage-phone-proxy.py`.
Keep it beside the frozen `deploy-activity.py`, whose private-file and owned-socket
helpers it reuses. The existing reviewed `deploy_base.py` supplies Docker API
inspection; no application activation function is invoked.

```sh
sudo python3 -B /path/to/stage-phone-proxy.py \
  --manifest /private/release/phone-proxy-manifest.json \
  --source-dir /private/release/phone-proxy \
  --receipt-dir /private/release \
  --ops-helper /path/to/reviewed/deploy_base.py \
  --activity-environment /private/release/activity-environment.json
```

The source directory must contain the exact two files in the frozen manifest.
The receipt directory must already exist with mode `0700`. The optional
`--activity-environment` argument reads the already reviewed private app policy
and copies only its phone alias mapping; omit it to retain the proxy's observed
shared-line inference. The helper copies existing gateway credentials privately
and generates no replacement provider secret.

The helper acquires `/var/lock/tadazz-release.lock`, verifies the live gateway's
immutable ID/image/revision and both host and container-visible source hashes,
then refuses an occupied candidate name or port. It creates root-owned immutable
release directories (`0755`), the exact two source files (`0644`), and a private
environment directory/file (`0700`/`0600`). An existing differing file is never
overwritten. It checks both JavaScript files in one disposable network-none
container using the pinned image, then creates only the new persistent proxy
with the manifest's runtime isolation and bounded Docker logs.

Readiness waits at most 35 seconds, checks the exact process owns the loopback
listener, uses the existing internal credential privately, and requires all
manifest status fields. The old gateway is reverified afterward. Standard output
contains only the new container ID, image and allowlisted numeric/status fields;
private plan/result receipts retain ownership evidence. No Caddy change occurs.

On failure, the helper may stop/remove only its own newly created container,
identified by immutable image and transaction/artifact labels. If Caddy already
routes to that proxy, it retains the process for operator reconciliation instead
of disconnecting callbacks. The old gateway and SIP adapter are never stopped.
A prior result receipt or occupied name requires inspection before a retry; do
not rerun after a transport timeout without checking the private receipt and
current identity. Verified immutable files/private environment are retained for
review, not deleted during failed-container cleanup.

The helper was prepared and tested with synthetic fixtures; it has not been run
against production by G. Its focused suite covers exact manifest/readiness,
gateway source identity, restricted environment copying, occupied IPv4/IPv6 ports,
isolation/mount admission, ownership, bounded readiness and safe status output.

## Readiness and coordinated cutover

1. Reconfirm the old gateway identity and source digests, the free candidate
   listener, and all release-gate prerequisites. Run Node syntax checks for the
   two mounted files using the pinned image before exposure.
2. After proxy startup, verify its host PID owns the loopback-only 38992 socket.
   Check the authenticated `GET /activity/status` using
   `x-tada-pilot-secret` from the private internal credential. Allow the initial
   health probe to complete; do not infer readiness from a running container.
3. Require `service="tadazz-phone-activity-proxy"`, `schemaVersion=1`, the exact
   artifact ID in `revision`, `upstreamPort=38991`, `upstreamAvailable=true`,
   and `telemetryEnabled=true`. The upstream check sends only `GET /health` and
   verifies the unchanged `TADA_PHONE_AUDIO_V1` response; it creates no call.
4. Require the explicit honesty fields `historicalCallStateComplete=false`,
   `activeCalls=null`, `gatewayRestartSafe=false`. `inFlightRequests` counts
   requests in this proxy only. `trackedCallObservations` is a bounded cache,
   **not** the number of active calls.
5. In G's one reviewed Caddy candidate, change exactly the phone upstream
   `127.0.0.1:38991` to `127.0.0.1:38992` inside `handle_path /phone/*`.
   Preserve the public provider path, secret, query string and other routes.
   Validate, then reload Caddy gracefully in the same final transaction as
   the app's release logging changes.
6. Verify public phone health, authenticated proxy status, unchanged old gateway
   container ID, and a new `health.sample` in the app's actual activity store.
   Heartbeat probes run every 30 seconds; ingress and audio metrics become
   available on real subsequent callbacks. Do not place an unsolicited customer
   call or manufacture a customer payment for verification.

No proxy request is routed to a replacement gateway. No call-ID pinning,
unproven provider cookie or guessed idle interval is part of this release.

## Rollback

Restore only the phone upstream to `127.0.0.1:38991` in the owned Caddy
configuration, validate and reload gracefully. Keep the proxy alive while
existing HTTP requests finish, then stop only the recorded owned proxy
container. The old gateway still holds exactly the sessions used before,
during and after observation; no session-state rollback is needed.

App rollback and the proxy can be separated: failed activity POSTs are swallowed
and bounded, so an old app without the activity route does not block phone
responses. Prefer restoring the phone upstream before removing the proxy.
Do not restart the old gateway during rollback.

## SIP overlay: separately gated, outside the core cutover

`extensions/src/telephony/aa-sip-runtime/` contains a source snapshot copied from
the exact verified live files above, plus a small optional overlay. Native app
callbacks already capture actual SIP room verification, join, reconnect and
disconnect. The overlay adds authenticated inbound observation, actual greeting
and join-music instructions marked **requested**, and read-only numeric adapter
state. It never claims provider playback confirmation.

The original admission, room-code, answer, rebind, replay and cleanup functions
remain unchanged. `tada-audio-logic.cjs` is byte-for-byte unchanged. Added
`snapshot()` / `activityContext()` expose numeric state and a verified room ID
internally; `/activity/status` authenticates with the existing pilot credential.
The caller-facing `/health` and call-frame protocol remain unchanged.

Do not deploy this optional overlay in the current core Caddy cutover. A later
separate release must verify the live source digests, preserve the existing
provider token and pilot-secret mounts, and require both empty native app state
and a fresh authoritative Asterisk count. At 03:31:44, this read-only command
returned **0 active channels and 0 active calls**, exit code 0:

```sh
sudo /usr/sbin/asterisk -C /etc/tadazz-aa-sip/asterisk/asterisk.conf -rx 'core show channels count'
```

That observation applies to SIP at that instant. It says nothing about Yemot
calls. The old Yemot health endpoint has no active-call counter, and no safe
zero-call conclusion can be drawn from its logs or uptime.

## Qualification evidence

- 47 gateway tests passed: original audio, callback faults, persistent players,
  a6e global-room routing, seven proxy cases, and three SIP overlay cases.
- Five activity-ingest/privacy tests passed, including unknown metadata
  inheritance, explicit pre-room context, strict provider/line enums, rejected
  fake playback confirmations, and measured gateway health.
- Socket TypeScript `tsc --noEmit` passed after the route change.
- Proxy tests cover exact application-body and URL forwarding, duplicate
  callbacks, hangup, reconnect after upstream failure, response status/headers,
  oversized-body observation bounds without truncating the forwarded request,
  health timeout isolation, throwing reporters, opt-out, secret separation,
  loopback configuration and authenticated numeric status.
- Existing bounded reporter tests prove the eight-in-flight maximum, disabled
  behavior and containment of synchronous/asynchronous network failures.

Production operations during D alignment were read-only. Source and prepared
artifacts are not a claim that the release is already live.
