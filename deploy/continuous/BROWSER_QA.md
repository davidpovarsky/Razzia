# Continuous release browser QA

Run on `development-server` from the candidate checkout with Node 24, Python 3, `curl`, `ss` and the frozen workspace dependencies. For a sparse checkout, materialize the extension source, office and staff quiz templates, and the number-quest and staff-party original themes used by the editor build. The launcher checks these paths before starting.

```sh
qa=$(mktemp -d /mnt/development/projects/tadazz-browser-qa.XXXXXXXX)
PLAYWRIGHT_BROWSERS_PATH="$qa/browsers" \
  packages/e2e/node_modules/.bin/playwright install --only-shell chromium
bash deploy/continuous/staging-browser.sh --output "$qa"
```

Use `--checkout` for another candidate, `--browsers` for an installed Chromium cache, and `--port-base` for a different group of five loopback ports. Run `bash deploy/continuous/staging-browser.sh --help` for the options.

Each run creates a private directory under the output path. The launcher seeds synthetic legacy-manager data, starts two app processes with shared fixture storage and separate release identities, and serves one native web build through the real gateway. Playwright verifies an authenticated save held across promotion, the old editor asset bytes, the persisted title in a fresh tab, and a second save held across rollback.

The run directory contains the checked-out commit, source digests, service logs and any Playwright trace. It also contains the isolated test session and fixture receipt, so keep the directory private. A passing run includes a final check of the commit and source digests. The fixture receipt covers the synthetic seed. First production adoption and live ingress are covered by the release qualification process.
