# Tadazz integration and release audit — 29 November 2026

## Scope and decision

The owner authorized completion, branch integration and deployment, explicitly excluding the active UX redesign. This audit compared the current remote branch tips against the actual production source, preserved the active UX workspaces, and identified one missing historical regression-test block. It did not deploy or modify production.

Production baseline: `9adeb40ff2c54653d41aa0aa0edae92891e48b98`, tree `c9a50a6011c0bbc62206bb71f1adfcd9c392515d`.

Fresh `git ls-remote --heads origin` returned **84 branch tips**. All referenced commit objects were available in the Windows repository, so no fetch or additional clone was needed. **67 tips are already ancestors of the production baseline.** Eight more are fully patch-equivalent. The remaining branches consist of adapted integration, superseded presentation/CI alternatives, a phone-routing test gap, and historical diagnostic/preview/evidence artifacts.

Do not merge every historical branch wholesale. Reuse the current production lineage and selectively integrate the missing regression coverage described below. No uncovered production implementation change was identified in this audit. This is a source comparison, not a claim that all historical branches have merge ancestry.

## Current accepted work already included

| Lane                        | Remote tip already contained in production |
| --------------------------- | ------------------------------------------ |
| Six approved themes         | `611b37a9f9cf9e189ee8fce72ba455c985c71b21` |
| Creem integration           | `21f5a74d8bb8f61762340704c3debee2ae2a3d56` |
| Sterling pricing            | `cf15fb08e63737f91f83286037d69ea55473fc5f` |
| Pricing accent              | `6aabed9858972839b60bc513a324eb1dfb41e797` |
| Durable media deletion      | `5102a794a321b2eac6a6d34db2deaa73b879dae4` |
| Prior responsive audit      | `711c64cb050bd65b099197c09358bef35bc0c869` |
| Latest media/pricing hotfix | `9adeb40ff2c54653d41aa0aa0edae92891e48b98` |

The old `codex/tadazz-ux-unified-20261119` tip is also already in the baseline. Excluding the _new active redesign_ does not remove previously accepted production UI.

The active `codex/tadazz-ux-staging-20261129` work at `C:\Users\DAVID\Code\Tadazz-UX-Review-20261129` and the Oracle `tadazz-ux-live-20261129` workspace were not changed, checked out, merged or deployed by this audit.

## All 17 nonancestor remote tips

The following eight tips contain only commits reported with `-` by `git cherry 9adeb40 <tip>` (11 unique patch-equivalent commits in total):

| Branch under `codex/`                         | Tip                                        |
| --------------------------------------------- | ------------------------------------------ |
| tadazz-blank-transition-20261121              | `963d90aef6ecebe72463b3235970a0e163782627` |
| tadazz-default-logo-20261121                  | `8ce9d5e3acc59e4b9c60674f370f0c6e0ace53a6` |
| tadazz-managed-client-polling-origin-20261121 | `f9f400a2c29279ca211a76b69e90be32c448bd88` |
| tadazz-managed-client-proxy-20261121          | `8ff75491c74857729b556790642eaac2b59ef356` |
| tadazz-managed-clients-ui-20261121            | `da1a5e09ea636fb261123984e2c3e9263fef624c` |
| tadazz-manual-timer-audio-20261121            | `a885bdb7da222fe02b2ceebb51147f9829f41877` |
| tadazz-oauth-persistence-mobile-20261121      | `47929fbfe6e41e3c93457b9e52fb11143bf8ba35` |
| tadazz-proprietary-notice-20261123            | `edf2bca3cc2bbf8c57d449e6c7cea6d54664b3c3` |

The other nine tips require the following decisions:

| Branch                                                                                                                                         | Evidence and treatment                                                                                                                                                                                                                                                                                                |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `codex/tadazz-managed-clients-backend-20261121` — `14191e9d06806841023f69c1ef7b70fe4231f1f6`                                                   | Already integrated as `c14c98f0af8e03acc4fc4d50d83f1460e456b5b4`. `git range-diff` shows the auth conflict adaptation from `readClaims` to the newer `readLogoutClaims`; the feature's 35-file change is retained. Reuse the integrated version.                                                                      |
| `codex/tadazz-managed-phone-compat-20261121` — `c73f2f8ebbd2a8070584ba866e9b564e41a532ff`                                                      | The content-owner routing behavior is already integrated by `3dcd19a9e793bd495211c6283d2fa61e942d8f48` and preserved through the newer regional public-line resolver. Four standalone historical regression tests were missing. Restore those tests selectively; preserve the newer implementation and regional test. |
| `codex/ggo-native-v4-20261119` — `2fe1bc99eedd740652b1d40083229df90103b2f5`                                                                    | Superseded presentation alternative. Production history contains the balanced-result/public-sample adoption `6b973ec`, subsequent stable-question/reveal fix `4bf1238`, and newer shared presentation invariants. Do not overwrite current presentation CSS with this older branch.                                   |
| `codex/ggo-no-replay-visible-reveal-20261119` — same `2fe1bc99...`                                                                             | Same source tip and treatment as above; not an additional feature.                                                                                                                                                                                                                                                    |
| `codex/ggo-restore-classic-opening-20261119` — `9b11cd7cd7f84fb0e121fecf5d99f4f0d4fbdf04`                                                      | Earlier commit of the same alternate presentation lane; preserve current production presentation.                                                                                                                                                                                                                     |
| `codex/tadazz-actions-dispatch-bootstrap-20261123` — `8b559b931516da0c698600c5b4ab558673067a8b`                                                | Default-branch bootstrap lineage. The production workflow already contains manual dispatch, the same pinned checkout/setup/contract checks, and additional pull-request triggers. No release implementation gap.                                                                                                      |
| `diagnostic/1ec-show-bob-62a4d8c1` — `3781805fd40a008189d2b581960fd65d51fea3ff`                                                                | Historical diagnostic observations, not a current release feature. Retain branch and do not import its frozen diagnostic fixture into production.                                                                                                                                                                     |
| `evidence/operator-90c839df5a73-664cad368c8884ffcf0f7cf8b3e3dc360bd9b5939fc158a7965dfb969245ceac` — `6054ff7d076ddfa35b692ac91660ef419c682f3d` | Historical operator QA receipt on an evidence lineage. Preserve as evidence; it does not replace qualification of the new candidate.                                                                                                                                                                                  |
| `temp/bms-preview-il-20261121` — `a2688bd16118fe71fc70ce0cb6c29da53acdf90a`                                                                    | Historical customer-preview package (including BMS theme version 1.1.2), absent from the current production source layout. Its preview-specific assets/receipt are not adopted as general release inputs. Retain the branch without a wholesale merge.                                                                |

## Selective regression restoration

Restored the four historical cases from `c73f2f8` in:

`packages/socket/src/services/game/pilot-dial-target.test.ts`

They cover a managed client's approved show, authoritative content-owner rejection (including an explicitly empty owner even when the manager ID matches), rejection of an unapproved show, and connected/disconnected ordering across direct and managed hosts.

The current API suite already covers successful managed-owner routing and several allowlist failures. It did not cover the explicitly empty authoritative owner or the mixed host/connection ordering edge cases. The controls surrounding those cases were retained as part of the historical test block. No production implementation file was changed.

Focused execution:

```bash
node node_modules/vitest/vitest.mjs run --project socket \
  packages/socket/src/services/game/pilot-dial-target.test.ts \
  --maxWorkers 1 --reporter=json \
  --outputFile .integration-evidence/pilot-dial-tests.json
```

Result: **10/10 tests passed**, zero failures, exit 0, Node `v24.22.0`; execution took approximately 4.73 seconds. Test setup creates and removes its own temporary configuration directory. No production configuration was loaded.

- Tested file SHA256: `7fa0cf252536adc7f7366eed589fcf5da7f65c805f251567380d2ba635584fc0`.
- Final formatted file SHA256: `e63d49b947343add16b9cd739ed49247e00857057a0ffa541754403839595c05`.
- Unchanged implementation SHA256: `ee552d6b84201aabf0fcf89b0c67a077d850b9ffa3fdabfab44a2f38147c1f3b`.
- Prettier `--debug-check`, `--write`, and `--check` all passed after the initial formatting check identified style changes. The unit pass is reused across this formatter-only change; no duplicate unit run was performed.
- Raw receipts remain in the reused workspace's `.integration-evidence/pilot-dial-tests.json`, `pilot-dial-tests.log`, `pilot-dial-receipt.json`, and `pilot-dial-format-receipt.json`.

## Verified release handoff

### Source and storage

The completed Oracle hotfix workspace was suitable for reuse:

`/mnt/development/projects/tadazz-hotfix-media-pricing-20261129`

At audit it was root-owned, HEAD `6fbab45417d58b230ec4dca9eaa939cafc46b7e0`, with an empty tracked diff against `9adeb40` and only `.hotfix-evidence/` untracked. No process had its working directory under this workspace or its dependency-source workspace. The coordinator subsequently claimed it as `codex/tadazz-social-public-release-20261129` at the published baseline.

Git common directory:

`/mnt/development/projects/tadazz-explore-preview-90c839d-20261126/.git`

The separate `/mnt/development/projects/git-mirrors/Razzia.git` is stale and lacked `9adeb40`; do not choose it as the current release source without updating and verifying it.

Dependencies are reused through existing package links to the locked `tadazz-explore-preview-90c839d-20261126/node_modules/.pnpm` cache. Workspace package aliases resolve to the claimed workspace, not to another source tree. Build output and mutable Vite caches remain lane-local.

At measurement, `/mnt/development` had approximately **841 MB free** and root had approximately **3.69 GB free**. Existing built web output is 198.6 MB, native bundle approximately 2.75 MB, and compact release directory 14.5 MB. One new scoped candidate is estimated at 220–250 MB plus logs/archive; this fits the measured headroom without a full clone. Remeasure before heavy phases because other projects share the disk. No cleanup was performed.

### Existing build entry points

These are verified source entry points, not a claim that the new candidate has been built:

```bash
node extensions/qa/build-application-preview.mjs
node packages/web/node_modules/vite/bin/vite.js build \
  --config extensions/site.vite.config.ts --outDir <absolute-candidate-web-directory>
node extensions/src/mcp-app/widget/build.mjs
TADAZZ_NATIVE_HOST_DIST_DIR=<absolute-candidate-socket-directory> \
  node extensions/deployment/build-native-host.mjs
```

Use the current isolated build configuration and `TADAZZ_SITE_ENABLED=true` as appropriate; do not load production secrets into a fixture. The native entry is `extensions/src/mcp-app/native-host/production-entry.ts`; the bundler writes `index.cjs` and `artifact.json`. The prior hotfix's native artifact was 2,604,870 bytes with 687 recorded input files.

The durable approved-theme operations under `docs/extensions/plans/approved-themes-20261129/ops/` document source freezing, candidate evidence and compact transfer, but their theme-specific base pins and coverage gates are historical. Do not reuse stale expected image/container values or assert those tests passed for a different candidate.

### Live production identity

A read-only authenticated SSH probe verified:

- Hostname: `tadazz-quiz-server`.
- Running container: `95baa9f46049b028f96b272dabf44c57f306e12d96359d22ce4d7c24e2e9fefe`.
- Image: `sha256:932061a9a258a6a65cb36586cd49751b95d82b4f541b441efaee53acc20fa628`.
- Revision: `9adeb40ff2c54653d41aa0aa0edae92891e48b98`.
- Single writable bind mount: `/var/lib/tadazz-release-5312660/config` → `/app/config`.
- Latest hotfix release directory: `/home/ubuntu/tadazz-media-pricing-hotfix-9adeb40`.

The existing authorized route is Windows OpenSSH with the pinned `tadazz_oracle_2026` identity to `ubuntu@132.145.25.168`; Oracle may reach the same route through the existing `david-win` SSH alias. Host-key verification stayed strict. No credentials were copied or displayed.

Two initial read probes stalled because OpenSSH inherited an open stdin. Adding `-n -T` and giving the subprocess `stdin=DEVNULL` allowed the read command to finish. For archive transfers, supply the actual archive stream and its EOF instead of `-n`.

### Deployment guard adaptation

Existing guarded operator:

`.hotfix-evidence/release-9adeb40/deploy-hotfix.py`

Its sibling `deploy-unified-site.py` provides Docker API, health, backup and preservation helpers. The current hotfix operator pins old test counts, release path and baseline, so the new coordinator-owned release must qualify its actual auth/plugin candidate and adapt these scoped pins transparently.

Preserve the deployment lock, current live identity recheck, active-room admission, stopped-data backup, account data, private media, mounts, HostConfig, gateway identity, live billing configuration, health verification and retained rollback container. The prior operator preserves `Config.Env` exactly. Google/Apple configuration therefore requires deliberate allowlisted additions; no provider variables existed at the audited baseline. Environment values were never emitted.

Prior hotfix evidence (Asana task `1220997620316757`):

- Four builds passed; 58 focused media/pricing tests and 143 site tests passed, with 9 overlapping cases (192 unique).
- Image verification covered 494 files.
- Private backup SHA256: `a637c98db06023f3cfe780bb8d82278342f7de8d42253a661d749fcc70e474b3`.
- Retained rollback container: `tadazz-pre-hotfix-9adeb40ff2c5`.
- Deployment receipt SHA256: `686820ef4cfea5c8b4942fa3488ab63fb35a5923ce613d7a2787b1f59d22958e`.

Those are prior-release receipts, not a new release result. The coordinator owns all further production probes and deployment.

## Evidence references

- Repository: https://github.com/davidpovarsky/Razzia
- Production hotfix: https://github.com/davidpovarsky/Razzia/commit/9adeb40ff2c54653d41aa0aa0edae92891e48b98
- Hotfix completion: https://app.asana.com/0/1219846276680200/1220997620316757
- Approved themes completion: https://app.asana.com/0/1219846276680200/1220970402526736
- Current auth/plugin task: https://app.asana.com/0/1219846276680200/1220996286964607
- Branch/patch comparison SentinelX job: `job_5e46299b4f28` (succeeded, exit 0).
- Restored focused test SentinelX job: `job_b949116b9d37` (succeeded, exit 0).
- Audit Heartbeat run: `chat-a0a38aba367f4f8390b8337faed79104`.
