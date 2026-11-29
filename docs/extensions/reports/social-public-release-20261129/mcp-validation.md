# Validation receipt — public directory preparation

Source branch: codex/tadazz-public-plugin-20261129, based on 9adeb40ff2c54653d41aa0aa0edae92891e48b98.

## Completed checks

On Windows Node 22.17.0, the focused real HTTP OAuth checks and SDK discovery check ran together with tsx:

```text
cd extensions/src/mcp-app
tsx --tsconfig tsconfig.json --test --test-concurrency=1 tests/first-party/oauth.nodecheck.ts tests/server/protocol.nodecheck.ts
```

Result: 23 tests, 22 passed. SentinelX receipt job_780de1a1af67.

The four newly added confidential-client checks passed. They cover invalid runtime client definitions; RFC Basic form decoding and mixed/mismatched authentication; real authorization-code/refresh/revocation behavior with client_secret_post; and the equivalent client_secret_basic flow including HTTP 401 challenges. Wrong credentials do not consume grants, PKCE remains required, and raw client secrets are absent from the persisted tenant database.

Existing public-client/session revocation, token replay/rotation/retry, persistent refresh, tenant draft CAS/idempotency and SDK discovery checks passed, except the Linux file-mode assertion described below. Discovery also verifies tool titles and the three required annotations.

Public metadata and legal-policy tests ran from the extensions directory with its actual configuration:

```text
vitest run --config vitest.config.ts src/site/tests/metadata-policy.test.ts src/site/tests/legal-policies.test.ts
```

Result: 2 files and all 30 tests passed. SentinelX receipt job_347eb846783a. The metadata cases cover canonical support/integration routes without leaking incoming token query parameters. Existing policy completeness and historical approval metadata remain intact.

Prettier formatted the touched source files. git diff --check passed.

## Required Linux follow-up

The only Windows failure was:

```text
real account PKCE flow stores only token digests and survives a fresh issuer instance
```

The POSIX mode assertion observed Windows 0666 rather than the expected Linux 0600. The assertion was neither removed nor skipped. After integration, run this exact test on the actual Linux Node 24 environment:

```text
cd extensions/src/mcp-app
tsx --tsconfig tsconfig.json --test --test-concurrency=1 --test-name-pattern="real account PKCE flow stores only token digests and survives a fresh issuer instance" tests/first-party/oauth.nodecheck.ts
```

Record its result in a separate receipt. Re-running the other 22 checks is unnecessary unless integration introduces a concrete relevant change.

## Boundaries

The root release owner runs the combined application-preview, site, widget and native builds. This receipt does not claim those builds, production deployment, a successful Google/Apple portal setup, an actual ChatGPT/Claude connection, a completed demo recording, directory submission or publication.

A first attempt using the root Vitest configuration found no extension tests; the successful run above used the correct extensions configuration. No test result is inferred from that earlier no-tests invocation.
