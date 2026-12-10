# Native runtime retention verification

`runtime_retention.py` checks a candidate whose current renderer or CSS changes
against a hash-pinned production snapshot. It preserves the existing version 1
runtime registry, public runtime URL format, 0755 directory contract, 0644 file
contract and 32 KiB registry limit. The retained registry also follows the
backend's strict version-1 schema: at most 64 entries and at most 10,000,000
bytes per retained file. That retained-file cap is not applied to current files.

The former release helper was specific to a wave with unchanged current
renderer bytes and an unchanged retained registry. A renderer update needs a
different invariant: keep every previously retained entry and add each replaced
current file. Unchanged current files remain available at their current digest.
The new verifier checks that exact transition, including the observed previous
current pair, both parity declarations, changed-file metadata, physical current
and retained bytes, and the registry bytes.

Run it against a materialized runtime directory, with independently recorded
input hashes:

```sh
python3 scripts/release/runtime_retention.py \
  --manifest /path/to/overlay-manifest.json \
  --manifest-sha256 MANIFEST_SHA256 \
  --baseline /path/to/production-public-snapshot.json \
  --baseline-sha256 BASELINE_SHA256 \
  --runtime-root /path/to/web/tadazz-application-runtime
```

The command reads files and writes its JSON result to stdout. A successful
result has `artifactVerified: true` and `releaseReady: false`. Its scope is
runtime artifact compatibility; it performs no network, Docker, build,
configuration, admission, payment or deployment operation.

The existing cutover scripts remain unchanged and must not be replayed for a
new candidate. Their candidate-specific acceptance counts and hashes require
separate review. A later release adapter must retain current ownership,
exact-source independent acceptance, fresh production identity and activity
checks, protected configuration, current backup, rollback and admission guards.
The snapshot comparison here establishes a frozen artifact binding, not that a
production observation is still fresh.

Focused verification:

```sh
python3 -m unittest discover -s scripts/release -p 'test_runtime_retention.py' -v
```

The tests cover changed and unchanged renderer pairs, missing retained inputs,
rebound previous-current metadata, altered physical bytes, file modes, parity
claims, missing overlay files, changed production identity, input hashes and
the backend's exact registry schema boundaries.
