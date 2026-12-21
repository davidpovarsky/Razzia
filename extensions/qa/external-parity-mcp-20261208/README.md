# External full-show consumer browser check

Run from the repository root:

```sh
node extensions/qa/external-parity-mcp-20261208/browser-check.mjs
```

The fixture uses the real full-show stage, native demo clock, package runtime host, public theme SDK, native audio element and production sandbox document/CSP. It serves a synthetic installed-theme frame and immutable asset capabilities over two loopback HTTPS origins. The test creates a temporary local TLS certificate under the ignored evidence directory; it never accesses customer games or production.

Checks cover initial image hydration and question readiness, native background fills and editable styles, iframe and card continuity across phases, image/media capability refresh, pause and countdown, local single/multi/numeric demo input, staged result disclosure, media layout and cleanup, replay, denied media responses and stale teardown. Runtime messages cannot submit a live answer or manager action.

The default Chromium receipt is written to `.sdk-parity-evidence/mcp-browser/receipt.json`. Set `QA_BROWSER=webkit` to run the identical checks in WebKit; its receipt is stored separately at `.sdk-parity-evidence/mcp-browser-webkit/receipt.json`. `PLAYWRIGHT_BROWSERS_PATH` can select an existing Playwright browser installation, and `QA_CHROMIUM` can select an installed Chromium executable. The SDK suite accepts the same engine option and writes its WebKit receipt to `.sdk-parity-evidence/webkit/browser-receipt.json`.

This harness qualifies the widget consumer. Server authorization, package compilation and real room gameplay have separate integration suites. Native-only CSS is handled by the existing Vite widget build, which remains the production artifact and size gate:

```sh
node extensions/src/mcp-app/widget/build-full-show.mjs
```
