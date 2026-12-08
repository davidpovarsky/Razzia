# Quality Lab evidence contract

Schema version 1. The master owns the scenario registry and acceptance decisions.
The infrastructure runner validates provenance; it does not create PASS records
from a successful process exit or infer browser/PSTN evidence from unit tests.

Registry: `schemaVersion`, `inventoryComplete`, `scenarios`. Each scenario has
`id`, `lane`, `requirement`, `severity` (P0–P3), `mandatory`,
`requiredEvidenceType`, and `expected`. Optional `maxAgeHours` defaults to 24;
`source`, `owner`, `preconditions`, and `steps` preserve traceability.

Run: `schemaVersion`, `candidate` (`commit`, `imageDigest`, `configDigest`),
`environment`, `generatedAt`, `results`, `defects`. Candidate image/config
may be null for an honest partial source report; acceptance rejects null.

A result has `scenarioId`, `status` (PASS, FAIL, BLOCKED, NOT_RUN,
NOT_APPLICABLE), `evidenceType`, `observedAt`, `actual`, and `artifact`
(`path`, `sha256`) or null. Artifact paths are relative to the evidence root.
An explicit per-result `candidate` must match the run candidate. Every PASS
requires a matching evidence type and a read-back verified artifact. Missing
results are NOT_RUN. Duplicate/unknown IDs, future/stale observations and
escaping paths are rejected. Required critical evidence cannot be waived by N/A.

A defect has `id`, `severity`, `status` (OPEN, FIXED_PENDING_RETEST, CLOSED),
and `scenarioIds`. Open P0/P1 defects block acceptance. Noncritical N/A uses an
`exception` with `approvedBy`, `approvalReference`, and `reason`; this
records approval provenance and does not grant the runner approval authority.

No real phone call, charge, production restore, physical-device acceptance or
external alert delivery is implied by executing this validator. Those scenarios
require their separately authorized original evidence.
