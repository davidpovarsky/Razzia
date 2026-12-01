# Studio V5 native iPad Simulator QA

This recipe drives a local WKWebView host with XCTest on one designated iPad simulator. It records genuine simulator touch, text entry, software keyboard and rotation behavior, plus a native pinch attempt. It does not certify a physical iPad, Safari's browser toolbar, or production.

## Host and configuration

Author and review changes on the Google development host, then transfer the exact source files to isolated Mac staging for Xcode compilation. Follow the project's build-runner routing and capacity preflight before creating or booting a dedicated task device. The runner accepts an already booted, explicitly named simulator and never creates, boots, stops or replaces other devices.

Copy `run-config.example.json` to an external private configuration path and replace every placeholder with independently observed values. Keep this file outside the source directory. The configuration includes the exact HTTPS loopback guest-entry origin, public certificate path and SHA-256, expected source commit and compiled `/studio/games` index SHA-256, designated simulator UDID/name, UI language, unique run ID, output root and DerivedData path. The output and DerivedData paths must also be outside the source directory.

The public certificate must contain the expected local server certificate. The runner checks its file digest, derives the certificate's DER digest for the WK host, and independently fetches the index through normal certificate validation. The host's local trust exception applies only to the configured loopback host/port and exact certificate digest. Other origins retain system trust handling. Do not copy a private key, change system trust, install signing credentials, or alter OS automation permissions.

Run on the designated Mac:

```sh
python3 native-test-runner.py --config /absolute/private/path/run-config.json
```

The Xcode project uses local ad hoc simulator signing. It does not need an Apple distribution identity, provisioning profile, or account. Builds use one job. The runner chooses an arm64 simulator XCTest manifest from this build.

## Normal guest entry and native actions

The host uses a fresh nonpersistent WKWebsiteDataStore. It opens the ordinary review landing page, lets the application complete its normal guest bootstrap, and observes the actual library links. XCTest selects the named Royal sample by a genuine native tap after native scrolling. After observing the same-origin editor URL, the host adds only the normal `lng=he` or `lng=en` UI-language parameter to that observed URL. No account, token, private application state or game ID is injected.

The recorded sequence is:

1. Guest library in portrait.
2. A genuinely expanded quiz field in Simple portrait.
3. Native text entry, deep DOM textarea focus and software keyboard in Simple portrait.
4. Landscape rotation retaining textarea focus and keyboard.
5. Keyboard dismissal through the clearly labelled native host toolbar, then an actual XCTest pinch gesture.
6. Advanced editor in landscape, on the same observed game URL.
7. Advanced editor in portrait.
8. Native Advanced textarea editing with software keyboard.

The pinch screenshot and visualViewport scale show the observed result. A pinch that leaves the scale unchanged is an attempted gesture, not proof of zoom support. No CSS zoom is substituted. Logical device bounds, actual WK content bounds and the keyboard-reduced visualViewport are recorded separately.

## Evidence

The runner independently fetches and hashes the live index before and after the test, and compares the WK document's observed entry-script paths with that pinned index. Expected source metadata is labelled as expected; the byte hash and native DOM observations are recorded separately.

The application library intentionally uses an open shadow root. Read-only snapshots traverse bounded observed open shadow roots, including deep activeElement, actual controls and fresh global rectangles. Editor panel visibility is observed explicitly. Hebrew UI is verified through the document's actual language/direction. Visible native preview locale attributes are recorded independently. Sandboxed package previews without an exposed locale attribute remain unobserved for presentation locale; do not infer a saved presentation locale from Hebrew text.

Manual Record taps queue behind an in-flight snapshot instead of being dropped. The accessibility state is published only when meaningful content changes. Each capture waits for a real simctl screenshot acknowledgement; native UI actions do not advance until the screenshot has been saved. XCTest also retains screen and geometry attachments.

Per-run output includes PNGs, sanitized geometry/state JSON, method/path/status network diagnostics, build/test logs, xcresult and a receipt. Do not record headers, cookies, token values or complete API bodies. Incomplete keyboard/rotation sequences remain failed or blocked evidence.

## Lifecycle and retention

Every run has a unique, nonexisting output directory and bounded launch/test deadlines. A transient get_app_container timeout is recorded and retried within that same deadline. Fatal watcher errors and overall timeouts terminate and reap only the runner's owned XCTest process group. Prior failed attempts remain intact.

Commit only these source files, this recipe and the safe configuration example. Keep local configuration, certificate files, application/test binaries, DerivedData, guest state, screenshots and xcresult outside Git. Preserve closed evidence using the project's approved encrypted archive workflow. Shut down only the task-owned simulator and close only task-owned tunnels after the responsible owners release them.
