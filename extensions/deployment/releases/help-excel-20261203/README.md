# Tadazz help and Excel release operator

This directory contains reviewed deployment code and focused safety tests. Runtime production pins, configuration, credentials, customer data, private backups and generated release archives are kept outside Git.

## Scope

`package-release.py` builds an exact overlay from an already accepted web site, application renderer, native host and full-show widget. It never connects to production. `deploy-integrated.py` provides separate `stage`, `activate` and read-only `status` phases on the existing ARM64 production host. Use an isolated release directory and the established pinned SSH bridge.

The operator retains the base image's operating system and installed dependencies. Its single overlay contains built web assets, both renderer files, the reviewed public Excel sample image, the native host bundle/receipt and full-show widget files. No runtime configuration or private data enters the overlay.

## Build and package contract

Build the frozen source in order: application preview, web site, full-show widget, then native host. The native host builder is `extensions/deployment/build-native-host.mjs`; set `TADAZZ_NATIVE_HOST_DIST_DIR` to an absolute isolated output directory. It pins the exact full-show manifest through `fullShowManifestSha256`.

The packager requires these arguments:

```sh
python3 package-release.py \
  --source-root /absolute/clean/source \
  --site-dir /absolute/build/site \
  --socket-dir /absolute/build/socket \
  --widget-dir /absolute/source/extensions/src/mcp-app/widget/dist \
  --revision FULL_FINAL_GIT_SHA \
  --pin-file /outside/git/verified-production-pin.json \
  --output-dir /outside/git/isolated-release
```

Add `--verify-only` for a read-only input check. The pin file must contain freshly inspected `liveContainer` and `liveImage` values; retain older observations separately when another release changes the live service. Never update a pin merely to bypass a failed admission check: first merge and preserve the newly deployed source and artifacts.

The packager verifies the exact clean tracked HEAD, widget and native host physical-input receipts, native/widget linkage, required files and safe paths. It creates deterministic `integrated-release.tgz` and `release.json`, then reads back and hashes every archive member. It refuses to overwrite existing release artifacts. The application-preview descriptor is derived from the exact renderer files in the package. Both packaging and production admission pin the existing registered Royal Quiz backdrop at `/tadazz-show/originals/royal-quiz/backdrop.png` to 809,860 bytes and SHA-256 `de6b0789fab788d78dae61ea44f490b35500099ee592b5929fcae074ad588f68`. An unregistered alias or changed bytes fails admission.

## Admission and cutover

Both mutating phases take the shared nonblocking `/var/lock/tadazz-release.lock` for their full duration. Other cooperating deployment lanes must use the same lock. The release owner still coordinates deployments; the lock does not control unrelated operators that ignore it.

`stage` verifies the inspected live container/image pin and exact archive membership, builds one overlay layer on that image, verifies the inherited base layers, and qualifies the candidate with network disabled and temporary fixture configuration. It produces an immutable qualification report and does not replace production.

`activate` requires the exact qualified manifest, bundle, candidate and base pins. It checks that rollback and failed-candidate names are free, then refreshes the complete live Config and HostConfig immediately before the active-room check. Every stop, start, inspect-for-mutation and rename uses an immutable owned container ID. A unique nonsecret transaction label identifies a replacement if Docker applies creation but its response is lost.

Before cutover, the operator requires complete retained nonrotating registry logs, trusted exact event formats and zero active games. Unknown count messages or missing evidence fail closed. The room check is immediately before stop but is not an atomic admission lock; evidence explicitly retains `checkStopRaceEliminated: false`.

The old container is retained and a fresh private backup is created locally. The replacement preserves actual environment, bind mounts and HostConfig. After health checks, the operator compares private file hashes, billing-history row hashes, public authentication/pricing behavior, the phone gateway and all admitted artifact routes. It does not restore private data over subsequent writes.

On failure, rollback reconciles actual state by owned IDs, including lost stop/start/rename/create responses. It refuses to touch a foreign container occupying the live or failed name. A retained rollback container and private backup remain available for the release owner.

Never execute the legacy standalone `deploy_base.py` main. The integrated operator imports only its helpers; the legacy main's billing-disabled assumptions are not part of this release path.

## Safety evidence

`test_release_safety.py` runs entirely with fake Docker state and temporary fixture files:

```sh
python3 -B -m unittest -v test_release_safety.py
```

Sixteen tests cover fresh configuration capture, collision checks before stopping, ID-only rollback, foreign-container protection, lost-response reconciliation, full activation recovery, exact active-room events, malformed counts, missing startup evidence and log-rotation rejection. These tests never contact Docker, production or the network.

The independent reviewer confirmed the hardened integrated entrypoint. Preserve exact script SHA-256 receipts with each release, verify transfer hashes, and inspect status after any uncertain transport result instead of blindly retrying a mutating phase.
