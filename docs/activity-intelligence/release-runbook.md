# Activity Intelligence release adapter and acceptance

Parent task: `1221154715625729`. Root is the sole production cutover owner. This
document describes the reviewed adapter; it is **not** a production deployment
receipt. Never substitute a local fixture result for live acceptance.

## Artifacts and ownership

Run `scripts/activity/deploy-activity.py` on the inspected production host as root.
It imports the existing reviewed `deploy-integrated.py` and adjacent
`deploy_base.py`. Keep the adapter and `release-gate.py` adjacent. Give each
candidate a fresh private release directory, mode `0700`, containing:

| Input                       | Required identity                                                                                                                    |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `release.json`              | Existing `tadazz-integrated-release-v1` format; full source revision, current immutable base container/image and exact artifact list |
| `integrated-release.tgz`    | Exact size/hash from release manifest; no links, traversal or unlisted files                                                         |
| `activity-environment.json` | Private regular file, `0600`; reviewed Activity-only environment delta below                                                         |
| `activity-release.json`     | `{"format":"tadazz-activity-release-v1"}` plus the optional pinned `phoneProxy` object                                               |
| `activity-geoip.sqlite`     | 24,788,992 bytes; SHA-256 `bc3e1d4aba594b783ebb6f3cf554e63eacad55d9324c0d4e544b4c6d499356df`                                         |
| `Caddyfile.logging`         | Private exact copy of `deploy/activity/Caddyfile.logging`                                                                            |
| `phone-proxy-manifest.json` | Required when `phoneProxy` is present; private exact copy of D's reviewed artifact manifest                                          |

The optional phone plan is `"phoneProxy":{"container":"<full immutable ID>",
"image":"<sha256 image ID>"}`. Root starts the separate proxy beforehand using
D's recipe. This adapter never stops, replaces or assumes the call state of the
existing stateful gateway. It verifies the new proxy's exact image, two immutable
read-only source mounts, unprivileged runtime, host networking, owned loopback
listener and authenticated readiness. Caddy's sole phone upstream change is
`127.0.0.1:38991` to `127.0.0.1:38992`. Root owns optional proxy cleanup on rollback.

Artifact qualification binds all helper, policy, phone manifest, logging snippet,
GeoIP and application artifact hashes. Modifying one after stage invalidates
activation. The adapter permits exact-manifest `.mp3` and `.wav` assets under
`web/tadazz-show/`; it does not relax archive or path identity checks.

## Environment policy

Required values in `activity-environment.json`:

```json
{
  "TADAZZ_ACTIVITY_ENABLED": "true",
  "TADAZZ_ACTIVITY_BROWSER_ENABLED": "true",
  "TADAZZ_ACTIVITY_ENVIRONMENT": "production",
  "TADAZZ_ACTIVITY_RELEASE_REVISION": "<exact 40-character lowercase revision from release.json>",
  "TADAZZ_ACTIVITY_ADMINS": "98d7b2c2-816a-4891-81d1-70594313475d",
  "TADAZZ_ACTIVITY_GLOBAL_ADMINS": "98d7b2c2-816a-4891-81d1-70594313475d",
  "TADAZZ_ACTIVITY_STAFF_ACCOUNTS": "98d7b2c2-816a-4891-81d1-70594313475d",
  "TADAZZ_ACTIVITY_TRUSTED_PROXIES": "127.0.0.1,::1",
  "TADAZZ_ACTIVITY_TRUSTED_IP_HEADER": "X-Tadazz-Client-IP",
  "TADAZZ_ACTIVITY_GEOIP_DATABASE": "/app/config/activity-country-2026-12.sqlite",
  "TADAZZ_ACTIVITY_RETENTION_DAYS": "90",
  "TADAZZ_ACTIVITY_AGGREGATE_RETENTION_DAYS": "365",
  "TADAZZ_ACTIVITY_MAX_PENDING": "50000"
}
```

Replace the revision placeholder with the manifest's exact 40-character lowercase
commit ID. It is a required Activity-specific environment key; the adapter rejects
short, malformed or mismatched values. Events report this candidate revision while
the pre-existing non-Activity release/application version environment stays
unchanged. The isolated qualification also checks the persisted event's version.

Only the verified active owner has global production Activity administration.
Root explicitly approved one temporary scoped QA administrator for actual
production acceptance: `f29cae0c-7a1b-4c6e-9f1d-20ae630b9d42`. To enable it, set
`TADAZZ_ACTIVITY_ADMINS` to the owner ID followed by a comma and this exact QA ID;
include the QA ID in `TADAZZ_ACTIVITY_TEST_ACCOUNTS`. Global admins and staff must
still contain the owner alone. `TADAZZ_ACTIVITY_ADMIN_TENANTS` may be `{}` (the
native own-tenant default) or exactly
`{"f29cae0c-7a1b-4c6e-9f1d-20ae630b9d42":["f29cae0c-7a1b-4c6e-9f1d-20ae630b9d42"]}`.
No other delegated scope is accepted; the QA admin cannot access owner/customer
tenants or become global. Ordinary manager permission remains insufficient.
Optional explicit test/developer account IDs,
bounded phone aliases and campaign tokens may be supplied through their supported
Activity keys. The adapter rejects another admin, trust-all
proxy settings, any non-Activity environment change or a pre-existing Activity
environment requiring a separately reviewed upgrade plan.

HMAC and operator keys are generated from 48 random bytes **on the deployment
host**, written only to `activity-secrets.private.json` with mode `0600`, and
passed to Docker in memory. Do not print or transfer their values. The original
JWT, billing, telephone, SMTP and every other existing environment entry remain
byte-for-byte unchanged.

The native host's actual socket peer is loopback nginx. Caddy overwrites the
canonical client-IP header; inspection of production nginx's application routes
found no override of `X-Tadazz-Client-IP` and no disabled request-header forwarding.
Do not add the Docker bridge or a private CIDR to trusted proxies merely because
it is nearby in the deployment topology.

## Stage and exact-candidate qualification

```bash
sudo python3 -B /path/to/deploy-activity.py stage \
  --release-dir /home/ubuntu/tadazz-activity-<revision> \
  --base-helper /path/to/reviewed/deploy-integrated.py
```

Run long operations through the existing private background job mechanism and
inspect its bounded receipt; a transport timeout is not permission to start a
second concurrent deployment. Keep job logs private. Staging acquires
`/var/lock/tadazz-release.lock`, compares the live base, verifies archive membership
and physical bytes, preserves the inherited image layers, and qualifies:

1. All original application/widget/preview artifacts and routes with the existing
   isolated helper.
2. The exact Activity-enabled image using network-none Docker and a private tmpfs,
   with no production mount. Its native API exercises real synthetic account
   sessions, ordinary-manager and anonymous denial, optional prior consent,
   durable ingest/retry, test exclusion and session revocation.
3. The persistent Caddy candidate against the installed adapter. The runtime must
   match `/etc/caddy/Caddyfile` before stage. The only accepted JSON changes are
   the private Tadazz logger and the optional exact phone upstream substitution.

Stage emits no live application, Caddy, phone or customer-data change. It does
create the candidate image, private candidate files and disposable qualifiers.
Check free disk against the archive/image/backup requirement before invoking it.
The initial Caddy installation supports an unnamed `log` directive; Caddy 2.6.2
does not accept the newer named syntax.

## Initial bootstrap cutover

```bash
sudo python3 -B /path/to/deploy-activity.py activate \
  --release-dir /home/ubuntu/tadazz-activity-<revision> \
  --base-helper /path/to/reviewed/deploy-integrated.py
```

The gate owns the **one** shared release flock throughout the transaction. Do not
wrap it in another lock-acquiring deployment CLI. The old production runtime does
not contain the new native admission endpoint, so a stale zero-room observation
alone cannot authorize its stop.

The gate first requires complete fresh zero-room Registry evidence and the exact
old container/image, pins its network namespace by file descriptor, and rejects
host/shared networking or any listener/interface drift. It installs only
transaction-tagged `NEW` TCP SYN rejects for the inspected nginx/native ports and
interfaces **inside that old namespace**. Established connections are preserved.

Once those four rules are installed and zero rooms is rechecked, the gate issues
one graceful nginx reload with **identical configuration**. This retires idle
Caddy-to-nginx keepalive connections so public browsing cannot keep reusing the
same old connection throughout the admission hold. Active HTTP requests and
WebSockets continue in the old nginx workers and still block the final drain.
The gate does not reload Caddy at this point.

The nginx operation is restricted to the inspected `nginx -g "daemon off;"`
master, whose direct parent is the pinned container supervisor. It verifies the
master and native Node process start times, executables, namespaces and source
fingerprints; pins the master with a Linux pidfd; tests the same configuration
with `nginx -t`; and hashes the complete `nginx -T` output before and after the
signal. A positive or unknown `worker_shutdown_timeout` or
`keepalive_min_timeout`, an existing retiring/starting worker generation, a
different process layout, or changed configuration fails closed. It never
signals PID 1, terminates a worker, changes configuration, or restarts the native
server. An uncertain signal response is resolved by inspecting the new worker
generation; the signal is never resent. The generation acknowledgement is
bounded to five seconds. Process identities, configuration and source hashes
are checked again before Caddy and before the gate becomes ready.

The full configuration dump must also match the independently isolated legacy
image, not merely match its own previous disk contents. The reviewed pair is
image `sha256:fb79fe1840fa71fd842505392216868dd6dd810d4e4e35b8bbf12bc0c492084e`
and dump SHA-256
`d030430a03077f5a4d9c6b1c5b1082810e7f57930ba61c8e5b5f7f8e711493d0`.
An unreviewed pair is rejected. Each dump source is resolved inside the container;
configuration symlinks must stay under `/etc/nginx`, and the binary/native script
must resolve to their inspected paths. Docker filesystem changes under those
sources or mounts overlapping them abort the reload. The existing `/app/config`
data mount is allowed. These provenance checks run again before signaling, after
acknowledgement, before Caddy, and before readiness. Native Node's observed
`MainThread` process name is accepted only with its exact executable, arguments,
supervisor parent and namespace identities.

`nginx-reload-plan.private.json` and `nginx-reload-verified.json` retain the
private process/configuration fingerprint evidence. A later abort leaves both
worker generations alone and removes only this transaction's admission rules;
there is no compensating reload. Nginx's documented
[HUP behavior](https://nginx.org/en/docs/control.html#reconfiguration) preserves
active clients. The exact
[1.30.6 source](https://github.com/nginx/nginx/blob/release-1.30.6/src/os/unix/ngx_process_cycle.c)
closes idle connections during graceful
worker exit, and its shutdown timer can force-close active connections only when
configured with a nonzero timeout. Root's isolated old-image acceptance verifies
idle closure, continued HTTP and WebSocket traffic, unchanged configuration, and
retirement of old workers only after their clients finish; see
`scripts/activity/nginx-graceful-reload-acceptance.cjs`.

It waits up to 90 seconds by default for every inbound application TCP connection
to drain naturally, including half-open/half-closed requests. A caller-supplied
wait must be between 1 and 120 seconds. The default allows the inspected nginx
configuration's ordinary 75-second idle keepalive lifetime; the graceful reload
avoids extending that lifetime through public request reuse. See the
[nginx keepalive timeout documentation](https://nginx.org/en/docs/http/ngx_http_core_module.html#keepalive_timeout).
It rechecks zero rooms throughout. A racing room or busy timeout restores only
its owned rules and aborts; no socket or room is force-closed.

After fresh zero connections and zero rooms, it replaces only the app upstream
handlers with a Caddy 503 response, verifies the resulting configuration, and
checks both conditions again. Only then can the adapter stop the inspected old
container. Production source has one synchronous `new Game` creation boundary,
called by the two HTTP launch paths; Socket actions do not create new rooms.

The adapter creates `tadazz-release-drain.json` using exclusive creation and mode
`0600`. Its inode and transaction body establish ownership. It never adopts or
removes a foreign flag. The replacement reads the flag at the native room-creation
boundary; both billing maintenance timers also pause provider/ledger mutations
while it exists. Activity reconciliation may continue reading source history and
writing only the Activity database.

## Preservation, acceptance and final logging

After the old app stops, take and validate a coherent private data backup. Compare
all customer payload hashes and every existing source SQLite row before and after
the admission-held replacement starts. Only the four explicitly listed additive
billing tables and the financial fact `provider_environment` column are allowed.
No source row may be inserted, deleted or edited during this check. Existing
tables, columns, authentication, pricing, mounts, host configuration and the old
phone gateway identity remain fixed.

The Activity DB and the pinned versioned country DB are additive. The country DB
is never overwritten if a differing file already exists. The Caddy log directory
is `caddy:caddy 0700`, with a precreated `caddy:caddy 0600` file. Caddy 2.6.2 silently
ignores the newer writer `mode` option; isolated real-version testing established
that precreation preserves `0600` through rotation. Do not rely on that ignored
option or expose the parent log directory.

While Caddy holds the public app, acceptance uses local port 3000. It verifies
exact artifact hashes, authentication/pricing responses, admin-route denial,
consent policy, initialized durable storage and native `draining:true,
activeRooms:0`. It then exposes the owned final Caddy configuration **while the
native drain flag still exists**, runs public artifact and baseline checks,
submits recognizable synthetic redaction markers, and requires fresh appended
successful access records beyond the captured inode/offset/time boundary. It
checks that new range for omitted request fields/headers/addresses; stale records
cannot prove a working writer. Only after these pass does it
atomically persist the reviewed Caddyfile using an ownership/hash comparison.

The gate removes its old-namespace rules and verifies final configuration ownership
before the adapter removes its own native drain flag. No game-closing reload or
stop remains after admission resumes. Caddy reload is not universally safe for
websockets: this transaction permits it only while the application is proven
empty and new rooms remain held.

## Rollback and interrupted operations

On a failed acceptance check, keep native admission held, reapply the owned 503
configuration, remove only owned old-namespace rules, and use the existing
transaction-label-aware container rollback. Restore the old Caddyfile only when
its current bytes are exactly the version this transaction wrote. Never overwrite
a foreign Caddy configuration or container name. Data backups are retained;
automatic data restore is forbidden because it could erase legitimate writes.
Additive Activity/GeoIP data and backward-compatible schema may remain after an
application rollback.

If the final cleanup fails, the healthy candidate stays admission-held; the
receipt is unsuccessful and must not be reported as deployed. If the process is
killed, do not blindly rerun activate: inspect `gate-plan.private.json`,
`gate-ready.json`, `gate-final.json`, `deployment-result.json`, the saved private
Caddy originals/final candidates, current immutable container identities, and the
owned drain flag. A crashed process may have left a private maintenance response
or tagged namespace rules. Recovery must acquire the same global lock, establish
which container currently owns the live name, compare configuration digests, and
remove only the recorded transaction's exact rules from the matching old
namespace. Never flush host rules, delete an unowned flag, restore customer data,
or stop a currently active room. Ambiguous ownership requires a specific operator
reconciliation, not a retry that guesses state.

## Production user acceptance after technical cutover

Root must record exact live image/revision, `deployment-result.json`, health and a
real authenticated administration view. The explicitly approved synthetic QA
account above has access only to its own synthetic tenant; create its account and
short-lived session **after** activation's source-row preservation gate completes.
Its API/real browser acceptance can prove production administration, export,
streaming and live data while a request for the owner's or another tenant's data
must receive 403. Never mint or borrow the real owner's session.

Use a separate, clearly marked synthetic test account/session with short expiry
for the business journey. Add its exact ID to the test classification before
launch. Keep credentials on the host, send no email or payment, then create/edit/
save a test game, assign a test client, open/redeem the link, preview, launch, join,
start/end, and verify its real authoritative timeline and default exclusion. An
ordinary synthetic manager must still receive 403 from every admin endpoint.
Revoke the test sessions and disable the synthetic account after acceptance;
preserve only clearly marked test evidence. The complete native local journey
already passed; the production journey is a separate required receipt.

The exact QA ID may remain in the environment after acceptance to avoid an
unnecessary second application restart. This residue grants no access once all
its sessions are deleted and the synthetic account is disabled; verify both a
previously valid token and reconnect receive 401/403. Record that cleanup in the
production receipt. Do not leave an active QA login or credentials in reports.

## G evidence completed before production activation

- SSE security/reconnect/live-tail/historical-bound tests: **9 passed**, with real
  SQLite account sessions and JWT validation, including between-record revocation.
- Billing hold callback tests: **2 passed**, covering paused maintenance, normal
  default behavior, resume and shutdown.
- Python release/gate tests: **31 passed**, covering scoped rules, racing rooms,
  natural-drain timeout, ambiguous command responses, Caddy conflicts/rollback,
  owned drain flag, environment restrictions, source-row preservation and logs.
- Actual production-host disposable network namespace: NEW connections rejected,
  established synthetic connection retained, natural drain to zero, owned rules
  removed and synthetic admission resumed; production namespace untouched.
- Installed Caddy 2.6.2 standalone loopback fixture: adapt/validate/redaction and
  precreated-file rotation permissions passed; production Caddy never reloaded.
- Actual production Caddyfile adapt-only candidate: strict JSON delta passed both
  with and without the optional phone proxy; disk/runtime were equal.
- Current native local API ran the exact deployment Activity probe successfully:
  durable ingest, default admin denial, revocable sessions, prior consent and test
  exclusion. Exact Docker-image stage qualification is still required.
