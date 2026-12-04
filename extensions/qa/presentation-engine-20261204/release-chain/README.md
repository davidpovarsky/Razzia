# Repeated coherent upgrades

The previous operator accepted only a directly cleaned fixture release, preventing a normal upgrade after the successful r2 upgrade. The new verifier follows exact private deployment and qualification receipts back to the real cleaned predecessor. No cleanup state is manufactured, no database is restored or replaced, and current admission/inode/source-row/rollback guards are unchanged.

Validation: 36 synthetic normal-upgrade and generic-upgrade tests pass, including wrong identity, changed bundle/manifest/operator, invalid cleanup, missing preservation evidence, link/mode violations, cycles and two successive normal releases. A read-only probe of actual r2 provenance passed with no production mutation. Independent engine-lane review found no blocking issue. This evidence is not a deployment receipt.
