# Native rollback fault injection repair

The original CI failure was reproduced independently with the unchanged native fixture and real storage. The assertion expected the binary to be missing after an injected rollback-copy failure, but the original 65,539-byte media file had been restored exactly and the journal had been cleaned. The transaction reported that it had safely rolled back.

The fault injector still required copyFileSync's destination to be the public media path. The durable Linux implementation now copies the quarantined original to a private .restore file, fences that inode, records its identity and only then links the public path. Consequently the old fault never fired. This observation is a test-injection regression, not evidence that product rollback reattached references after a real binary-restore failure.

## Narrow repair

The test now targets reads from the exact fixture quarantine directory, covering the current durable private copy and the legacy direct-copy path. It records the actual source/destination and requires exactly one injected failure. A future implementation change that bypasses the injector will fail that explicit precondition.

Every original outcome assertion remains unchanged:

- The delete operation reports failure.
- The public binary remains missing while restoration is denied.
- The quiz reference remains detached.
- Exactly one recovery journal remains.
- The quarantined bytes match the original binary.
- Two new, separate native recovery processes restore the complete original file set byte-for-byte.
- The second recovery reports a clean state.

The focused repaired test passed: one selected test passed; the other 25 cases in this file were deliberately not selected. It is not reported as 26 passes. The original full-suite owner handles integrated broad results.

Similar media-library-recovery fault injectors were reviewed. Its existing silent-binary-corruption case already selects the private Linux restore file and asserts injection count; the stale public-destination predicate was specific to this native-binding test.

## Genuine negative control

In this isolated worktree only, a temporary deliberate product mutation reattached original show/sidecar references after the actual quarantine-copy failure. The corrected test failed at its original reference-safety assertion: image/media reference present while the binary was absent. The injected failure counter was one. This demonstrates detection of the dangerous state the test is meant to prevent, beyond merely restoring a green CI output.

The product source was restored byte-for-byte, with SHA256 verification. The committed change touches only the test and its evidence; no rollback ownership or durability guard is removed or relaxed.

Raw before/after/mutation results, physical file snapshots, actual recovery child receipts and the mutation receipt are retained under evidence/native-rollback-*. Their hashes and source identities are recorded in evidence/native-rollback-manifest.json. All files came from owned temporary synthetic storage; no production data, provider or external filesystem was altered.
