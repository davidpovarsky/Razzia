# Review activation ownership and bounded procedure

The coordinator explicitly transferred service/Caddy activation and public API smoke ownership to the ops agent. The final browser suite remains owned by studio_chrome. The coordinator must provide the exact compiled site path and index SHA before activation. No production Tadazz route is in scope.

## Observed preflight (2026-11-30)

- Review service `tadazz-studio-review-20261130.service`: not found.
- Review state `/mnt/development/runtime/studio-review-20261130`: absent.
- Review listener 4390: unused.
- Caddyfile: `/pds/caddy/etc/caddy/Caddyfile`, regular, root:root 0644, 1557 bytes.
- Caddyfile SHA-256: `ec50ca9c40ed094b400b0baba5497b33c39e43262c13021bf55ae26f44ff7f71`.
- Review hostname absent. Caddy 2.11.9 uses host networking and directory mount `/pds/caddy/etc/caddy -> /etc/caddy`; the existing global bind is `10.42.1.135`.
- Root filesystem free: 270102528 bytes; development free: 474624000 bytes. No build or duplicate artifact copy belongs to this lane.

## Activation after the coordinator's pin

1. Recheck exact launcher hash, compiled index hash, selected source identity, review unit/state/port and the current Caddyfile hash. If any relevant identity changed, inspect it before continuing.
2. Create only the task's private state directory as ubuntu 0700. Generate the service file from the existing template with the pinned checkout and compiled site paths. Validate its syntax before installation.
3. Save private exact backups under the separate root-private directory `/mnt/development/runtime/studio-review-20261130-ops` and a small nonsecret activation receipt. The application state directory must remain empty until its own first startup creates the state marker. Do not copy credentials into the repository, logs, public responses or general archive artifacts.
4. Install only the named review unit, reload systemd and start/enable it. Bound the readiness wait; require native health, review metadata and served HTML identity. If startup fails, inspect only this unit's private logs and stop it before troubleshooting.
5. Construct a candidate Caddyfile by preserving all existing bytes and appending the supplied review vhost inside explicit BEGIN/END task markers. Validate the complete candidate using the existing Caddy binary before replacing the live file.
6. Compare the live Caddyfile hash immediately before an atomic same-directory replacement. Preserve owner/mode. Read back and verify the intended hash, validate the installed complete config, then reload Caddy.
7. Verify DNS and a normally trusted public HTTPS certificate; never disable TLS validation. The public page must match the pinned index and return the review marker.
8. Run `public-api-smoke.mjs ORIGIN STATE_DIR INDEX_SHA256` from the source root. It logs in with the actual account, creates its own `Studio OPS API QA ...` copy, saves/reloads, uploads/reads media, proves tenant isolation and WSS, and deletes only its own copy/upload.
9. Give studio_chrome the exact live origin and runtime/artifact identity. Its separate copies use `Studio review QA ...`. Do not restart the service during that agent's browser suite without coordinating.

## Rollback

- Stop/disable only `tadazz-studio-review-20261130.service`; retain the private state for compatible recovery.
- If the Caddyfile still equals this activation's expected hash, restore the exact prior backup. If other edits occurred, remove only this task's byte-identical marked block and preserve all other bytes. Refuse an ambiguous/mutated block.
- Validate the current rollback candidate and read back its hash before reloading. Never replace a concurrent Caddyfile wholesale with a stale snapshot.
- If the review unit did not exist before activation, remove only the installed unit after stopping it, then daemon-reload. Do not delete persistent account state, sample edits, uploaded data or credential receipts.
- Record observed results and hashes; a receipt is not a substitute for current process/HTTPS verification.

## Local browser before public activation

Normal native password login was proven over `http://127.0.0.1:4390` while the runtime's configured origin was HTTPS. The origin is bound to persistent review identity and MCP configuration; it does not prevent the ordinary native account API on the loopback listener. The browser should use the normal login UI. Final cookie/media/browser acceptance runs through the public HTTPS origin, keeping Secure/HttpOnly cookies and authentication unchanged.
