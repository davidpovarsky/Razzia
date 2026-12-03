# Native estimation preview parity

This checkpoint fixes the numeric authoring boundary and uses the existing live presentation components in the first-party application preview.

## Behavior

- Native estimation questions with an empty answer list carry raw numeric correct answers. Negative values, fractions and zero survive native → authored → native conversion unchanged.
- Earlier v1 estimation documents with nonempty answer lists retain their existing one-based wire convention. One helper now supplies that conversion to the native bundle and preview presenters.
- Estimation validation calls the actual common engine refinements for range, positive step, nonnegative margin and a single in-range target. Survey questions retain no target.
- Classic uses the same extracted TadazzEstimationResultScreen as the live host and the same numeric player pad. Razzia uses its existing estimation registry views and native numeric form. Preview inputs remain disabled and have no room or voting authority.
- Native application and Classic capabilities advertise the authoritative MAX_ANSWERS = 5. Six and 64 choices are rejected explicitly by conversion, application admission, the actual runtime frame and the editor fallback.

## Verification

87 focused tests passed across seven files, including 15 new engine-boundary regressions. The pre-fix run reproduced six failures. Exact final source passed the full web application typecheck and targeted lint (14 files, zero errors/warnings).

The official native preview build passed with an empty liveAuthorityInputs list. A broad import from the live answer pad initially triggered the existing isolation guard; the pad now imports the already-existing pure answer-style module. The guard remains intact.

The built runtime passed 21 Chromium checks with eight PNG captures. Both Classic and Razzia render five-choice standard questions/results, raw numeric results, estimation surveys, numeric fields and sliders. In both renderers, the actual 20-second display remained unchanged after waiting while the preview frame was paused. The real numeric player input was also checked inside a 390 × 844 portrait viewport. No runtime failures or missing preview assets occurred; the local harness has no favicon.

After comment/type-style cleanup, the official renderer was rebuilt. Its JavaScript and CSS hashes are byte-identical to the successful browser run, so that exact evidence was retained. The final build's source inventory is separately checked in acceptance.json.

## Reproduction

From the project root:

```sh
node extensions/qa/build-application-preview.mjs
node extensions/qa/preview-estimation-parity-20261203/browser-check.mjs
```

The browser harness uses the already-installed Chromium at /opt/credit-monitor/browser/chrome and compatible existing extension dependencies. It serves synthetic data on loopback. It writes captures and temporary fixture output under .wave-preview-evidence/browser.

Raw captures and logs are retained under /mnt/development/projects/tadazz-preview-parity-20261203/.wave-preview-evidence. browser-results.json records the capture hashes; acceptance.json binds the final source inventory, build, checks and browser result.

## Scope and integration gate

This is application-preview acceptance. Portable/MCP native-frame V1 estimation admission, larger choice capacity, telephone/network behavior, server scoring and the broader historical ShowBuilder requirements remain separate acceptance. No Asana task was closed and no production data was changed.

Regenerate the native preview pin after combining this checkpoint with other source changes, then perform the release owner's final builds and live-baseline reconciliation. This checkpoint is not a deployment or approval of an older production baseline.
