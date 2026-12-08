# Linux follow-up and independent review

The previously failing Windows POSIX file-mode assertion passed on Linux after MCP and social-auth integration.

- Integrated Git head: 7c673f9ed20cb8f28a7eba6b4681c32e166f3170.
- Runtime: Node 24.22.0; existing cached tsx 4.23.15.
- Test: real account PKCE flow stores only token digests and survives a fresh issuer instance.
- Result: 1 test, 1 pass, 0 failures, 0 skipped.
- Receipt: SentinelX job_6093b685c7b6, 29 November 2026 22:13:51–22:13:56 UTC.
- No dependency installation and no repeated broad suite.

Command from extensions/src/mcp-app:

```bash
node /mnt/development/projects/tadazz-hotfix-media-pricing-20261129/node_modules/.pnpm/tsx@4.23.15/node_modules/tsx/dist/cli.mjs --tsconfig tsconfig.json --test --test-concurrency=1 --test-name-pattern='real account PKCE flow stores only token digests and survives a fresh issuer instance' tests/first-party/oauth.nodecheck.ts
```

Source SHA-256 witnesses immediately before the run:

| File                                                 | SHA-256                                                          |
| ---------------------------------------------------- | ---------------------------------------------------------------- |
| extensions/src/mcp-app/first-party/oauth-protocol.ts | 577ee9bff1c9183f9757c333208ba0ba0c1b1043c3368c43c85f5708d57e266e |
| extensions/src/mcp-app/first-party/oauth.ts          | 13c32591092973ccc65d00328d172bf0992985cae254ab3a36dc300cb86eb7b9 |
| packages/socket/src/services/account-auth.ts         | 596f99ec871b656dcaa418e634628fad6e060c7a5821c0ca7188f240517078a0 |
| packages/socket/src/services/account-db.ts           | e043e5024086559e54b41e2ff3158ea758ce6f1811c9ec0e6b569776a8467560 |

Two preceding launch attempts failed before test execution because the nested tsx wrapper was absent and then a relative loader path was incorrect. They are not counted as test runs or passes.

## Independent bounded security review

A separate read-only review inspected the confidential-client implementation, its token/revocation integration, runtime validation and focused tests. It found no concrete blocking security or correctness defect. It checked configured-method binding and downgrade rejection, canonical Basic/base64/UTF-8/form decoding, duplicate and mixed credentials, fixed-length constant-time digest comparison, secret stripping before strict grant validation, authentication before grant mutation, discovery metadata, preservation of PKCE and public clients, and fail-closed configuration.

The reviewer inspected source only, made no edits and did not duplicate tests. This is a bounded code review, not a claim of a penetration test or live directory certification.

Together with VALIDATION-20261129.md, all 23 focused OAuth/SDK checks have passed in their appropriate environments, plus all 30 metadata/legal-policy checks. The combined application builds and live release remain owned by the release coordinator.
