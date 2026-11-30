# Isolated Studio review runtime

This lane implements the standalone review runtime and activation templates only.
The coordinator owns source integration, production bundles, Caddy/service
activation, public HTTPS checks, Asana and archival. No Tadazz production
deployment is authorized by these templates.

## Runtime contract

- One native host at `127.0.0.1:4390`: real account/API/Socket.IO implementation,
  tenant-scoped native storage, composite saves and authorized uploads.
- Separate HTTPS origin:
  `https://studio-review-130-110-238-163.nip.io`.
- Persistent private state:
  `/mnt/development/runtime/studio-review-20261130`.
- An existing nonempty unmarked state directory, wrong origin marker, symlink,
  nonprivate credential file or overlap with served assets fails closed.
- Fresh persistent JWT and MCP signing/encryption keys are generated locally.
  `credentials.json` is 0600, contains separate reviewer/boundary credentials,
  and is never served or logged. Give the user only the main reviewer login,
  never the JWT, signing key or boundary-account password.
- Provisioning uses the application's `registerAccount`, `issueCode`,
  `consumeCode` and `ensureAccountStorage` service functions. Normal password
  login then issues a real native account session. There is no auto-login route,
  test-token bypass or production authentication modification.
- Six original-theme sample games are created once through the authenticated
  composite-create API. Every game contains all eleven requested screen types.
  Restart preserves edits and never refreshes an already seeded sample.
- Unauthenticated `GET /api/review-environment` returns only
  `{review:true,label:"סביבת בדיקה — השינויים נשמרים כאן בלבד"}`.
  Responses include `X-Tadazz-Environment: review` and noindex headers.
- Normal email/password login and account boundaries remain active. Public
  registration, password reset/email verification, contact-mail, billing
  checkout/webhook and telephony entry routes are disabled in this review.
  Provider credentials are cleared from the inherited environment.
- Existing account startup requires a mail configuration string. The launcher
  supplies a clearly inert label, closes all mail-request routes, and denies
  outgoing Resend/provider fetches. No email is sent.
- Media follows the production auth route. The launcher rewrites `/media/`
  to `/api/media/raw/` and completes a successful internal media redirect using
  the native safe media reader. Direct private-media paths return 404.
- Canonical public artwork identities remain governed by the existing
  `https://tadazz.com` builtin policy. Every allowed asset is checked against
  its committed SHA/size in the local public directory. No production API,
  account configuration or customer data is read for this.

## Coordinator start procedure

1. Pin the integrated source SHA and compile the site and application renderer
   once under the chosen release directory. Reuse the build owner's receipts.
   The site must include `index.html`, `tadazz-application-runtime/` and public
   artwork. Do not serve a Vite development server or a QA mail-trap fixture.
2. Create only the designated state directory, owned by ubuntu with 0700.
   Do not create `config/` or credential files manually before first launch.
3. Run from the pinned checkout (replace the two uppercase paths):

```sh
sudo -n -u ubuntu -H /usr/local/bin/node RELEASE_ROOT/packages/socket/node_modules/tsx/dist/cli.mjs --tsconfig RELEASE_ROOT/tsconfig.json RELEASE_ROOT/extensions/deployment/studio-review-server.ts --state-dir /mnt/development/runtime/studio-review-20261130 --site-dist SITE_DIST --origin https://studio-review-130-110-238-163.nip.io --port 4390
```

The optional `--public-dir` can point to the exact verified immutable public
asset directory when the build owner deliberately separates bundles/artwork;
the HTTP server still serves the compiled site directory, so its public paths
must be present there. Private state must never fall beneath either directory.

4. The startup log contains only readiness, origin and listener. Private
   credentials remain at `STATE_DIR/credentials.json`; seed identities at
   `STATE_DIR/sample-games.json`; nonsecret artifact/runtime identity at
   `STATE_DIR/runtime.json`.
5. Run local functional/security QA with those generated credentials. Check
   unauthenticated private reads, wrong-password login, a second tenant, saves,
   reload after process restart and media upload/read isolation. Do not print
   tokens/passwords in logs.
6. Substitute the pinned paths into `studio-review.service`. Create the state
   directory before activation because `ReadWritePaths` requires it to exist.
   Confirm the exact Node/tsx path on the host. Use a unique service name:
   `tadazz-studio-review-20261130.service`.
7. Back up and hash `/pds/caddy/etc/caddy/Caddyfile`, append only the supplied
   vhost block, then validate using the running Caddy container:

```sh
sudo -n docker exec caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
sudo -n docker exec caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
```

Do not overwrite unrelated concurrent Caddy changes. If validation fails,
restore only this edit against the current file; do not reload the failed config. 8. Verify DNS, certificate, HTTPS response, login, save, upload, live renderer
requests and WebSocket connection through the new public origin. Check
Chrome and WebKit, Hebrew/RTL and narrow layouts on the actual integrated
candidate. Do not label local API/unit tests as public browser acceptance.

## Stop, restart and rollback

Use `systemctl stop/restart tadazz-studio-review-20261130.service` only for
this task's service. SIGTERM drains the real host and closes the account DB;
the launcher never deletes its state directory. Runtime metadata is an
identity receipt, not proof that the process is currently running.

For exposure rollback, remove only this review vhost from the current Caddy
config, validate, reload, and stop this review service. Keep reviewer data and
credential state for a later compatible restart. Retire no files until the
coordinator has verified archive/restore receipts and retention/owner gates.
Never invoke production `deploy-approved-ux-live.py` for this review.

## Targeted checks owned by this lane

```sh
/usr/local/bin/node packages/socket/node_modules/tsx/dist/cli.mjs --tsconfig tsconfig.json --test docs/extensions/reports/studio-next-20261130/ops/studio-review-server.test.ts
node_modules/.bin/tsc -p docs/extensions/reports/studio-next-20261130/ops/tsconfig.json --pretty false
/usr/local/bin/node docs/extensions/reports/studio-next-20261130/ops/runtime-smoke.mjs ABSOLUTE_ACCEPTED_SITE_DIST
```

Unit scope: path/origin isolation, secret persistence/permissions, inherited
provider clearing, closed mail/provider routes, metadata and valid six-theme
11-type sample payloads. The API smoke starts and stops its own localhost
runtime, verifies normal authentication and tenant boundaries, saves edits,
uploads and reads media, then restarts the process to check persistence. It
requires port 4390 to be unused and does not compile or expose a public route.

The completed runtime-only smoke reused the accepted gallery candidate-v7
compiled site; it is not evidence about the new Studio UI. Exact source hashes,
fixture identity, test receipts and outstanding release gates are recorded in
`verification.json`. Final integrated browser/theme checks, the hardened
systemd service, merged Caddy config and public HTTPS remain coordinator gates.
The service template passed syntax verification, with unrelated pre-existing
host-unit permission/executable warnings recorded in its receipt. The isolated
Caddy block adapted successfully; no live config was changed.
